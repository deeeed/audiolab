import copy
import hashlib
import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

import receipt as receipts
import sanity
import scoring
import stt

MANIFEST = receipts.MANIFEST


def raw_receipt(change=lambda index, text: text) -> dict:
    """A phone run that heard every word, unless `change` alters a transcript."""
    def clips(ids: set[str] | None = None) -> list[dict]:
        chosen = [clip for clip in MANIFEST["clips"] if ids is None or clip["id"] in ids]
        return [
            {"id": c["id"], "wav_sha256": c["wav_sha256"], "text": change(i, c["punctuated"] or c["reference"]), "wall_ms": 100.0}
            for i, c in enumerate(chosen)
        ]

    reading = {"thermal": "nominal", "battery": {"level_percent": 90, "charging": False, "celsius": 30.0}}
    return {
        "schema_version": receipts.SCHEMA,
        "stage": "raw",
        "created_at": "2026-12-30T00:00:00Z",
        "suite": {"manifest_id": MANIFEST["manifest_id"], "manifest_sha256": receipts.MANIFEST_SHA256},
        "engine": {"id": "whisper-base.en", "package_version": "1", "runtime": "x", "accelerator": "cpu", "threads": 4, "fresh_instance_per_clip": False, "segmentation": "whole-clip", "options": None},
        "binary": None,
        "device": {"tier": "phone", "slug": "test-phone", "name": "Test phone", "model": "T1", "soc": "S", "os": "Android", "os_version": "17"},
        "build": {"commit": "a" * 40, "dirty": False, "release": True},
        "conditions": {"cooldown_s": 60, "load_avg_1m": None, "cpu_count": 8, "before": reading, "after": reading},
        "cold_load_ms": 100.0,
        "memory": {"metric": "total_pss", "baseline_mib": 100, "file_peak_mib": 200, "live_peak_mib": 200},
        "file": {"clips": clips()},
        "live": None,
    }


def wrong_words(share: float):
    """Replaces that share of the words, counted over all clips."""
    seen = 0

    def change(_: int, text: str) -> str:
        nonlocal seen
        words = []
        for word in text.split():
            seen += 1
            words.append("zebra" if seen % round(1 / share) == 0 else word)
        return " ".join(words)

    return change


def failed(receipt: dict) -> list[str]:
    return [check["check"] for check in receipt["gate"]["checks"] if not check["passed"]]


class Manifest(unittest.TestCase):
    def test_clips_are_the_pinned_ones(self) -> None:
        data = json.loads((receipts.HERE.parent / "audio-bench/dataset_manifest.json").read_text())
        clips = data["slices"]["clean-en"]["clips"]
        self.assertEqual(len(clips), 200)
        self.assertEqual(
            [(c["id"], c["wav_sha256"], c["duration_s"], c["reference"]) for c in MANIFEST["clips"]],
            [(c["id"], c["audio"]["sha256"], c["duration_s"], c["reference"]["text"]) for c in clips],
        )

    def test_engines_carry_the_manifest_checksum(self) -> None:
        listed = json.loads((receipts.HERE / "engines.json").read_text())["manifest_sha256"]
        self.assertEqual(listed, hashlib.sha256((receipts.HERE / "manifest.json").read_bytes()).hexdigest())

    def test_no_audio_in_git(self) -> None:
        self.assertEqual([p for s in ("wav", "flac", "mp3") for p in receipts.HERE.rglob(f"*.{s}")], [])


class Scoring(unittest.TestCase):
    clip = {"id": "a", "reference": "HE HOPED THERE WOULD BE STEW", "punctuated": "He hoped there would be stew."}

    def test_perfect(self) -> None:
        result = scoring.score([self.clip], {"a": "He hoped there would be stew."})
        self.assertEqual((result["wer_percent"], result["raw_wer_percent"], result["cer_percent"], result["punctuation_f1"]), (0, 0, 0, 1))

    def test_raw_wer_counts_case_and_punctuation(self) -> None:
        result = scoring.score([self.clip], {"a": "he hoped there would be stew"})
        self.assertEqual(result["wer_percent"], 0)
        self.assertAlmostEqual(result["raw_wer_percent"], 100 * 2 / 6, places=2)
        self.assertIsNone(result["punctuation_f1"])

    def test_nothing_to_compare_is_not_zero(self) -> None:
        result = scoring.score([{**self.clip, "punctuated": None}], {"a": "He hoped."})
        self.assertIsNone(result["raw_wer_percent"])

    def test_phantom_prefix_is_named(self) -> None:
        result = scoring.score([self.clip], {"a": "Yeah. He hoped there would be stew."})
        self.assertEqual(result["leading_insertions"], {"yeah": 1})

    def test_misheard_first_word_is_not_a_phantom(self) -> None:
        self.assertEqual(scoring.score([self.clip], {"a": "She hoped there would be stew."})["leading_insertions"], {})


