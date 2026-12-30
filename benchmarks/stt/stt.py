#!/usr/bin/env python3
"""Score, publish and check STT benchmark receipts.

    stt.py score runs/mac/*.raw.json [--apk app-release.apk]   writes ENGINE.scored.json beside each file
    stt.py publish runs/mac/*.scored.json                      copies what passes the gate to results/
                                                               and updates comparison.json for the app
    stt.py verify [--base origin/main]                         checks every published receipt
    stt.py serve --root DIR [--host 127.0.0.1] [--out DIR]     serves clips to a device, collects receipts
"""
from __future__ import annotations

import argparse
import http.server
import json
import re
import subprocess
import sys
import zipfile
from pathlib import Path
from typing import Any

import receipt as receipts
from download_clips import clip_path, missing_clips

HERE = Path(__file__).resolve().parent
# The native libraries each engine adds to an Android app.
APK_LIBRARIES = {
    "TinyASR": r"tinyasr",
    "Moonshine": r"moonshine",
    "Whisper": r"rnwhisper|whisper",
    "Sherpa-ONNX": r"sherpa|^libonnxruntime",
}
# The app cannot name every chip. Anything missing here stays unknown.
APPLE_CHIPS = {"iPhone13,2": "Apple A14 Bionic"}


def write(path: Path, data: dict[str, Any]) -> None:
    path.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")


def apk_binary(apk: Path, family: str) -> dict[str, Any]:
    with zipfile.ZipFile(apk) as archive:
        found = [
            item for item in archive.infolist()
            if item.filename.startswith("lib/arm64-v8a/") and re.search(APK_LIBRARIES[family], Path(item.filename).name)
        ]
    if not found:
        raise SystemExit(f"{apk} has no arm64 library for {family}")
    names = ", ".join(sorted(Path(item.filename).name for item in found))
    return {"bytes": sum(item.file_size for item in found), "what": f"arm64-v8a libraries in the release APK: {names}"}


def score(args: argparse.Namespace) -> int:
    failed = 0
    # The app exports all its receipts as one list.
    inputs = []
    for path in args.files:
        content = json.loads(path.read_text())
        inputs += [(path.with_name(f"{raw['engine']['id']}.scored.json"), raw) for raw in (content if isinstance(content, list) else [content])]
    for target, raw in inputs:
        engine = receipts.ENGINES[raw["engine"]["id"]]
        if args.apk and raw["device"]["os"] == "Android":
            raw["binary"] = apk_binary(args.apk, engine["family"])
        raw["device"]["soc"] = raw["device"]["soc"] or APPLE_CHIPS.get(raw["device"]["model"])
        scored = receipts.score_raw(raw)
        write(target, scored)
        file, live = scored["speed"]["file"], scored["speed"]["live"]
        print(
            f"{'PASS' if scored['gate']['passed'] else 'FAIL'} {engine['id']}: WER {scored['scores']['file']['wer_percent']:.2f}%, "
            f"file {file['rtfx']}x, live {live['rtfx'] if live else '-'}x"
            + ("" if scored["speed"]["publishable"] else " (machine was busy, speed not published)")
        )
        for check in scored["gate"]["checks"]:
            if not check["passed"]:
                print(f"     {check['check']}: {check['detail']}")
        failed += not scored["gate"]["passed"]
    return 1 if failed else 0


def publish(args: argparse.Namespace) -> int:
    failed = 0
    for path in args.files:
        try:
            print(receipts.publish(json.loads(path.read_text())))
        except (receipts.ReceiptError, FileExistsError) as error:
            print(f"{path.name}: {error}", file=sys.stderr)
            failed += 1
    write(receipts.COMPARISON, receipts.comparison())
    return 1 if failed else 0


def verify(args: argparse.Namespace) -> int:
    failed = 0
    files = sorted(receipts.RESULTS.glob("*.json"))
    for path in files:
        for problem in receipts.problems(json.loads(path.read_text()), path.name):
            print(f"{path.name}: {problem}", file=sys.stderr)
            failed += 1
    if json.loads(receipts.COMPARISON.read_text()) != receipts.comparison():
        print("comparison.json does not follow from results/. Run stt.py publish", file=sys.stderr)
        failed += 1
    if args.base:
        changed = subprocess.run(
            # Against the working tree, so changes that are not committed yet count too.
            ["git", "diff", "--merge-base", "--name-status", "--no-renames", "--diff-filter=MD", args.base, "--", str(receipts.RESULTS / "*.json")],
            cwd=HERE, check=True, capture_output=True, text=True,
        ).stdout.strip()
        if changed:
            print(f"Published receipts were changed or removed:\n{changed}", file=sys.stderr)
            failed += 1
    print(f"{len(files)} receipts checked, {failed} problems")
    return 1 if failed else 0


def make_server(root: Path, out: Path, host: str, port: int) -> http.server.ThreadingHTTPServer:
    clips = {f"/clips/{clip['id']}.wav": clip_path(root, clip["id"]) for clip in receipts.MANIFEST["clips"]}

    class Handler(http.server.BaseHTTPRequestHandler):
        def reply(self, status: int, body: bytes = b"", kind: str = "text/plain") -> None:
            self.send_response(status)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Content-Type", kind)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self) -> None:
            self.reply(204)

        def do_GET(self) -> None:
            if (clip := clips.get(self.path)) is None:
                return self.reply(404)
            self.reply(200, clip.read_bytes(), "audio/wav")

        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length", 0))
            if self.path != "/receipts" or not 0 < length < 5_000_000:
                return self.reply(400)
            try:
                raw = json.loads(self.rfile.read(length))
                engine = raw["engine"]["id"]
                if raw["schema_version"] != receipts.SCHEMA or engine not in receipts.ENGINES:
                    raise ValueError
            except (ValueError, KeyError, TypeError):
                return self.reply(400)
            write(out / f"{engine}.raw.json", raw)
            print(f"received {engine}", flush=True)
            self.reply(200)

        def log_message(self, *_: Any) -> None:
            pass

    return http.server.ThreadingHTTPServer((host, port), Handler)


def serve(args: argparse.Namespace) -> int:
    root = args.root.expanduser().resolve()
    if missing_clips(root, receipts.MANIFEST):
        raise SystemExit("Clips missing. Run download_clips.py first")
    args.out.mkdir(parents=True, exist_ok=True)
    server = make_server(root, args.out, args.host, args.port)
    print(f"http://{args.host}:{server.server_port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(required=True)
    command = commands.add_parser("score")
    command.add_argument("files", type=Path, nargs="+")
    command.add_argument("--apk", type=Path, help="Release APK, to measure the engine libraries")
    command.set_defaults(run=score)
    command = commands.add_parser("publish")
    command.add_argument("files", type=Path, nargs="*")
    command.set_defaults(run=publish)
    command = commands.add_parser("verify")
    command.add_argument("--base", help="Also fail if a receipt changed since this git ref")
    command.set_defaults(run=verify)
    command = commands.add_parser("serve")
    command.add_argument("--root", type=Path, required=True)
    command.add_argument("--out", type=Path, default=Path("runs/device"))
    command.add_argument("--host", default="127.0.0.1", help="Use this computer's LAN address for an iPhone")
    command.add_argument("--port", type=int, default=8634)
    command.set_defaults(run=serve)
    args = parser.parse_args()
    return args.run(args)


if __name__ == "__main__":
    sys.exit(main())
