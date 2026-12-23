"""Builds the characters' voice lines (assets/audio/voices/*.mp3) with Piper, a free offline
neural voice that sounds like a person (the old MBROLA voice sounded like a robot).

Voices (downloaded once from huggingface.co/rhasspy/piper-voices into tools/voices/.models):
  Hebrew  he_IL-saspeech-medium  (SASpeech, a male Israeli speaker)
  English en_US-joe-medium       (CC0), for Kutner's line

Each line is written as exact sounds (IPA) rather than Hebrew letters, because the automatic
Hebrew reading drops sounds. ˈ marks the stressed vowel, ʁ is the Israeli r, χ is ח/כ, ʃ is ש.
Characters get their own voice by a pitch shift: lower and slower for big men, higher for kids.
Any file can be swapped for a real recording with the same name.

Needs: pip install piper-tts numpy; ffmpeg.

    python3 tools/voices/make_voices.py            # all
    python3 tools/voices/make_voices.py police_4   # one
"""
import os
import subprocess
import sys
import tempfile
import urllib.request
import wave

import numpy as np
from piper_tts import PiperVoice, SynthesisConfig

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(REPO, "assets", "audio", "voices")
MODELS = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".models")
HF = "https://huggingface.co/rhasspy/piper-voices/resolve/main/"
VOICES = {"he": "he/he_IL/saspeech/medium/he_IL-saspeech-medium", "en": "en/en_US/joe/medium/en_US-joe-medium"}
SR = 22050


def voice(lang, _cache={}):
    if lang not in _cache:
        path = os.path.join(MODELS, os.path.basename(VOICES[lang]) + ".onnx")
        os.makedirs(MODELS, exist_ok=True)
        for ext in (".onnx", ".onnx.json"):
            if not os.path.exists(path.replace(".onnx", ext)):
                print("downloading", VOICES[lang] + ext)
                urllib.request.urlretrieve(HF + VOICES[lang] + ext, path.replace(".onnx", ext))
        _cache[lang] = PiperVoice.load(path)
    return _cache[lang]


def say(sounds, lang="he", slow=1.0, rough=0.667):
    """sounds in IPA -> audio. slow > 1 is slower; rough is how much the voice varies."""
    v = voice(lang)
    ids = v.phonemes_to_ids(list(sounds))
    a = v.phoneme_ids_to_audio(ids, SynthesisConfig(length_scale=slow, noise_scale=rough, noise_w_scale=0.8))
    return np.asarray(a, np.float32).reshape(-1)


def silence(sec):
    return np.zeros(int(SR * sec), np.float32)


def norm(x, peak=0.9):
    return x / (np.abs(x).max() + 1e-9) * peak


def pitch(x, k):
    """k > 1: higher and a bit faster (kids); k < 1: deeper and slower."""
    idx = np.arange(0, len(x), k)
    return np.interp(idx, np.arange(len(x)), x).astype(np.float32)


def line(cid):
    if cid == "police_1":  # Avichai Maor: "אני אשרוף אותך"
        return pitch(say("anˈi eʃʁˈof otχˈa!", slow=0.95, rough=0.75), 0.94)
    if cid == "police_2":  # Amiel Zlotnik: "חסה חסה חסה, מד"א מד"א מד"א"
        return say("χˈasa, χˈasa, χˈasa! mˈada, mˈada, mˈada!", slow=0.85)
    if cid == "police_3":  # Boaz Kutner: "I'm gay and it's okay" (in English, upbeat)
        return say("aɪm ɡˈeɪ ænd ɪts oʊkˈeɪ!", lang="en", slow=0.95)
    if cid == "staff_a":  # Ohad Ben Shushan, out of breath: "הה.. הה.. עצור! הה.. חכה לי! הה.. הה.."
        def gasp(k):
            return norm(say("hˈa", slow=0.7, rough=0.9), 0.35 + 0.05 * k)
        parts = [gasp(0), silence(0.05), gasp(1), silence(0.1), norm(say("ʔatsˈoʁ!", slow=1.15)), silence(0.12),
                 gasp(2), silence(0.05), norm(say("χakˈe lˈi!", slow=1.2)), silence(0.1), gasp(3), silence(0.05), gasp(4)]
        return pitch(np.concatenate(parts), 0.9)
    if cid == "police_4":  # Tzur Amichai Tachover: "קום! קום!! ... קום!!!!!!" louder, faster and higher each time
        parts = []
        for i in range(6):
            parts += [norm(pitch(say("kˈum!", slow=0.8 - 0.03 * i, rough=0.8), 1.0 + 0.05 * i), 0.4 + 0.12 * i), silence(0.06)]
        return np.concatenate(parts)
    if cid == "student_a":  # Hamshush: "אאאה" (a kid's yell)
        return pitch(say("ʔaaaˈaaah!", slow=1.3, rough=0.8), 1.3)
    if cid == "student_b":  # Shishist: "סדאם"
        return pitch(say("sadˈam!"), 1.18)
    if cid == "student_c":  # Shviist: "סטלה, סטלה" (said twice: once is too short to catch in a run)
        return pitch(say("stˈela, stˈela!"), 1.12)
    if cid == "student_d":  # Shminist: "סדר ערב, סדר ערב"
        return pitch(say("sˈedeʁ ˈeʁev, sˈedeʁ ˈeʁev!", slow=0.95), 1.1)
    raise SystemExit(f"no line for {cid}")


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
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", w, "-af", "aresample=44100,loudnorm=I=-16:TP=-1.5",
                        "-ac", "1", "-b:a", "64k", out], check=True)
    print(f"VOICE {cid}: {out} ({os.path.getsize(out) // 1024} KB, {len(x) / SR:.1f} s)")


if __name__ == "__main__":
    for cid in sys.argv[1:] or LINES:
        write(cid)