class Gate(unittest.TestCase):
    def test_wer_near_the_reference_passes(self) -> None:
        receipt = receipts.score_raw(raw_receipt(wrong_words(0.04)))
        self.assertEqual(failed(receipt), [])
        self.assertTrue(receipt["gate"]["passed"])

    def test_wer_far_from_the_reference_fails_both_ways(self) -> None:
        for change in (wrong_words(0.10), lambda _, text: text):
            self.assertEqual(failed(receipts.score_raw(raw_receipt(change))), ["file: WER near the reference"])

    def test_yeah_in_three_clips_fails_although_the_wer_is_fine(self) -> None:
        errors = wrong_words(0.04)
        yeah = lambda i, text: ("Yeah. " if i < 3 else "") + errors(i, text)
        self.assertEqual(failed(receipts.score_raw(raw_receipt(yeah))), ["file: no repeated phantom prefix"])

    def test_only_the_named_clip_may_be_empty(self) -> None:
        def raw(index: int) -> dict:
            found = raw_receipt(lambda i, text: "" if i == index else text)
            found["engine"] |= {"id": "moonshine-small-streaming-en-whole", "options": {"vad_threshold": 0, "vad_max_segment_s": 60}}
            return found

        squeak = next(i for i, clip in enumerate(MANIFEST["clips"]) if clip["id"] == "672-122797-0049")
        # The other checks do not matter here: a perfect transcript is too far from the reference.
        empty = "file: no unexpected empty transcripts"
        self.assertNotIn(empty, failed(receipts.score_raw(raw(squeak))))
        self.assertIn(empty, failed(receipts.score_raw(raw(0 if squeak else 1))))
        other = raw(squeak)
        other["engine"] |= {"id": "whisper-base.en", "options": None}
        self.assertIn(empty, failed(receipts.score_raw(other)))

    def test_text_without_words_counts_as_empty(self) -> None:
        check = "no unexpected empty transcripts"
        squeak = "672-122797-0049"
        for text in ("", "[noise]", "(silence)", "...", " ?! "):
            with self.subTest(text):
                raw = raw_receipt(wrong_words(0.04))
                clip = next(c for c in raw["file"]["clips"] if c["id"] == squeak)
                clip["text"] = text
                receipt = receipts.score_raw(raw)
                self.assertEqual(receipt["scores"]["file"]["empty_clips"], 1)
                self.assertEqual(failed(receipt), [f"file: {check}"])
                raw["engine"] |= {"id": "moonshine-small-streaming-en-whole", "options": {"vad_threshold": 0, "vad_max_segment_s": 60}}
                receipt = receipts.score_raw(raw)
                self.assertNotIn(f"file: {check}", failed(receipt))
                self.assertIn(f"1 empty: {squeak}", [c["detail"] for c in receipt["gate"]["checks"]])
                # The exception is for whole files only.
                raw["live"] = {"clips": [dict(c) for c in raw["file"]["clips"] if c["id"] in set(MANIFEST["live_clip_ids"])]}
                raw["live"]["clips"][0]["text"] = text
                self.assertIn(f"live: {check}", failed(receipts.score_raw(raw)))

    def test_yeah_in_live_mode_fails(self) -> None:
        raw = raw_receipt(wrong_words(0.04))
        live = set(MANIFEST["live_clip_ids"])
        raw["live"] = {"clips": [{**c, "text": "Yeah. " + c["text"]} for c in raw["file"]["clips"] if c["id"] in live]}
        self.assertIn("live: no repeated phantom prefix", failed(receipts.score_raw(raw)))

    def test_live_audio_must_be_the_pinned_audio(self) -> None:
        raw = raw_receipt(wrong_words(0.04))
        live = set(MANIFEST["live_clip_ids"])
        raw["live"] = {"clips": [dict(c) for c in raw["file"]["clips"] if c["id"] in live]}
        self.assertEqual(failed(receipts.score_raw(raw)), [])
        raw["live"]["clips"][0]["wav_sha256"] = "0" * 64
        self.assertEqual(failed(receipts.score_raw(raw)), ["every live clip ran on the pinned audio"])

    def test_incomplete_debug_dirty_and_simulated_runs_fail(self) -> None:
        def drop(raw): raw["file"]["clips"].pop()
        def audio(raw): raw["file"]["clips"][0]["wav_sha256"] = "0" * 64
        def debug(raw): raw["build"]["release"] = False
        def dirty(raw): raw["build"]["dirty"] = True
        def unknown(raw): raw["build"]["commit"] = None
        def simulator(raw): raw["device"]["tier"] = "simulator"
        for change in (drop, audio, debug, dirty, unknown, simulator):
            raw = raw_receipt(wrong_words(0.04))
            change(raw)
            with self.subTest(change.__name__):
                self.assertEqual(len(failed(receipts.score_raw(raw))), 1)


