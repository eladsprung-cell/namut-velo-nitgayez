"""Builds the characters' voice lines (assets/audio/voices/*.mp3) with the free offline
MBROLA Hebrew voice. Needs: apt install mbrola mbrola-hb1 ffmpeg; python3 with numpy.

Each line is written as sounds, not letters (the speech engine can't read Hebrew spelling):
words are lists of sounds, a vowel with ' before it is stressed. You can swap any file for a
real recording with the same name; the game plays whatever is in assets/audio/voices/.

    python3 tools/voices/make_voices.py            # all
    python3 tools/voices/make_voices.py police_4   # one
"""
import os
import subprocess
import sys
import tempfile
import wave

import numpy as np

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(REPO, "assets", "audio", "voices")
VOICE = "/usr/share/mbrola/hb1/hb1"
VOWELS = set("aeiou")
SR = 16000  # hb1 sample rate


def sounds(word):
    """'X'asa' -> [('X',0),('a',1),('s',0),('a',0)] (1 = stressed)."""
    out, stress, i = [], False, 0
    while i < len(word):
        ch = word[i]
        if ch == "'":
            stress = True
            i += 1
            continue
        if word[i:i + 2] in ("ts", "tS"):
            ch = word[i:i + 2]
            i += 1
        out.append((ch, stress and ch in VOWELS))
        if ch in VOWELS:
            stress = False
        i += 1
    return out


def pho(words, base=110, peak=1.35, rate=1.0, end="fall", shout=False):
    """MBROLA .pho text for a phrase: stressed vowels long and high, a falling (or rising) end."""
    lines = ["_ 60"]
    n = len(words)
    for wi, w in enumerate(words):
        if w == ",":
            lines.append("_ 140")
            continue
        ss = sounds(w)
        last_word = wi == n - 1
        for si, (s, st) in enumerate(ss):
            if s in VOWELS:
                d = (150 if st else 85) * (1.25 if shout and st else 1.0)
                f = base * (peak if st else 1.0)
                if last_word and si >= len(ss) - 2:
                    f2 = base * (0.8 if end == "fall" else 1.5)
                    lines.append(f"{s} {d / rate:.0f} 0 {f:.0f} 100 {f2:.0f}")
                else:
                    lines.append(f"{s} {d / rate:.0f} 50 {f:.0f}")
            else:
                d = {"X": 95, "S": 95, "s": 95, "ts": 100, "h": 70, "r": 55, "?": 40}.get(s, 70)
                lines.append(f"{s} {d / rate:.0f}")
        lines.append("_ 25")
    lines.append("_ 80")
    return "\n".join(lines) + "\n"


def say(words, **kw):
    with tempfile.TemporaryDirectory() as d:
        p, w = os.path.join(d, "a.pho"), os.path.join(d, "a.wav")
        open(p, "w").write(pho(words, **kw))
        r = subprocess.run(["mbrola", VOICE, p, w], capture_output=True, text=True)
        if "unknown" in r.stderr:
            raise SystemExit(f"unknown sound in {words}: {r.stderr.strip()}")
        return read(w)


def read(path):
    with wave.open(path) as f:
        x = np.frombuffer(f.readframes(f.getnframes()), np.int16).astype(np.float32) / 32768
    return x


def silence(sec):
    return np.zeros(int(SR * sec), np.float32)


def breath(sec=0.32, loud=0.5, seed=0):
    """One panting breath: band-limited noise with a quick swell and fade."""
    rng = np.random.default_rng(seed)
    n = int(SR * sec)
    x = rng.standard_normal(n).astype(np.float32)
    k = np.ones(9) / 9
    x = np.convolve(x, k, "same") - np.convolve(x, np.ones(80) / 80, "same")  # keep the breathy band
    env = np.sin(np.linspace(0, np.pi, n)) ** 1.5
    return x * env * loud / (np.abs(x).max() + 1e-6)


def norm(x, peak=0.9):
    return x * (peak / (np.abs(x).max() + 1e-6))


def gain_ramp(parts, start=0.45, stop=1.0):
    n = len(parts)
    return [p * (start + (stop - start) * i / max(n - 1, 1)) for i, p in enumerate(parts)]


