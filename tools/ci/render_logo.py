"""Draws Aurelia's raster logo files from the vector mark.

The mark lives in chromium/branding/product_logo.icon, so the repository holds
no binary files and every size is drawn from the same outline.
"""
import re
import shutil

from PIL import Image, ImageChops, ImageDraw

SCALE = 1024
ICON_SIZES = (16, 24, 32, 48, 64, 128, 256)
COPIED = ('product_logo.icon', 'product_logo_color.icon', 'product_logo.svg')


def outline(branding):
    text = (branding / 'product_logo.icon').read_text(encoding='utf-8')
    canvas = float(re.search(r'CANVAS_DIMENSIONS, (\d+)', text).group(1))
    shapes, points = [], []
    for command, x, y in re.findall(
            r'(MOVE_TO|LINE_TO|CLOSE)(?:, ([\d.-]+)f?, ([\d.-]+)f?)?', text):
        if command == 'CLOSE':
            shapes.append(points)
            points = []
        else:
            points.append((float(x) / canvas, float(y) / canvas))
    if points:
        shapes.append(points)
    return shapes


def mark(shapes):
    """The mark as a mask; a shape inside another cuts a hole."""
    mask = Image.new('L', (SCALE, SCALE), 0)
    for shape in shapes:
        one = Image.new('L', mask.size, 0)
        ImageDraw.Draw(one).polygon([(x * SCALE, y * SCALE) for x, y in shape],
                                    fill=255)
        mask = ImageChops.difference(mask, one)
    return mask.crop(mask.getbbox())


def gradient(size, top, bottom):
    strip = Image.new('RGB', (1, size))
    for row in range(size):
        part = row / (size - 1)
        strip.putpixel((0, row),
                       tuple(round(a + (b - a) * part)
                             for a, b in zip(top, bottom)))
    return strip.resize((size, size))


def fitted(mask, box):
    ratio = box / max(mask.size)
    return mask.resize((round(mask.width * ratio), round(mask.height * ratio)),
                       Image.LANCZOS)


def app_icon(shapes):
    """White mark with a soft shadow on a black rounded square."""
    icon = Image.new('RGBA', (SCALE, SCALE), (0, 0, 0, 0))
    plate = Image.new('L', icon.size, 0)
    ImageDraw.Draw(plate).rounded_rectangle((32, 32, SCALE - 33, SCALE - 33),
                                            radius=220, fill=255)
    icon.paste(gradient(SCALE, (40, 42, 48), (7, 8, 10)), (0, 0), plate)
    glyph = fitted(mark(shapes), round(SCALE * 0.66))
    x, y = (SCALE - glyph.width) // 2, (SCALE - glyph.height) // 2
    icon.paste((0, 0, 0, 255), (x, y + 18), glyph.point(lambda v: v * 0.55))
    white = gradient(SCALE, (255, 255, 255), (196, 200, 208))
    icon.paste(white.crop((0, 0, glyph.width, glyph.height)), (x, y), glyph)
    return icon


def flat(shapes, width, height, colour):
    image = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    glyph = fitted(mark(shapes), min(width, height))
    image.paste(colour, ((width - glyph.width) // 2,
                         (height - glyph.height) // 2), glyph)
    return image


def render(branding, out):
    """Writes every file the upstream resource list expects into out."""
    shapes = outline(branding)
    (out / 'product_icon').mkdir(parents=True, exist_ok=True)
    icon = app_icon(shapes)
    for size in ICON_SIZES:
        icon.resize((size, size), Image.LANCZOS).save(
            out / 'product_icon' / f'{size}x{size}.png')
    icon.save(out / 'app.ico', format='ICO',
              sizes=[(s, s) for s in ICON_SIZES])
    black, white = (0, 0, 0, 255), (255, 255, 255, 255)
    for name, width, height, colour in (
            ('product_logo', 140, 32, black),
            ('product_logo_200', 280, 64, black),
            ('product_logo_white', 140, 32, white),
            ('product_logo_white_200', 280, 64, white),
            ('product_logo_22_mono', 22, 22, (60, 64, 67, 255))):
        flat(shapes, width, height, colour).save(out / f'{name}.png')
    for name in COPIED:
        shutil.copyfile(branding / name, out / name)
