"""Speech-led title and explanatory lines with a consistent brand accent."""
from PIL import ImageDraw

from motion_primitives import CORAL, CREAM, MINT, smooth


EDITORIAL_BOX = [64, 1048, 1016, 1370]


def render_editorial_panel(primitives, effect, time):
    x, y, right, bottom = effect.get('box', EDITORIAL_BOX)
    tokens = primitives.config.get('design', {})
    accent = tokens.get('accent', CORAL)
    paper = tokens.get('text', CREAM)
    muted = tokens.get('muted', MINT)
    panel = tokens.get('panel', '#171e28')
    edge = tokens.get('edge', '#465363')
    enter = smooth((time-effect['start'])/.34)
    layer = primitives.empty()

    outline = [(x,y), (right-29,y), (right,y+29), (right,bottom), (x,bottom), (x,y)]
    ImageDraw.Draw(layer).polygon([primitives.xy(point) for point in outline], fill=panel)
    primitives.line(layer, outline, edge, 2)
    primitives.line(layer, [(x+26,y), (x+26+(right-x-72)*enter,y)], accent, 4)

    primitives.role_text(layer, (x+26,y+30), effect.get('eyebrow', ''), 27, muted, 'mono', right-x-52)
    primitives.role_text(layer, (x+25,y+83), effect.get('title', ''), 66, paper, 'display', right-x-50)

    lines = effect.get('lines', [])
    times = effect.get('row_times', [effect['start']+.26+i*.23 for i in range(len(lines))])
    if len(lines) > 3 or len(times) != len(lines) or (lines and bottom-y < 173+44*len(lines)):
        raise ValueError('Editorial panel needs space for up to three rows and one timestamp per row')
    for i, (line, at) in enumerate(zip(lines, times)):
        q = smooth((time-at)/.26)
        if q:
            row = primitives.empty()
            row_y = y+173+i*44
            primitives.role_text(row, (x+26+14*(1-q),row_y), line, 33, muted, 'body', right-x-66)
            row.putalpha(row.getchannel('A').point(lambda alpha: round(alpha*q)))
            layer.alpha_composite(row)
    return layer