class Receipts(unittest.TestCase):
    def setUp(self) -> None:
        self.receipt = receipts.score_raw(raw_receipt(wrong_words(0.04)))
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)

    def test_publish_once(self) -> None:
        path = receipts.publish(self.receipt, self.folder)
        self.assertEqual(receipts.problems(json.loads(path.read_text()), path.name), [])
        with self.assertRaises(FileExistsError):
            receipts.publish(self.receipt, self.folder)

    def test_edited_receipt_is_found(self) -> None:
        edited = copy.deepcopy(self.receipt)
        edited["scores"]["file"]["wer_percent"] = 1.0
        self.assertIn("never edited", receipts.problems(edited)[0])

    def test_invented_scores_with_a_fresh_hash_are_found(self) -> None:
        forged = receipts.score_raw(raw_receipt(wrong_words(0.10)))
        for check in forged["gate"]["checks"]:
            check["passed"] = True
        forged["gate"]["passed"] = True
        forged["receipt_sha256"] = receipts.digest(forged)
        with self.assertRaisesRegex(receipts.ReceiptError, "do not follow"):
            receipts.publish(forged, self.folder)

    def test_failed_gate_is_not_published(self) -> None:
        with self.assertRaisesRegex(receipts.ReceiptError, "WER near the reference"):
            receipts.publish(receipts.score_raw(raw_receipt(wrong_words(0.10))), self.folder)
        self.assertEqual(list(self.folder.iterdir()), [])

    def test_private_data_is_not_published(self) -> None:
        raw = raw_receipt(wrong_words(0.04))
        raw["engine"]["runtime"] = "/Users/someone/engine"
        with self.assertRaisesRegex(receipts.ReceiptError, "private data"):
            receipts.publish(receipts.score_raw(raw), self.folder)

    def test_busy_machine_does_not_publish_speed(self) -> None:
        raw = raw_receipt(wrong_words(0.04))
        raw["conditions"].update(load_avg_1m=7.9, other_cores=0.1, cpu_count=8)
        self.assertFalse(receipts.score_raw(raw)["speed"]["publishable"])

    def test_browser_without_a_load_does_not_publish_speed(self) -> None:
        raw = raw_receipt(wrong_words(0.04))
        self.assertTrue(receipts.score_raw(raw)["speed"]["publishable"])
        raw["device"]["tier"] = "browser"
        self.assertFalse(receipts.score_raw(raw)["speed"]["publishable"])

    def test_one_mode_cannot_pass_as_another(self) -> None:
        raw = raw_receipt()
        raw["engine"] |= {"id": "moonshine-medium-streaming-en", "segmentation": "default-VAD"}
        receipts.score_raw(raw)
        raw["engine"]["id"] = "moonshine-medium-streaming-en-whole"
        with self.assertRaisesRegex(receipts.ReceiptError, "engines.json says"):
            receipts.score_raw(raw)

    def test_repeated_clip_is_refused(self) -> None:
        raw = raw_receipt()
        raw["file"]["clips"].append(raw["file"]["clips"][0])
        with self.assertRaises(receipts.ReceiptError):
            receipts.score_raw(raw)

    def test_the_app_ships_the_published_numbers(self) -> None:
        self.assertEqual(json.loads(receipts.COMPARISON.read_text()), receipts.comparison())

    def test_comparison_keeps_the_newest_run_and_hides_busy_speeds(self) -> None:
        receipts.publish(self.receipt, self.folder)
        raw = raw_receipt(wrong_words(0.05))
        raw["created_at"] = "2026-12-31T00:00:00Z"
        raw["conditions"].update(load_avg_1m=8.0, other_cores=0.1, cpu_count=8)
        newer = receipts.score_raw(raw)
        receipts.publish(newer, self.folder)
        [row] = receipts.comparison(self.folder)["rows"]
        self.assertEqual((row["receipt_sha256"], row["file_rtfx"], row["cold_load_ms"]), (newer["receipt_sha256"], None, None))

    def test_published_receipts_are_intact(self) -> None:
        for path in receipts.RESULTS.glob("*.json"):
            with self.subTest(path.name):
                self.assertEqual(receipts.problems(json.loads(path.read_text()), path.name), [])


class Server(unittest.TestCase):
    def test_collects_receipts_and_refuses_the_rest(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            server = stt.make_server(Path(folder), Path(folder), "127.0.0.1", 0)
            threading.Thread(target=server.serve_forever, daemon=True).start()
            self.addCleanup(server.server_close)
            self.addCleanup(server.shutdown)
            url = f"http://127.0.0.1:{server.server_port}"
            post = lambda body: urllib.request.urlopen(urllib.request.Request(f"{url}/receipts", json.dumps(body).encode()))
            self.assertEqual(post(raw_receipt()).status, 200)
            self.assertTrue((Path(folder) / "whisper-base.en.raw.json").is_file())
            bad = raw_receipt()
            bad["engine"]["id"] = "../../escape"
            for attempt in (lambda: post(bad), lambda: urllib.request.urlopen(f"{url}/clips/../stt.py")):
                with self.assertRaises(urllib.error.HTTPError) as caught:
                    attempt()
                caught.exception.close()


if __name__ == "__main__":
    unittest.main()
