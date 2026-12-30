#!/usr/bin/env python3
"""Run a Moonshine streaming model over one slice and write an audio-bench-v1 run.

Needs moonshine-voice, soundfile and numpy. --mode file transcribes each clip at once;
--mode stream feeds 100 ms at a time as fast as possible. Both use the library's default
voice detector, which splits a clip into lines. --mode whole decodes each clip in one pass,
as the model card's numbers were measured.

Every clip gets its own transcriber: moonshine-voice 0.1.6 keeps voice detector state between
file calls, which adds a false first line (moonshine-ai/moonshine#231).
"""
from __future__ import annotations

import argparse
import ctypes
import importlib.metadata
import resource
import time
from pathlib import Path
from typing import Any

import numpy
import soundfile
from moonshine_voice import ModelArch
from moonshine_voice.errors import check_error
from moonshine_voice.moonshine_api import TranscriptC
from moonshine_voice.transcriber import Transcriber

from common import load_clips, now, peak_rss_mib, write_run

ARCHITECTURES = {
    "small-streaming-en": ModelArch.SMALL_STREAMING,
    "medium-streaming-en": ModelArch.MEDIUM_STREAMING,
}
FEED_SAMPLES = 1600
OPTIONS = {"identify_speakers": "false"}
# No voice detector and no length limit. File calls never flush the encoder's lookahead, so
# whole mode adds silence to get the last words out.
WHOLE_OPTIONS = {**OPTIONS, "vad_threshold": "0.0", "vad_max_segment_duration": "60"}
MODE_OPTIONS = {"file": OPTIONS, "stream": OPTIONS, "whole": WHOLE_OPTIONS}
WHOLE_PADDING = numpy.zeros(12800, dtype="float32")


def cpu_s() -> float:
    usage = resource.getrusage(resource.RUSAGE_SELF)
    return usage.ru_utime + usage.ru_stime


def text_of(transcript: Any) -> str:
    return " ".join(line.text.strip() for line in transcript.lines if line.text.strip())


def transcribe_file(transcriber: Transcriber, samples: numpy.ndarray) -> dict[str, Any]:
    # The public call copies a Python list float by float, which would count as engine time.
    pointer = samples.ctypes.data_as(ctypes.POINTER(ctypes.c_float))
    out = ctypes.POINTER(TranscriptC)()
    started, cpu = time.perf_counter(), cpu_s()
    check_error(
        transcriber._lib.moonshine_transcribe_without_streaming(
            transcriber._handle, pointer, len(samples), 16000, 0, ctypes.byref(out)
        )
    )
    wall, used = time.perf_counter() - started, cpu_s() - cpu
    return {
        "wall_time_s": wall,
        "cpu_time_s": used,
        "ttft_ms": None,
        "text": text_of(transcriber._parse_transcript(out)),
    }


def transcribe_stream(transcriber: Transcriber, samples: numpy.ndarray) -> dict[str, Any]:
    chunks = [samples[i : i + FEED_SAMPLES].tolist() for i in range(0, len(samples), FEED_SAMPLES)]
    lines: dict[int, str] = {}
    first_ms = None
    fed = 0
    slowest = 0.0
    started, cpu = time.perf_counter(), cpu_s()

    def on_event(event: Any) -> None:
        nonlocal first_ms
        line = getattr(event, "line", None)
        if line is None:
            return
        lines[line.line_id] = line.text.strip()
        if first_ms is None and line.text.strip():
            first_ms = fed / 16 + 1000 * (time.perf_counter() - started)

    stream = transcriber.create_stream()
    stream.add_listener(on_event)
    stream.start()
    for chunk in chunks:
        fed += len(chunk)
        before = time.perf_counter()
        stream.add_audio(chunk)
        slowest = max(slowest, time.perf_counter() - before)
    stream.stop()
    wall, used = time.perf_counter() - started, cpu_s() - cpu
    stream.close()
    return {
        "wall_time_s": wall,
        "cpu_time_s": used,
        "ttft_ms": first_ms,
        "slowest_feed_ms": 1000 * slowest,
        "text": " ".join(text for text in lines.values() if text),
    }


def transcribe_clip(
    model_dir: Path, samples: numpy.ndarray, mode: str
) -> tuple[dict[str, Any], float]:
    """The result row and the model load time in ms, from a transcriber used for this clip only."""
    if mode == "whole":
        samples = numpy.concatenate([samples, WHOLE_PADDING])
    started = time.perf_counter()
    with Transcriber(
        str(model_dir), ARCHITECTURES[model_dir.name], options=MODE_OPTIONS[mode]
    ) as transcriber:
        load_ms = 1000 * (time.perf_counter() - started)
        run = transcribe_stream if mode == "stream" else transcribe_file
        return run(transcriber, samples), load_ms


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--model-dir", type=Path, required=True, help=f"One of {sorted(ARCHITECTURES)}")
    parser.add_argument("--mode", choices=tuple(MODE_OPTIONS), default="file")
    parser.add_argument("--slice", required=True)
    parser.add_argument("--dataset-root", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--host", required=True)
    parser.add_argument("--limit", type=int, help="Only the first N clips, for a trial")
    args = parser.parse_args()

    clips = load_clips(args.slice, args.dataset_root, args.limit)
    if args.mode == "whole":
        longest = max(soundfile.info(clip["file"]).duration for clip in clips)
        if longest > 39:
            parser.error(f"--mode whole splits audio over 39 s; the longest clip is {longest:.0f} s")
    started_at = now()
    before = peak_rss_mib()
    results = [
        transcribe_clip(args.model_dir, soundfile.read(clip["file"], dtype="float32")[0], args.mode)
        for clip in clips
    ]
    rows = [row for row, _ in results]
    cold_start_ms = results[0][1]
    write_run(
        args.out_dir,
        slice_id=args.slice,
        host=args.host,
        started_at=started_at,
        clips=clips,
        rows=rows,
        model={
            "asr_id": f"moonshine-{args.model_dir.name}",
            "asr_precision": "int8",
            "runtime": f"moonshine-voice=={importlib.metadata.version('moonshine-voice')}",
            "streaming": args.mode == "stream",
        },
        model_files=sorted(path for path in args.model_dir.iterdir() if path.is_file()),
        overlap={"status": "unknown", "evidence": "The training data is not fully published"},
        cold_start_ms=cold_start_ms,
        memory={"peak_process_rss_mib": peak_rss_mib(), "rss_before_load_mib": before},
        details={"num_threads": "library default", "mode": args.mode, "options": MODE_OPTIONS[args.mode]},
    )


if __name__ == "__main__":
    main()
