"""Runs one Python-bound engine over the clips in its own process and prints JSON.

    host_engine.py ENGINE MODE MODEL_DIR OPTIONS WAV...      MODE is file or live, OPTIONS is JSON

run_host.py starts it. Live mode feeds 100 ms at a time, as fast as the engine takes it.
"""
from __future__ import annotations

import ctypes
import importlib
import json
import os
import sys
import time
import wave
from pathlib import Path
from typing import Any

import numpy

RATE = 16000
CHUNK = RATE // 10
THREADS = 4


def footprint_mib() -> float:
    info = (ctypes.c_uint64 * 64)()
    if ctypes.CDLL(None).proc_pid_rusage(os.getpid(), 0, ctypes.byref(info)) != 0:
        raise OSError("proc_pid_rusage failed")
    return info[2 + 7] / 1024**2  # ri_phys_footprint comes after the 16-byte uuid and 7 counters


class Feed:
    """Times the chunks and notes when the first text appears: audio heard plus compute so far."""

    def __init__(self, samples: numpy.ndarray):
        self.samples = samples
        self.fed = 0
        self.first_text_ms: float | None = None
        self.started = time.perf_counter()

    def chunks(self):
        for start in range(0, len(self.samples), CHUNK):
            chunk = self.samples[start : start + CHUNK]
            self.fed += len(chunk)
            yield chunk

    def elapsed_ms(self) -> float:
        return 1000 * (time.perf_counter() - self.started)

    def saw(self, text: str) -> None:
        if self.first_text_ms is None and text.strip():
            self.first_text_ms = self.fed / RATE * 1000 + self.elapsed_ms()

    def result(self, text: str) -> dict[str, Any]:
        return {"text": text.strip(), "wall_ms": self.elapsed_ms(), "first_text_ms": self.first_text_ms}


class Moonshine:
    """A new transcriber for every clip. Reused, 0.1.6 starts many transcripts with a "Yeah"
    left over from the clip before."""

    fresh_per_clip = True

    def __init__(self, directory: Path, options: dict[str, Any]):
        from moonshine_voice import ModelArch
        from moonshine_voice.transcriber import Transcriber

        arch = {"small-streaming-en": ModelArch.SMALL_STREAMING, "medium-streaming-en": ModelArch.MEDIUM_STREAMING}
        native = {"identify_speakers": "false"}
        if options:
            # With a threshold of 0 everything counts as speech, so the clip stays in one piece.
            native["vad_threshold"] = str(options["vad_threshold"])
            native["vad_max_segment_duration"] = str(options["vad_max_segment_s"])
        self.transcriber = Transcriber(str(directory), arch[directory.name], options=native)

    def close(self) -> None:
        self.transcriber.close()

    def file(self, samples: numpy.ndarray) -> dict[str, Any]:
        from moonshine_voice.errors import check_error
        from moonshine_voice.moonshine_api import TranscriptC

        # The public call copies a Python list float by float, which would count as engine time.
        out = ctypes.POINTER(TranscriptC)()
        started = time.perf_counter()
        check_error(
            self.transcriber._lib.moonshine_transcribe_without_streaming(
                self.transcriber._handle,
                samples.ctypes.data_as(ctypes.POINTER(ctypes.c_float)),
                len(samples), RATE, 0, ctypes.byref(out),
            )
        )
        wall_ms = 1000 * (time.perf_counter() - started)
        lines = self.transcriber._parse_transcript(out).lines
        return {"text": " ".join(line.text.strip() for line in lines).strip(), "wall_ms": wall_ms}

    def live(self, samples: numpy.ndarray) -> dict[str, Any]:
        lines: dict[int, str] = {}
        feed = Feed(samples)

        def on_event(event: Any) -> None:
            if (line := getattr(event, "line", None)) is not None:
                lines[line.line_id] = line.text.strip()
                feed.saw(line.text)

        stream = self.transcriber.create_stream()
        stream.add_listener(on_event)
        stream.start()
        for chunk in feed.chunks():
            stream.add_audio(chunk.tolist())
        stream.stop()
        result = feed.result(" ".join(lines.values()))
        stream.close()
        return result


class Whisper:
    fresh_per_clip = False

    def __init__(self, path: Path, _: dict[str, Any]):
        import _pywhispercpp

        self.api = _pywhispercpp
        params = _pywhispercpp.whisper_context_default_params()
        params.use_gpu = False
        self.context = _pywhispercpp.whisper_init_from_file_with_params(str(path), params)

    def close(self) -> None:
        self.api.whisper_free(self.context)

    def file(self, samples: numpy.ndarray) -> dict[str, Any]:
        params = self.api.whisper_full_default_params(self.api.whisper_sampling_strategy.WHISPER_SAMPLING_GREEDY)
        params.n_threads = THREADS
        params.language = "en"
        params.no_context = True
        params.print_progress = params.print_realtime = params.print_timestamps = False
        started = time.perf_counter()
        if self.api.whisper_full(self.context, params, samples, len(samples)) != 0:
            raise RuntimeError("whisper_full failed")
        count = self.api.whisper_full_n_segments(self.context)
        parts = [self.api.whisper_full_get_segment_text(self.context, i) for i in range(count)]
        wall_ms = 1000 * (time.perf_counter() - started)
        text = "".join(part.decode() if isinstance(part, bytes) else part for part in parts)
        return {"text": text.strip(), "wall_ms": wall_ms}


