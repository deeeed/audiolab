#!/usr/bin/env python3
"""Score an audio-bench-v1 run.

Every device writes raw output only: one run file and one line per clip. This
script computes every accuracy and speed number, so phones, Macs and servers
are scored the same way.

    score_audio_bench.py --run run.json --dataset-root DIR > scored.json
    score_audio_bench.py --gate --dataset-root DIR

See README.md for the file formats.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.metadata
import json
import statistics
import sys
from pathlib import Path
from typing import Any

import jiwer
import meeteval
from pyannote.core import Annotation, Segment, Timeline
from pyannote.metrics.diarization import DiarizationErrorRate, JaccardErrorRate
from whisper_normalizer.basic import BasicTextNormalizer
from whisper_normalizer.english import EnglishTextNormalizer

HERE = Path(__file__).resolve().parent
MANIFEST_PATH = HERE / "dataset_manifest.json"
PYANNOTE_METRICS = "4.0.0"

# pyannote.metrics reads collar as the total width: 0.25 removes 0.125 s on each
# side of a reference boundary. NIST's 0.25 s collar removes twice as much.
DER_SETTINGS = {
    "der_collar0_overlap": {"collar": 0.0, "skip_overlap": False},
    "der_collar025total_skipoverlap": {"collar": 0.25, "skip_overlap": True},
    "der_collar025total_overlap": {"collar": 0.25, "skip_overlap": False},
}
OVERLAP_STATUSES = {
    "none",
    "possible_split_unspecified",
    "confirmed_in_domain",
    "unknown",
}
PHONE_CLASSES = {"ios-phone", "android-phone"}


class RunError(ValueError):
    """The run file or the local data breaks the benchmark contract."""


def require(condition: bool, message: str) -> None:
    if not condition:
        raise RunError(message)


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


# --- reference data -------------------------------------------------------


def read_rttm(path: Path, uri: str, duration_s: float | None = None) -> list[dict[str, Any]]:
    segments = []
    for line in path.read_text().splitlines():
        fields = line.split()
        if len(fields) < 8 or fields[0] != "SPEAKER" or fields[1] != uri:
            continue
        start = float(fields[3])
        end = start + float(fields[4])
        if duration_s is not None:
            end = min(end, duration_s)
        if end > start:
            segments.append({"start": start, "end": end, "speaker": fields[7]})
    require(bool(segments), f"{path} has no turns for {uri}")
    return segments


def reference_file(root: Path, reference: dict[str, Any]) -> Path:
    path = root / reference["path"]
    require(path.is_file(), f"Missing {path}. Run prepare_dataset.py first")
    require(sha256(path) == reference["sha256"], f"{path} differs from the manifest")
    return path


# --- diarization ----------------------------------------------------------


def to_annotation(segments: list[dict[str, Any]], uri: str) -> Annotation:
    annotation = Annotation(uri=uri)
    for index, segment in enumerate(segments):
        # A separate track per turn keeps touching turns by one speaker apart.
        annotation[Segment(segment["start"], segment["end"]), index] = str(segment["speaker"])
    return annotation


def score_diarization_clip(
    reference: list[dict[str, Any]], hypothesis: list[dict[str, Any]], uri: str
) -> dict[str, Any]:
    ref = to_annotation(reference, uri)
    hyp = to_annotation(hypothesis, uri)
    end = max(segment["end"] for segment in [*reference, *hypothesis])
    uem = Timeline([Segment(0.0, end)], uri=uri)
    scores: dict[str, Any] = {}
    for name, setting in DER_SETTINGS.items():
        detail = DiarizationErrorRate(**setting)(ref, hyp, uem=uem, detailed=True)
        scores[name] = detail["diarization error rate"]
        if name == "der_collar0_overlap":
            total = detail["total"]
            scores["false_alarm"] = detail["false alarm"] / total
            scores["missed_speech"] = detail["missed detection"] / total
            scores["speaker_confusion"] = detail["confusion"] / total
    scores["jer"] = JaccardErrorRate(collar=0.0, skip_overlap=False)(ref, hyp, uem=uem)
    scores["reference_speakers"] = len(ref.labels())
    scores["detected_speakers"] = len(hyp.labels())
    return scores


def mean(rows: list[dict[str, Any]], key: str) -> float:
    return statistics.fmean(row[key] for row in rows)


def summarize_diarization(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Plain mean over clips, the way AudioLab's published numbers are averaged."""

    def bucket(selected: list[dict[str, Any]]) -> dict[str, Any] | None:
        if not selected:
            return None
        return {
            "clip_count": len(selected),
            **{name: mean(selected, name) for name in DER_SETTINGS},
        }

    return {
        "scorer": f"pyannote.metrics=={PYANNOTE_METRICS}",
        "average": "mean over clips",
        **{name: mean(rows, name) for name in DER_SETTINGS},
        "false_alarm": mean(rows, "false_alarm"),
        "missed_speech": mean(rows, "missed_speech"),
        "speaker_confusion": mean(rows, "speaker_confusion"),
        "jer": mean(rows, "jer"),
        "speaker_count_mae": statistics.fmean(
            abs(row["detected_speakers"] - row["reference_speakers"]) for row in rows
        ),
        "speaker_count_exact_clips": sum(
            row["detected_speakers"] == row["reference_speakers"] for row in rows
        ),
        "speaker_count_buckets": {
            "le_4_speakers": bucket([r for r in rows if r["reference_speakers"] <= 4]),
            "gt_4_speakers": bucket([r for r in rows if r["reference_speakers"] > 4]),
        },
    }


