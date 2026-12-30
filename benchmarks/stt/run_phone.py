#!/usr/bin/env python3
"""Run the engines in the installed release app, one app launch per engine, and collect the raw receipts.

    run_phone.py android SERIAL --root ~/.cache/audiolab-stt-bench/data --out runs/pixel6a
    run_phone.py ios UDID --root ~/.cache/audiolab-stt-bench/data --out runs/iphone12

Engines that share one process inflate the memory and shorten the load time of the ones after them.
Everything goes over USB, so the iPhone never asks for access to the local network.
"""
from __future__ import annotations

import argparse
import datetime
import json
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

from download_clips import clip_path, missing_clips
from receipt import ENGINES, MANIFEST
from stt import make_server

PORT = 8634


def run(*command: str) -> str:
    return subprocess.run(command, check=True, capture_output=True, text=True).stdout


class Android:
    def __init__(self, args: argparse.Namespace):
        self.args = args
        server = make_server(args.root, args.out, "127.0.0.1", PORT)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.adb("reverse", f"tcp:{PORT}", f"tcp:{PORT}")
        self.log = subprocess.Popen(["adb", "-s", args.device, "logcat", "-v", "time", "-T", "1"], stdout=(args.out / "logcat.txt").open("w"))

    def adb(self, *command: str) -> str:
        return run("adb", "-s", self.args.device, *command)

    def start(self, engine: str, link: str) -> None:
        # Release builds allow plain HTTP to localhost, not to 127.0.0.1.
        link += f"&clipsUrl=http://localhost:{PORT}/clips&collect=http://localhost:{PORT}"
        app = self.args.app
        self.adb("shell", f"input keyevent KEYCODE_WAKEUP; am force-stop {app}; am start -W -a android.intent.action.VIEW -d '{link}' {app}")

    def running(self) -> bool:
        return subprocess.run(["adb", "-s", self.args.device, "shell", "pidof", self.args.app], capture_output=True).returncode == 0

    def fetch(self, engine: str, started: str) -> None:
        """The app posts its receipt to the server above."""

    def stop(self) -> None:
        self.log.kill()
        self.adb("shell", "am", "force-stop", self.args.app)
        self.adb("reverse", "--remove", f"tcp:{PORT}")


class Ios:
    def __init__(self, args: argparse.Namespace):
        self.args = args
        self.process: subprocess.Popen | None = None
        self.container = ["--device", args.device, "--domain-type", "appDataContainer", "--domain-identifier", args.app]
        with tempfile.TemporaryDirectory() as folder:
            clips = Path(folder) / "stt-benchmark/clips"
            clips.mkdir(parents=True)
            for clip in MANIFEST["clips"]:
                (clips / f"{clip['id']}.wav").write_bytes(clip_path(self.args.root, clip["id"]).read_bytes())
            run("xcrun", "devicectl", "device", "copy", "to", *self.container, "--source", str(clips.parent), "--destination", "Documents/stt-benchmark")

    def start(self, engine: str, link: str) -> None:
        self.process = subprocess.Popen(
            ["xcrun", "devicectl", "device", "process", "launch", "--device", self.args.device, "--terminate-existing", "--console", "--payload-url", link, self.args.app],
            stdout=(self.args.out / f"{engine}.console.log").open("w"), stderr=subprocess.STDOUT,
        )

    def running(self) -> bool:
        return self.process is not None and self.process.poll() is None

    def fetch(self, engine: str, started: str) -> None:
        name = f"{engine}.raw.json"
        with tempfile.TemporaryDirectory() as folder:
            copy = Path(folder) / name
            subprocess.run(
                ["xcrun", "devicectl", "device", "copy", "from", *self.container, "--source", f"Documents/stt-benchmark/receipts/{name}", "--destination", str(copy)],
                capture_output=True,
            )
            # The phone keeps the receipts of earlier runs. Those must not reach the output folder.
            if finished(copy, started):
                shutil.move(copy, self.args.out / name)

    def stop(self) -> None:
        if self.process:
            self.process.terminate()


def finished(path: Path, started: str) -> bool:
    """Whether the receipt is there and is not one of an earlier run."""
    try:
        return json.loads(path.read_text())["created_at"] >= started
    except (OSError, ValueError):
        return False


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("platform", choices=["android", "ios"])
    parser.add_argument("device", help="adb serial or iPhone UDID")
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--app", default="net.siteed.audioplayground")
    parser.add_argument("--scheme", default="audioplayground")
    parser.add_argument("--engine", action="append")
    parser.add_argument("--clips", type=int, default=200)
    parser.add_argument("--cooldown", type=int, default=300, help="Seconds of rest before each engine")
    parser.add_argument("--timeout-min", type=float, default=120, help="Longest wait for one engine")
    args = parser.parse_args()
    args.root, args.out = args.root.expanduser().resolve(), args.out.resolve()
    if missing_clips(args.root, MANIFEST):
        raise SystemExit("Clips missing. Run download_clips.py first")
    args.out.mkdir(parents=True, exist_ok=True)

    engines = args.engine or [e["id"] for e in ENGINES.values() if args.platform in e["platforms"]]
    if old := [engine for engine in engines if (args.out / f"{engine}.raw.json").exists()]:
        raise SystemExit(f"{args.out} already has receipts of {', '.join(old)}. Use another folder")

    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))  # so that a kill cleans up too
    phone = Android(args) if args.platform == "android" else Ios(args)
    failed = 0
    try:
        for engine in engines:
            receipt = args.out / f"{engine}.raw.json"
            started = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
            deadline = time.monotonic() + 60 * args.timeout_min
            print(f"{engine}: started", flush=True)
            for _ in range(3):  # iOS sometimes refuses a launch right after the last app ended
                time.sleep(5)
                phone.start(engine, f"{args.scheme}://stt-benchmark?autorun=1&clips={args.clips}&live=1&cooldown={args.cooldown}&engines={engine}")
                time.sleep(5)
                if phone.running():
                    break
            while not finished(receipt, started):
                if not phone.running() or time.monotonic() > deadline:
                    print(f"{engine}: no receipt", file=sys.stderr, flush=True)
                    failed += 1
                    break
                time.sleep(20)
                phone.fetch(engine, started)
            else:
                print(f"{engine}: done", flush=True)
    finally:
        phone.stop()
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
