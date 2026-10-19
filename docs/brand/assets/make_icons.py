"""Render the Pinky. assets: the app icon (C: Gloock "P." in ink on warm paper) and the wordmark (all ink).

Font: Gloock (SIL Open Font License), the magazine display serif. Run from this folder: python make_icons.py
"""
from PIL import Image, ImageDraw, ImageFont, ImageFilter

FONT = "Gloock-Regular.ttf"
INK = (28, 26, 23, 255)        # #1C1A17, the app's ink
WHITE = (255, 255, 255, 255)
WORD, DOT = "Pinky", "."   # capital P; Gloock since Oct 11, 2026 (magazine look)
DOT_SCALE = 1.0                # Gloock's period is already round and big enough
TIGHT = 0.09                   # em: the period sits this much closer than Gloock sets it, on the icon and the wordmark


def wordmark(height_px, ink=INK, dot=None, pad=0.12, font=FONT, dot_scale=DOT_SCALE):
    """Transparent wordmark whose ink (ascender to descender) spans height_px. The period is ink too."""
    dot = ink if dot is None else dot
    size = 1000
    f = ImageFont.truetype(font, size)
    fd = ImageFont.truetype(font, int(size * dot_scale))
    im = Image.new("RGBA", (6000, 3000), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    x, base = 300, 2000
    d.text((x, base), WORD, font=f, fill=ink, anchor="ls")
    wx = x + d.textlength(WORD, font=f) - size * TIGHT  # the period tucked in, as on the icon (Oct 19, 2026)
    d.text((wx, base), DOT, font=fd, fill=dot, anchor="ls")
    im = im.crop(im.getbbox())
    s = height_px / im.height
    im = im.resize((max(1, round(im.width * s)), height_px), Image.LANCZOS)
    p = round(height_px * pad)
    out = Image.new("RGBA", (im.width + 2 * p, im.height + 2 * p), (0, 0, 0, 0))
    out.alpha_composite(im, (p, p))
    return out


def tile(size, bg, ink, width_frac, dot=None, font=FONT):
    """Square icon: wordmark centered, ink width = width_frac of the tile."""
    probe = wordmark(1000, ink, dot, pad=0, font=font)
    h = round(1000 * (size * width_frac) / probe.width)
    mark = wordmark(h, ink, dot, pad=0, font=font)
    out = Image.new("RGBA", (size, size), bg)
    x = (size - mark.width) // 2
    y = (size - mark.height) // 2 - round(size * 0.015)  # descenders hang low; lift a touch
    out.alpha_composite(mark, (x, y))
    return out


CREAM = (244, 239, 230, 255)   # #F4EFE6, the icon's warm paper


def p_mark(height_px, ink=INK):
    """The icon's mark: Gloock "P." with the period tucked just under the bowl, ink on transparent."""
    big = 4000
    f = ImageFont.truetype(FONT, big)
    im = Image.new("L", (big * 2, big * 2), 0)
    d = ImageDraw.Draw(im)
    x0, base = big // 3, big * 3 // 2
    d.text((x0, base), "P", font=f, fill=255, anchor="ls")
    d.text((x0 + f.getlength("P") - TIGHT * big, base), DOT, font=f, fill=255, anchor="ls")
    im = im.crop(im.getbbox())
    im = im.resize((round(im.width * height_px / im.height), height_px), Image.LANCZOS)
    out = Image.new("RGBA", im.size, (0, 0, 0, 0))
    out.paste(Image.new("RGBA", im.size, ink), (0, 0), im)
    return out


def p_tile(size, bg, ink=INK, height_frac=0.56):
    """App icon C (Robert, Oct 12, 2026): the P. centered on a tile, ink box height_frac of it tall."""
    mark = p_mark(round(size * height_frac), ink)
    out = Image.new("RGBA", (size, size), bg)
    out.alpha_composite(mark, ((size - mark.width) // 2 + round(size * 0.01), (size - mark.height) // 2))
    return out


def rounded(im, radius_frac=0.2237):
    m = Image.new("L", im.size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, im.width - 1, im.height - 1), radius=round(im.width * radius_frac), fill=255)
    out = Image.new("RGBA", im.size, (0, 0, 0, 0))
    out.paste(im, (0, 0), m)
    return out


def _font(name, size):
    try:
        return ImageFont.truetype(name, size)
    except OSError:
        return ImageFont.load_default()


def homescreen(icon):
    """Home-screen mock: our icon among placeholder apps on a soft wallpaper."""
    W, H = 1290, 760
    bg = Image.new("RGBA", (W, H))
    top, bot = (233, 214, 222), (120, 132, 160)
    d = ImageDraw.Draw(bg)
    for yy in range(H):
        t = yy / H
        d.line([(0, yy), (W, yy)], fill=tuple(round(top[i] * (1 - t) + bot[i] * t) for i in range(3)) + (255,))
    names = ["Maps", "Hinge", "Pinky", "Partiful", "Photos", "Messages", "Instagram", "Notes"]
    fills = [(250, 250, 250), (255, 255, 255), None, (140, 100, 255), (255, 255, 255), (52, 199, 89), (225, 48, 108), (255, 214, 10)]
    lab = _font("arial.ttf", 30)
    s, gap, cols = 220, 90, 4
    x0 = (W - (cols * s + (cols - 1) * gap)) // 2
    for i, (n, fcol) in enumerate(zip(names, fills)):
        cx, cy = x0 + (i % cols) * (s + gap), 70 + (i // cols) * (s + 120)
        ic = rounded(icon.resize((s, s), Image.LANCZOS)) if fcol is None else rounded(Image.new("RGBA", (s, s), fcol + (255,)))
        sh = Image.new("RGBA", (s + 40, s + 40), (0, 0, 0, 0))
        ImageDraw.Draw(sh).rounded_rectangle((20, 26, s + 20, s + 26), radius=round(s * 0.2237), fill=(0, 0, 0, 60))
        bg.alpha_composite(sh.filter(ImageFilter.GaussianBlur(10)), (cx - 20, cy - 20))
        bg.alpha_composite(ic, (cx, cy))
        tw = d.textlength(n, font=lab)
        d.text((cx + (s - tw) / 2, cy + s + 18), n, font=lab, fill=(255, 255, 255, 255))
    return bg


if __name__ == "__main__":
    # App icon: C, the P. in ink on warm paper (chosen Oct 12, 2026). B, reversed, kept for reference.
    icon = p_tile(1024, CREAM)
    icon.convert("RGB").save("pinky-icon-1024.png")
    p_tile(1024, INK, WHITE).convert("RGB").save("pinky-icon-dark-1024.png")
    # Android adaptive: the mark well inside the 66% safe circle, on the same paper
    p_tile(1024, (0, 0, 0, 0), INK, 0.36).save("pinky-android-foreground.png")
    p_tile(1024, (0, 0, 0, 0), INK, 0.36).save("pinky-android-monochrome.png")
    Image.new("RGB", (1024, 1024), CREAM[:3]).save("pinky-android-background.png")
    # Splash and in-app logo stay the full wordmark
    tile(1024, (0, 0, 0, 0), INK, 0.62).save("pinky-splash.png")
    wordmark(600).save("pinky-wordmark.png")
    wordmark(600, ink=WHITE).save("pinky-wordmark-white.png")
    p_tile(1024, CREAM).resize((48, 48), Image.LANCZOS).convert("RGB").save("pinky-favicon.png")
    rounded(icon).save("pinky-icon-preview.png")
    homescreen(icon).convert("RGB").save("pinky-homescreen-preview.png")
    print("done")
