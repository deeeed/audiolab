"""The gate between a run and publication. The limits were set before the first run was scored."""
from __future__ import annotations

from typing import Any

# Percentage points between our WER and the published one. 200 clips instead of all 2,620 move the
# WER by about 0.6 points, and text normalizers differ a little.
MAX_WER_DEVIATION = 1.5
# The same invented first words in this many clips are an engine fault, not chance. Moonshine 0.1.6
# starts 41 of 200 transcripts with "Yeah" when one transcriber handles many clips.
MAX_SAME_PREFIX = 2
MAX_LEADING_INSERTIONS_SHARE = 0.05


def check(name: str, passed: bool, detail: str) -> dict[str, Any]:
    return {"check": name, "passed": bool(passed), "detail": detail}


def accuracy_checks(mode: str, scores: dict[str, Any], reference: dict[str, Any]) -> list[dict[str, Any]]:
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
        check(f"{mode}: no empty transcripts", scores["empty_clips"] == 0, f"{scores['empty_clips']} empty"),
    ]


def run_gate(receipt: dict[str, Any], manifest: dict[str, Any], manifest_sha256: str) -> dict[str, Any]:
    wanted = {clip["id"]: clip["wav_sha256"] for clip in manifest["clips"]}
    got = {clip["id"]: clip["wav_sha256"] for clip in receipt["file"]["clips"]}
    build, reference = receipt["build"], receipt["reference"]
    checks = [
        check("manifest matches", receipt["suite"]["manifest_sha256"] == manifest_sha256, manifest["manifest_id"]),
        check("every clip ran on the pinned audio", got == wanted, f"{len(got)} of {len(wanted)} clips"),
        check("real device", receipt["device"]["tier"] in ("phone", "desktop", "browser"), receipt["device"]["tier"]),
        check("release build", build["release"] is True, "debug builds are several times slower"),
        check("built from a clean commit", bool(build["commit"]) and not build["dirty"], str(build["commit"])),
        *accuracy_checks("file", receipt["scores"]["file"], reference),
    ]
    if receipt["live"]:
        live = {clip["id"]: clip["wav_sha256"] for clip in receipt["live"]["clips"]}
        wanted_live = {clip_id: wanted[clip_id] for clip_id in manifest["live_clip_ids"]}
        checks.append(check("every live clip ran on the pinned audio", live == wanted_live, f"{len(live)} of {len(wanted_live)} clips"))
        # 40 clips say little about the WER, so only the prefix and empty checks apply to live text.
        checks += accuracy_checks("live", receipt["scores"]["live"], reference)[1:]
    return {"passed": all(item["passed"] for item in checks), "checks": checks}
