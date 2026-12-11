#!/usr/bin/env python3
"""Generates the timer sound effects in assets/sounds/ from synthesized tones.

No downloaded audio is used: every sample is computed here, so the files carry no
third-party license. Standard library only. Run from the project root:

    python3 scripts/generate-sounds.py

Output: mono 16-bit PCM WAV at 22.05 kHz (WAV rather than AAC/m4a because AAC adds
~50 ms of encoder priming silence, which would make the tap click lag behind the touch).
"""

import math
import struct
import wave
from pathlib import Path

SAMPLE_RATE = 22050
OUT_DIR = Path(__file__).resolve().parent.parent / "assets" / "sounds"


def write_wav(name: str, samples: list[float]) -> None:
    peak = max(abs(s) for s in samples) or 1.0
    frames = b"".join(struct.pack("<h", int(s / peak * 0.8 * 32767)) for s in samples)
    path = OUT_DIR / name
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(SAMPLE_RATE)
        wav.writeframes(frames)
    print(f"{path.relative_to(OUT_DIR.parent.parent)}: {path.stat().st_size} bytes")


def tap() -> list[float]:
    """A soft, short wooden-ish click: a low sine with a fast pitch drop and decay."""
    duration = 0.04
    n = int(SAMPLE_RATE * duration)
    out = []
    phase = 0.0
    for i in range(n):
        t = i / SAMPLE_RATE
        freq = 900 * math.exp(-t * 40) + 500  # quick downward chirp, 1400 -> ~600 Hz
        phase += 2 * math.pi * freq / SAMPLE_RATE
        attack = min(1.0, t / 0.002)  # 2 ms fade-in avoids a hard pop
        decay = math.exp(-t * 110)
        out.append(math.sin(phase) * attack * decay)
    return out


def done() -> list[float]:
    """A gentle two-note bell (E6 then A6), each with soft harmonics and a long decay."""
    duration = 1.3
    n = int(SAMPLE_RATE * duration)
    notes = [(0.0, 1318.5), (0.16, 1760.0)]  # (start time s, fundamental Hz)
    partials = [(1.0, 1.0), (2.0, 0.25), (3.0, 0.08)]  # (frequency ratio, amplitude)
    out = []
    for i in range(n):
        t = i / SAMPLE_RATE
        value = 0.0
        for start, freq in notes:
            local = t - start
            if local < 0:
                continue
            attack = min(1.0, local / 0.005)
            for ratio, amp in partials:
                decay = math.exp(-local * (3.2 + ratio * 1.5))
                value += math.sin(2 * math.pi * freq * ratio * local) * amp * attack * decay
        fade_out = min(1.0, (duration - t) / 0.05)  # end exactly at silence
        out.append(value * fade_out)
    return out


if __name__ == "__main__":
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    write_wav("tap.wav", tap())
    write_wav("done.wav", done())
