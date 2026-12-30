#!/usr/bin/env python3
"""Score punctuation and capital letters of LibriSpeech runs.

LibriSpeech references are upper case without punctuation. LibriSpeech-PC (OpenSLR 145, CC BY 4.0)
restores both. Only words that the model recognized count, so WER does not leak into the score.

    score_punctuation.py --reference test-clean.json runs/*/run.json
"""
from __future__ import annotations

import argparse
import difflib
import json
import re
from pathlib import Path

# Marks that end a sentence count as a full stop, except the question mark.
CLASSES = {",": ",", ";": ",", ":": ",", ".": ".", "!": ".", "?": "?"}


def tokens(text: str) -> list[tuple[str, bool, str]]:
    """(lower-case word, starts with a capital, punctuation class after it) for every word."""
    result = []
    for raw in re.sub(r"[-\u2010-\u2015]+", " ", text.replace("\u2019", "'")).split():
        word = re.sub(r"[^\w']", "", raw).strip("'")
        mark = next((CLASSES[c] for c in reversed(raw) if c in CLASSES), "")
        if word:
            result.append((word.lower(), word[0].isupper(), mark))
        elif mark and result:
            result[-1] = (*result[-1][:2], mark)
    return result


def f1(matched: int, predicted: int, expected: int) -> float:
    return 2 * matched / (predicted + expected) if predicted + expected else 0.0


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--reference", type=Path, required=True, help="LibriSpeech-PC manifest")
    parser.add_argument("runs", type=Path, nargs="+")
    args = parser.parse_args()
    references = {}
    for line in args.reference.read_text().splitlines():
        row = json.loads(line)
        references[Path(row["audio_filepath"]).stem] = row["text"]

    report = {}
    for run_path in args.runs:
        run = json.loads(run_path.read_text())
        counts = {key: [0, 0, 0] for key in (",", ".", "?", "capital")}
        clips = words = 0
        for line in (run_path.parent / run["artifacts"]["per_clip_jsonl"]).read_text().splitlines():
            row = json.loads(line)
            if row["clip_id"] not in references:
                continue
            clips += 1
            ref, hyp = tokens(references[row["clip_id"]]), tokens(row["text"])
            matcher = difflib.SequenceMatcher(None, [t[0] for t in ref], [t[0] for t in hyp], autojunk=False)
            for start_ref, start_hyp, size in matcher.get_matching_blocks():
                words += size
                for (_, ref_cap, ref_mark), (_, hyp_cap, hyp_mark) in zip(
                    ref[start_ref : start_ref + size], hyp[start_hyp : start_hyp + size]
                ):
                    for key in (",", ".", "?"):
                        counts[key][0] += ref_mark == key and hyp_mark == key
                        counts[key][1] += hyp_mark == key
                        counts[key][2] += ref_mark == key
                    counts["capital"][0] += ref_cap and hyp_cap
                    counts["capital"][1] += hyp_cap
                    counts["capital"][2] += ref_cap
        marks = [sum(counts[key][i] for key in (",", ".", "?")) for i in range(3)]
        report[run["run_id"]] = {
            "clips": clips,
            "matched_words": words,
            "punctuation_f1": f1(*marks),
            "comma_f1": f1(*counts[","]),
            "period_f1": f1(*counts["."]),
            "question_f1": f1(*counts["?"]),
            "capital_f1": f1(*counts["capital"]),
        }
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