# --- speech to text -------------------------------------------------------


def text_normalizer(language: str) -> Any:
    return EnglishTextNormalizer() if language.startswith("en") else BasicTextNormalizer()


def words_by_speaker(words: list[dict[str, Any]], normalize: Any) -> dict[str, str]:
    grouped: dict[str, list[str]] = {}
    for word in sorted(words, key=lambda item: (item["start"], item["end"])):
        grouped.setdefault(str(word.get("speaker") or "unknown"), []).append(word["word"])
    return {speaker: normalize(" ".join(tokens)) for speaker, tokens in grouped.items()}


def score_asr_clip(reference: dict[str, Any], row: dict[str, Any], language: str) -> dict[str, Any]:
    normalize = text_normalizer(language)
    ref_text = normalize(reference["text"])
    hyp_text = normalize(row["text"])
    require(bool(ref_text), f"{row['clip_id']} has an empty reference")
    words = jiwer.process_words(ref_text, hyp_text)
    characters = jiwer.process_characters(ref_text, hyp_text)
    ref_words = len(ref_text.split())
    hyp_words = len(hyp_text.split())
    scores = {
        "substitutions": words.substitutions,
        "deletions": words.deletions,
        "insertions": words.insertions,
        "hits": words.hits,
        "ref_words": ref_words,
        "hyp_words": hyp_words,
        "char_errors": characters.substitutions + characters.deletions + characters.insertions,
        "ref_chars": characters.hits + characters.substitutions + characters.deletions,
        "empty": hyp_words == 0,
        # More than twice the reference length, plus five words so that very
        # short clips don't count because of a single extra word.
        "hallucination": hyp_words > 2 * ref_words + 5,
    }
    if reference.get("words") and any(word.get("speaker") for word in row.get("words") or []):
        result = meeteval.wer.cp_word_error_rate(
            words_by_speaker(reference["words"], normalize),
            words_by_speaker(row["words"], normalize),
        )
        scores["cp_errors"] = result.errors
        scores["cp_ref_words"] = result.length
    return scores


