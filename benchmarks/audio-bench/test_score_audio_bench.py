"""Small worked examples with answers you can check by hand."""
import json
import tempfile
import unittest
from pathlib import Path

import score_audio_bench as bench


def turns(*items):
    return [{"start": start, "end": end, "speaker": speaker} for start, end, speaker in items]


class DiarizationTest(unittest.TestCase):
    def test_names_do_not_matter_and_errors_split_by_kind(self):
        reference = turns((0, 10, "A"), (10, 20, "B"))
        perfect = bench.score_diarization_clip(reference, turns((0, 10, "x"), (10, 20, "y")), "c")
        self.assertEqual(perfect["der_collar0_overlap"], 0)
        one_speaker = bench.score_diarization_clip(reference, turns((0, 20, "x")), "c")
        self.assertAlmostEqual(one_speaker["speaker_confusion"], 0.5)
        missed = bench.score_diarization_clip(reference, turns((0, 10, "x")), "c")
        self.assertAlmostEqual(missed["missed_speech"], 0.5)

    def test_collar_is_the_total_width(self):
        reference = turns((1, 11, "A"))
        late_end = turns((1, 11.1, "x"))
        scores = bench.score_diarization_clip(reference, late_end, "c")
        self.assertGreater(scores["der_collar0_overlap"], 0)
        self.assertEqual(scores["der_collar025total_overlap"], 0)
        later_end = bench.score_diarization_clip(reference, turns((1, 11.2, "x")), "c")
        self.assertGreater(later_end["der_collar025total_overlap"], 0)

    def test_large_groups_are_reported_apart(self):
        small = bench.score_diarization_clip(turns((0, 1, "A")), turns((0, 1, "x")), "c")
        large_reference = turns(*[(i, i + 1, f"s{i}") for i in range(5)])
        large = bench.score_diarization_clip(large_reference, turns((0, 5, "x")), "d")
        buckets = bench.summarize_diarization([small, large])["speaker_count_buckets"]
        self.assertEqual(buckets["le_4_speakers"]["der_collar0_overlap"], 0)
        self.assertAlmostEqual(buckets["gt_4_speakers"]["der_collar0_overlap"], 0.8)


class SpeechTest(unittest.TestCase):
    def test_word_errors_after_normalizing(self):
        reference = {"text": "Mister Smith doesn't have 20 cats"}
        row = {"clip_id": "c", "text": "mr. smith does not have twenty cats!"}
        self.assertEqual(bench.score_asr_clip(reference, row, "en")["substitutions"], 0)
        wrong = bench.score_asr_clip({"text": "red blue green pink"}, {"clip_id": "c", "text": "red blue green"}, "en")
        self.assertEqual(wrong["deletions"], 1)
        self.assertEqual(bench.summarize_asr([wrong])["wer"], 0.25)

    def test_words_given_to_the_wrong_speaker_only_count_in_cpwer(self):
        def word(text, start, speaker):
            return {"word": text, "start": start, "end": start + 1, "speaker": speaker}

        reference = {"text": "red blue green", "words": [word("red", 0, "A"), word("blue", 1, "A"), word("green", 2, "B")]}
        row = {"clip_id": "c", "text": "red blue green", "words": [word("red", 0, "1"), word("blue", 1, "2"), word("green", 2, "2")]}
        summary = bench.summarize_asr([bench.score_asr_clip(reference, row, "en")])
        self.assertEqual(summary["wer"], 0)
        self.assertAlmostEqual(summary["cp_wer"], 2 / 3)


class ContractTest(unittest.TestCase):
    manifest = json.loads(bench.MANIFEST_PATH.read_text())

    def run_file(self, **changes):
        run = {
            "schema_version": "audio-bench-v1",
            "run_id": "r",
            "host": {"device_class": "mac"},
            "model": {"diar_id": "nvidia/diar_streaming_sortformer_4spk-v2"},
            "dataset": {"slice": "meetings-ami", "manifest_sha256": bench.sha256(bench.MANIFEST_PATH)},
            "training_overlap": {"diarization": {"status": "possible_split_unspecified", "evidence": "model card"}},
        }
        return {**run, **changes}

    def test_training_overlap_cannot_be_left_out_or_denied(self):
        bench.check_run(self.run_file(), self.manifest)
        for overlap in ({}, {"diarization": {"status": "none", "evidence": "trust me"}}):
            run = self.run_file(training_overlap=overlap)
            with self.assertRaises(bench.RunError):
                bench.check_run(run, self.manifest)

    def test_a_run_that_names_no_model_is_rejected(self):
        for asr_id in (None, "", " ", True, ["whisper"]):
            with self.subTest(asr_id=asr_id), self.assertRaisesRegex(bench.RunError, "nothing is scored"):
                bench.check_run(self.run_file(model={"asr_id": asr_id, "diar_id": None}), self.manifest)

    def test_phones_cannot_report_energy(self):
        run = self.run_file(host={"device_class": "android-phone"}, metrics={"power": {"joules_per_audio_min": 3}})
        with self.assertRaises(bench.RunError):
            bench.check_run(run, self.manifest)

    def test_missing_clips_and_other_audio_are_rejected(self):
        clips = {name: {"audio": {"sha256": name}, "duration_s": 1} for name in ("a", "b")}
        row = {"clip_id": "a", "audio_sha256": "a", "wall_time_s": 1}
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "clips.jsonl"
            path.write_text(json.dumps(row) + "\n")
            with self.assertRaises(bench.RunError):
                bench.read_clip_rows(path, clips, allow_partial=False)
            self.assertEqual(len(bench.read_clip_rows(path, clips, allow_partial=True)), 1)
            path.write_text(json.dumps({**row, "audio_sha256": "z"}) + "\n")
            with self.assertRaises(bench.RunError):
                bench.read_clip_rows(path, clips, allow_partial=True)


if __name__ == "__main__":
    unittest.main()