def line(cid):
    if cid == "police_1":  # Avichai Maor: "אני אשרוף אותך"
        return say(["an'i", "eSr'of", "ot'xa"], base=100, peak=1.45, shout=True)
    if cid == "police_2":  # Amiel Zlotnik: "חסה חסה חסה מד"א מד"א מד"א"
        return say(["x'asa", "x'asa", "x'asa", ",", "m'ada", "m'ada", "m'ada"], base=125, peak=1.3, rate=1.25)
    if cid == "staff_a":  # Ohad Ben Shushan: panting, "עצור, חכה לי", panting
        pant = [breath(0.3, 0.55, s) for s in range(4)]
        gaps = [silence(0.08)] * 4
        before = np.concatenate([v for pair in zip(pant[:3], gaps) for v in pair])
        words = say(["ats'or", ",", "xak'e", "l'i"], base=95, peak=1.3, rate=0.85)
        after = np.concatenate([pant[3], silence(0.08), breath(0.3, 0.5, 9)])
        return np.concatenate([before, words, silence(0.1), after])
    if cid == "police_4":  # Tzur Amichai Tachover: "קום! קום!! ... קום!!!!!!" louder and higher each time
        parts = [say(["k'um"], base=105 + 14 * i, peak=1.3 + 0.05 * i, shout=True) for i in range(6)]
        parts = gain_ramp(parts, 0.35, 1.0)
        return np.concatenate([np.concatenate([p, silence(0.07)]) for p in parts])
    if cid == "student_a":  # Hamshush: "אאאה" (a short kid's yell)
        with tempfile.TemporaryDirectory() as d:
            p, w = os.path.join(d, "a.pho"), os.path.join(d, "a.wav")
            open(p, "w").write("_ 40\na 700 0 210 30 260 70 250 99 185\n_ 60\n")
            subprocess.run(["mbrola", VOICE, p, w], check=True, capture_output=True)
            return read(w)
    if cid == "student_b":  # Shishist: "סדאם"
        return say(["sad'am"], base=150, peak=1.3)
    if cid == "police_3":  # Boaz Kutner: "I'm gay and it's okay" (in English, upbeat)
        return say(["'ajm", "g'ej", "end", "'it", "s", "ok'ej"], base=115, peak=1.4, rate=1.05)
    if cid == "student_c":  # Shviist: "סטלה"
        return say(["st'ela"], base=145, peak=1.3)
    if cid == "student_d":  # Shminist: "סדר ערב, סדר ערב"
        return say(["s'eder", "'erev", ",", "s'eder", "'erev"], base=120, peak=1.3, rate=1.1)
    raise SystemExit(f"no line for {cid}")


# kids sound younger: raise their pitch (and speed) a little after synthesis
PITCH = {"student_a": 1.32, "student_b": 1.18, "student_c": 1.15, "student_d": 1.1}
LINES = ["police_1", "police_2", "police_3", "staff_a", "police_4", "student_a", "student_b", "student_c", "student_d"]


def write(cid):
    x = norm(line(cid))
    os.makedirs(OUT, exist_ok=True)
    out = os.path.join(OUT, cid + ".mp3")
    with tempfile.TemporaryDirectory() as d:
        w = os.path.join(d, "a.wav")
        with wave.open(w, "wb") as f:
            f.setnchannels(1)
            f.setsampwidth(2)
            f.setframerate(SR)
            f.writeframes((x * 32767).astype(np.int16).tobytes())
        k = PITCH.get(cid, 1.0)
        af = f"asetrate={int(SR * k)},aresample=44100" if k != 1.0 else "aresample=44100"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", w, "-af", af + ",loudnorm=I=-16:TP=-1.5",
                        "-ac", "1", "-b:a", "64k", out], check=True)
    print(f"VOICE {cid}: {out} ({os.path.getsize(out) // 1024} KB, {len(x) / SR / PITCH.get(cid, 1.0):.1f} s)")


if __name__ == "__main__":
    for cid in sys.argv[1:] or LINES:
        write(cid)
