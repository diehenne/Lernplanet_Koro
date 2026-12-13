"""Erzeugt 4 kinderfreundliche deutsche Hörproben mit Qwen3-TTS (VoiceDesign, lokal auf Apple Silicon).

Aufruf: tools/.venv-tts/bin/python tools/gen_voice_samples.py
"""
from pathlib import Path
import numpy as np
import soundfile as sf
from mlx_audio.tts.utils import load_model

OUT_DIR = Path(__file__).resolve().parent / "voice-samples"
OUT_DIR.mkdir(parents=True, exist_ok=True)

MODEL_ID = "mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-bf16"

SAMPLE_TEXT = (
    "Willkommen im Plus-Wald! Ich bin Moosli, ein kleiner Koro. "
    "Super gemacht, das war richtig! Drei plus fünf gleich acht."
)

VOICES = [
    (
        "05_erzaehler_maerchenonkel",
        "A cozy, warm, slightly deeper German male storybook narrator voice like a beloved children's audiobook reader. Gentle smiling tone, comforting, clear and unhurried.",
    ),
    (
        "06_erzaehler_abenteuer",
        "A friendly, upbeat young-to-mid German male adventure host voice with a warm smile, lively and encouraging energy, clear pronunciation, welcoming for children.",
    ),
    (
        "07_erzaehler_sanft",
        "A very gentle, kind, patient German male voice with soft warmth, smiling calmly, crystal-clear German articulation and friendly, reassuring tone for kids.",
    ),
    (
        "08_erzaehler_froehlich",
        "A cheerful, lighthearted German male children's show presenter voice, warm mid-range pitch, playful smiling cadence, enthusiastic yet calm and clear.",
    ),
]

print(f"Lade Modell: {MODEL_ID} ...")
model = load_model(MODEL_ID)

for name, instruct in VOICES:
    wav_path = OUT_DIR / f"{name}.wav"
    print(f"Erzeuge {name} ...")
    results = list(
        model.generate_voice_design(
            text=SAMPLE_TEXT,
            language="German",
            instruct=instruct,
            temperature=0.65,
        )
    )
    audio = np.concatenate([np.array(r.audio, dtype=np.float32) for r in results])
    sr = results[0].sample_rate
    sf.write(wav_path, audio, sr)
    print(f"  -> gespeichert: {wav_path} ({len(audio) / sr:.1f} s, {sr} Hz)")

print("Fertig! Alle Hörproben liegen in:", OUT_DIR)
