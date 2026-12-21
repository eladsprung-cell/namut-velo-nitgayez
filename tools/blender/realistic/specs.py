"""Realistic character looks (MakeHuman bodies, clothes and hair; see prepare.py and build.py).

years / weight / muscle drive MakeHuman's body shape (weight and muscle 0..1, 0.5 = average).
height_m is the final height to the top of the head. `look` repaints a fitted asset:
  "#hex"                    tint the whole asset, keeping its texture detail
  {"shirt": ..., "pants": ...}  paint the top / bottom halves of a suit separately
  {"flat": "#hex"}          a solid fabric color (removes prints and logos)
  {"stripes": [...]}        horizontal color bands (shirt); "pants_stripes" does the legs
  {"plaid": {...}}          a checked pattern
  {"medic": {...}}          paramedic shirt: band, sleeve bands, back panel with letters
`props` are small extras built in Blender (kippah, glasses, lettuce, flag ...).
"""
RAINBOW = ["#e53935", "#fb8c00", "#fdd835", "#43a047", "#1e88e5", "#8e24aa"]
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FACE = [("eyes", "low-poly"), ("eyebrows", "eyebrow001"), ("eyelashes", "eyelashes01")]


def face(brows):
    """FACE with a different eyebrow shape (eyebrow001 thin ... eyebrow012 thick)."""
    return [("eyes", "low-poly"), ("eyebrows", brows), ("eyelashes", "eyelashes01")]

