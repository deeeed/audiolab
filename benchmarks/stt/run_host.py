#!/usr/bin/env python3
"""Run the engines on this Mac, one after another, and write one raw receipt each.

    run_host.py --root ~/.cache/audiolab-stt-bench --out runs/mac [--engine ID]... [--cooldown 60]

--root holds data/ (download_clips.py) and models/ (download_models.py). TinyASR needs --tinyasr-tool,
built by packages/tinyasr.rn/scripts/build-host-tool.sh. --moonshine-library takes a libmoonshine.dylib
with the patches of @siteed/moonshine.rn; without it, the PyPI build runs, which lacks them.
"""
from __future__ import annotations

import argparse
import ctypes
import datetime
import hashlib
import importlib.metadata
import json
import os
import platform
import re
import resource
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

from download_clips import clip_path, missing_clips
from download_models import model_files, model_path
from receipt import ENGINES, MANIFEST, MANIFEST_SHA256, MAX_LOAD_PER_CORE, SCHEMA

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
THREADS = 4


def output(*command: str) -> str:
    return subprocess.run(command, check=True, capture_output=True, text=True).stdout.strip()


def battery() -> dict[str, Any]:
    text = output("pmset", "-g", "batt")
    level = re.search(r"(\d+)%", text)
    return {"level_percent": int(level.group(1)) if level else None, "charging": "AC Power" in text}


def thermal() -> str:
    text = output("pmset", "-g", "therm")
    limit = re.search(r"CPU_Speed_Limit\s*=\s*(\d+)", text)
    return f"cpu-limit-{limit.group(1)}" if limit else "nominal"


def build() -> dict[str, Any]:
    changed = output("git", "-C", str(REPO), "status", "--porcelain", "--", "benchmarks/stt", "packages/tinyasr.rn")
    # New receipts in results/ do not change what runs.
    dirty = [line for line in changed.splitlines() if "benchmarks/stt/results/" not in line]
    return {"commit": output("git", "-C", str(REPO), "rev-parse", "HEAD"), "dirty": bool(dirty), "release": True}


