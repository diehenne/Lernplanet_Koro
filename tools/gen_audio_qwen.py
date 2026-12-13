"""Erzeugt alle Sprach-Bausteine für Lernplanet Koro mit Qwen3-TTS (lokal, Open Source).

Nutzt eine gewählte Referenzstimme (Standard: tools/voice-samples/07_erzaehler_sanft.wav)
mit dem Qwen3-TTS-1.7B-Base-Modell (ICL Voice Cloning), damit alle 407 Bausteine
eine einheitliche, warme und kinderfreundliche Stimme haben.

Aufruf:
  tools/.venv-tts/bin/python tools/gen_audio_qwen.py [--test] [--force]
"""
import argparse
import json
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

import mlx.core as mx
import numpy as np
import soundfile as sf
from mlx_audio.tts.utils import load_model
from mlx_audio.utils import load_audio

ROOT = Path(__file__).resolve().parent.parent
CORPUS_PATH = ROOT / "tools" / ".cache" / "corpus.json"
STAGE_DIR = ROOT / "tools" / ".cache" / "audio_qwen"
OUT_DIR = ROOT / "public" / "audio"
FFMPEG = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"

MODEL_ID = "mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16"
DEFAULT_REF_WAV = ROOT / "tools" / "voice-samples" / "07_erzaehler_sanft.wav"
DEFAULT_REF_TEXT = (
    "Willkommen im Plus-Wald! Ich bin Moosli, ein kleiner Koro. "
    "Super gemacht, das war richtig! Drei plus fünf gleich acht."
)

TRIM_FILTER = (
    "silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.015,"
    "areverse,"
    "silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.015,"
    "areverse"
)


def prepare_text(key: str, text: str) -> str:
    t = text.strip()
    if key == "op_was":
        return "was?"
    if t and t[-1] not in ".!?":
        return t + "."
    return t


