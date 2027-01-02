# Third-party notices

The code in this package is MIT licensed. It contains or downloads the following work of others.

## TinyASR

<https://github.com/dkaraush/tinyasr>, licensed under the [Apache License 2.0](licenses/TinyASR-Apache-2.0.txt).

- Compiled without changes into the iOS, Android and web binaries, at the commit in `package.json` under `tinyasrCommit`.
- `cpp/include/tinyasr.h` and `cpp/include/tinylid.h` are copies of its headers.
- The model files that `TINYASR_MODEL_PACKS` and the other catalog entries link to have the same license. The package does not contain them. The English file `en.tzf.gz` also contains TinyASR's own punctuation model. Keep this notice if you ship them with your app.

## Training data: YODAS v3

The TinyASR models were trained mainly on [YODAS v3](https://huggingface.co/datasets/espnet/yodas3) by ESPnet, licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). It is a corpus of Creative Commons YouTube audio. Its dataset card attributes each source. The package contains no audio from it.

The Uzbek model was trained together with [kotib.ai](https://kotib.ai/).

## Silero VAD

<https://github.com/snakers4/silero-vad>, licensed under the [MIT License](licenses/Silero-VAD-MIT.txt). TinyASR contains the code that runs it. The model file `silero_vad.onnx` is a separate download.
