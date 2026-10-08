"""Build MapLibre glyph files (SDF .pbf) for the map's label fonts.

MapLibre draws map text from pre-rendered signed-distance-field glyphs, fetched as
{fontstack}/{start}-{end}.pbf. This renders Instrument Sans (the app's display face,
OFL) in the format node-fontnik produces: 24 px em, 3 px buffer, radius 8, cutoff 0.25.

    pip install pillow numpy scipy fonttools
    python scripts/map/build_glyphs.py      # -> scripts/map/out/glyphs/<fontstack>/<range>.pbf

Then upload with scripts/map/upload_glyphs.py.
"""

import io
from pathlib import Path

import numpy as np
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import distance_transform_edt

HERE = Path(__file__).parent
ROOT = HERE.parent.parent
FONTS = ROOT / "app" / "node_modules" / "@expo-google-fonts" / "instrument-sans"
OUT = HERE / "out" / "glyphs"

# fontstack name -> font file
STACKS = {
    "InstrumentSans-Medium": "500Medium/InstrumentSans_500Medium.ttf",
    "InstrumentSans-SemiBold": "600SemiBold/InstrumentSans_600SemiBold.ttf",
    "InstrumentSans-Bold": "700Bold/InstrumentSans_700Bold.ttf",
    "InstrumentSans-Italic": "400Regular_Italic/InstrumentSans_400Regular_Italic.ttf",
}
# Latin, Latin Extended (Devoción, Café), and General Punctuation (’ – — …).
RANGES = [0, 256, 8192]

EM = 24  # px, the size MapLibre expects glyphs at
BUFFER = 3
RADIUS = 8
CUTOFF = 0.25
SCALE = 8  # render this many times larger, then sample, for clean edges


# --- minimal protobuf writer (glyphs.proto) -----------------------------------------

def varint(n: int) -> bytes:
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def key(field: int, wire: int) -> bytes:
    return varint((field << 3) | wire)


def f_uint(field: int, n: int) -> bytes:
    return key(field, 0) + varint(n)


def f_sint(field: int, n: int) -> bytes:
    return key(field, 0) + varint((n << 1) ^ (n >> 31))


def f_bytes(field: int, b: bytes) -> bytes:
    return key(field, 2) + varint(len(b)) + b


# --- rendering ----------------------------------------------------------------------

def glyph(font: ImageFont.FreeTypeFont, tt: TTFont, cp: int) -> bytes | None:
    cmap = tt.getBestCmap()
    if cp not in cmap:
        return None
    name = cmap[cp]
    upm = tt["head"].unitsPerEm
    s = EM / upm
    advance = round(tt["hmtx"][name][0] * s)
    ascender = round(tt["hhea"].ascent * s)
    g = tt["glyf"][name] if "glyf" in tt else None
    if g is None or not hasattr(g, "xMin") or g.numberOfContours == 0:
        # Space and friends: advance only.
        return f_uint(1, cp) + f_uint(3, 0) + f_uint(4, 0) + f_sint(5, 0) + f_sint(6, -ascender) + f_uint(7, advance)

    left = int(np.floor(g.xMin * s))
    right = int(np.ceil(g.xMax * s))
    top = int(np.ceil(g.yMax * s))
    bottom = int(np.floor(g.yMin * s))
    w, h = right - left, top - bottom
    W, H = w + 2 * BUFFER, h + 2 * BUFFER

    img = Image.new("L", (W * SCALE, H * SCALE), 0)
    draw = ImageDraw.Draw(img)
    # Baseline origin inside the padded canvas, at high resolution.
    ox = (BUFFER - left) * SCALE
    oy = (BUFFER + top) * SCALE
    draw.text((ox, oy), chr(cp), font=font, fill=255, anchor="ls")
    inside = np.asarray(img) > 127

    d_out = distance_transform_edt(~inside)
    d_in = distance_transform_edt(inside)
    signed = (d_out - d_in) / SCALE  # px at 24 px em; positive outside
    sample = signed[SCALE // 2 :: SCALE, SCALE // 2 :: SCALE][:H, :W]
    sdf = np.clip(255 - 255 * (sample / RADIUS + CUTOFF), 0, 255).astype(np.uint8)

    return (
        f_uint(1, cp)
        + f_bytes(2, sdf.tobytes())
        + f_uint(3, w)
        + f_uint(4, h)
        + f_sint(5, left)
        + f_sint(6, top - ascender)
        + f_uint(7, advance)
    )


def main() -> None:
    for stack, rel in STACKS.items():
        path = FONTS / rel
        tt = TTFont(path)
        font = ImageFont.truetype(str(path), EM * SCALE)
        for start in RANGES:
            end = start + 255
            glyphs = b"".join(f_bytes(3, g) for cp in range(start, end + 1) if (g := glyph(font, tt, cp)))
            stack_msg = f_bytes(1, stack.encode()) + f_bytes(2, f"{start}-{end}".encode()) + glyphs
            out = OUT / stack / f"{start}-{end}.pbf"
            out.parent.mkdir(parents=True, exist_ok=True)
            io.open(out, "wb").write(f_bytes(1, stack_msg))
        print(f"{stack}: {len(RANGES)} ranges")


if __name__ == "__main__":
    main()
