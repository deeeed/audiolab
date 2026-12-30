"""The gate between a run and publication. The limits were set before the first run was scored."""
from __future__ import annotations

from typing import Any

import scoring

# Percentage points between our WER and the published one. 200 clips instead of all 2,620 move the
# WER by about 0.6 points, and text normalizers differ a little.
MAX_WER_DEVIATION = 1.5
# The same invented first words in this many clips are an engine fault, not chance. Moonshine 0.1.6
# starts 41 of 200 transcripts with "Yeah" when one transcriber handles many clips.
MAX_SAME_PREFIX = 2
MAX_LEADING_INSERTIONS_SHARE = 0.05


def check(name: str, passed: bool, detail: str) -> dict[str, Any]:
    return {"check": name, "passed": bool(passed), "detail": detail}


def empty_clips(clips: list[dict[str, Any]]) -> list[str]:
    """Clips without a word after normalizing, as scoring.py counts them: "[noise]" and "..." are empty too."""
    return [clip["id"] for clip in clips if scoring.is_empty(scoring.normalize(clip["text"]))]


def accuracy_checks(mode: str, receipt: dict[str, Any], known_empty: set[str]) -> list[dict[str, Any]]:
    scores, reference = receipt["scores"][mode], receipt["reference"]
    empty = empty_clips(receipt[mode]["clips"])
    prefixes = scores["leading_insertions"]
    worst = max(prefixes, key=prefixes.get, default=None)
    total = sum(prefixes.values())
    deviation = scores["wer_percent"] - reference["wer_percent"]
    return [
        check(
            f"{mode}: WER near the reference",
            abs(deviation) <= MAX_WER_DEVIATION,
            f"{scores['wer_percent']:.2f}% against {reference['wer_percent']:.2f}% "
            f"({deviation:+.2f} points, limit {MAX_WER_DEVIATION})",
        ),
        check(
            f"{mode}: no repeated phantom prefix",
            worst is None or prefixes[worst] <= MAX_SAME_PREFIX,
            f"most common: {worst!r} in {prefixes[worst]} clips" if worst else "none",
        ),
        check(
            f"{mode}: few invented first words",
            total <= MAX_LEADING_INSERTIONS_SHARE * scores["clip_count"],
            f"{total} of {scores['clip_count']} clips",
        ),
        # engines.json names the clips an engine is known to leave empty. They count as word errors all the same.
        check(f"{mode}: no unexpected empty transcripts", set(empty) <= known_empty, f"{len(empty)} empty" + (f": {', '.join(empty)}" if empty else "")),
    ]


def run_gate(receipt: dict[str, Any], manifest: dict[str, Any], manifest_sha256: str) -> dict[str, Any]:
    wanted = {clip["id"]: clip["wav_sha256"] for clip in manifest["clips"]}
    got = {clip["id"]: clip["wav_sha256"] for clip in receipt["file"]["clips"]}
    build = receipt["build"]
    checks = [
        check("manifest matches", receipt["suite"]["manifest_sha256"] == manifest_sha256, manifest["manifest_id"]),
        check("every clip ran on the pinned audio", got == wanted, f"{len(got)} of {len(wanted)} clips"),
        check("real device", receipt["device"]["tier"] in ("phone", "desktop", "browser"), receipt["device"]["tier"]),
        check("release build", build["release"] is True, "debug builds are several times slower"),
        check("built from a clean commit", bool(build["commit"]) and not build["dirty"], str(build["commit"])),
        *accuracy_checks("file", receipt, {known["clip"] for known in receipt["known_empty"]}),
    ]
    if receipt["live"]:
        live = {clip["id"]: clip["wav_sha256"] for clip in receipt["live"]["clips"]}
        wanted_live = {clip_id: wanted[clip_id] for clip_id in manifest["live_clip_ids"]}
        checks.append(check("every live clip ran on the pinned audio", live == wanted_live, f"{len(live)} of {len(wanted_live)} clips"))
        # 40 clips say little about the WER, so only the prefix and empty checks apply to live text.
        checks += accuracy_checks("live", receipt, set())[1:]
    return {"passed": all(item["passed"] for item in checks), "checks": checks}
