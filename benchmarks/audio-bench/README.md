# Audio benchmark

One format and one scorer for speech-to-text and speaker detection on phones, Macs, browsers and servers.

- `dataset_manifest.json` lists every clip with its checksum.
- `prepare_dataset.py` downloads the public audio and checks it.
- `score_audio_bench.py` computes every accuracy and speed number from raw output. Devices never report their own scores.
- `runners/sherpa_asr.py` is a small runner that shows the format. It refuses clips over 30 seconds, because Sherpa's Whisper drops the rest.
- `runners/tinyasr_asr.py` runs the C++ core of `@siteed/tinyasr.rn`. Build it first with `packages/tinyasr.rn/scripts/build-host-tool.sh`.
- `runners/moonshine_asr.py` runs the `moonshine-voice` Python package. `--mode file` and `--mode stream` score the library with its default settings, which split a clip at pauses. `--mode whole` decodes each clip in one pass, as the model cards do. Compare a run only with runs in the same mode.
- `score_punctuation.py` scores punctuation and capital letters of LibriSpeech runs. It needs `test-clean.json` from [LibriSpeech-PC](https://www.openslr.org/145/).

## Setup

```bash
python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python prepare_dataset.py --root ~/audio-bench-data
```

The downloads take about 1.7 GB. Use `--slice` to fetch one part.

## Check the scorer first

```bash
.venv/bin/python score_audio_bench.py --gate --dataset-root ~/audio-bench-data
```

This scores saved speaker turns from two runs and must match AudioLab's [published results](../on-device-diarization/README.md): 9.01% for FluidAudio on 16 meetings, and 9.38% for Sherpa 2.0.2 on ES2004a with the speaker count given. No new result counts if it fails.

## Data

| Slice | Content | State |
|---|---|---|
| `meetings-ami` | All 16 AMI test meetings, 9 hours | Ready |
| `clean-en` | 200 LibriSpeech test-clean clips | Ready |
| `noisy-en` | 200 LibriSpeech test-other clips | Ready |
| `diar-wild` | 25 VoxConverse clips | Clips not chosen yet |
| `multilingual` | FLEURS in 4 languages | Clips not chosen yet |
| `audiolab-conversations` | Our own recordings | Not recorded, see [OWN_DATASET.md](OWN_DATASET.md) |

Everything is CC BY 4.0. A slice that isn't ready can't be scored.

## Writing a run

A run is two files.

`run.json` holds the `audio-bench-v1` fields: `host`, `model`, `dataset` (with the manifest's SHA-256), `training_overlap`, `cold_start_ms`, `metrics.memory`, `metrics.power` and `artifacts.per_clip_jsonl`. The per-clip file sits next to it or in a subfolder. Set `model.asr_id`, `model.diar_id` or both, depending on what ran.

The per-clip file has one JSON line per clip:

| Field | Needed for |
|---|---|
| `clip_id`, `audio_sha256`, `wall_time_s` | Every run |
| `ttft_ms` | Streaming models, otherwise `null` |
| `text` | Speech to text |
| `segments`: `start`, `end`, `speaker` | Speaker detection |
| `words`: `word`, `start`, `end`, `speaker` | cpWER, which counts words given to the wrong speaker |

```bash
.venv/bin/python score_audio_bench.py --run run.json --dataset-root ~/audio-bench-data > scored.json
```

Add `--allow-partial` for a short trial. The result then says `"complete": false`.

## How scores are computed

- **Speaker error (DER)** comes from `pyannote.metrics` 4.0.0 in three settings, as the mean over clips. Its 0.25 s collar is the total width, 0.125 s on each side. NIST's 0.25 s collar is twice as wide, so don't compare the two.
- **Error types and JER** use no collar and include overlapping speech.
- **More than 4 speakers** is reported separately, because some models stop at 4.
- **WER and cpWER** sum the errors over all clips after Whisper's text normalizer.
- **`hallucination_clips`** counts clips with more than twice the reference words plus five.

## Rules

- `training_overlap` is required for each model. The manifest records known cases: Sortformer's model cards list AMI, VoxConverse and LibriSpeech. A run that says otherwise is rejected.
- Compare memory only within the same kind of device.
- Phones leave `joules_per_audio_min` empty.

## Tests

```bash
.venv/bin/python -m unittest test_score_audio_bench
```

`test_moonshine_runner` runs the real Moonshine model. It also needs `moonshine-voice==0.1.6`, the `clean-en` clips and the model files:

```bash
MOONSHINE_MODEL_DIR=~/models/small-streaming-en AUDIO_BENCH_DATA=~/audio-bench-data \
  .venv/bin/python -m unittest test_moonshine_runner
```
