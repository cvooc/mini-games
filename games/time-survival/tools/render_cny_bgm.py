"""
Synthesize three warm, seamlessly loopable stereo 44.1kHz 16-bit WAV arrangements
of 100% PUBLIC DOMAIN Chinese New Year / festive classics for 《守卫新年大作战》:

1. bgm_home.wav   — 《彩云追月》 (Colorful Clouds Chasing the Moon, Ren Guang 1935, d. 1941)
                    Moonlit lantern-night Guzheng + warm Dizi flute + wind chimes.
2. bgm_battle.wav — 《金蛇狂舞》 (Dance of the Golden Snake, Nie Er 1934, d. 1935; from folk tune 倒八板)
                    Festive New Year Dizi + Pipa/Guzheng + Tanggu drum + Bangzi + Xiao-Luo/Cymbals.
3. bgm_boss.wav   — 《金蛇狂舞·急板鼓乐》 (Energetic rapid percussion celebration variation)

Every melody is firmly in the Public Domain (composers died 85–90+ years ago) and
every audio sample is freshly generated locally with zero third-party recordings.
"""
import math
import os
import wave
from pathlib import Path
import numpy as np

SR = 44100
OUT_DIR = Path(r"D:\workspace\github\mini-games\games\time-survival\unity\time-survival\Assets\Resources\Audio")

# Note name -> Hz (A4 = 440Hz, equal temperament)
SEMI = {
    "C": -9, "C#": -8, "Db": -8, "D": -7, "D#": -6, "Eb": -6,
    "E": -5, "F": -4, "F#": -3, "Gb": -3, "G": -2, "G#": -1, "Ab": -1,
    "A": 0, "A#": 1, "Bb": 1, "B": 2,
}

def note_hz(name: str) -> float:
    if not name or name == "-":
        return 0.0
    if len(name) >= 2 and name[1] in ("#", "b"):
        pc, octv = name[:2], int(name[2:])
    else:
        pc, octv = name[0], int(name[1:])
    semi = SEMI[pc] + (octv - 4) * 12
    return 440.0 * (2.0 ** (semi / 12.0))


def karplus_strong_pluck(freq: float, dur: float, brightness: float = 0.52, decay: float = 0.996, rng=None) -> np.ndarray:
    """Physical-modeled Guzheng / Pipa plucked string using vectorized Karplus-Strong synthesis."""
    n = max(64, int(dur * SR))
    if freq <= 20.0:
        return np.zeros(n, dtype=np.float32)
    if rng is None:
        rng = np.random.default_rng(int(freq * 100) & 0xFFFF)
    period = max(2, int(round(SR / freq)))
    # Warm excitation burst blended with a little filtered sine for silk-string body
    burst = rng.uniform(-1.0, 1.0, period).astype(np.float32)
    # One-pole lowpass shaping for natural wood/silk attack
    for i in range(1, period):
        burst[i] = brightness * burst[i] + (1.0 - brightness) * burst[i - 1]
    t_seed = np.arange(period, dtype=np.float32) / period
    burst = burst * 0.72 + np.sin(2.0 * np.pi * t_seed) * 0.28

    out = np.zeros(n, dtype=np.float32)
    buf = burst.copy()
    idx = 0
    for i in range(n):
        nxt = (idx + 1) % period
        val = buf[idx]
        out[i] = val
        buf[idx] = decay * (0.5 * (val + buf[nxt]))
        idx = nxt

    # Soft attack + gentle tail fade to avoid clicks
    fade_in = min(n, int(0.003 * SR))
    fade_out = min(n, int(0.03 * SR))
    if fade_in > 1:
        out[:fade_in] *= np.linspace(0.0, 1.0, fade_in, dtype=np.float32)
    if fade_out > 1:
        out[-fade_out:] *= np.linspace(1.0, 0.0, fade_out, dtype=np.float32)
    return out


