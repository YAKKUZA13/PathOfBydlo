"""Rebuild the authored atlas relief and inventory sprites. Requires Pillow and NumPy."""

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ASSETS = Path(__file__).resolve().parents[1] / "apps/web/src/assets"


def atlas():
    width, height = 1536, 1024
    scale = width / 1200
    y, x = np.mgrid[:height, :width] / scale
    rng = np.random.default_rng(1520)

    def field(columns, rows, strength):
        samples = Image.fromarray(rng.random((rows, columns)).astype("float32"))
        return (
            np.asarray(samples.resize((width, height), Image.Resampling.BICUBIC)) - 0.5
        ) * strength

    def mound(cx, cy, sx, sy, strength):
        return strength * np.exp(-(((x - cx) / sx) ** 2) - ((y - cy) / sy) ** 2)

    coast = 1.0 - ((x - 588) / 650) ** 2 - ((y - 362) / 398) ** 2
    coast += field(13, 9, 0.39) + field(32, 25, 0.11) - mound(340, 626, 108, 92, 0.43)
    coast -= mound(773, 708, 174, 87, 0.30) + mound(1082, 632, 93, 109, 0.21)
    frost = mound(239, 112, 208, 175, 0.96) + mound(421, 168, 137, 108, 0.59)
    hollow = mound(629, 178, 214, 203, 0.53)
    ash = mound(335, 434, 263, 189, 0.52)
    ember = mound(956, 384, 220, 218, 0.82)
    relief = frost * 0.38 + hollow * 0.26 + ash * 0.15 + ember * 0.37
    ridge = (
        (frost + ember * 0.8)
        * abs(np.sin(x * 0.031 + y * 0.019 + field(11, 12, 3.0)))
        * 0.17
    )
    relief += (
        ridge + field(21, 17, 0.15) + field(68, 51, 0.052) + field(177, 108, 0.014)
    )
    relief -= mound(692, 459, 185, 87, 0.15) + mound(418, 491, 105, 78, 0.066)
    level = np.floor(relief / 0.03)
    contour = (level != np.roll(level, 1, 0)) | (level != np.roll(level, 1, 1))
    major_contour = contour & (level % 4 == 0)
    slope_y, slope_x = np.gradient(relief)
    light = np.clip((-slope_x - slope_y * 0.65) * 47, -0.30, 0.34)
    engraved = contour * 0.075 + major_contour * 0.12
    grain = rng.normal(0, 0.019, (height, width))
    land = np.zeros((height, width, 3), dtype=np.float32)
    sea = land.copy()
    for channel, values in enumerate(
        [
            (84, 23, -8, 4, 30, 23),
            (82, 34, 3, -9, -19, 34),
            (65, 53, -3, -14, -25, 34),
        ]
    ):
        base, ice, green, dust, heat, water = values
        shade = 0.88 + relief * 0.27 + light - engraved + grain
        land[:, :, channel] = shade * (
            base + frost * ice + hollow * green + ash * dust + ember * heat
        )
        sea[:, :, channel] = (
            water + np.sin(coast * 126) * np.exp(np.minimum(coast, 0) * 6) * 3
        )
    coast_color = np.array([146, 130, 100])
    tinted = np.where((coast > 0)[:, :, None], land, sea)
    tidal = (coast > -0.022) & (coast <= 0.013)
    tinted[tidal] = tinted[tidal] * 0.51 + coast_color * 0.49
    image = Image.fromarray(np.uint8(np.clip(tinted, 0, 255)), "RGB")
    draw = ImageDraw.Draw(image)

    def xy(points):
        return [(round(a * scale), round(b * scale)) for a, b in points]

    # Separate shore, drainage and relief inks. The arena of the Vault sits beside the rift.
    streams = [
        [
            (513, 0),
            (506, 57),
            (540, 96),
            (549, 144),
            (520, 184),
            (520, 224),
            (550, 265),
            (557, 309),
            (577, 342),
            (574, 384),
            (532, 447),
            (533, 479),
            (555, 518),
            (549, 579),
            (568, 632),
            (599, 670),
            (603, 703),
            (665, 781),
        ],
        [
            (213, 53),
            (249, 119),
            (282, 161),
            (319, 168),
            (358, 210),
            (412, 220),
            (450, 253),
            (496, 253),
            (550, 265),
        ],
        [
            (822, 241),
            (771, 268),
            (768, 318),
            (732, 367),
            (722, 416),
            (693, 437),
            (660, 427),
            (622, 452),
            (533, 479),
        ],
    ]
    for index, points in enumerate(streams):
        draw.line(
            xy(points), fill="#a09979", width=5 if index == 0 else 3, joint="curve"
        )
        draw.line(
            xy(points), fill="#303e3e", width=3 if index == 0 else 2, joint="curve"
        )
    rift = [
        (1134, 375),
        (1086, 393),
        (1054, 426),
        (1012, 439),
        (985, 477),
        (951, 503),
        (925, 546),
        (896, 555),
        (854, 606),
        (805, 619),
    ]
    draw.line(xy(rift), fill="#8b6446", width=10, joint="curve")
    draw.line(xy(rift), fill="#392f2a", width=6, joint="curve")
    draw.line(xy(rift), fill="#b6724a", width=1, joint="curve")

    # Engraver marks belong to their landscape, with open ground left around the published nodes.
    landmarks = [(289, 226), (642, 272), (416, 478), (912, 469)]
    for _ in range(4300):
        sx, sy = rng.integers(0, width), rng.integers(0, height)
        u, v = sx / scale, sy / scale
        if (
            coast[sy, sx] < 0.065
            or min((u - a) ** 2 + (v - b) ** 2 for a, b in landmarks) < 2400
        ):
            continue
        if hollow[sy, sx] > 0.14 and relief[sy, sx] < 0.31 and rng.random() < 0.47:
            size = int(rng.integers(3, 6))
            draw.polygon(
                [(sx, sy - size), (sx - size // 2, sy + 1), (sx + size // 2, sy + 1)],
                fill="#343a32",
            )
            draw.line([(sx, sy - size), (sx - size // 2, sy)], fill="#879077")
            draw.line([(sx, sy + 1), (sx, sy + 4)], fill="#363630")
        elif relief[sy, sx] > 0.30 and rng.random() < 0.57:
            height_mark = int(rng.integers(2, 7))
            draw.line(
                [(sx - 3, sy + 1), (sx, sy - height_mark), (sx + 3, sy + 1)],
                fill="#777965" if frost[sy, sx] > 0.32 else "#796247",
            )
            draw.line([(sx, sy - height_mark), (sx + 2, sy + 1)], fill="#393c36")
        elif rng.random() < 0.19:
            draw.line([(sx, sy), (sx + 2, sy)], fill="#88765a")
    image.save(ASSETS / "atlas-relief.webp", quality=91, method=6)


class Icon:
    def __init__(self):
        self.image = Image.new("RGBA", (64, 64))
        self.draw = ImageDraw.Draw(self.image)

    def poly(self, color, *points):
        self.draw.polygon(points, fill=color)

    def line(self, color, width, *points):
        self.draw.line(points, fill=color, width=width, joint="curve")

    def save(self, name):
        mask = self.image.getchannel("A")
        outline = mask.filter(ImageFilter.MaxFilter(3))
        result = Image.new("RGBA", self.image.size, "#181518")
        result.putalpha(outline)
        result.alpha_composite(self.image)
        result.save(ASSETS / "relics" / f"{name}.png", optimize=True)


def relics():
    (ASSETS / "relics").mkdir(exist_ok=True)
    iron, steel, glint = "#586168", "#9aa7a5", "#e4debf"
    wood, bark, gold, leather = "#996846", "#573c32", "#d4a069", "#794935"

    wand = Icon()
    wand.poly(bark, (10, 52), (13, 57), (45, 28), (43, 21), (36, 24))
    wand.line(wood, 3, (11, 52), (28, 38), (40, 26))
    wand.poly("#4d7278", (33, 22), (42, 8), (55, 10), (54, 22), (45, 31))
    wand.poly("#83b7b0", (39, 19), (45, 9), (54, 11), (48, 23))
    wand.poly("#d4e5cf", (42, 15), (45, 10), (52, 11), (47, 15))
    wand.line(gold, 3, (32, 28), (41, 31), (46, 26))
    wand.line(glint, 1, (15, 50), (22, 43), (16, 43), (22, 38))
    wand.save("ash-wand")

    bow = Icon()
    bow.poly(
        bark,
        (10, 47),
        (12, 29),
        (20, 17),
        (31, 10),
        (45, 7),
        (54, 10),
        (53, 14),
        (47, 12),
        (34, 17),
        (27, 24),
        (18, 30),
        (16, 44),
        (12, 54),
        (8, 55),
    )
    bow.line(
        wood, 4, (10, 51), (13, 32), (21, 24), (26, 17), (37, 13), (49, 9), (53, 11)
    )
    bow.line(gold, 2, (11, 47), (12, 35), (17, 27), (24, 23))
    bow.line(gold, 2, (31, 16), (39, 12), (48, 10))
    bow.line("#e4d3a9", 1, (11, 52), (52, 12))
    bow.poly(leather, (18, 24), (23, 19), (28, 22), (23, 30))
    bow.line(gold, 1, (20, 24), (25, 26))
    bow.line(gold, 1, (22, 21), (27, 23))
    bow.save("hunting-bow")

    crossbow = Icon()
    crossbow.poly(bark, (8, 56), (8, 48), (35, 20), (42, 22), (43, 31), (18, 56))
    crossbow.poly(
        wood, (10, 47), (37, 20), (43, 24), (36, 32), (24, 38), (19, 49), (13, 53)
    )
    crossbow.poly(
        iron,
        (17, 10),
        (40, 16),
        (49, 25),
        (55, 44),
        (52, 50),
        (47, 47),
        (46, 34),
        (36, 26),
        (24, 20),
        (14, 17),
    )
    crossbow.line(steel, 3, (17, 13), (38, 19), (47, 28), (51, 44), (50, 47))
    crossbow.line(glint, 1, (17, 16), (25, 31), (49, 45))
    crossbow.line(iron, 4, (27, 40), (51, 15))
    crossbow.line(glint, 2, (28, 39), (51, 15))
    crossbow.poly(steel, (48, 20), (48, 12), (55, 8), (53, 16))
    crossbow.line(gold, 2, (15, 47), (19, 51))
    crossbow.save("crossbow")

    spear = Icon()
    spear.line(bark, 6, (8, 56), (46, 19))
    spear.line(wood, 3, (8, 55), (47, 17))
    spear.poly(iron, (35, 23), (38, 15), (56, 6), (50, 24), (42, 28), (37, 27))
    spear.poly(steel, (37, 25), (42, 16), (56, 6), (47, 23), (42, 25))
    spear.poly(glint, (42, 16), (56, 6), (47, 18))
    spear.line(gold, 2, (31, 31), (37, 33))
    spear.line(gold, 2, (34, 28), (40, 30))
    spear.line(steel, 2, (8, 56), (5, 54))
    spear.save("spear")

    hide = Icon()
    hide.poly(
        bark,
        (12, 13),
        (23, 9),
        (29, 13),
        (39, 11),
        (51, 17),
        (56, 29),
        (45, 33),
        (45, 47),
        (50, 53),
        (18, 57),
        (16, 47),
        (18, 32),
        (7, 27),
    )
    hide.poly(
        wood,
        (14, 14),
        (23, 11),
        (30, 17),
        (42, 14),
        (49, 18),
        (52, 26),
        (41, 29),
        (42, 49),
        (22, 53),
        (20, 42),
        (23, 28),
        (11, 26),
    )
    hide.poly(leather, (25, 23), (36, 24), (41, 33), (33, 48), (24, 46), (22, 34))
    hide.line(gold, 2, (17, 14), (28, 22), (37, 22), (46, 17))
    hide.line("#d4b28a", 1, (23, 28), (22, 41), (25, 50), (38, 47))
    hide.line(bark, 5, (19, 45), (42, 39))
    hide.poly(steel, (29, 40), (38, 38), (39, 45), (31, 47))
    hide.poly(bark, (32, 42), (36, 41), (36, 44), (32, 45))
    hide.save("hide")

    ward = Icon()
    ward.poly(
        "#424355",
        (9, 17),
        (19, 9),
        (29, 11),
        (35, 11),
        (45, 9),
        (55, 18),
        (59, 33),
        (47, 39),
        (46, 55),
        (18, 55),
        (18, 38),
        (5, 31),
    )
    ward.poly(
        "#77748a",
        (11, 19),
        (20, 12),
        (26, 13),
        (31, 23),
        (38, 15),
        (45, 12),
        (53, 19),
        (54, 30),
        (42, 33),
        (42, 53),
        (21, 53),
        (23, 32),
        (10, 30),
    )
    ward.poly(
        "#5e677c",
        (20, 16),
        (31, 24),
        (43, 16),
        (44, 26),
        (38, 34),
        (35, 52),
        (25, 52),
        (27, 34),
    )
    ward.line("#bab1a3", 2, (13, 22), (20, 14), (29, 22), (34, 23), (44, 14), (51, 20))
    ward.poly("#9ccac8", (32, 25), (38, 33), (32, 43), (26, 33))
    ward.poly("#d7e0c3", (32, 26), (31, 32), (27, 33))
    ward.line("#b3a68a", 2, (20, 51), (41, 51))
    ward.save("ward")

    heart = Icon()
    heart.line(gold, 2, (15, 7), (19, 15), (28, 17), (34, 19), (45, 14), (49, 7))
    heart.poly(
        "#a47c52",
        (17, 28),
        (23, 20),
        (35, 20),
        (45, 26),
        (48, 40),
        (42, 47),
        (33, 55),
        (23, 48),
        (15, 39),
    )
    heart.poly(
        "#752c39", (19, 29), (27, 23), (40, 24), (45, 34), (41, 44), (32, 51), (21, 43)
    )
    heart.poly("#b8504d", (20, 31), (28, 25), (37, 26), (35, 39), (31, 47), (23, 39))
    heart.poly("#e69773", (24, 31), (29, 27), (34, 28), (28, 35))
    heart.line(glint, 1, (16, 34), (18, 27), (26, 21), (35, 21))
    heart.save("life")

    focus = Icon()
    focus.poly(
        "#827050",
        (14, 24),
        (28, 8),
        (36, 8),
        (52, 25),
        (50, 40),
        (33, 56),
        (27, 56),
        (13, 41),
    )
    focus.poly("#bda282", (15, 25), (29, 10), (36, 11), (49, 25), (44, 30), (20, 29))
    focus.poly("#496c7a", (17, 27), (30, 13), (46, 26), (45, 39), (31, 53), (18, 40))
    focus.poly("#83a8ae", (21, 27), (30, 14), (34, 30), (31, 50), (21, 39))
    focus.poly("#9690b0", (34, 30), (46, 26), (44, 38), (31, 50))
    focus.poly("#e1dbb2", (25, 25), (30, 16), (33, 29))
    focus.line(glint, 2, (15, 24), (19, 29), (17, 36), (14, 39))
    focus.line(gold, 2, (49, 24), (45, 31), (46, 36), (50, 39))
    focus.save("focus")


if __name__ == "__main__":
    atlas()
    relics()
