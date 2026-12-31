# Speech-to-text benchmark

Compares the speech recognition engines of AudioLab on real devices. The [docs page](https://deeeed.github.io/audiolab/docs/performance/speech-to-text/) is built from the receipts in `results/`.

It reuses the `clean-en` clips and the punctuation scorer of [`../audio-bench`](../audio-bench/README.md) and adds app runs, a publication check and receipts.

| File | Purpose |
|---|---|
| `manifest.json` | 200 LibriSpeech test-clean clips with checksums, lengths and texts |
| `engines.json` | Every engine with its model files, checksums and published word error rate |
| `rerun.sh` | Runs the benchmark on this Mac, in Chrome or on a phone |
| `run_phone.py` | Drives a phone over USB, one app launch per engine |
| `stt.py` | Scores, publishes and checks receipts |
| `comparison.json` | The newest numbers per device, written by `publish`, shown in the app |
| `sanity.py` | The check between a run and publication |

## Run it

Nothing runs on a schedule. The first run downloads the audio and models to `~/.cache/audiolab-stt-bench`. Audio never goes into git.

```bash
./rerun.sh host
./rerun.sh web
./rerun.sh android SERIAL
./rerun.sh ios UDID
```

`host` needs the TinyASR command line tool: run `packages/tinyasr.rn/setup.sh`, then `packages/tinyasr.rn/scripts/build-host-tool.sh`.

Phones need a release build of `apps/playground` that knows its commit:

```bash
export EXPO_PUBLIC_GIT_COMMIT=$(git rev-parse HEAD) EXPO_PUBLIC_GIT_DIRTY=0
```

Each engine gets its own app launch, after five minutes of rest. The receipt records whether the phone was charging. For another app variant, set `STT_BENCH_APP` to its ID and `STT_BENCH_SCHEME` to its link scheme.

## Publish

```bash
PY=~/.cache/audiolab-stt-bench/venv/bin/python
$PY stt.py score runs/RUN/*.raw.json          # add --apk app-release.apk for Android
$PY stt.py publish runs/RUN/*.scored.json
$PY stt.py verify --base origin/main
```

A run is published only if:

- every clip ran on the pinned audio, in a release build from a clean commit, on a real device
- word errors are within 1.5 points of the reference
- no invented first word, such as "Yeah", appears in more than 2 clips, and invented first words appear in at most 5% of clips
- no transcript is empty after normalizing, so `[noise]` and `...` count as empty. The one approved exception is clip `672-122797-0049` ("SQUEAK SQUEAK") in whole-clip file runs of Moonshine small and medium. Both of its words count as errors

The limits were set before the first run was scored. Don't loosen them to pass a run.

Receipts never change. Each carries a hash of its content, `publish` never overwrites a file, and `verify` finds edits and removals. For a correction, publish a new run.

## Good to know

- **Moonshine 0.1.6 needs a new transcriber for every clip.** One reused transcriber started 6 of 50 clips with a "Yeah" nobody said, and the check rejected the run.
- **Speed is withheld on a busy computer**: a load above 0.35 per core at the start, or other programs using more than 0.15 of the cores during the run. In Chrome, that measurement starts when the cooldown ends.
- **Parakeet MLX needs a Python with `parakeet-mlx`.** Pass it to `rerun.sh host` as `--parakeet-mlx-python`. Without it, name the other engines with `--engine`.
- **Parakeet TDT loads as `zipformer2` on phones.** `sherpa-onnx.rn` 3.1.2 gives `nemo_transducer` a single CTC file there. `sherpa-onnx.rn` 3.1.3 loads it as `nemo_transducer`, but the app still passes `zipformer2`.
- **Speeds in the app are measured from JavaScript**, so they include the bridge, as in a real app.
- **Moonshine on web runs other models.** The package maps `small-streaming` to tiny and `medium-streaming` to base, so web receipts name those.
- **The small Sherpa Zipformer (`en-20M-2023-02-17`) is not in the list.** With the published ONNX files, it gets the first word wrong in most clips: 19.6% word errors against 3.94% published, with sherpa-onnx 1.13.8 and 2.0.4, in INT8 and FP32.
- **Moonshine base in Chrome, whole clip, has no published result.** In 3 of 5 runs it returned nothing for one of two short clips (`8555-292519-0002`, `672-122797-0049`), and the check rejects those.
- **Moonshine has two modes.** By default it cuts audio at pauses, which costs accuracy on these clips. Its published figure is for whole clips, so only the whole-clip run is held against it. A receipt records the options that ran, and `score` refuses it when they differ from `engines.json`.
- **The Moonshine build on PyPI lacks the fixes of `@siteed/moonshine.rn`.** Pass `--moonshine-library` to `rerun.sh host` with a `libmoonshine.dylib` built from the pinned source plus `packages/moonshine.rn/patches`.

## Test

```bash
$PY -m unittest test_stt
node --test web_sampling.test.mjs
```
