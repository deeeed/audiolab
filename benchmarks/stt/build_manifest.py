#!/usr/bin/env python3
"""Rebuild manifest.json. Needed only when the clip list changes, which needs a new manifest id.

    build_manifest.py --librispeech-pc test-clean.json --hf-rows hf-rows.json

The clips are the clean-en slice of ../audio-bench. test-clean.json is the LibriSpeech-PC manifest
(OpenSLR 145). hf-rows.json maps a clip id to its row in openslr/librispeech_asr, clean/test.
"""
import argparse
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--librispeech-pc", type=Path, required=True)
    parser.add_argument("--hf-rows", type=Path, required=True)
    args = parser.parse_args()
    data = json.loads((HERE.parent / "audio-bench/dataset_manifest.json").read_text())["slices"]["clean-en"]
    rows = json.loads(args.hf_rows.read_text())
    punctuated = {}
    for line in args.librispeech_pc.read_text().splitlines():
        row = json.loads(line)
        punctuated[Path(row["audio_filepath"]).stem] = row["text"]
    clips = [
        {
            "id": clip["id"],
            "duration_s": clip["duration_s"],
            "wav_sha256": clip["audio"]["sha256"],
            "hf_row": rows[clip["id"]],
            "reference": clip["reference"]["text"],
            "punctuated": punctuated.get(clip["id"]),
        }
        for clip in data["clips"]
    ]
    # Every fifth clip. Live runs take many times longer than file runs.
    live = [clip["id"] for clip in clips[::5]]
    manifest = {
        "schema_version": "stt-manifest-v1",
        "manifest_id": "librispeech-test-clean-200-v1",
        "language": "en",
        "license": "CC-BY-4.0",
        "source": {
            **data["source"],
            "hf_dataset": "openslr/librispeech_asr",
            "hf_config": "clean",
            "hf_split": "test",
            "punctuated_references": "https://www.openslr.org/145/",
        },
        "live_clip_ids": live,
        "clips": clips,
    }
    (HERE / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")
    print(f"{len(clips)} clips, {len(live)} live, {sum(c['punctuated'] is not None for c in clips)} punctuated")


if __name__ == "__main__":
    main()