def synth_dizi(freq: float, dur: float, vibrato_hz: float = 5.4, vibrato_depth: float = 0.0085, bright: float = 0.5, rng=None) -> np.ndarray:
    """Warm Chinese bamboo flute (Dizi) with airy onset, membrane shimmer (dimo), and singing vibrato."""
    n = max(64, int(dur * SR))
    if freq <= 20.0:
        return np.zeros(n, dtype=np.float32)
    if rng is None:
        rng = np.random.default_rng(int(freq * 13) & 0xFFFF)
    t = np.arange(n, dtype=np.float32) / SR
    # Delayed gentle vibrato like a real flutist
    vib_env = np.clip((t - 0.07) / 0.16, 0.0, 1.0)
    inst_freq = freq * (1.0 + vibrato_depth * vib_env * np.sin(2.0 * np.pi * vibrato_hz * t))
    phase = 2.0 * np.pi * np.cumsum(inst_freq) / SR

    tone = (
        0.64 * np.sin(phase)
        + (0.18 + 0.10 * bright) * np.sin(2.0 * phase)
        + (0.06 + 0.05 * bright) * np.sin(3.0 * phase)
        + 0.025 * np.sin(4.0 * phase)
    )
    # Soft bamboo breath puff at note onset
    breath = rng.normal(0.0, 1.0, n).astype(np.float32)
    breath_env = np.exp(-t / 0.045) * 0.22 + 0.025
    # Simple moving-average smooth to turn white noise into airy breath
    kernel = np.ones(7, dtype=np.float32) / 7.0
    breath = np.convolve(breath, kernel, mode="same") * breath_env

    # Smooth ADSR envelope
    att = max(1, int(min(0.045, dur * 0.25) * SR))
    rel = max(1, int(min(0.065, dur * 0.30) * SR))
    env = np.ones(n, dtype=np.float32)
    env[:att] = np.sin(np.linspace(0.0, np.pi * 0.5, att, dtype=np.float32))
    env[-rel:] = np.cos(np.linspace(0.0, np.pi * 0.5, rel, dtype=np.float32))
    return ((tone + breath) * env).astype(np.float32)


def synth_tanggu(dur: float = 0.42, pitch_hi: float = 152.0, pitch_lo: float = 78.0, rng=None) -> np.ndarray:
    """Chinese festive big barrel drum (堂鼓)."""
    n = int(dur * SR)
    if rng is None:
        rng = np.random.default_rng(701)
    t = np.arange(n, dtype=np.float32) / SR
    f = pitch_lo + (pitch_hi - pitch_lo) * np.exp(-t / 0.045)
    ph = 2.0 * np.pi * np.cumsum(f) / SR
    body = np.sin(ph) * np.exp(-t / 0.16)
    head_snap = rng.normal(0.0, 1.0, n).astype(np.float32) * np.exp(-t / 0.018) * 0.32
    wood_res = np.sin(2.0 * np.pi * 245.0 * t) * np.exp(-t / 0.06) * 0.14
    out = body * 0.85 + head_snap + wood_res
    out[:24] *= np.linspace(0.0, 1.0, 24, dtype=np.float32)
    return out.astype(np.float32)


def synth_bangzi(dur: float = 0.11) -> np.ndarray:
    """Crisp wooden clapper / woodblock (梆子)."""
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float32) / SR
    sig = (
        0.60 * np.sin(2.0 * np.pi * 1120.0 * t) * np.exp(-t / 0.022)
        + 0.35 * np.sin(2.0 * np.pi * 2480.0 * t) * np.exp(-t / 0.012)
        + 0.15 * np.sin(2.0 * np.pi * 3810.0 * t) * np.exp(-t / 0.008)
    )
    return sig.astype(np.float32)


