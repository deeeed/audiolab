"""Receipt files: one engine on one device, raw from the runner, then scored once and never changed."""
from __future__ import annotations

import hashlib
import json
import re
import statistics
from pathlib import Path
from typing import Any

import sanity
import scoring

HERE = Path(__file__).resolve().parent
RESULTS = HERE / "results"
COMPARISON = HERE / "comparison.json"  # follows from results/; the app ships it
MANIFEST_BYTES = (HERE / "manifest.json").read_bytes()
MANIFEST = json.loads(MANIFEST_BYTES)
MANIFEST_SHA256 = hashlib.sha256(MANIFEST_BYTES).hexdigest()
ENGINES = {engine["id"]: engine for engine in json.loads((HERE / "engines.json").read_text())["engines"]}
SCHEMA = "stt-receipt-v1"
# Load average per core above which speed is not worth publishing.
MAX_LOAD_PER_CORE = 0.35
# Cores, per core of the machine, that other programs may use on average during the run.
MAX_OTHER_PER_CORE = 0.15
PRIVATE = re.compile(r"/Users/|/home/|\.local\b|[\w.+-]+@[\w-]+\.\w+")


class ReceiptError(ValueError):
    pass


def digest(receipt: dict[str, Any]) -> str:
    body = {key: value for key, value in receipt.items() if key != "receipt_sha256"}
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def speed(part: dict[str, Any] | None) -> dict[str, Any] | None:
    if not part:
        return None
    durations = {clip["id"]: clip["duration_s"] for clip in MANIFEST["clips"]}
    audio = sum(durations[clip["id"]] for clip in part["clips"])
    wall = sum(clip["wall_ms"] for clip in part["clips"]) / 1000
    first = [clip["first_text_ms"] for clip in part["clips"] if clip.get("first_text_ms") is not None]
    return {
        "audio_s": round(audio, 3),
        "wall_s": round(wall, 3),
        "rtfx": round(audio / wall, 2),
        "median_first_text_ms": round(statistics.median(first)) if first else None,
    }


def quiet(receipt: dict[str, Any]) -> bool | None:
    """Whether other work could have slowed the run. None on phones, which do not say.

    A browser does not say either, but it runs on a computer, so without a load it counts as busy."""
    conditions = receipt["conditions"]
    if conditions.get("load_avg_1m") is None:
        return None if receipt["device"]["tier"] == "phone" else False
    if conditions.get("other_cores") is None:
        return False
    cores = conditions["cpu_count"]
    return conditions["load_avg_1m"] <= MAX_LOAD_PER_CORE * cores and conditions["other_cores"] <= MAX_OTHER_PER_CORE * cores


def measure(receipt: dict[str, Any]) -> dict[str, Any]:
    """Everything that follows from the transcripts, times and conditions of a receipt."""
    known = {clip["id"]: clip for clip in MANIFEST["clips"]}

    def scores(mode: str) -> dict[str, Any] | None:
        if not receipt[mode]:
            return None
        texts = {clip["id"]: clip["text"] for clip in receipt[mode]["clips"]}
        return scoring.score([known[clip_id] for clip_id in texts], texts)

    found = {
        "scores": {"scorer": "whisper-normalizer 1.0.1, jiwer 4.0.0", "file": scores("file"), "live": scores("live")},
        "speed": {
            "publishable": quiet(receipt) is not False,
            "file": speed(receipt["file"]),
            "live": speed(receipt["live"]),
        },
    }
    return {**found, "gate": sanity.run_gate({**receipt, **found}, MANIFEST, MANIFEST_SHA256)}


def mode_of(engine: dict[str, Any]) -> dict[str, Any]:
    """How the audio was cut. The runner records what it passed to the engine."""
    return {"segmentation": engine.get("segmentation"), "options": engine.get("options")}


