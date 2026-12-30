#!/usr/bin/env python3
"""Run a Sherpa Whisper model over one slice and write an audio-bench-v1 run.

Needs sherpa-onnx and soundfile. It is also the shortest example of the format.

    sherpa_asr.py --model-dir sherpa-onnx-whisper-base.en --slice clean-en \
        --dataset-root DIR --out-dir runs/whisper-base-en-clean
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import platform
import resource
import sys
import time
from pathlib import Path

import sherpa_onnx
import soundfile

# Sherpa drops everything after this and only prints a warning.
WHISPER_MAX_S = 30
MANIFEST_PATH = Path(__file__).resolve().parent.parent / "dataset_manifest.json"


def now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


def usage() -> tuple[float, float]:
    """Peak RSS in MiB and CPU seconds of this process."""
    used = resource.getrusage(resource.RUSAGE_SELF)
    return used.ru_maxrss / (1024 * 1024 if sys.platform == "darwin" else 1024), used.ru_utime + used.ru_stime


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--model-dir", type=Path, required=True)
    parser.add_argument("--slice", required=True)
    parser.add_argument("--dataset-root", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--host", required=True, help="Public name for this machine, for example 'MacBook Pro M5 Max'")
    parser.add_argument("--num-threads", type=int, default=4)
    parser.add_argument("--precision", choices=("fp32", "int8"), default="fp32")
    parser.add_argument("--limit", type=int, help="Only the first N clips, for a trial")
    parser.add_argument("--overlap-status", default="unknown")
    parser.add_argument("--overlap-evidence", default="The training data is not fully published")
    args = parser.parse_args()

    manifest_bytes = MANIFEST_PATH.read_bytes()
    data = json.loads(manifest_bytes)["slices"][args.slice]
    clips = data["clips"][: args.limit]
    if not clips:
        raise SystemExit(f"{args.slice} has no clips")
    longest = max(clip["duration_s"] for clip in clips)
    if longest > WHISPER_MAX_S:
        raise SystemExit(f"Whisper reads {WHISPER_MAX_S} s at most; the longest clip is {longest:.0f} s")
    suffix = ".int8.onnx" if args.precision == "int8" else ".onnx"
    (encoder,) = args.model_dir.glob(f"*-encoder{suffix}")
    (decoder,) = args.model_dir.glob(f"*-decoder{suffix}")
    (tokens,) = args.model_dir.glob("*-tokens.txt")

    started_at = now()
    rss_before_load, _ = usage()
    started = time.perf_counter()
    recognizer = sherpa_onnx.OfflineRecognizer.from_whisper(
        encoder=str(encoder), decoder=str(decoder), tokens=str(tokens), num_threads=args.num_threads
    )
    cold_start_ms = 1000 * (time.perf_counter() - started)

    args.out_dir.mkdir(parents=True, exist_ok=True)
    with (args.out_dir / "per-clip.jsonl").open("w") as output:
        for clip in clips:
            path = args.dataset_root / clip["audio"]["path"]
            samples, rate = soundfile.read(path, dtype="float32")
            _, cpu = usage()
            started = time.perf_counter()
            stream = recognizer.create_stream()
            stream.accept_waveform(rate, samples)
            recognizer.decode_stream(stream)
            wall_time_s = time.perf_counter() - started
            cpu_time_s = usage()[1] - cpu
            row = {
                "clip_id": clip["id"],
                "audio_sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                "wall_time_s": wall_time_s,
                "cpu_time_s": cpu_time_s,
                "ttft_ms": None,
                "text": stream.result.text.strip(),
            }
            output.write(json.dumps(row) + "\n")

    digest = hashlib.sha256()
    for path in (encoder, decoder, tokens):
        digest.update(path.read_bytes())
    peak_mib, _ = usage()
    run = {
        "schema_version": "audio-bench-v1",
        "run_id": args.out_dir.name,
        "started_at_utc": started_at,
        "ended_at_utc": now(),
        "task_type": "asr",
        "host": {
            "name": args.host,
            "device_class": "mac" if sys.platform == "darwin" else "server",
            "arch": platform.machine(),
            "accelerator": "cpu",
            "os": platform.platform(),
            "nodes_used": 1,
            "concurrency": 1,
        },
        "model": {
            "asr_id": args.model_dir.name,
            "asr_revision": f"sha256:{digest.hexdigest()}",
            "asr_precision": args.precision,
            "diar_id": None,
            "runtime": f"sherpa-onnx=={sherpa_onnx.__version__}",
            "streaming": False,
            "model_disk_mib": sum(p.stat().st_size for p in (encoder, decoder, tokens)) / 1024**2,
        },
        "dataset": {
            "manifest_id": json.loads(manifest_bytes)["manifest_id"],
            "manifest_sha256": hashlib.sha256(manifest_bytes).hexdigest(),
            "slice": args.slice,
            "clip_count": len(clips),
            "audio_duration_s": sum(clip["duration_s"] for clip in clips),
        },
        "training_overlap": {
            "asr": {"status": args.overlap_status, "evidence": args.overlap_evidence}
        },
        "cold_start_ms": cold_start_ms,
        "metrics": {
            "memory": {
                "memory_model": "unified_lpddr5x" if sys.platform == "darwin" else None,
                "rank_scope": "within_device_class_only",
                "peak_process_rss_mib": peak_mib,
                "rss_before_load_mib": rss_before_load,
            },
            "power": {"source": "unavailable", "joules_per_audio_min": None},
        },
        "artifacts": {"per_clip_jsonl": "per-clip.jsonl"},
    }
    (args.out_dir / "run.json").write_text(json.dumps(run, indent=2) + "\n")


if __name__ == "__main__":
    main()