def measured(command: list[str]) -> tuple[str, float]:
    """Output and peak phys_footprint in MiB of a process."""
    done = subprocess.run(["/usr/bin/time", "-l", *command], capture_output=True, text=True, env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"})
    if done.returncode:
        raise RuntimeError(f"{Path(command[0]).name} failed:\n{done.stderr[-2000:]}")
    return done.stdout, int(re.search(r"(\d+)\s+peak memory footprint", done.stderr).group(1)) / 1024**2


def join_words(words: list[dict[str, Any]]) -> str:
    text = ""
    for word in words:
        text += ("" if not text or word.get("join") or text.endswith("\n") else " ") + word["text"]
    return text


def tinyasr_row(line: dict[str, Any], mode: str) -> dict[str, Any]:
    if mode == "file":
        words = [word for piece in line["result"]["pieces"] for word in piece]
        return {"text": join_words(words), "wall_ms": line["wallMs"]}
    words, computed, first = [], 0.0, None
    for index, batch in enumerate(line["batches"]):
        computed += batch["processingMs"]
        for event in batch["events"]:
            if event["type"] == "commit":
                words += event["words"]
            elif event["type"] == "replace":
                words = event["words"]
            if first is None and (event.get("words") or event.get("open") or event.get("tail")):
                first = min((index + 1) * 100, line["audioMs"]) + computed
    return {"text": join_words(words), "wall_ms": line["wallMs"], "first_text_ms": first}


def busy_seconds() -> float:
    """CPU time all programs on this Mac have used."""
    ticks, size = (ctypes.c_uint32 * 4)(), ctypes.c_uint32(4)
    system = ctypes.CDLL(None)
    if system.host_statistics(system.mach_host_self(), 3, ctypes.byref(ticks), ctypes.byref(size)):  # HOST_CPU_LOAD_INFO
        raise OSError("host_statistics failed")
    user, kernel, _idle, nice = ticks
    return (user + kernel + nice) / os.sysconf("SC_CLK_TCK")


def own_seconds() -> float:
    used = resource.getrusage(resource.RUSAGE_CHILDREN)
    return used.ru_utime + used.ru_stime


def run_mode(engine_id: str, mode: str, model: Path, wavs: list[str], tool: Path | None, mlx_python: Path | None) -> dict[str, Any]:
    if engine_id.startswith("tinyasr"):
        action = "transcribe" if mode == "file" else "stream"
        vad = model.parent / "silero_vad.onnx"
        text, peak = measured([str(tool), action, str(model), str(vad), "-", "en", str(THREADS), "4", *wavs])
        loaded, *lines = [json.loads(line) for line in text.splitlines()]
        return {
            "load_ms": loaded["load"]["loadMs"],
            "baseline_mib": loaded["rssBeforeLoadMib"],
            "peak_mib": peak,
            "rows": [tinyasr_row(line, mode) for line in lines],
        }
    python = str(mlx_python) if engine_id.endswith("-mlx") else sys.executable
    text, peak = measured([python, str(HERE / "host_engine.py"), engine_id, mode, str(model), json.dumps(ENGINES[engine_id].get("options", {})), *wavs])
    return {**json.loads(text.splitlines()[-1]), "peak_mib": peak}


def use_moonshine_library(library: Path, folder: Path) -> None:
    """Puts a copy of the Python package with another libmoonshine.dylib first on the import path."""
    import moonshine_voice

    # Its receipts say "same core as @siteed/moonshine.rn", so the source next to it has to be that.
    package = REPO / "packages/moonshine.rn"
    source = output("git", "-C", str(library.resolve().parent), "rev-parse", "--show-toplevel")
    if output("git", "-C", source, "rev-parse", "HEAD") != json.loads((package / "package.json").read_text())["moonshineCommit"]:
        raise SystemExit(f"{source} is not at the moonshineCommit of @siteed/moonshine.rn")
    for patch in (package / "patches").glob("*.patch"):
        if subprocess.run(["git", "-C", source, "apply", "-R", "--check", str(patch)], capture_output=True).returncode:
            raise SystemExit(f"{source} lacks {patch.name} of @siteed/moonshine.rn")

    copy = folder / "moonshine_voice"
    shutil.copytree(Path(moonshine_voice.__file__).parent, copy)
    shutil.copyfile(library, copy / "libmoonshine.dylib")
    os.environ["PYTHONPATH"] = str(folder)


def runtime(engine_id: str, tool: Path | None, moonshine_library: Path | None, mlx_python: Path | None) -> dict[str, Any]:
    """Version and code size of the engine on this machine."""
    if engine_id.startswith("tinyasr"):
        package = json.loads((REPO / "packages/tinyasr.rn/package.json").read_text())
        return {"version": f"tinyasr {package['tinyasrCommit'][:12]}", "files": [tool], "package_version": package["version"]}
    if engine_id.startswith("whisper"):
        import _pywhispercpp

        folder = Path(_pywhispercpp.__file__).parent
        library = next(path for path in folder.glob("libwhisper.*.*.*.dylib"))
        version = re.search(r"libwhisper\.([\d.]+)\.dylib", library.name).group(1)
        parts = [library, *(path for path in folder.glob("libggml*.dylib") if path.name.count(".") > 3)]
        return {"version": f"whisper.cpp {version}", "files": parts, "package_version": f"pywhispercpp {importlib.metadata.version('pywhispercpp')}"}
    if engine_id.endswith("-mlx"):
        script = "import json, mlx.core, importlib.metadata as m; print(json.dumps([m.version('parakeet-mlx'), m.version('mlx'), mlx.core.__file__]))"
        parakeet, mlx, core = json.loads(output(str(mlx_python), "-B", "-c", script))
        files = [path for path in (Path(core).parent / "lib").iterdir() if path.suffix in (".dylib", ".metallib")]
        return {"version": f"mlx {mlx}", "files": files, "package_version": f"parakeet-mlx {parakeet}"}
    name = "moonshine-voice" if engine_id.startswith("moonshine") else "sherpa-onnx"
    module = Path(__import__(name.replace("-", "_")).__file__).parent
    files = [*module.glob("lib*.dylib")] if name == "moonshine-voice" else [module / "lib/libonnxruntime.dylib", module / "lib/libsherpa-onnx-c-api.dylib"]
    version = importlib.metadata.version(name)
    if name == "moonshine-voice" and moonshine_library:
        package = json.loads((REPO / "packages/moonshine.rn/package.json").read_text())
        files = [moonshine_library, *module.glob("libonnxruntime*.dylib")]
        return {"version": f"moonshine {package['moonshineBuild']}", "files": files, "package_version": f"same core as {package['name']} {package['version']}", "library_sha256": hashlib.sha256(moonshine_library.read_bytes()).hexdigest()}
    return {"version": f"{name} {version}", "files": files, "package_version": f"{name} {version}"}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    host_engines = [engine["id"] for engine in ENGINES.values() if "macos" in engine["platforms"]]
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--engine", action="append", choices=host_engines)
    parser.add_argument("--tinyasr-tool", type=Path)
    parser.add_argument("--moonshine-library", type=Path)
    parser.add_argument("--parakeet-mlx-python", type=Path, help="Python that has parakeet-mlx")
    parser.add_argument("--cooldown", type=float, default=60, help="Seconds of rest before each engine")
    parser.add_argument("--limit", type=int, help="Only the first clips, for a trial. Cannot be published")
    parser.add_argument("--allow-busy", action="store_true", help="Run on a loaded machine; its speed is not published")
    args = parser.parse_args()
    if sys.platform != "darwin":
        raise SystemExit("run_host.py measures phys_footprint, which only macOS has")

    root = args.root.expanduser().resolve()
    if missing_clips(root / "data", MANIFEST):
        raise SystemExit("Clips missing. Run download_clips.py first")
    engines = args.engine or host_engines
    if any(engine.startswith("tinyasr") for engine in engines) and not args.tinyasr_tool:
        raise SystemExit("--tinyasr-tool is required for TinyASR")
    if any(engine.endswith("-mlx") for engine in engines) and not args.parakeet_mlx_python:
        raise SystemExit("--parakeet-mlx-python is required for Parakeet MLX")
    for engine in engines:
        model_files(ENGINES[engine], root / "models")
    args.out.mkdir(parents=True, exist_ok=True)
    clips = MANIFEST["clips"][: args.limit]
    live_ids = set(MANIFEST["live_clip_ids"])
    chip = output("sysctl", "-n", "machdep.cpu.brand_string")

    overlay = tempfile.TemporaryDirectory()
    if args.moonshine_library:
        use_moonshine_library(args.moonshine_library, Path(overlay.name))

    for engine_id in engines:
        engine = ENGINES[engine_id]
        model = model_path(engine, root / "models")
        def launch() -> float:
            return run_mode(engine_id, "file", model, [str(clip_path(root / "data", clips[0]["id"]))], args.tinyasr_tool, args.parakeet_mlx_python)["load_ms"]

        launch()  # the first launch of a library includes checks and compilation macOS does once
        time.sleep(args.cooldown)
        load, cores = os.getloadavg()[0], os.cpu_count()
        if load > MAX_LOAD_PER_CORE * cores and not args.allow_busy:
            raise SystemExit(f"Load {load:.1f} on {cores} cores is too high to measure speed. Try later or pass --allow-busy")
        before = {"thermal": thermal(), "battery": battery()}
        print(f"{engine_id}: load {load:.1f}", file=sys.stderr, flush=True)
        parts: dict[str, Any] = {"file": None, "live": None}
        memory: dict[str, Any] = {"metric": "phys_footprint", "baseline_mib": None, "file_peak_mib": None, "live_peak_mib": None}
        # One load can take several times as long as the next, so the median of three new processes counts.
        loads = [round(launch(), 1) for _ in range(3)]
        started, busy, own = time.monotonic(), busy_seconds(), own_seconds()
        for mode in ("file", "live") if engine["streaming"] else ("file",):
            chosen = [clip for clip in clips if mode == "file" or clip["id"] in live_ids]
            result = run_mode(engine_id, mode, model, [str(clip_path(root / "data", clip["id"])) for clip in chosen], args.tinyasr_tool, args.parakeet_mlx_python)
            memory["baseline_mib"] = memory["baseline_mib"] or round(result["baseline_mib"], 1)
            memory[f"{mode}_peak_mib"] = round(result["peak_mib"], 1)
            parts[mode] = {
                "clips": [
                    {"id": clip["id"], "wav_sha256": clip["wav_sha256"], **{k: round(v, 2) if isinstance(v, float) else v for k, v in row.items()}}
                    for clip, row in zip(chosen, result["rows"], strict=True)
                ]
            }
        other_cores = ((busy_seconds() - busy) - (own_seconds() - own)) / (time.monotonic() - started)
        info = runtime(engine_id, args.tinyasr_tool, args.moonshine_library, args.parakeet_mlx_python)
        raw = {
            "schema_version": SCHEMA,
            "stage": "raw",
            "created_at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
            "suite": {"manifest_id": MANIFEST["manifest_id"], "manifest_sha256": MANIFEST_SHA256},
            "engine": {
                "id": engine_id,
                "package_version": info["package_version"],
                "runtime": info["version"],
                "accelerator": "gpu" if engine_id.endswith("-mlx") else "cpu",
                "threads": None if engine_id.startswith("moonshine") or engine_id.endswith("-mlx") else THREADS,
                "fresh_instance_per_clip": engine_id.startswith("moonshine"),
                "segmentation": engine["segmentation"],
                "options": engine.get("options"),
                **({"library_sha256": info["library_sha256"]} if "library_sha256" in info else {}),
            },
            "binary": {"bytes": sum(path.stat().st_size for path in info["files"]), "what": "engine libraries for this Mac, not stripped or compressed"},
            "device": {
                "tier": "desktop",
                "slug": re.sub(r"[^a-z0-9]+", "-", f"mac-{chip}".lower()),
                "name": f"Mac, {chip}",
                "model": output("sysctl", "-n", "hw.model"),
                "soc": chip,
                "os": "macOS",
                "os_version": platform.mac_ver()[0],
            },
            "build": build(),
            "conditions": {
                "cooldown_s": args.cooldown,
                "load_avg_1m": round(load, 2),
                "other_cores": round(max(0.0, other_cores), 2),
                "cpu_count": cores,
                "before": before,
                "after": {"thermal": thermal(), "battery": battery()},
            },
            "cold_load_ms": statistics.median(loads),
            "cold_loads_ms": loads,
            "memory": memory,
            **parts,
        }
        path = args.out / f"{engine_id}.raw.json"
        path.write_text(json.dumps(raw, indent=1, ensure_ascii=False) + "\n")
        print(path)


if __name__ == "__main__":
    main()
