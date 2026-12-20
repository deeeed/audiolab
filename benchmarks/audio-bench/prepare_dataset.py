#!/usr/bin/env python3
"""Download and check the audio-bench datasets.

    prepare_dataset.py --root DIR               fetch everything in the manifest
    prepare_dataset.py --root DIR --freeze      rebuild the manifest from the sources

Files already in DIR with the right checksum are kept. Audio is never committed
to this repository.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import tarfile
import urllib.request
import wave
import xml.etree.ElementTree as ElementTree
import zipfile
from pathlib import Path
from typing import Any

import soundfile

HERE = Path(__file__).resolve().parent
MANIFEST_PATH = HERE / "dataset_manifest.json"
SAMPLE_RATE = 16000
LIBRISPEECH_CLIPS = 200


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def fetch(url: str, path: Path, expected: str | None = None) -> Path:
    if not path.is_file():
        path.parent.mkdir(parents=True, exist_ok=True)
        partial = path.with_name(path.name + ".partial")
        print(f"downloading {url}", flush=True)
        urllib.request.urlretrieve(url, partial)
        partial.rename(path)
    if expected and sha256(path.read_bytes()) != expected:
        raise SystemExit(f"{path} does not have the expected checksum {expected}")
    return path


def write(path: Path, data: bytes, expected: str | None = None) -> str:
    digest = sha256(data)
    if expected and digest != expected:
        raise SystemExit(f"{path} would not match the manifest")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return digest


def wav_bytes(flac: bytes) -> tuple[bytes, float]:
    samples, rate = soundfile.read(io.BytesIO(flac), dtype="int16")
    if rate != SAMPLE_RATE or samples.ndim != 1:
        raise SystemExit("Expected 16 kHz mono audio")
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as output:
        output.setnchannels(1)
        output.setsampwidth(2)
        output.setframerate(rate)
        output.writeframes(samples.astype("<i2").tobytes())
    return buffer.getvalue(), len(samples) / rate


def ami_words(annotations: zipfile.ZipFile, meeting: str) -> bytes:
    """Spoken words with times and speaker letter, without punctuation marks."""
    words = []
    for name in annotations.namelist():
        match = re.fullmatch(rf"words/{meeting}\.([A-Z])\.words\.xml", name)
        if not match:
            continue
        for element in ElementTree.fromstring(annotations.read(name)).iter("w"):
            start, end = element.get("starttime"), element.get("endtime")
            if element.get("punc") == "true" or not start or not end or not element.text:
                continue
            words.append(
                {
                    "word": element.text,
                    "start": float(start),
                    "end": float(end),
                    "speaker": match.group(1),
                }
            )
    words.sort(key=lambda word: (word["start"], word["end"], word["speaker"]))
    return (json.dumps(words, indent=0) + "\n").encode()


def prepare_ami(root: Path, data: dict[str, Any], freeze: bool) -> None:
    source = data["source"]
    archive = fetch(
        source["words_archive"], root / "downloads/ami_public_manual_1.6.2.zip", source["words_archive_sha256"]
    )
    source["words_archive_sha256"] = sha256(archive.read_bytes())
    with zipfile.ZipFile(archive) as annotations:
        for clip in data["clips"]:
            meeting = clip["id"]
            reference = clip["reference"]
            fetch(
                source["audio_url"].format(id=meeting),
                root / clip["audio"]["path"],
                None if freeze else clip["audio"]["sha256"],
            )
            rttm = fetch(
                source["rttm_url"].format(id=meeting),
                root / reference["rttm"]["path"],
                None if freeze else reference["rttm"]["sha256"],
            )
            words = write(
                root / reference["words"]["path"],
                ami_words(annotations, meeting),
                None if freeze else reference["words"]["sha256"],
            )
            if freeze:
                audio = root / clip["audio"]["path"]
                clip["audio"]["sha256"] = sha256(audio.read_bytes())
                clip["duration_s"] = soundfile.info(str(audio)).duration
                reference["rttm"]["sha256"] = sha256(rttm.read_bytes())
                reference["words"]["sha256"] = words
                clip["speakers"] = len({line.split()[7] for line in rttm.read_text().splitlines() if line})


def choose_librispeech(names: list[str]) -> list[str]:
    """Take clips from every speaker in turn, in a fixed shuffled order."""
    by_speaker: dict[str, list[str]] = {}
    for name in sorted(names, key=lambda item: sha256(item.encode())):
        by_speaker.setdefault(name.split("-")[0], []).append(name)
    chosen: list[str] = []
    while len(chosen) < LIBRISPEECH_CLIPS:
        for speaker in sorted(by_speaker, key=int):
            if by_speaker[speaker] and len(chosen) < LIBRISPEECH_CLIPS:
                chosen.append(by_speaker[speaker].pop(0))
    return sorted(chosen)


def prepare_librispeech(root: Path, data: dict[str, Any], freeze: bool) -> None:
    source = data["source"]
    split = source["split"]
    archive = fetch(source["archive"], root / f"downloads/{split}.tar.gz", source["archive_sha256"])
    source["archive_sha256"] = sha256(archive.read_bytes())
    texts: dict[str, str] = {}
    audio: dict[str, bytes] = {}
    with tarfile.open(archive) as bundle:
        for member in bundle:
            if not member.isfile():
                continue
            path = Path(member.name)
            if path.name.endswith(".trans.txt"):
                for line in bundle.extractfile(member).read().decode().splitlines():
                    clip_id, text = line.split(" ", 1)
                    texts[clip_id] = text
            elif path.suffix == ".flac":
                audio[path.stem] = bundle.extractfile(member).read()
    if freeze:
        data["clips"] = [{"id": name, "language": "en"} for name in choose_librispeech(list(audio))]
    for clip in data["clips"]:
        wav, duration = wav_bytes(audio[clip["id"]])
        path = f"librispeech/{split}/{clip['id']}.wav"
        digest = write(root / path, wav, None if freeze else clip["audio"]["sha256"])
        if freeze:
            clip["duration_s"] = duration
            clip["speakers"] = 1
            clip["audio"] = {"path": path, "sha256": digest}
            clip["reference"] = {"text": texts[clip["id"]]}


PREPARE = {
    "meetings-ami": prepare_ami,
    "clean-en": prepare_librispeech,
    "noisy-en": prepare_librispeech,
}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--slice", action="append", choices=sorted(PREPARE), help="Only this slice")
    parser.add_argument("--freeze", action="store_true", help="Write new checksums into the manifest")
    args = parser.parse_args()
    manifest = json.loads(MANIFEST_PATH.read_text())
    for slice_id in args.slice or PREPARE:
        data = manifest["slices"][slice_id]
        PREPARE[slice_id](args.root, data, args.freeze)
        print(f"{slice_id}: {len(data['clips'])} clips, {sum(c['duration_s'] for c in data['clips']) / 60:.1f} min")
    if args.freeze:
        MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    main()
