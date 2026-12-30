"""What every runner writes: per-clip.jsonl and run.json in the audio-bench-v1 format."""
from __future__ import annotations

import datetime
import hashlib
import json
import platform
import resource
import sys
from pathlib import Path
from typing import Any

MANIFEST_PATH = Path(__file__).resolve().parent.parent / "dataset_manifest.json"


def now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


def peak_rss_mib(who: int = resource.RUSAGE_SELF) -> float:
    return resource.getrusage(who).ru_maxrss / (1024 * 1024 if sys.platform == "darwin" else 1024)


def files_revision(files: list[Path]) -> str:
    digest = hashlib.sha256()
    for path in files:
        digest.update(path.read_bytes())
    return f"sha256:{digest.hexdigest()}"


def load_clips(slice_id: str, root: Path, limit: int | None) -> list[dict[str, Any]]:
    clips = json.loads(MANIFEST_PATH.read_bytes())["slices"][slice_id]["clips"][:limit]
    if not clips:
        raise SystemExit(f"{slice_id} has no clips")
    return [{**clip, "file": root / clip["audio"]["path"]} for clip in clips]


def write_run(
    out_dir: Path,
    *,
    slice_id: str,
    host: str,
    started_at: str,
    clips: list[dict[str, Any]],
    rows: list[dict[str, Any]],
    model: dict[str, Any],
    model_files: list[Path],
    overlap: dict[str, str],
    cold_start_ms: float,
    memory: dict[str, float],
    details: dict[str, Any],
) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    with (out_dir / "per-clip.jsonl").open("w") as output:
        for clip, row in zip(clips, rows, strict=True):
            digest = hashlib.sha256(clip["file"].read_bytes()).hexdigest()
            output.write(json.dumps({"clip_id": clip["id"], "audio_sha256": digest, **row}) + "\n")
    manifest_bytes = MANIFEST_PATH.read_bytes()
    is_mac = sys.platform == "darwin"
    run = {
        "schema_version": "audio-bench-v1",
        "run_id": out_dir.name,
        "started_at_utc": started_at,
        "ended_at_utc": now(),
        "task_type": "asr",
        "host": {
            "name": host,
            "device_class": "mac" if is_mac else "server",
            "arch": platform.machine(),
            "accelerator": "cpu",
            "os": platform.platform(),
            "nodes_used": 1,
            "concurrency": 1,
        },
        "model": {
            **model,
            "asr_revision": files_revision(model_files),
            "diar_id": None,
            "model_disk_mib": sum(path.stat().st_size for path in model_files) / 1024**2,
        },
        "dataset": {
            "manifest_id": json.loads(manifest_bytes)["manifest_id"],
            "manifest_sha256": hashlib.sha256(manifest_bytes).hexdigest(),
            "slice": slice_id,
            "clip_count": len(clips),
            "audio_duration_s": sum(clip["duration_s"] for clip in clips),
        },
        "training_overlap": {"asr": overlap},
        "cold_start_ms": cold_start_ms,
        "metrics": {
            "memory": {
                "memory_model": "unified_lpddr5x" if is_mac else None,
                "rank_scope": "within_device_class_only",
                **memory,
            },
            "power": {"source": "unavailable", "joules_per_audio_min": None},
            "details": details,
        },
        "artifacts": {"per_clip_jsonl": "per-clip.jsonl"},
    }
    (out_dir / "run.json").write_text(json.dumps(run, indent=2) + "\n")