def synth_cymbal(dur: float = 0.36, small_gong: bool = False, rng=None) -> np.ndarray:
    """Shimmering festive Xiao-Luo (小锣) or bright brass cymbal accent."""
    n = int(dur * SR)
    if rng is None:
        rng = np.random.default_rng(911)
    t = np.arange(n, dtype=np.float32) / SR
    if small_gong:
        # Classic rising-pitch Chinese small opera gong "tai~"
        f = 540.0 + 135.0 * np.clip(t / 0.16, 0.0, 1.0)
        ph = 2.0 * np.pi * np.cumsum(f) / SR
        sig = (
            0.55 * np.sin(ph) * np.exp(-t / 0.24)
            + 0.26 * np.sin(ph * 1.49) * np.exp(-t / 0.17)
            + 0.18 * np.sin(ph * 2.13) * np.exp(-t / 0.12)
        )
        sig[:32] *= np.linspace(0.0, 1.0, 32, dtype=np.float32)
        return sig.astype(np.float32)
    noise = rng.normal(0.0, 1.0, n).astype(np.float32)
    # High-pass emphasize shimmer
    hp = np.diff(noise, prepend=0.0)
    shimmer = np.sin(2.0 * np.pi * 4120.0 * t) * 0.12 + np.sin(2.0 * np.pi * 6290.0 * t) * 0.08
    return ((hp * 0.38 + shimmer) * np.exp(-t / 0.14)).astype(np.float32)


def synth_chime(freq: float, dur: float = 1.4) -> np.ndarray:
    """Delicate pentatonic glass/jade wind chime."""
    n = int(dur * SR)
    t = np.arange(n, dtype=np.float32) / SR
    sig = (
        0.70 * np.sin(2.0 * np.pi * freq * t) * np.exp(-t / 0.55)
        + 0.25 * np.sin(2.0 * np.pi * freq * 2.756 * t) * np.exp(-t / 0.22)
        + 0.10 * np.sin(2.0 * np.pi * freq * 4.0 * t) * np.exp(-t / 0.12)
    )
    sig[:28] *= np.linspace(0.0, 1.0, 28, dtype=np.float32)
    return sig.astype(np.float32)


def add_stereo(mix: np.ndarray, sig: np.ndarray, start_sample: int, gain: float = 1.0, pan: float = 0.0):
    """Wrap-around stereo add so Reverb/tails loop seamlessly with zero seam click!"""
    total = mix.shape[0]
    lg = gain * math.sqrt(0.5 * (1.0 - max(-1.0, min(1.0, pan))))
    rg = gain * math.sqrt(0.5 * (1.0 + max(-1.0, min(1.0, pan))))
    idx = (start_sample + np.arange(len(sig))) % total
    np.add.at(mix[:, 0], idx, sig * lg)
    np.add.at(mix[:, 1], idx, sig * rg)


def apply_wrap_reverb(mix: np.ndarray, wet: float = 0.22) -> np.ndarray:
    """Lightweight circular multi-tap stereo room reverb preserving exact seamless loop length."""
    taps_l = [(int(0.031 * SR), 0.36), (int(0.067 * SR), 0.25), (int(0.119 * SR), 0.17), (int(0.193 * SR), 0.11), (int(0.281 * SR), 0.07)]
    taps_r = [(int(0.037 * SR), 0.35), (int(0.073 * SR), 0.24), (int(0.131 * SR), 0.16), (int(0.211 * SR), 0.10), (int(0.299 * SR), 0.06)]
    rev_l = np.zeros(mix.shape[0], dtype=np.float32)
    rev_r = np.zeros(mix.shape[0], dtype=np.float32)
    src_l, src_r = mix[:, 0], mix[:, 1]
    for d, g in taps_l:
        rev_l += np.roll(src_l * 0.72 + src_r * 0.28, d) * g
    for d, g in taps_r:
        rev_r += np.roll(src_r * 0.72 + src_l * 0.28, d) * g
    # Softly warm reverb tail
    k = np.ones(5, dtype=np.float32) / 5.0
    rev_l = np.convolve(rev_l, k, mode="same")
    rev_r = np.convolve(rev_r, k, mode="same")
    out = np.empty_like(mix)
    out[:, 0] = src_l * (1.0 - wet * 0.35) + rev_l * wet
    out[:, 1] = src_r * (1.0 - wet * 0.35) + rev_r * wet
    return out