def normalize_audio(audio: np.ndarray, sr: int, target_rms: float = 0.13) -> np.ndarray:
    """Entfernt grobe Stille, normalisiert die Lautstärke gleichmäßig und setzt weiche Fades."""
    if audio.size == 0:
        return audio
    # DC-Offset entfernen
    audio = audio - float(np.mean(audio))
    # RMS über hörbare Stellen berechnen (damit kurze Wörter gleich laut wie lange Sätze sind)
    active = audio[np.abs(audio) > 0.012]
    rms = float(np.sqrt(np.mean(active * active))) if active.size > 100 else float(np.sqrt(np.mean(audio * audio)))
    if rms > 1e-5:
        gain = min(target_rms / rms, 8.0)
        audio = audio * gain
    # Sanfter Limiter gegen Clipping
    peak = float(np.max(np.abs(audio)))
    if peak > 0.88:
        audio = audio * (0.88 / peak)
    # 8 ms Fade-in / Fade-out gegen Knacken beim Aneinanderreihen
    fade = min(int(sr * 0.008), audio.size // 4)
    if fade > 1:
        ramp = np.linspace(0.0, 1.0, fade, dtype=np.float32)
        audio[:fade] *= ramp
        audio[-fade:] *= ramp[::-1]
    return audio.astype(np.float32)


def wav_to_mp3(audio: np.ndarray, sr: int, dst: Path) -> float:
    """Trimmt Stille, kodiert als 56k-Mono-MP3 und gibt die finale Dauer in Sekunden zurück."""
    with tempfile.TemporaryDirectory() as tmp:
        wav_in = Path(tmp) / "in.wav"
        wav_trim = Path(tmp) / "trim.wav"
        sf.write(wav_in, audio, sr)
        subprocess.run(
            [FFMPEG, "-y", "-loglevel", "error", "-i", str(wav_in), "-af", TRIM_FILTER, str(wav_trim)],
            check=True,
        )
        trimmed, tsr = sf.read(wav_trim, dtype="float32")
        if trimmed.size == 0:
            return 0.0
        trimmed = normalize_audio(trimmed, tsr)
        sf.write(wav_trim, trimmed, tsr)
        subprocess.run(
            [
                FFMPEG, "-y", "-loglevel", "error",
                "-i", str(wav_trim),
                "-ac", "1", "-ar", "24000", "-b:a", "56k",
                str(dst),
            ],
            check=True,
        )
        return len(trimmed) / tsr


def synthesize_one(model, ref_audio, ref_text: str, key: str, raw_text: str, dst: Path) -> float:
    prompt = prepare_text(key, raw_text)
    char_len = max(1, len(raw_text))
    # 12.5 Hz Tokens -> großzügige, aber sichere Obergrenze gegen Endlosschleifen
    max_tokens = max(56, min(600, int(char_len * 3.8) + 45))
    min_dur = max(0.20, char_len * 0.025)
    max_dur = max(2.4, char_len * 0.17 + 1.8)

    best_dur = 0.0
    for attempt in range(4):
        mx.random.seed(1000 + abs(hash(key)) % 100000 + attempt * 97)
        temp = 0.45 if attempt == 0 else 0.55
        results = list(
            model.generate(
                text=prompt,
                ref_audio=ref_audio,
                ref_text=ref_text,
                lang_code="German",
                temperature=temp,
                max_tokens=max_tokens,
                repetition_penalty=1.5,
            )
        )
        if not results:
            continue
        audio = np.concatenate([np.array(r.audio, dtype=np.float32) for r in results])
        sr = results[0].sample_rate
        dur = wav_to_mp3(audio, sr, dst)
        best_dur = dur
        if min_dur <= dur <= max_dur:
            return dur
        print(f"    [Retry {attempt + 1}] {key} ('{raw_text}'): Dauer {dur:.2f}s außerhalb [{min_dur:.2f}, {max_dur:.2f}]")
    return best_dur


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--ref", type=Path, default=DEFAULT_REF_WAV)
    parser.add_argument("--ref-text", type=str, default=DEFAULT_REF_TEXT)
    parser.add_argument("--test", action="store_true", help="Nur 6 repräsentative Test-Bausteine erzeugen")
    parser.add_argument("--force", action="store_true", help="Vorhandene Bausteine im Staging-Ordner neu erzeugen")
    args = parser.parse_args()

    corpus: dict[str, str] = json.loads(CORPUS_PATH.read_text(encoding="utf-8"))
    STAGE_DIR.mkdir(parents=True, exist_ok=True)

    print(f"Lade Base-Modell: {MODEL_ID} ...")
    model = load_model(MODEL_ID)
    ref_audio = load_audio(str(args.ref), sample_rate=model.sample_rate)

    if args.test:
        test_keys = ["n3", "n5", "op_plus", "op_gleich", "op_was", "f_a003bff2"]
        test_dir = ROOT / "tools" / "voice-samples" / "clone-test"
        test_dir.mkdir(parents=True, exist_ok=True)
        for k in test_keys:
            dst = test_dir / f"{k}.mp3"
            dur = synthesize_one(model, ref_audio, args.ref_text, k, corpus[k], dst)
            print(f"  Test {k} ('{corpus[k]}'): {dur:.2f}s -> {dst.name}")
        # Kombinierten Beispielsatz zum Probehören bauen: "3 + 5 = ?"
        parts = [test_dir / f"{k}.mp3" for k in ["n3", "op_plus", "n5", "op_gleich", "op_was"]]
        concat_txt = test_dir / "concat.txt"
        concat_txt.write_text("\n".join(f"file '{p.name}'" for p in parts), encoding="utf-8")
        subprocess.run(
            [FFMPEG, "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(concat_txt),
             "-ac", "1", "-ar", "24000", "-b:a", "56k", str(test_dir / "test_3_plus_5.mp3")],
            check=True,
        )
        print("Test-Kombination gespeichert:", test_dir / "test_3_plus_5.mp3")
        return

    items = list(corpus.items())
    todo = [(k, t) for k, t in items if args.force or not (STAGE_DIR / f"{k}.mp3").exists()]
    print(f"{len(todo)} von {len(items)} Bausteinen zu erzeugen ...")

    t0 = time.time()
    for idx, (key, text) in enumerate(todo, 1):
        dst = STAGE_DIR / f"{key}.mp3"
        dur = synthesize_one(model, ref_audio, args.ref_text, key, text, dst)
        if idx % 20 == 0 or idx == len(todo):
            elapsed = time.time() - t0
            rate = idx / max(elapsed, 0.1)
            eta = (len(todo) - idx) / max(rate, 1e-4)
            print(f"  [{idx}/{len(todo)}] {key} ({dur:.2f}s) – {rate:.2f} Clips/s, Rest ca. {eta / 60:.1f} min", flush=True)

    # Vollständigkeit prüfen und sauber nach public/audio/ übernehmen
    missing = [k for k in corpus if not (STAGE_DIR / f"{k}.mp3").exists()]
    if missing:
        raise SystemExit(f"FEHLER: {len(missing)} Bausteine fehlen: {missing[:10]}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for stale in OUT_DIR.glob("*.mp3"):
        if stale.stem not in corpus:
            stale.unlink()
    for key in corpus:
        shutil.copy2(STAGE_DIR / f"{key}.mp3", OUT_DIR / f"{key}.mp3")

    total_kb = sum(p.stat().st_size for p in OUT_DIR.glob("*.mp3")) / 1024
    print(f"Fertig! {len(corpus)} MP3s nach {OUT_DIR} kopiert ({total_kb / 1024:.2f} MB) in {(time.time() - t0) / 60:.1f} min.")


if __name__ == "__main__":
    main()