class Zipformer:
    """A streaming model, so file mode also streams, but gets the clip in one piece."""

    fresh_per_clip = False

    def __init__(self, directory: Path, _: dict[str, Any]):
        import sherpa_onnx

        name = "{}-epoch-99-avg-1-chunk-16-left-128.int8.onnx"
        self.recognizer = sherpa_onnx.OnlineRecognizer.from_transducer(
            tokens=str(directory / "tokens.txt"),
            encoder=str(directory / name.format("encoder")),
            decoder=str(directory / name.format("decoder")),
            joiner=str(directory / name.format("joiner")),
            num_threads=THREADS,
        )

    def close(self) -> None:
        pass

    def run(self, feed: Feed, chunks: Any) -> dict[str, Any]:
        stream = self.recognizer.create_stream()

        def decode() -> str:
            while self.recognizer.is_ready(stream):
                self.recognizer.decode_stream(stream)
            return self.recognizer.get_result(stream)

        for chunk in chunks:
            stream.accept_waveform(RATE, chunk)
            feed.saw(decode())
        # The model looks ahead, so the last words need silence after them.
        stream.accept_waveform(RATE, numpy.zeros(int(0.66 * RATE), dtype=numpy.float32))
        stream.input_finished()
        return feed.result(decode())

    def file(self, samples: numpy.ndarray) -> dict[str, Any]:
        result = self.run(Feed(samples), [samples])
        return {key: result[key] for key in ("text", "wall_ms")}

    def live(self, samples: numpy.ndarray) -> dict[str, Any]:
        feed = Feed(samples)
        return self.run(feed, feed.chunks())


class Offline:
    """A Sherpa-ONNX model that takes a whole clip at once."""

    fresh_per_clip = False

    def __init__(self, directory: Path, _: dict[str, Any]):
        import sherpa_onnx

        shared = {"tokens": str(directory / "tokens.txt"), "num_threads": THREADS}
        if (directory / "model.int8.onnx").exists():
            self.recognizer = sherpa_onnx.OfflineRecognizer.from_nemo_ctc(model=str(directory / "model.int8.onnx"), **shared)
        else:
            parts = {part: str(directory / f"{part}.int8.onnx") for part in ("encoder", "decoder", "joiner")}
            self.recognizer = sherpa_onnx.OfflineRecognizer.from_transducer(**parts, model_type="nemo_transducer", **shared)

    def close(self) -> None:
        pass

    def file(self, samples: numpy.ndarray) -> dict[str, Any]:
        started = time.perf_counter()
        stream = self.recognizer.create_stream()
        stream.accept_waveform(RATE, samples)
        self.recognizer.decode_stream(stream)
        return {"text": stream.result.text.strip(), "wall_ms": 1000 * (time.perf_counter() - started)}


class ParakeetMlx:
    """Runs on the GPU."""

    fresh_per_clip = False

    def __init__(self, directory: Path, _: dict[str, Any]):
        import mlx.core
        import parakeet_mlx
        import parakeet_mlx.audio

        self.mlx, self.audio = mlx.core, parakeet_mlx.audio
        self.model = parakeet_mlx.from_pretrained(str(directory))
        self.mlx.eval(self.model.parameters())  # MLX reads the weights only when something needs them

    def close(self) -> None:
        pass

    def file(self, samples: numpy.ndarray) -> dict[str, Any]:
        started = time.perf_counter()
        # The same steps as model.transcribe(), without starting ffmpeg to read the file.
        mel = self.audio.get_logmel(self.mlx.array(samples), self.model.preprocessor_config)
        text = self.model.generate(mel)[0].text
        return {"text": text.strip(), "wall_ms": 1000 * (time.perf_counter() - started)}


KINDS = {
    "moonshine": (Moonshine, "moonshine_voice.transcriber"),
    "whisper": (Whisper, "_pywhispercpp"),
    "sherpa": (Zipformer, "sherpa_onnx"),
    "parakeet": (Offline, "sherpa_onnx"),
    "mlx": (ParakeetMlx, "parakeet_mlx"),
}


def main() -> None:
    engine_id, mode, model, options, *files = sys.argv[1:]
    kind, library = KINDS["mlx" if engine_id.endswith("-mlx") else engine_id.split("-")[0]]
    baseline = footprint_mib()
    # In an app the engine library is in memory before the model loads, so it is not load time here either.
    importlib.import_module(library)
    started = time.perf_counter()
    engine = kind(Path(model), json.loads(options))
    load_ms = 1000 * (time.perf_counter() - started)
    rows = []
    for index, path in enumerate(files):
        # One clip at a time: all 200 take 106 MiB, which would count as engine memory.
        with wave.open(path) as clip:
            samples = numpy.frombuffer(clip.readframes(clip.getnframes()), numpy.int16).astype(numpy.float32) / 32768
        if kind.fresh_per_clip and index:
            engine.close()
            engine = kind(Path(model), json.loads(options))
        rows.append(getattr(engine, mode)(samples))
    print(json.dumps({"load_ms": load_ms, "baseline_mib": baseline, "rows": rows}))


if __name__ == "__main__":
    main()
