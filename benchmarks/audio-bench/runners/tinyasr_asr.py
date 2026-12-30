#!/usr/bin/env python3
"""Run TinyASR over one slice and write an audio-bench-v1 run.

Uses the C++ core that @siteed/tinyasr.rn ships in its iOS and Android bridges, built for this
machine by packages/tinyasr.rn/scripts/build-host-tool.sh.

    tinyasr_asr.py --pack en-ru-uk.tzf --vad silero_vad.onnx --mode file --slice clean-en \
        --dataset-root DIR --out-dir runs/tinyasr-file --host 'MacBook Pro M5 Max'

--mode file is the full-context pass. --mode stream feeds 100 ms at a time as fast as possible.
Streaming ttft_ms is the audio heard before the first word plus the compute time until then.
"""
from __future__ import annotations

import argparse
import json
import resource
import subprocess
from pathlib import Path
from typing import Any

from common import load_clips, now, peak_rss_mib, write_run

PACKAGE = Path(__file__).resolve().parents[3] / "packages/tinyasr.rn"
FEED_MS = 100


def join(words: list[dict[str, Any]]) -> str:
    text = ""
    for word in words:
        text += ("" if not text or word.get("join") or text.endswith("\n") else " ") + word["text"]
    return text


def stream_result(row: dict[str, Any]) -> dict[str, Any]:
    words: list[dict[str, Any]] = []
    computed_ms = 0.0
    first_ms = None
    for index, batch in enumerate(row["batches"]):
        computed_ms += batch["processingMs"]
        for event in batch["events"]:
            if event["type"] == "commit":
                words += event["words"]
            elif event["type"] == "replace":
                words = event["words"]
            has_text = bool(event.get("words") or event.get("open") or event.get("tail"))
            if first_ms is None and has_text:
                first_ms = min((index + 1) * FEED_MS, row["audioMs"]) + computed_ms
    return {"text": join(words), "ttft_ms": first_ms, "slowest_feed_ms": row["slowestFeedMs"]}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--pack", type=Path, required=True, help="Unpacked .tzf file")
    parser.add_argument("--vad", type=Path, required=True, help="Unpacked silero_vad.onnx")
    parser.add_argument("--mode", choices=("file", "stream"), default="file")
    parser.add_argument("--language", default="en")
    parser.add_argument("--beam", type=int, default=4)
    parser.add_argument("--num-threads", type=int, default=4)
    parser.add_argument("--slice", required=True)
    parser.add_argument("--dataset-root", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--host", required=True)
    parser.add_argument("--limit", type=int, help="Only the first N clips, for a trial")
    parser.add_argument("--tool", type=Path, default=PACKAGE / "build/host/tinyasr-host")
    args = parser.parse_args()

    clips = load_clips(args.slice, args.dataset_root, args.limit)
    started_at = now()
    command = [
        args.tool, "transcribe" if args.mode == "file" else "stream", args.pack, args.vad, "-",
        args.language, args.num_threads, args.beam, *(clip["file"] for clip in clips),
    ]
    output = subprocess.run([str(part) for part in command], check=True, capture_output=True, text=True)
    loaded, *results = [json.loads(line) for line in output.stdout.splitlines()]
    rows = []
    for result in results:
        if args.mode == "file":
            text = join([word for piece in result["result"]["pieces"] for word in piece])
            row = {"text": text, "ttft_ms": None}
        else:
            row = stream_result(result)
        rows.append({"wall_time_s": result["wallMs"] / 1000, "cpu_time_s": result["cpuMs"] / 1000, **row})

    commit = json.loads((PACKAGE / "package.json").read_text())["tinyasrCommit"]
    write_run(
        args.out_dir,
        slice_id=args.slice,
        host=args.host,
        started_at=started_at,
        clips=clips,
        rows=rows,
        model={
            "asr_id": f"tinyasr-{args.pack.stem}",
            "asr_precision": "int4",
            "runtime": f"tinyasr@{commit[:12]}",
            "streaming": args.mode == "stream",
        },
        model_files=[args.pack, args.vad],
        overlap={"status": "unknown", "evidence": "Trained mainly on YODAS v3; the full list is not published"},
        cold_start_ms=loaded["load"]["loadMs"],
        memory={
            "peak_process_rss_mib": peak_rss_mib(resource.RUSAGE_CHILDREN),
            "rss_before_load_mib": loaded["rssBeforeLoadMib"],
        },
        details={"num_threads": args.num_threads, "beam": args.beam, "mode": args.mode},
    )


if __name__ == "__main__":
    main()
