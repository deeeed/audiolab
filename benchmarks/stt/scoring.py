"""Every accuracy number of a receipt. Phones and browsers send transcripts, never scores."""
from __future__ import annotations

import difflib
import importlib.util
import random
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any

import jiwer
from whisper_normalizer.english import EnglishTextNormalizer

_spec = importlib.util.spec_from_file_location(
    "score_punctuation", Path(__file__).resolve().parent.parent / "audio-bench/score_punctuation.py"
)
_punctuation = importlib.util.module_from_spec(_spec)
sys.dont_write_bytecode, _before = True, sys.dont_write_bytecode  # keep ../audio-bench clean
_spec.loader.exec_module(_punctuation)
sys.dont_write_bytecode = _before

normalize = EnglishTextNormalizer()
MARKS = (",", ".", "?")


def percent(value: float) -> float:
    return round(100 * value, 3)


def is_empty(normalized: str) -> bool:
    """No word is left. The normalizer turns "[noise]" into "" but "..." into "."."""
    return not any(char.isalnum() for char in normalized)


def leading_insertion(reference: str, hypothesis: str) -> str | None:
    """Words heard before the first reference word, e.g. "yeah" for "Yeah. He hoped there would be"."""
    if not reference or not hypothesis:
        return None
    first = jiwer.process_words(reference, hypothesis).alignments[0][0]
    if first.type != "insert":
        return None
    return " ".join(hypothesis.split()[first.hyp_start_idx : first.hyp_end_idx])


def punctuation_f1(pairs: list[tuple[str, str]]) -> float:
    """F1 of commas, sentence ends and question marks after words that were recognized."""
    matched = predicted = expected = 0
    for reference, hypothesis in pairs:
        ref, hyp = _punctuation.tokens(reference), _punctuation.tokens(hypothesis)
        matcher = difflib.SequenceMatcher(None, [t[0] for t in ref], [t[0] for t in hyp], autojunk=False)
        for ref_at, hyp_at, size in matcher.get_matching_blocks():
            for (*_, ref_mark), (*_, hyp_mark) in zip(ref[ref_at : ref_at + size], hyp[hyp_at : hyp_at + size]):
                matched += ref_mark in MARKS and ref_mark == hyp_mark
                predicted += hyp_mark in MARKS
                expected += ref_mark in MARKS
    return _punctuation.f1(matched, predicted, expected)


def bootstrap_interval(errors: list[int], words: list[int], rounds: int = 2000) -> list[float]:
    """95% interval of the WER over resampled clips. The seed is fixed, so rescoring gives the same."""
    rng = random.Random(20261230)
    indexes = range(len(errors))
    rates = []
    for _ in range(rounds):
        sample = rng.choices(indexes, k=len(errors))
        rates.append(sum(errors[i] for i in sample) / sum(words[i] for i in sample))
    rates.sort()
    return [percent(rates[int(0.025 * rounds)]), percent(rates[int(0.975 * rounds)])]


def score(clips: list[dict[str, Any]], texts: dict[str, str]) -> dict[str, Any]:
    """`clips` come from the manifest, `texts` maps clip ids to transcripts."""
    references = [normalize(clip["reference"]) for clip in clips]
    hypotheses = [normalize(texts[clip["id"]]) for clip in clips]
    errors, words = [], []
    for reference, hypothesis in zip(references, hypotheses):
        result = jiwer.process_words(reference, hypothesis)
        errors.append(result.substitutions + result.deletions + result.insertions)
        words.append(len(reference.split()))
    punctuated = [(clip["punctuated"], texts[clip["id"]]) for clip in clips if clip["punctuated"]]
    prefixes = Counter(
        prefix for prefix in map(leading_insertion, references, hypotheses) if prefix is not None
    )
    return {
        "clip_count": len(clips),
        "reference_words": sum(words),
        "wer_percent": percent(sum(errors) / sum(words)),
        "wer_ci95_percent": bootstrap_interval(errors, words),
        "cer_percent": percent(jiwer.cer(references, hypotheses)),
        # Exact words against the punctuated references: case and punctuation count.
        "raw_wer_percent": percent(jiwer.wer([r for r, _ in punctuated], [h for _, h in punctuated]))
        if punctuated
        else None,
        "punctuated_clip_count": len(punctuated),
        "punctuation_f1": round(punctuation_f1(punctuated), 4)
        if any(re.search(r"[.,?!;:]", h) for _, h in punctuated)
        else None,
        "empty_clips": sum(map(is_empty, hypotheses)),
        "leading_insertions": dict(prefixes.most_common()),
    }