def save_wav(path: Path, stereo: np.ndarray, target_peak: float = 0.88):
    path.parent.mkdir(parents=True, exist_ok=True)
    assert not np.isnan(stereo).any() and not np.isinf(stereo).any(), f"Bad audio samples in {path}"
    peak = float(np.max(np.abs(stereo)))
    if peak > 1e-6:
        stereo = stereo * (target_peak / peak)
    # Soft limiter saturation for warm analog sheen
    stereo = np.tanh(stereo * 1.08) * (target_peak / math.tanh(1.08))
    pcm = np.clip(stereo * 32767.0, -32768, 32767).astype("<i2")
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())
    dur = len(stereo) / SR
    mb = path.stat().st_size / (1024 * 1024)
    print(f"[WAV] {path.name}: {dur:.2f}s stereo 44.1kHz, peak={np.max(np.abs(stereo)):.3f}, raw={mb:.2f} MB")


def render_caiyun_zhuiyue() -> np.ndarray:
    """《彩云追月》 (Colorful Clouds Chasing the Moon) — Ren Guang (1935, Public Domain).
    Key of F major / pentatonic D-minor colors, lyrical 92 BPM (12 bars, 4/4 -> ~31.3s loop).
    """
    bpm = 92.0
    beat = 60.0 / bpm
    total = int(round(12 * 4 * beat * SR))
    mix = np.zeros((total, 2), dtype=np.float32)
    rng = np.random.default_rng(1935)

    # Classic opening & B-section melody: (note, start_beat, dur_beats)
    # Syncopated lilting phrasing characteristic of 《彩云追月》
    melody = [
        # Bar 1-2: iconic soaring phrase
        ("C5", 0.0, 1.0), ("D5", 1.0, 1.0), ("F5", 2.0, 1.5), ("D5", 3.5, 0.5),
        ("C5", 4.0, 1.0), ("A4", 5.0, 1.0), ("G4", 6.0, 1.5), ("A4", 7.5, 0.5),
        # Bar 3-4: graceful answer
        ("C5", 8.0, 1.0), ("D5", 9.0, 0.5), ("C5", 9.5, 0.5), ("A4", 10.0, 1.0), ("G4", 11.0, 1.0),
        ("F4", 12.0, 2.5), ("G4", 14.5, 0.5), ("A4", 15.0, 1.0),
        # Bar 5-6: rising moon motif
        ("C5", 16.0, 1.5), ("D5", 17.5, 0.5), ("F5", 18.0, 1.0), ("G5", 19.0, 1.0),
        ("A5", 20.0, 1.5), ("G5", 21.5, 0.5), ("F5", 22.0, 1.0), ("D5", 23.0, 1.0),
        # Bar 7-8: floating descent
        ("C5", 24.0, 1.0), ("F5", 25.0, 1.0), ("D5", 26.0, 1.0), ("C5", 27.0, 1.0),
        ("A4", 28.0, 1.5), ("G4", 29.5, 0.5), ("F4", 30.0, 2.0),
        # Bar 9-10: gentle twinkling variation
        ("G4", 32.0, 0.5), ("A4", 32.5, 0.5), ("C5", 33.0, 1.0), ("D5", 34.0, 1.0), ("F5", 35.0, 1.0),
        ("G5", 36.0, 1.5), ("F5", 37.5, 0.5), ("D5", 38.0, 1.0), ("C5", 39.0, 1.0),
        # Bar 11-12: peaceful cadence looping cleanly back to C5
        ("D5", 40.0, 1.0), ("C5", 41.0, 1.0), ("A4", 42.0, 1.0), ("G4", 43.0, 1.0),
        ("F4", 44.0, 2.5), ("-", 46.5, 0.5), ("G4", 47.0, 0.5), ("A4", 47.5, 0.5),
    ]

    # Rolling Guzheng arpeggio chords per bar
    bar_chords = [
        ["F3", "C4", "F4", "A4"], ["C3", "G3", "C4", "G4"],
        ["D3", "A3", "D4", "F4"], ["F3", "C4", "F4", "A4"],
        ["Bb2", "F3", "Bb3", "D4"], ["F3", "C4", "F4", "A4"],
        ["G3", "D4", "G4", "Bb4"], ["F3", "C4", "F4", "A4"],
        ["C3", "G3", "C4", "F4"], ["Bb2", "F3", "D4", "F4"],
        ["C3", "G3", "C4", "G4"], ["F3", "C4", "F4", "A4"],
    ]

    for b_idx, chord in enumerate(bar_chords):
        # 8 eighth-note rolling harp-like plucks per bar
        pattern = [0, 1, 2, 3, 2, 1, 3, 2]
        for step, ci in enumerate(pattern):
            t0 = int((b_idx * 4.0 + step * 0.5) * beat * SR)
            hz = note_hz(chord[ci])
            pluck = karplus_strong_pluck(hz, 1.45, brightness=0.42, decay=0.9965, rng=rng)
            pan = -0.35 + 0.70 * (ci / 3.0)
            g = 0.24 if step == 0 else (0.15 if step == 4 else 0.11)
            add_stereo(mix, pluck, t0, gain=g, pan=pan)
        # Subtle warm bass note on beat 1
        bass_t = int(b_idx * 4.0 * beat * SR)
        bass = karplus_strong_pluck(note_hz(chord[0]) * 0.5 if b_idx % 2 == 0 else note_hz(chord[0]), 2.2, brightness=0.28, decay=0.9972, rng=rng)
        add_stereo(mix, bass, bass_t, gain=0.22, pan=-0.1)

    # Lead Dizi flute doubled delicately with high Guzheng pluck on strong beats
    for nname, sb, db in melody:
        hz = note_hz(nname)
        if hz <= 0:
            continue
        t0 = int(sb * beat * SR)
        d_sec = db * beat
        flute = synth_dizi(hz, d_sec * 1.03, vibrato_hz=5.1, vibrato_depth=0.008, bright=0.35, rng=rng)
        add_stereo(mix, flute, t0, gain=0.28, pan=0.08)
        if db >= 1.0:
            echo_gz = karplus_strong_pluck(hz, 1.05, brightness=0.50, decay=0.9955, rng=rng)
            add_stereo(mix, echo_gz, t0, gain=0.14, pan=-0.22)

    # Soft festive jade wind chimes on phrase openings
    for beat_pos, cname in [(0.0, "F6"), (16.0, "C6"), (32.0, "A6"), (44.0, "F6")]:
        ch = synth_chime(note_hz(cname), 1.8)
        add_stereo(mix, ch, int(beat_pos * beat * SR), gain=0.075, pan=0.45)

    return apply_wrap_reverb(mix, wet=0.28)