SPECS = {
    # Grade 9 (חמשוש): small and fast
    "student_a": {
        "folder": "runners", "kind": "runner", "years": 14, "weight": 0.42, "muscle": 0.45, "height_m": 1.42,
        "skin": "young_caucasian_male", "hair_color": "#3a2414",
        "assets": FACE + [("hair", "short02"), ("clothes", "male_casualsuit04"), ("clothes", "shoes06")],
        "look": {"male_casualsuit04": {"shirt": {"flat": "#f2f2ee"}, "pants": "#1f2d4d"},
                 "shoes06": {"all": "#e8622a", "sole": None}},
        "props": {"kippah": "#1b2a6b", "tzitzit": "#ffffff"},
        "run_energy": 1.18,
    },
    # Grade 10 (שישיסט): pimples, normal size
    "student_b": {
        "folder": "runners", "kind": "runner", "years": 16, "weight": 0.5, "height_m": 1.68,
        "skin": "young_caucasian_male2", "hair_color": "#2a1a10", "acne": True,
        "assets": FACE + [("hair", "short03"), ("clothes", "male_casualsuit01"), ("clothes", "shoes04")],
        "look": {"male_casualsuit01": {"shirt": {"flat": "#9cc8ec"}, "pants": "#22304f"}},
        "props": {"kippah": "#f4f4f4", "tzitzit": "#ffffff"},
    },
    # Grade 11 (שביעיסט): regular, a bit nerdy
    "student_c": {
        "folder": "runners", "kind": "runner", "years": 17, "weight": 0.44, "muscle": 0.4, "height_m": 1.72,
        "skin": "young_caucasian_male", "hair_color": "#5a3a22",
        "assets": FACE + [("hair", "short01"), ("clothes", "male_casualsuit01"), ("clothes", "shoes01")],
        "look": {"male_casualsuit01": {"shirt": {"flat": "#e9c94e"}, "pants": "#4a3626"}},
        "props": {"kippah": "#3a2a1a", "tzitzit": "#ffffff", "pens": True},
        "posture": {"spine": (0.10, 0, 0), "head": (0.08, 0, 0)},
        "run_energy": 0.92,
    },
    # Grade 12 (שמיניסט): the elitist, darker skin, sunglasses
    "student_d": {
        "folder": "runners", "kind": "runner", "years": 18, "weight": 0.5, "muscle": 0.62, "height_m": 1.81,
        "skin": "young_caucasian_male", "skin_tint": "#a08a76", "hair_color": "#140d08",
        "assets": FACE + [("hair", "short04"), ("clothes", "male_casualsuit01"), ("clothes", "shoes05")],
        "look": {"male_casualsuit01": {"shirt": {"flat": "#222222"}, "pants": "#121212"}},
        "props": {"kippah": "#e8c252", "tzitzit": "#ffffff", "sunglasses": True, "watch": "#d4af37"},
        "posture": {"head": (-0.16, 0, 0), "spine": (-0.04, 0, 0)},
    },
    # The staff chaser: Ohad Ben Shushan, heavy, checked shirt, pants when he runs
    "staff_a": {
        "folder": "chasers", "kind": "chaser", "years": 30, "weight": 1.0, "muscle": 0.35, "height_m": 1.76,
        "targets": {"stomach/stomach-pregnant-incr.target.gz": 1.0},
        "skin": "young_caucasian_male2", "hair_color": "#5a3a26",
        "beard": {"color": "#4a2e1c", "density": 0.85},
        "assets": FACE + [("hair", "afro01"), ("clothes", "male_casualsuit01"), ("clothes", "shoes01")],
        "look": {"male_casualsuit01": {"shirt": {"plaid": {"base": "#b3262f", "line": "#1f2a48", "line2": "#e9d9b0"}},
                                       "pants": "#5d7ea3"}},
        "props": {"glasses": "round", "sweat": True},
        "run_style": "pant",
    },
    # Police skins (people who agreed to be in the game)
    "police_1": {  # Avichai Maor
        "folder": "police", "kind": "police", "years": 42, "weight": 0.62, "height_m": 1.77,
        "skin": "middleage_caucasian_male", "hair_color": "#5b544c", "hair_cut": "balding",
        "assets": face("eyebrow004") + [("hair", "short02"), ("clothes", "male_casualsuit02"), ("clothes", "shoes04")],
        "look": {"male_casualsuit02": {"shirt": {"flat": "#a9c8e6"}, "pants": "#4a4f57"}},
        "props": {"glasses": "thin", "watch": "#141414"},
    },
    "police_2": {  # Amiel Zlotnik: paramedic shirt, a lettuce in each hand
        "folder": "police", "kind": "police", "years": 23, "weight": 0.42, "height_m": 1.74,
        "skin": "young_caucasian_male", "hair_color": "#17110e",
        "assets": face("eyebrow012") + [("hair", "short03"), ("clothes", "male_casualsuit02"), ("clothes", "shoes05")],
        "look": {"male_casualsuit02": {
            "shirt": {"medic": {"base": "#f4f4f2", "band": "#d3202a", "text": 'מד"א', "font": FONT,
                                "text_color": "#ffd400"}},
            "pants": "#2b3a55"}},
        "props": {"lettuce": True},
    },
    "police_3": {  # Boaz Kutner: tall, rainbow clothes, colorful glasses, pride flag
        "folder": "police", "kind": "police", "years": 24, "weight": 0.5, "height_m": 1.92,
        "targets": {"buttocks/buttocks-volume-incr.target.gz": 0.7},
        "skin": "young_caucasian_male", "hair_color": "#2e2119", "blush": "#e2566e",
        "assets": face("eyebrow003") + [("hair", "short02"), ("clothes", "male_casualsuit02"), ("clothes", "shoes04")],
        "look": {"male_casualsuit02": {"shirt": {"stripes": RAINBOW}, "pants": "#8e24aa",
                                       "pants_stripes": RAINBOW}},
        "props": {"glasses": "rainbow", "pride": True},
    },
    "police_4": {  # Tzur Amichai Tachover: young, navy jacket
        "folder": "police", "kind": "police", "years": 21, "weight": 0.48, "height_m": 1.72,
        "skin": "young_caucasian_male2", "hair_color": "#3b281c",
        "assets": face("eyebrow012") + [("hair", "afro01"), ("clothes", "male_casualsuit05"), ("clothes", "shoes01")],
        "look": {"male_casualsuit05": {"jacket": "#1f2a40", "inner": {"flat": "#5f5a3a"}, "pants": "#5d7ea3"}},
        "props": {"glasses": "round"},
    },
}
