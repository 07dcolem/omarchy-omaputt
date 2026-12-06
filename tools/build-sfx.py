#!/usr/bin/python3
"""Write the eight OmaPutt effects as deterministic 16-bit mono WAVs.

Recipes follow the original synthesized set: putt, wall, sand, splash, cup, tick, honk, cheer.
Noise comes from a fixed LCG, not the process random source. Run from the repo:

    /usr/bin/python3 tools/build-sfx.py
"""
import math
import struct
import wave
from pathlib import Path

RATE = 22050
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "sounds"


def lcg(seed):
    state = seed & 0xFFFFFFFF

    def nxt():
        nonlocal state
        state = (1664525 * state + 1013904223) & 0xFFFFFFFF
        return (state / 4294967296.0) * 2.0 - 1.0

    return nxt


def env(i, n, attack, release):
    t = i / RATE
    dur = n / RATE
    if t < attack:
        return t / attack if attack else 1.0
    if t > dur - release:
        left = dur - t
        return max(0.0, left / release) if release else 0.0
    return 1.0


def lowpass(samples, cutoff):
    # One-pole. cutoff is Hz.
    a = math.exp(-2.0 * math.pi * cutoff / RATE)
    y = 0.0
    out = []
    for x in samples:
        y = (1.0 - a) * x + a * y
        out.append(y)
    return out


def tone(freq_at, seconds, kind, peak, seed=1):
    n = int(RATE * seconds)
    noise = lcg(seed)
    out = []
    phase = 0.0
    for i in range(n):
        t = i / RATE
        freq = max(40.0, freq_at(t))
        phase += 2.0 * math.pi * freq / RATE
        if kind == "sine":
            s = math.sin(phase)
        elif kind == "triangle":
            p = (phase / (2.0 * math.pi)) % 1.0
            s = 4.0 * abs(p - 0.5) - 1.0
        else:
            s = noise()
        out.append(s * peak * env(i, n, 0.008, 0.03))
    return out


def mix(into, extra, gain=1.0):
    if len(extra) > len(into):
        into.extend([0.0] * (len(extra) - len(into)))
    for i, s in enumerate(extra):
        into[i] += s * gain


def normalize(samples, peak=0.85):
    m = max(1e-9, max(abs(s) for s in samples))
    scale = peak / m
    return [max(-1.0, min(1.0, s * scale)) for s in samples]


def write_wav(name, samples, peak=0.85):
    OUT.mkdir(exist_ok=True)
    path = OUT / name
    data = normalize(samples, peak)
    with wave.open(str(path), "w") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(RATE)
        frames = b"".join(struct.pack("<h", int(max(-32767, min(32767, s * 32767)))) for s in data)
        handle.writeframes(frames)
    return path


def build():
    putt = tone(lambda t: 210 - (210 - 90) * min(1.0, t / 0.14), 0.16, "sine", 0.55, 2)
    puff = lowpass(tone(lambda t: 420, 0.09, "noise", 0.9, 7), 900)
    mix(putt, puff, 0.35)

    wall = tone(lambda t: 280 * (120 / 280) ** min(1.0, t / 0.08), 0.10, "triangle", 0.6, 3)

    sand = lowpass(tone(lambda t: 180, 0.18, "noise", 0.8, 11), 700)

    splash_n = int(RATE * 0.32)
    noise = lcg(13)
    splash = []
    for i in range(splash_n):
        t = i / RATE
        cut = 1800 * (240 / 1800) ** min(1.0, t / 0.28)
        splash.append(noise())
    splash = lowpass(splash, 700)
    for i in range(splash_n):
        splash[i] *= env(i, splash_n, 0.01, 0.08) * (1.0 - 0.65 * (i / splash_n))

    cup = []
    for idx, freq in enumerate((523, 659, 784, 1046)):
        note = tone(lambda t, f=freq: f, 0.22, "sine", 0.45, 20 + idx)
        delay = int(RATE * 0.07 * idx)
        padded = [0.0] * delay + note
        mix(cup, padded, 1.0)

    tick = tone(lambda t: 740, 0.05, "sine", 0.4, 5)

    # Short original squeak. Two falling partials plus a tiny beak click.
    honk_n = int(RATE * 0.16)
    honk_noise = lcg(29)
    honk = []
    phase = 0.0
    phase2 = 0.0
    for i in range(honk_n):
        t = i / RATE
        freq = 520 - (520 - 310) * min(1.0, t / 0.14)
        phase += 2.0 * math.pi * freq / RATE
        phase2 += 2.0 * math.pi * freq * 1.5 / RATE
        sample = 0.72 * math.sin(phase) + 0.2 * math.sin(phase2)
        if t < 0.012:
            sample += 0.18 * honk_noise()
        honk.append(sample * 0.42 * env(i, honk_n, 0.006, 0.04))

    names = {
        "putt.wav": putt,
        "wall.wav": wall,
        "sand.wav": sand,
        "splash.wav": splash,
        "cup.wav": cup,
        "tick.wav": tick,
    }
    for name, samples in names.items():
        path = write_wav(name, samples)
        print(path.name, path.stat().st_size)
    honk_path = write_wav("honk.wav", honk, 0.34)
    print(honk_path.name, honk_path.stat().st_size)

    # Short original sting. Two rising sines and a tiny noise tick. Not the cup chime.
    cheer_n = int(RATE * 0.18)
    cheer_noise = lcg(41)
    cheer = []
    phase = 0.0
    phase2 = 0.0
    for i in range(cheer_n):
        t = i / RATE
        freq = 660 + (990 - 660) * min(1.0, t / 0.12)
        phase += 2.0 * math.pi * freq / RATE
        phase2 += 2.0 * math.pi * (freq * 1.5) / RATE
        sample = 0.62 * math.sin(phase) + 0.22 * math.sin(phase2)
        if t < 0.01:
            sample += 0.16 * cheer_noise()
        cheer.append(sample * 0.4 * env(i, cheer_n, 0.004, 0.05))
    cheer_path = write_wav("cheer.wav", cheer, 0.4)
    print(cheer_path.name, cheer_path.stat().st_size)


if __name__ == "__main__":
    build()
