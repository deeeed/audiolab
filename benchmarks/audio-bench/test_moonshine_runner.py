"""Runs the real Moonshine library and model on real clips. Skipped unless both paths are set:

    MOONSHINE_MODEL_DIR=.../small-streaming-en AUDIO_BENCH_DATA=~/audio-bench-data \\
        python -m unittest test_moonshine_runner
"""
import json
import os
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "runners"))

MODEL_DIR = os.environ.get("MOONSHINE_MODEL_DIR")
DATA = os.environ.get("AUDIO_BENCH_DATA")
MANIFEST = json.loads((HERE / "dataset_manifest.json").read_text())
CLIPS = {clip["id"]: clip for clip in MANIFEST["slices"]["clean-en"]["clips"]}
# Neighbours in the manifest. With one shared transcriber, all but the first gain a false "Yeah".
BLEED = [
    "3570-5695-0002",
    "3570-5695-0007",
    "3570-5696-0007",
    "3570-5696-0008",
    "3575-170457-0004",
]
LONG = "1221-135766-0011"  # 21 s, over the library's own line limit


@unittest.skipUnless(MODEL_DIR and DATA, "Set MOONSHINE_MODEL_DIR and AUDIO_BENCH_DATA")
class MoonshineRunnerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import moonshine_asr
        import score_audio_bench
        import soundfile

        cls.runner, cls.bench, cls.model_dir = moonshine_asr, score_audio_bench, Path(MODEL_DIR)
        cls.audio = {
            clip_id: soundfile.read(Path(DATA) / CLIPS[clip_id]["audio"]["path"], dtype="float32")[0]
            for clip_id in [*BLEED, LONG]
        }

    def transcriber(self, mode):
        architecture = self.runner.ARCHITECTURES[self.model_dir.name]
        options = self.runner.MODE_OPTIONS[mode]
        return self.runner.Transcriber(str(self.model_dir), architecture, options=options)

    def false_starts(self, texts):
        """Clips whose transcript opens with a "Yeah" that nobody says."""
        return [clip_id for clip_id, text in texts.items() if text.lower().startswith("yeah")]

    def run_mode(self, mode, clip_id):
        return self.runner.transcribe_clip(self.model_dir, self.audio[clip_id], mode)[0]

    def errors(self, clip_id, text):
        row = {"clip_id": clip_id, "text": text}
        scores = self.bench.score_asr_clip(CLIPS[clip_id]["reference"], row, "en")
        return scores["substitutions"] + scores["deletions"] + scores["insertions"]

    def test_no_clip_starts_with_the_previous_ones_state(self):
        with self.transcriber("file") as shared:
            reused = {c: self.runner.transcribe_file(shared, self.audio[c])["text"] for c in BLEED}
        for mode in self.runner.MODE_OPTIONS:
            with self.subTest(mode=mode):
                texts = {clip_id: self.run_mode(mode, clip_id)["text"] for clip_id in BLEED}
                self.assertEqual(self.false_starts(texts), [])
        if not self.false_starts(reused):
            self.skipTest("This moonshine-voice no longer carries state; these clips prove nothing")

    def test_whole_mode_decodes_a_long_clip_as_one_line(self):
        def lines(mode):
            with self.transcriber(mode) as transcriber:
                audio = self.audio[LONG].tolist()
                return len(transcriber.transcribe_without_streaming(audio, 16000).lines)

        self.assertGreater(lines("file"), 1)
        self.assertEqual(lines("whole"), 1)

    def test_every_mode_reads_the_long_clip_to_its_end(self):
        last_words = CLIPS[LONG]["reference"]["text"].lower().split()[-2:]
        for mode in self.runner.MODE_OPTIONS:
            with self.subTest(mode=mode):
                row = self.run_mode(mode, LONG)
                self.assertEqual(self.bench.text_normalizer("en")(row["text"]).split()[-2:], last_words)
                self.assertLess(self.errors(LONG, row["text"]), 6)

    def test_only_stream_mode_reports_a_first_text_time(self):
        for mode in self.runner.MODE_OPTIONS:
            with self.subTest(mode=mode):
                row = self.run_mode(mode, BLEED[0])
                self.assertEqual(row["ttft_ms"] is not None, mode == "stream")
                self.assertGreater(row["wall_time_s"], 0)


if __name__ == "__main__":
    unittest.main()
