"""Generate librosa reference values for the LibrosaFeatures C++ parity tests.

Usage (from packages/audio-studio):
    uv run --no-project --python 3.11 --with-requirements scripts/librosa-parity/requirements.txt \
        python scripts/librosa-parity/generate_fixtures.py

Writes cpp/tests/librosa-fixtures/<name>.expected (and the synthetic WAV).
Format: one feature per line, "<key> <count> <v1> <v2> ...".
Inputs are 16 kHz mono int16 WAVs so C++ and librosa read identical samples.
"""

from __future__ import annotations

import os

import librosa
import numpy as np
import soundfile as sf

HERE = os.path.dirname(os.path.abspath(__file__))
PKG = os.path.abspath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(PKG, "cpp", "tests", "librosa-fixtures")
ASSETS = os.path.join(PKG, "test-assets")

SR = 16000
# A typical "classifier" recipe: 25 ms window, 10 ms hop, 1024-point FFT.
N_FFT = 1024
HOP = 160
WIN = 400
N_MFCC = 40
N_MELS = 128
N_CHROMA = 12
N_BANDS = 7
FMIN_CONTRAST = 100.0


def synthetic() -> np.ndarray:
    """2 s: detuned A4 (+20 cents), then a C major chord, int16-quantized."""
    t = np.arange(SR) / SR
    a4 = 0.4 * np.sin(2 * np.pi * 440.0 * 2 ** (20 / 1200) * t)
    chord = sum(0.2 * np.sin(2 * np.pi * f * t) for f in (261.63, 329.63, 392.0))
    y = np.concatenate([a4, chord])
    return np.round(y * 32767).astype(np.int16)


def features(y: np.ndarray) -> dict[str, np.ndarray]:
    stft_mag = np.abs(librosa.stft(y, n_fft=N_FFT, hop_length=HOP, win_length=WIN))
    tuning_stft = librosa.estimate_tuning(S=stft_mag, sr=SR, n_fft=N_FFT, bins_per_octave=N_CHROMA)
    mfcc = librosa.feature.mfcc(
        y=y, sr=SR, n_mfcc=N_MFCC, n_fft=N_FFT, hop_length=HOP, win_length=WIN, window="hann"
    )
    mel = librosa.feature.melspectrogram(
        y=y, sr=SR, n_fft=N_FFT, hop_length=HOP, win_length=WIN, window="hann", n_mels=N_MELS
    )
    chroma = librosa.feature.chroma_stft(S=stft_mag, sr=SR, n_chroma=N_CHROMA, hop_length=HOP)
    contrast = librosa.feature.spectral_contrast(
        S=stft_mag, sr=SR, n_fft=N_FFT, hop_length=HOP, n_bands=N_BANDS, fmin=FMIN_CONTRAST
    )
    tuning_cqt = librosa.estimate_tuning(y=y, sr=SR, bins_per_octave=36)
    chroma_cqt = librosa.feature.chroma_cqt(y=y, sr=SR)
    tonnetz = librosa.feature.tonnetz(y=y, sr=SR)
    # Non-default parameters exposed by extractLibrosaFeatures.
    mel_band = librosa.feature.melspectrogram(
        y=y, sr=SR, n_fft=N_FFT, hop_length=HOP, win_length=WIN, n_mels=64, fmin=300.0, fmax=6000.0
    )
    mfcc_band = librosa.feature.mfcc(
        y=y, sr=SR, n_mfcc=13, n_fft=N_FFT, hop_length=HOP, win_length=WIN, n_mels=40,
        fmin=300.0, fmax=6000.0,
    )
    contrast_q = librosa.feature.spectral_contrast(
        S=stft_mag, sr=SR, n_fft=N_FFT, hop_length=HOP, n_bands=N_BANDS, fmin=FMIN_CONTRAST,
        quantile=0.05,
    )
    # A high quantile makes each band's peak/valley quantile index clamp to its bin count.
    contrast_q99 = librosa.feature.spectral_contrast(
        S=stft_mag, sr=SR, n_fft=N_FFT, hop_length=HOP, n_bands=N_BANDS, fmin=FMIN_CONTRAST,
        quantile=0.99,
    )
    # hop 1024 with 5 octaves triggers librosa's early downsampling.
    tonnetz_custom = librosa.feature.tonnetz(y=y, sr=SR, hop_length=1024, n_octaves=5)
    # n_mfcc > n_mels: librosa returns n_mels coefficients.
    mfcc_wide = librosa.feature.mfcc(
        y=y, sr=SR, n_mfcc=40, n_fft=N_FFT, hop_length=HOP, win_length=WIN, n_mels=32
    )
    return {
        "num_samples": np.array([len(y)]),
        "mfcc40_nmels32_mean": mfcc_wide.mean(axis=1),
        "mel_fmin300_fmax6000_mean": mel_band.mean(axis=1),
        "mfcc13_fmin300_fmax6000_mean": mfcc_band.mean(axis=1),
        "contrast_q005_mean": contrast_q.mean(axis=1),
        "contrast_q099_mean": contrast_q99.mean(axis=1),
        "tonnetz_hop1024_oct5_mean": tonnetz_custom.mean(axis=1),
        "tonnetz_hop1024_oct5_frames": np.array([tonnetz_custom.shape[1]]),
        "mfcc_frame10": mfcc[:, 10],
        "tonnetz_frame3": tonnetz[:, 3],
        "tonnetz_frames": np.array([tonnetz.shape[1]]),
        "stft_frames": np.array([stft_mag.shape[1]]),
        "stft_mag_mean": stft_mag.mean(axis=1),
        "tuning_stft": np.array([tuning_stft]),
        "mel_mean": mel.mean(axis=1),
        "mfcc_mean": mfcc.mean(axis=1),
        "chroma_stft_mean": chroma.mean(axis=1),
        "contrast_mean": contrast.mean(axis=1),
        "tuning_cqt": np.array([tuning_cqt]),
        "chroma_cqt_mean": chroma_cqt.mean(axis=1),
        "tonnetz_mean": tonnetz.mean(axis=1),
    }


def write_expected(name: str, values: dict[str, np.ndarray]) -> None:
    path = os.path.join(OUT, f"{name}.expected")
    with open(path, "w") as f:
        f.write(f"# librosa {librosa.__version__} numpy {np.__version__}\n")
        for key, arr in values.items():
            flat = np.asarray(arr, dtype=np.float64).ravel()
            f.write(f"{key} {flat.size} " + " ".join(repr(float(v)) for v in flat) + "\n")
    print(f"wrote {path}")


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    synth_path = os.path.join(OUT, "synthetic_tones_16k.wav")
    sf.write(synth_path, synthetic(), SR, subtype="PCM_16")

    inputs = {
        "jfk": os.path.join(ASSETS, "jfk.wav"),
        "recorder_hello_world": os.path.join(ASSETS, "recorder_hello_world.wav"),
        "synthetic_tones_16k": synth_path,
    }
    for name, path in inputs.items():
        y, sr = librosa.load(path, sr=None, mono=True)
        assert sr == SR, f"{path} must be {SR} Hz, got {sr}"
        write_expected(name, features(y))


if __name__ == "__main__":
    main()
