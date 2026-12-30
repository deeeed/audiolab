#!/usr/bin/env python3
"""Download the model files of engines.json and check every checksum.

    download_models.py --root ~/.cache/audiolab-stt-bench/models [--engine ID]...
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent


def sha256(path: Path) -> str:
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def local_path(engine: dict[str, Any], file: dict[str, Any], root: Path) -> Path:
    return root / engine["model"]["directory"] / file["name"]


def model_path(engine: dict[str, Any], root: Path) -> Path:
    """The model folder, or the model file for engines that take one file."""
    folder = root / engine["model"]["directory"]
    return folder / engine["model"]["entry"] if engine["model"].get("entry") else folder


def model_files(engine: dict[str, Any], root: Path) -> list[Path]:
    paths = []
    for file in engine["model"]["files"]:
        path = local_path(engine, file, root)
        if not path.is_file() or sha256(path) != file["sha256"]:
            raise SystemExit(f"{path} is missing or differs from engines.json. Run download_models.py first")
        paths.append(path)
    return paths


def fetch(engine: dict[str, Any], file: dict[str, Any], root: Path) -> str:
    path = local_path(engine, file, root)
    if path.is_file() and sha256(path) == file["sha256"]:
        return f"have {path.name}"
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_name(path.name + ".partial")
    with urllib.request.urlopen(file["url"], timeout=60) as response, partial.open("wb") as output:
        source = gzip.GzipFile(fileobj=response) if file["url"].endswith(".gz") else response
        while block := source.read(1 << 20):
            output.write(block)
    if (actual := sha256(partial)) != file["sha256"]:
        partial.unlink()
        raise SystemExit(f"{file['url']} has SHA-256 {actual}, expected {file['sha256']}")
    partial.rename(path)
    return f"got {path.name}"


def main() -> None:
    engines = {engine["id"]: engine for engine in json.loads((HERE / "engines.json").read_text())["engines"]}
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--engine", action="append", choices=list(engines))
    args = parser.parse_args()
    chosen = args.engine or [key for key, engine in engines.items() if "macos" in engine["platforms"]]
    root = args.root.expanduser()
    # Two modes of one model share its files.
    jobs = {local_path(engines[key], file, root): (engines[key], file, root) for key in chosen for file in engines[key]["model"]["files"]}
    with ThreadPoolExecutor(4) as pool:
        for line in pool.map(lambda job: fetch(*job), jobs.values()):
            print(line)


if __name__ == "__main__":
    main()