def summarize_asr(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Errors are summed over all clips, so long clips weigh more."""

    def total(key: str) -> int:
        return sum(row[key] for row in rows)

    errors = total("substitutions") + total("deletions") + total("insertions")
    hits, ref_words, hyp_words = total("hits"), total("ref_words"), total("hyp_words")
    cp_rows = [row for row in rows if "cp_errors" in row]
    return {
        "wer": errors / ref_words,
        "cer": total("char_errors") / total("ref_chars"),
        "mer": errors / (errors + hits),
        "wil": 1 - (hits / ref_words) * (hits / hyp_words) if hyp_words else 1.0,
        "cp_wer": (
            sum(row["cp_errors"] for row in cp_rows) / sum(row["cp_ref_words"] for row in cp_rows)
            if len(cp_rows) == len(rows)
            else None
        ),
        "substitutions": total("substitutions"),
        "deletions": total("deletions"),
        "insertions": total("insertions"),
        "ref_words": ref_words,
        "normalizer": f"whisper-normalizer@{importlib.metadata.version('whisper-normalizer')}",
        "hallucination_clips": sum(row["hallucination"] for row in rows),
        "empty_clips": sum(row["empty"] for row in rows),
    }


# --- speed ----------------------------------------------------------------


def percentile(values: list[float], fraction: float) -> float:
    ordered = sorted(values)
    position = (len(ordered) - 1) * fraction
    low = int(position)
    high = min(low + 1, len(ordered) - 1)
    return ordered[low] + (ordered[high] - ordered[low]) * (position - low)


def summarize_latency(rows: list[dict[str, Any]], clips: dict[str, Any], run: dict[str, Any]) -> dict[str, Any]:
    wall = sum(row["wall_time_s"] for row in rows)
    audio = sum(clips[row["clip_id"]]["duration_s"] for row in rows)
    clip_rtf = [row["wall_time_s"] / clips[row["clip_id"]]["duration_s"] for row in rows]
    first_tokens = [row["ttft_ms"] for row in rows if row.get("ttft_ms") is not None]
    return {
        "wall_time_s": wall,
        "rtf": wall / audio,
        "xrt": audio / wall,
        "ttft_ms": statistics.median(first_tokens) if len(first_tokens) == len(rows) else None,
        "p50_clip_rtf": percentile(clip_rtf, 0.5),
        "p95_clip_rtf": percentile(clip_rtf, 0.95),
        "cold_start_ms": run.get("cold_start_ms"),
    }


# --- run contract ---------------------------------------------------------


def check_training_overlap(run: dict[str, Any], manifest: dict[str, Any], slice_id: str) -> None:
    for task, model_key in (("asr", "asr_id"), ("diarization", "diar_id")):
        model_id = run["model"].get(model_key)
        if not model_id:
            continue
        claim = run.get("training_overlap", {}).get(task)
        require(bool(claim), f"training_overlap.{task} is required for {model_id}")
        require(
            claim.get("status") in OVERLAP_STATUSES and bool(claim.get("evidence")),
            f"training_overlap.{task} needs a status from {sorted(OVERLAP_STATUSES)} and evidence",
        )
        known = manifest["known_training_overlap"].get(model_id, {}).get(slice_id)
        require(
            known is None or claim["status"] == known["status"],
            f"{model_id} on {slice_id} is {known and known['status']} in the manifest, "
            f"but the run says {claim['status']}",
        )


def check_run(run: dict[str, Any], manifest: dict[str, Any]) -> dict[str, Any]:
    require(run.get("schema_version") == "audio-bench-v1", "schema_version must be audio-bench-v1")
    for key in ("run_id", "host", "model", "dataset"):
        require(bool(run.get(key)), f"{key} is required")
    ids = [run["model"][key] for key in ("asr_id", "diar_id") if run["model"].get(key) is not None]
    require(
        bool(ids) and all(isinstance(model_id, str) and model_id.strip() for model_id in ids),
        "model needs asr_id, diar_id or both as names, otherwise nothing is scored",
    )
    require(
        run["dataset"].get("manifest_sha256") == sha256(MANIFEST_PATH),
        "dataset.manifest_sha256 does not match dataset_manifest.json",
    )
    slice_id = run["dataset"].get("slice")
    data = manifest["slices"].get(slice_id)
    require(bool(data), f"Unknown slice {slice_id}")
    require(data["status"] == "ready", f"{slice_id} is {data['status']}, not ready")
    if run["host"].get("device_class") in PHONE_CLASSES:
        power = run.get("metrics", {}).get("power", {})
        require(
            power.get("joules_per_audio_min") is None,
            "Phones must leave joules_per_audio_min empty",
        )
    check_training_overlap(run, manifest, slice_id)
    return data


def read_clip_rows(path: Path, clips: dict[str, Any], allow_partial: bool) -> list[dict[str, Any]]:
    rows = [json.loads(line) for line in path.read_text().splitlines() if line.strip()]
    ids = [row["clip_id"] for row in rows]
    require(len(ids) == len(set(ids)), "A clip appears twice")
    unknown = sorted(set(ids) - set(clips))
    require(not unknown, f"Clips not in this slice: {unknown[:5]}")
    missing = sorted(set(clips) - set(ids))
    require(
        bool(rows) and (allow_partial or not missing),
        f"{len(missing)} of {len(clips)} clips are missing, for example {missing[:5]}",
    )
    for row in rows:
        require(
            row.get("audio_sha256") == clips[row["clip_id"]]["audio"]["sha256"],
            f"{row['clip_id']} was run on different audio",
        )
        require(row.get("wall_time_s", 0) > 0, f"{row['clip_id']} has no wall_time_s")
    return rows


def score_run(run_path: Path, root: Path, allow_partial: bool) -> dict[str, Any]:
    manifest = json.loads(MANIFEST_PATH.read_text())
    run = json.loads(run_path.read_text())
    data = check_run(run, manifest)
    clips = {clip["id"]: clip for clip in data["clips"]}
    folder = run_path.resolve().parent
    per_clip_path = (folder / run["artifacts"]["per_clip_jsonl"]).resolve()
    require(per_clip_path.is_relative_to(folder), "per_clip_jsonl must stay in the run's folder")
    rows = read_clip_rows(per_clip_path, clips, allow_partial)

    diarization, asr, per_clip = [], [], []
    for row in rows:
        clip = clips[row["clip_id"]]
        scored: dict[str, Any] = {"clip_id": clip["id"]}
        if run["model"].get("diar_id"):
            require("segments" in row, f"{clip['id']} has no segments")
            require("rttm" in clip["reference"], f"{clip['id']} has no speaker reference")
            reference = read_rttm(
                reference_file(root, clip["reference"]["rttm"]), clip["id"], clip["duration_s"]
            )
            scored["diarization"] = score_diarization_clip(reference, row["segments"], clip["id"])
            diarization.append(scored["diarization"])
        if run["model"].get("asr_id"):
            require("text" in row, f"{clip['id']} has no text")
            if "words" in clip["reference"]:
                words = json.loads(reference_file(root, clip["reference"]["words"]).read_text())
                reference = {"words": words, "text": " ".join(word["word"] for word in words)}
            else:
                reference = {"text": clip["reference"]["text"]}
            scored["asr"] = score_asr_clip(reference, row, clip["language"])
            asr.append(scored["asr"])
        per_clip.append(scored)

    metrics = {
        **run.get("metrics", {}),
        "asr": summarize_asr(asr) if asr else None,
        "diarization": summarize_diarization(diarization) if diarization else None,
        "latency": summarize_latency(rows, clips, run),
    }
    return {
        **run,
        "complete": len(rows) == len(clips),
        "clips_scored": len(rows),
        "metrics": metrics,
        "per_clip": per_clip,
    }


# --- gate -----------------------------------------------------------------


def run_gate(root: Path) -> bool:
    """Reproduce AudioLab's published speaker error rates from saved turns."""
    manifest = json.loads(MANIFEST_PATH.read_text())
    clips = {clip["id"]: clip for clip in manifest["slices"]["meetings-ami"]["clips"]}
    passed = True
    for case in json.loads((HERE / "gate" / "published.json").read_text())["cases"]:
        rows = []
        for clip_id in case["clips"]:
            clip = clips[clip_id]
            reference = read_rttm(
                reference_file(root, clip["reference"]["rttm"]), clip_id, clip["duration_s"]
            )
            hypothesis = read_rttm(HERE / "gate" / case["id"] / f"{clip_id}.rttm", clip_id)
            rows.append(score_diarization_clip(reference, hypothesis, clip_id))
        measured = 100 * summarize_diarization(rows)[case["metric"]]
        ok = abs(measured - case["published_percent"]) <= case["tolerance_percent"]
        passed = passed and ok
        print(
            f"{'PASS' if ok else 'FAIL'} {case['id']}: {measured:.4f}% "
            f"(published {case['published_percent']:.4f}%, {len(rows)} clips)"
        )
    return passed


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--run", type=Path, help="audio-bench-v1 run file")
    parser.add_argument("--dataset-root", type=Path, required=True)
    parser.add_argument("--allow-partial", action="store_true", help="Score a trial with missing clips")
    parser.add_argument("--gate", action="store_true", help="Check the scorer against published numbers")
    args = parser.parse_args()
    installed = importlib.metadata.version("pyannote.metrics")
    require(installed == PYANNOTE_METRICS, f"pyannote.metrics {installed}, expected {PYANNOTE_METRICS}")
    if args.gate:
        return 0 if run_gate(args.dataset_root) else 1
    if not args.run:
        parser.error("--run or --gate is required")
    print(json.dumps(score_run(args.run, args.dataset_root, args.allow_partial), indent=2))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except RunError as error:
        sys.exit(f"error: {error}")
