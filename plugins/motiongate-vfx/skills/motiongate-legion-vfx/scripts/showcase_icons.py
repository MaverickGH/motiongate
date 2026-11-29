"""Shared vector pictograms for MotionGate overlays."""
from PIL import ImageDraw

ICONS = frozenset(('map', 'target', 'page', 'code', 'folder', 'layers', 'remix',
                   'prompt', 'spark', 'browser', 'arrow'))


def draw_icon(motion, frame, name, x, y, size, color):
    """Original, shared 24-unit pictograms, drawn in screen space."""
    x, y, size = (value * motion.s for value in (x, y, size))
    draw = ImageDraw.Draw(frame)
    stroke = max(2, round(size * .075))

    def xy(point):
        return tuple(round(origin + value * size / 24) for origin, value in zip((x, y), point))

    def line(*points):
        draw.line([xy(p) for p in points], fill=color, width=stroke, joint='curve')

    def box(left, top, right, bottom, radius=0):
        draw.rounded_rectangle((*xy((left, top)), *xy((right, bottom))), round(radius * size / 24),
                               outline=color, width=stroke)

    def dot(cx, cy, radius):
        draw.ellipse((*xy((cx-radius, cy-radius)), *xy((cx+radius, cy+radius))), fill=color)

    if name == 'map':
        draw.ellipse((*xy((3, 3)), *xy((21, 21))), outline=color, width=stroke)
        draw.ellipse((*xy((7, 7)), *xy((17, 17))), outline=color, width=stroke)
        line((12, 12), (20, 5))
        dot(14, 14, 1.15)
    elif name == 'target':
        for start, end in zip(((2, 8), (16, 2), (22, 16), (8, 22)),
                              (((2, 2), (8, 2)), ((22, 2), (22, 8)),
                               ((22, 22), (16, 22)), ((2, 22), (2, 16)))):
            line(start, *end)
        line((7, 12), (10, 15), (17, 8))
    elif name in ('page', 'code'):
        line((5, 22), (5, 2), (15, 2), (20, 7), (20, 22), (5, 22))
        line((15, 2), (15, 7), (20, 7))
        if name == 'page':
            line((8, 12), (17, 12))
            line((8, 16), (15, 16))
        else:
            line((11, 11), (8, 14), (11, 17))
            line((14, 11), (17, 14), (14, 17))
    elif name == 'folder':
        line((2, 20), (2, 5), (10, 5), (12, 8), (22, 8), (22, 20), (2, 20))
        line((2, 12), (22, 12))
    elif name == 'layers':
        for delta in (0, 5, 10):
            line((2, 8+delta), (12, 13+delta), (22, 8+delta))
        line((2, 8), (12, 3), (22, 8))
    elif name == 'remix':
        line((3, 7), (19, 7), (15, 3))
        line((19, 7), (15, 11))
        line((21, 17), (5, 17), (9, 13))
        line((5, 17), (9, 21))
    elif name == 'prompt':
        box(2, 4, 22, 20, 2)
        line((6, 8), (10, 12), (6, 16))
        line((13, 16), (18, 16))
    elif name == 'spark':
        for a, b in (((12, 2), (12, 7)), ((12, 17), (12, 22)), ((2, 12), (7, 12)),
                     ((17, 12), (22, 12)), ((5, 5), (8, 8)), ((16, 16), (19, 19)),
                     ((19, 5), (16, 8)), ((5, 19), (8, 16))):
            line(a, b)
        dot(12, 12, 1.35)
    elif name == 'browser':
        box(2, 3, 22, 21, 2)
        line((2, 8), (22, 8))
        dot(5, 5.5, .8)
        dot(8, 5.5, .8)
        line((10, 11), (16, 14), (10, 18), (10, 11))
    elif name == 'arrow':
        line((5, 19), (19, 5), (9, 5))
        line((19, 5), (19, 15))