def score_raw(raw: dict[str, Any]) -> dict[str, Any]:
    if raw.get("schema_version") != SCHEMA or raw.get("stage") != "raw":
        raise ReceiptError("Not a raw stt-receipt-v1 file")
    engine = ENGINES.get(raw["engine"]["id"])
    if engine is None:
        raise ReceiptError(f"Unknown engine {raw['engine']['id']}")
    if mode_of(raw["engine"]) != mode_of(engine):
        raise ReceiptError(f"The run used {mode_of(raw['engine'])}, engines.json says {mode_of(engine)}")
    known = {clip["id"]: clip for clip in MANIFEST["clips"]}
    for mode in ("file", "live"):
        ids = [clip["id"] for clip in (raw[mode] or {"clips": []})["clips"]]
        if len(set(ids)) != len(ids) or not set(ids) <= set(known):
            raise ReceiptError(f"{mode} has unknown or repeated clips")
        if mode == "file" and not ids:
            raise ReceiptError("No clips")

    receipt = {
        **raw,
        "stage": "scored",
        "engine": {**raw["engine"], **{key: engine[key] for key in ("name", "family", "package", "streaming")}},
        "model": {
            **{key: engine["model"][key] for key in ("name", "quantization", "languages", "files")},
            "bytes": sum(file["bytes"] for file in engine["model"]["files"]),
        },
        "reference": engine["reference"],
        "training_overlap": engine["training_overlap"],
        "known_empty": engine.get("known_empty", []),
    }
    receipt.update(measure(receipt))
    receipt["receipt_sha256"] = digest(receipt)
    return receipt


def comparison(results: Path = RESULTS) -> dict[str, Any]:
    """The newest receipt of every engine and device, short enough to ship in the app."""
    newest = {}
    for receipt in sorted((json.loads(path.read_text()) for path in results.glob("*.json")), key=lambda r: r["created_at"]):
        newest[receipt["device"]["slug"], receipt["engine"]["id"]] = receipt

    def row(receipt: dict[str, Any]) -> dict[str, Any]:
        scores, rates = receipt["scores"], receipt["speed"]
        published = rates["publishable"]
        return {
            "engine_id": receipt["engine"]["id"],
            "device": receipt["device"]["name"],
            "tier": receipt["device"]["tier"],
            "package_version": receipt["engine"]["package_version"],
            "runtime": receipt["engine"]["runtime"],
            "accelerator": receipt["engine"]["accelerator"],
            "wer_percent": scores["file"]["wer_percent"],
            "file_rtfx": rates["file"]["rtfx"] if published else None,
            "live_rtfx": rates["live"]["rtfx"] if published and rates["live"] else None,
            "cold_load_ms": receipt["cold_load_ms"] if published else None,
            "file_peak_mib": receipt["memory"]["file_peak_mib"],
            "receipt_sha256": receipt["receipt_sha256"],
        }

    return {"schema_version": "stt-comparison-v1", "rows": [row(newest[key]) for key in sorted(newest)]}


def file_name(receipt: dict[str, Any]) -> str:
    parts = [receipt["created_at"][:10], receipt["device"]["slug"], receipt["engine"]["id"], receipt["receipt_sha256"][:8]]
    return "_".join(parts) + ".json"


def problems(receipt: dict[str, Any], name: str | None = None) -> list[str]:
    """Why a receipt must not be in results/. Empty when it is fine."""
    found = []
    if receipt.get("receipt_sha256") != digest(receipt):
        return ["the content does not match receipt_sha256; receipts are never edited"]
    if receipt["stage"] != "scored" or not receipt["gate"]["passed"]:
        found.append("the sanity gate did not pass")
    # A fresh hash alone would accept invented scores.
    if any(receipt[key] != value for key, value in measure(receipt).items()):
        found.append("the scores do not follow from the transcripts")
    if name and name != file_name(receipt):
        found.append(f"expected the name {file_name(receipt)}")
    if private := PRIVATE.search(json.dumps(receipt)):
        found.append(f"private data: {private.group()}")
    return found


def publish(receipt: dict[str, Any], results: Path = RESULTS) -> Path:
    if found := problems(receipt):
        failed = [f"{c['check']}: {c['detail']}" for c in receipt.get("gate", {}).get("checks", []) if not c["passed"]]
        raise ReceiptError("Not published: " + "; ".join(found + failed))
    engine = ENGINES.get(receipt["engine"]["id"])
    if engine is None or receipt["reference"] != engine["reference"] or mode_of(receipt["engine"]) != mode_of(engine) or receipt["known_empty"] != engine.get("known_empty", []):
        raise ReceiptError("Not published: the reference, the mode or the known empty clips differ from engines.json")
    path = results / file_name(receipt)
    with path.open("x") as output:  # never overwrite
        output.write(json.dumps(receipt, indent=1, ensure_ascii=False) + "\n")
    return path
