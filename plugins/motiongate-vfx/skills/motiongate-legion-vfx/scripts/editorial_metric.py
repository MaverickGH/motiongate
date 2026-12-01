"""One attributed measurement with stable typography and an animated reveal."""
from math import isfinite

from PIL import Image, ImageChops, ImageDraw

from motion_primitives import clamp, ease

THEMES = {
    'graphite': ('#101e29', '#283e4a', '#fff8ed', '#a8cfcb', '#ff7768'),
    'paper': ('#f2eee0', '#cfbfa8', '#172428', '#495850', '#a43224'),
}


def validate_metric(effect):
    items = effect.get('items')
    if not isinstance(items, list) or len(items) != 1 or not isinstance(items[0], dict):
        raise ValueError('Metric card requires one data item')
    item = items[0]
    value = item.get('value')
    if type(value) not in (int, float) or not -1e9 <= value <= 1e9:
        raise ValueError('Metric value must be finite and between ±1 billion')
    for text, limit, required in (
        (effect.get('title'), 60, True), (item.get('unit', ''), 24, False),
        (effect.get('source_label'), 70, True),
    ):
        if (not isinstance(text, str) or len(text) > limit or
                (required and not text.strip()) or any(ord(char) < 32 for char in text)):
            raise ValueError('Metric card requires a short title, unit and source')
    if effect.get('theme', 'graphite') not in THEMES or type(item.get('approximate', False)) is not bool:
        raise ValueError('Invalid metric card theme or approximation')
    box = effect.get('box')
    if (not isinstance(box, (tuple,list)) or len(box) != 4 or
            not all(type(v) in (int,float) and isfinite(v) for v in box) or
            not (0<=box[0]<box[2]<=1080 and 0<=box[1]<box[3]<=1920) or
            not 620<=box[2]-box[0]<=1080 or not 360<=box[3]-box[1]<=720):
        raise ValueError('Metric card box is outside supported dimensions')


def validate_metric_fit(renderer, effect):
    width = (effect['box'][2]-effect['box'][0]-68)*renderer.s
    for role, value in (
        ('display', effect['title']), ('body', effect['items'][0].get('unit','')),
        ('mono', effect['source_label']),
    ):
        if renderer.role_font(role,20).getlength(value) > width:
            raise ValueError('Сократите текст карточки показателя, чтобы он помещался в одну строку')


def display_metric(value, approximate):
    decimal = f'{abs(value):,.3f}'.rstrip('0').rstrip('.').replace(',', '\u202f').replace('.', ',')
    return ('≈ ' if approximate else '') + ('−' if value < 0 else '') + decimal


def render_metric(renderer, effect, time):
    item = effect['items'][0]
    box = effect['box']
    left, top, right, bottom = box
    background, border, ink, muted, accent = THEMES[effect.get('theme', 'graphite')]
    width = right-left-68
    key = ('editorial-stat', tuple(box), effect['title'], effect['source_label'],
           item['value'], item.get('unit'), item.get('approximate'), background)
    if key not in renderer.cache:
        tile = renderer.empty()
        renderer.rr(tile, box, background, 23, border, 2)
        renderer.line(tile, [(left+28, top+2), (left+160, top+2)], accent, 4)
        renderer.text(tile, (left+34,top+36), effect['title'], 45, ink, 'lt', width)
        value = display_metric(item['value'], item.get('approximate', False))
        renderer.text(tile, (left+31,top+105), value, 125, accent, 'lt', width)
        renderer.role_text(tile, (left+35,top+244), item.get('unit',''), 35, ink, 'body', width)
        renderer.line(tile, [(left+34,bottom-72), (right-34,bottom-72)], border, 2)
        renderer.role_text(tile, (left+35,bottom-52), effect['source_label'], 27, muted, 'mono', width)
        renderer.cache[key] = tile.crop(renderer.xy(box))
    tile = renderer.cache[key]
    elapsed = time-effect['start']
    duration = effect['end']-effect['start']
    reveal = ease(elapsed/min(.42,duration*.38))
    opacity = min(ease(elapsed/min(.19,duration*.3)), clamp((duration-elapsed)/min(.18,duration*.3)))
    image = tile.copy()
    mask = Image.new('L',tile.size)
    ImageDraw.Draw(mask).rectangle((0,0,round(tile.width*(.7+.3*reveal)),tile.height),fill=round(opacity*255))
    image.putalpha(ImageChops.multiply(tile.getchannel('A'),mask))
    out = renderer.empty()
    out.alpha_composite(image,renderer.xy((left,top)))
    return out