def render_jinshe_kuangwu(bpm: float = 132.0, boss_mode: bool = False) -> np.ndarray:
    """《金蛇狂舞》 (Dance of the Golden Snake) — Nie Er (1934, d. 1935, Public Domain;
    arranged from traditional folk tune 《倒八板》).
    Key of D major / bright Chinese pentatonic, celebratory percussion & Dizi lead.
    """
    beat = 60.0 / bpm
    bars = 12 if boss_mode else 16
    total = int(round(bars * 4 * beat * SR))
    mix = np.zeros((total, 2), dtype=np.float32)
    rng = np.random.default_rng(1934 if not boss_mode else 2027)

    # Celebratory 《金蛇狂舞》 opening motif + call-and-response "螺丝结顶" (tightening spiral)
    if not boss_mode:
        melody = [
            # Phrase A (Bars 1-4): bright jubilant main theme
            ("A4", 0.0, 0.5), ("B4", 0.5, 0.5), ("D5", 1.0, 0.5), ("E5", 1.5, 0.5),
            ("D5", 2.0, 1.0), ("B4", 3.0, 0.5), ("A4", 3.5, 0.5),
            ("D5", 4.0, 0.5), ("E5", 4.5, 0.5), ("F#5", 5.0, 0.5), ("A5", 5.5, 0.5),
            ("F#5", 6.0, 1.0), ("E5", 7.0, 0.5), ("D5", 7.5, 0.5),
            ("E5", 8.0, 0.5), ("F#5", 8.5, 0.5), ("A5", 9.0, 0.5), ("B5", 9.5, 0.5),
            ("A5", 10.0, 1.0), ("F#5", 11.0, 0.5), ("E5", 11.5, 0.5),
            ("D5", 12.0, 1.0), ("E5", 13.0, 0.5), ("D5", 13.5, 0.5), ("B4", 14.0, 1.0), ("A4", 15.0, 1.0),

            # Phrase B (Bars 5-8): answering festive phrase
            ("D5", 16.0, 1.0), ("A4", 17.0, 0.5), ("B4", 17.5, 0.5), ("D5", 18.0, 1.0), ("E5", 19.0, 1.0),
            ("F#5", 20.0, 1.0), ("E5", 21.0, 0.5), ("D5", 21.5, 0.5), ("B4", 22.0, 1.0), ("A4", 23.0, 1.0),
            ("B4", 24.0, 0.5), ("D5", 24.5, 0.5), ("E5", 25.0, 0.5), ("F#5", 25.5, 0.5),
            ("E5", 26.0, 1.0), ("D5", 27.0, 0.5), ("B4", 27.5, 0.5),
            ("A4", 28.0, 1.0), ("B4", 29.0, 1.0), ("D5", 30.0, 1.5), ("-", 31.5, 0.5),

            # Phrase C (Bars 9-12): iconic "螺丝结顶" joyful climbing call-and-response!
            ("D5", 32.0, 0.5), ("E5", 32.5, 0.5), ("F#5", 33.0, 0.5), ("A5", 33.5, 0.5),
            ("A5", 34.0, 0.5), ("F#5", 34.5, 0.5), ("E5", 35.0, 0.5), ("D5", 35.5, 0.5),
            ("E5", 36.0, 0.5), ("F#5", 36.5, 0.5), ("A5", 37.0, 0.5), ("B5", 37.5, 0.5),
            ("A5", 38.0, 0.5), ("F#5", 38.5, 0.5), ("E5", 39.0, 0.5), ("D5", 39.5, 0.5),
            ("F#5", 40.0, 0.5), ("A5", 40.5, 0.5), ("B5", 41.0, 0.5), ("A5", 41.5, 0.5),
            ("D6", 42.0, 1.0), ("B5", 43.0, 0.5), ("A5", 43.5, 0.5),
            ("A5", 44.0, 0.5), ("F#5", 44.5, 0.5), ("E5", 45.0, 0.5), ("F#5", 45.5, 0.5),
            ("A5", 46.0, 1.0), ("-", 47.0, 1.0),

            # Phrase D (Bars 13-16): triumphant finale & seamless turnaround
            ("B5", 48.0, 0.5), ("A5", 48.5, 0.5), ("F#5", 49.0, 0.5), ("E5", 49.5, 0.5),
            ("D5", 50.0, 1.0), ("E5", 51.0, 0.5), ("F#5", 51.5, 0.5),
            ("A5", 52.0, 0.5), ("F#5", 52.5, 0.5), ("E5", 53.0, 0.5), ("D5", 53.5, 0.5),
            ("B4", 54.0, 1.0), ("D5", 55.0, 1.0),
            ("E5", 56.0, 0.5), ("D5", 56.5, 0.5), ("B4", 57.0, 0.5), ("A4", 57.5, 0.5),
            ("B4", 58.0, 0.5), ("D5", 58.5, 0.5), ("E5", 59.0, 0.5), ("F#5", 59.5, 0.5),
            ("D5", 60.0, 1.5), ("A4", 61.5, 0.5), ("B4", 62.0, 0.5), ("D5", 62.5, 0.5), ("E5", 63.0, 0.5), ("F#5", 63.5, 0.5),
        ]
        bass_roots = ["D3", "D3", "B2", "A2", "D3", "B2", "G2", "A2", "D3", "E3", "D3", "A2", "G2", "D3", "A2", "D3"]
    else:
        # Boss rapid celebratory drum-and-dizi variation (12 bars @ 148 BPM)
        melody = [
            ("D5", 0.0, 0.5), ("F#5", 0.5, 0.5), ("A5", 1.0, 0.5), ("D6", 1.5, 0.5),
            ("B5", 2.0, 0.5), ("A5", 2.5, 0.5), ("F#5", 3.0, 0.5), ("E5", 3.5, 0.5),
            ("D5", 4.0, 0.5), ("E5", 4.5, 0.5), ("F#5", 5.0, 0.5), ("A5", 5.5, 0.5),
            ("B5", 6.0, 1.0), ("A5", 7.0, 0.5), ("F#5", 7.5, 0.5),
            ("A5", 8.0, 0.5), ("B5", 8.5, 0.5), ("D6", 9.0, 0.5), ("B5", 9.5, 0.5),
            ("A5", 10.0, 0.5), ("F#5", 10.5, 0.5), ("E5", 11.0, 0.5), ("D5", 11.5, 0.5),
            ("E5", 12.0, 0.5), ("F#5", 12.5, 0.5), ("A5", 13.0, 1.0),
            ("B5", 14.0, 0.5), ("A5", 14.5, 0.5), ("F#5", 15.0, 0.5), ("E5", 15.5, 0.5),

            # Tightening spiral climax
            ("F#5", 16.0, 0.5), ("A5", 16.5, 0.5), ("B5", 17.0, 0.5), ("D6", 17.5, 0.5),
            ("D6", 18.0, 0.5), ("B5", 18.5, 0.5), ("A5", 19.0, 0.5), ("F#5", 19.5, 0.5),
            ("A5", 20.0, 0.5), ("B5", 20.5, 0.5), ("D6", 21.0, 0.5), ("E6", 21.5, 0.5),
            ("D6", 22.0, 0.5), ("B5", 22.5, 0.5), ("A5", 23.0, 0.5), ("F#5", 23.5, 0.5),
            ("B5", 24.0, 0.5), ("A5", 24.5, 0.5), ("F#5", 25.0, 0.5), ("E5", 25.5, 0.5),
            ("D5", 26.0, 0.5), ("E5", 26.5, 0.5), ("F#5", 27.0, 0.5), ("A5", 27.5, 0.5),
            ("D6", 28.0, 1.0), ("A5", 29.0, 1.0), ("F#5", 30.0, 1.0), ("E5", 31.0, 1.0),

            ("A4", 32.0, 0.5), ("D5", 32.5, 0.5), ("F#5", 33.0, 0.5), ("A5", 33.5, 0.5),
            ("B5", 34.0, 0.5), ("A5", 34.5, 0.5), ("F#5", 35.0, 0.5), ("E5", 35.5, 0.5),
            ("D5", 36.0, 0.5), ("E5", 36.5, 0.5), ("F#5", 37.0, 0.5), ("A5", 37.5, 0.5),
            ("D6", 38.0, 1.0), ("B5", 39.0, 0.5), ("A5", 39.5, 0.5),
            ("F#5", 40.0, 0.5), ("A5", 40.5, 0.5), ("B5", 41.0, 0.5), ("A5", 41.5, 0.5),
            ("F#5", 42.0, 0.5), ("E5", 42.5, 0.5), ("D5", 43.0, 1.0),
            ("D5", 44.0, 1.0), ("E5", 45.0, 0.5), ("F#5", 45.5, 0.5), ("A5", 46.0, 1.0), ("B5", 47.0, 1.0),
        ]
        bass_roots = ["D3", "B2", "G2", "A2", "D3", "E3", "D3", "A2", "D3", "B2", "G2", "A2"]

    # Bright Dizi lead + rhythmic Pipa/Guzheng unison doubling
    for nname, sb, db in melody:
        hz = note_hz(nname)
        if hz <= 0:
            continue
        t0 = int(sb * beat * SR)
        d_sec = db * beat
        dizi = synth_dizi(hz, d_sec * 0.96, vibrato_hz=6.0 if boss_mode else 5.6, vibrato_depth=0.009, bright=0.85 if boss_mode else 0.72, rng=rng)
        add_stereo(mix, dizi, t0, gain=0.26, pan=0.06)
        pipa = karplus_strong_pluck(hz * (0.5 if hz > 850 else 1.0), max(0.35, d_sec * 1.15), brightness=0.72, decay=0.9945, rng=rng)
        add_stereo(mix, pipa, t0, gain=0.22, pan=-0.26)

    # Energetic Chinese festive percussion ensemble per bar (Tanggu + Bangzi + Xiao-Luo / Cymbal)
    drum_lo = synth_tanggu(0.42, 152.0, 74.0, rng=rng)
    drum_hi = synth_tanggu(0.28, 210.0, 118.0, rng=rng)
    bangzi = synth_bangzi(0.10)
    xiao_luo = synth_cymbal(0.36, small_gong=True, rng=rng)
    cymbal = synth_cymbal(0.32, small_gong=False, rng=rng)

    for b in range(bars):
        b_start = b * 4.0
        root = bass_roots[b % len(bass_roots)]
        fifth = note_hz(root) * 1.5
        # Rhythmic Guzheng/Pipa chordal ostinato
        for e in range(8):
            st = int((b_start + e * 0.5) * beat * SR)
            hz = note_hz(root) if e % 2 == 0 else fifth
            strum = karplus_strong_pluck(hz, 0.55, brightness=0.58, decay=0.994, rng=rng)
            add_stereo(mix, strum, st, gain=0.14 if e in (0, 4) else 0.085, pan=0.24 if e % 2 == 0 else -0.18)

        # Tanggu big drum: jubilant festival groove
        add_stereo(mix, drum_lo, int((b_start + 0.0) * beat * SR), gain=0.34 if not boss_mode else 0.42, pan=-0.05)
        add_stereo(mix, drum_hi, int((b_start + 1.5) * beat * SR), gain=0.20, pan=0.12)
        add_stereo(mix, drum_lo, int((b_start + 2.0) * beat * SR), gain=0.28 if not boss_mode else 0.36, pan=-0.05)
        if boss_mode or (b % 4 in (2, 3)):
            add_stereo(mix, drum_hi, int((b_start + 2.5) * beat * SR), gain=0.19, pan=0.12)
            add_stereo(mix, drum_hi, int((b_start + 3.0) * beat * SR), gain=0.22, pan=0.12)
            add_stereo(mix, drum_hi, int((b_start + 3.5) * beat * SR), gain=0.25, pan=0.12)
        else:
            add_stereo(mix, drum_hi, int((b_start + 3.0) * beat * SR), gain=0.19, pan=0.12)

        # Bangzi wooden clapper on off-beats
        for off in (1.0, 3.0) if not boss_mode else (0.5, 1.5, 2.5, 3.5):
            add_stereo(mix, bangzi, int((b_start + off) * beat * SR), gain=0.11 if boss_mode else 0.14, pan=0.36)

        # Shimmering Xiao-Luo & cymbal accents marking phrase boundaries
        if b % 4 == 0:
            add_stereo(mix, xiao_luo, int((b_start + 0.0) * beat * SR), gain=0.17, pan=-0.38)
            add_stereo(mix, cymbal, int((b_start + 0.0) * beat * SR), gain=0.14, pan=0.38)
        elif b % 4 == 2 and (boss_mode or b >= 8):
            add_stereo(mix, xiao_luo, int((b_start + 0.0) * beat * SR), gain=0.12, pan=-0.38)
        if (not boss_mode and b in (8, 9, 10, 11)) or (boss_mode and b in (4, 5, 6)):
            # Tightening spiral gong ticks
            add_stereo(mix, cymbal, int((b_start + 2.0) * beat * SR), gain=0.08, pan=0.35)

    return apply_wrap_reverb(mix, wet=0.20)


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    save_wav(OUT_DIR / "bgm_home.wav", render_caiyun_zhuiyue(), target_peak=0.84)
    save_wav(OUT_DIR / "bgm_battle.wav", render_jinshe_kuangwu(bpm=132.0, boss_mode=False), target_peak=0.88)
    save_wav(OUT_DIR / "bgm_boss.wav", render_jinshe_kuangwu(bpm=148.0, boss_mode=True), target_peak=0.90)


if __name__ == "__main__":
    main()
