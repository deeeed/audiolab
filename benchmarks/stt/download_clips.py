#!/usr/bin/env python3
"""Download the clips of manifest.json and check every checksum. Audio never goes into git.

    download_clips.py --root ~/.cache/audiolab-stt-bench/data

Fetches the LibriSpeech test-clean archive (346 MB) once. Clips already on disk are only checked.
"""
import argparse
import hashlib
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent


def clip_path(root: Path, clip_id: str) -> Path:
    return root / "librispeech/test-clean" / f"{clip_id}.wav"


def missing_clips(root: Path, manifest: dict) -> list[str]:
    def valid(clip: dict) -> bool:
        path = clip_path(root, clip["id"])
        return path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == clip["wav_sha256"]

    return [clip["id"] for clip in manifest["clips"] if not valid(clip)]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", type=Path, required=True)
    args = parser.parse_args()
    root = args.root.expanduser().resolve()
    if HERE.parents[1] in root.parents:
        raise SystemExit("Keep the audio outside the repository")
    manifest = json.loads((HERE / "manifest.json").read_text())
    if missing_clips(root, manifest):
        prepare = HERE.parent / "audio-bench/prepare_dataset.py"
        subprocess.run([sys.executable, str(prepare), "--root", str(root), "--slice", "clean-en"], check=True)
    if bad := missing_clips(root, manifest):
        raise SystemExit(f"{len(bad)} clips are missing or differ from the manifest: {bad[:5]}")
    print(f"{len(manifest['clips'])} clips ready in {root}")


if __name__ == "__main__":
    main()
