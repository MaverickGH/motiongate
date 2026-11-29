"""Effect-level pose, in the 1080×1920 design space."""
from bisect import bisect_right
from math import cos, isfinite, radians, sin

from PIL import Image

PROPERTIES = ('x', 'y', 'scale', 'angle', 'opacity')
EASINGS = ('linear', 'ease-in', 'ease-out', 'ease-in-out')
LIMITS = ((-1080, 2160), (-1920, 3840), (.05, 5), (-3600, 3600), (0, 1))
ANCHORS = {'panel': (540, 1230), 'editorial': (540, 1209), 'icon-strip': (540, 1220), 'diagram': (540, 630), 'phone-showcase': (540, 824), 'cta': (540, 1162)}


def anchor(effect):
    if 'transform_anchor' in effect:
        return effect['transform_anchor']
    if 'box' in effect:
        x, y, right, bottom = effect['box']
        return (x+right)/2, (y+bottom)/2
    if effect.get('variant') == 'signal-flow':
        boxes = [node['box'] for node in effect['nodes']]
        return ((min(b[0] for b in boxes)+max(b[2] for b in boxes))/2,
                (min(b[1] for b in boxes)+max(b[3] for b in boxes))/2)
    return ANCHORS.get(effect.get('variant'), ANCHORS.get(effect['type'], (540, 960)))


def validate_transform(effect):
    keys = effect.get('transform_keys', [])
    if not isinstance(keys, list) or len(keys) > 180:
        raise ValueError('Допустимо до 180 ключей на эффект')
    if not keys:
        return
    point = anchor(effect)
    if (not isinstance(point, (tuple, list)) or len(point) != 2 or
        not all(type(v) in (int, float) and isfinite(v) for v in point)):
        raise ValueError('Неверный центр преобразования VFX')
    previous = effect['start']-1
    for key in keys:
        if not isinstance(key, dict):
            raise ValueError('Неверный формат ключа')
        strength = key.get('ease_strength', 1)
        if (key.get('ease', 'linear') not in EASINGS or
            type(strength) not in (int, float) or not isfinite(strength) or not 0 <= strength <= 1):
            raise ValueError('Неверная кривая или сила плавности ключа')
        at = key.get('at')
        if (type(at) not in (int, float) or not isfinite(at) or at <= previous or
            not effect['start']-1e-6 <= at < effect['end']):
            raise ValueError('Ключи должны идти по порядку внутри эффекта')
        for prop, (low, high) in zip(PROPERTIES, LIMITS):
            value = key.get(prop)
            if type(value) not in (int, float) or not isfinite(value) or not low <= value <= high:
                raise ValueError(f'Неверное значение ключа: {prop}')
        previous = at


def segment_progress(key, p):
    ease = key.get('ease')
    if ease == 'ease-in':
        shaped = p*p*p
    elif ease == 'ease-out':
        rest = 1-p
        shaped = 1-rest*rest*rest
    elif ease == 'ease-in-out':
        shaped = p*p*(3-2*p)
    else:
        return p
    return p + (shaped-p)*key.get('ease_strength', 1)


def pose(effect, t):
    keys = effect.get('transform_keys')
    ox, oy = anchor(effect)
    if not keys:
        return ox, oy, 1, 0, 1
    right = bisect_right([key['at'] for key in keys], t)
    a = keys[max(0, right-1)]
    b = keys[min(right, len(keys)-1)]
    p = (t-a['at'])/(b['at']-a['at']) if a is not b else 0
    progress = segment_progress(a, p)
    return tuple(a[k]+(b[k]-a[k])*progress for k in PROPERTIES)


def transform(motion, effect, layer, t):
    if not effect.get('transform_keys') or layer.getbbox() is None:
        return layer
    x, y, scale, angle, opacity = pose(effect, t)
    if not opacity:
        return motion.empty()
    ox, oy = anchor(effect)
    if (x, y, scale, angle, opacity) == (ox, oy, 1, 0, 1):
        return layer
    c, s = cos(radians(angle))/scale, sin(radians(angle))/scale
    k = motion.s
    result = layer.transform(layer.size, Image.Transform.AFFINE,
                             (c, s, (ox-c*x-s*y)*k, -s, c, (oy+s*x-c*y)*k),
                             Image.Resampling.BICUBIC)
    if opacity != 1:
        result.putalpha(result.getchannel('A').point(lambda alpha: round(alpha*opacity)))
    return result


def projected_box(effect, box, t):
    x, y, scale, angle, opacity = pose(effect, t)
    ox, oy = anchor(effect)
    r = radians(angle)
    c, s = cos(r), sin(r)
    left, top, right, bottom = box
    corners = [(left,top),(right,top),(right,bottom),(left,bottom)]
    projected = [[x+scale*(c*(px-ox)-s*(py-oy)), y+scale*(s*(px-ox)+c*(py-oy))]
                 for px, py in corners]
    xs, ys = zip(*projected)
    return [min(xs),min(ys),max(xs),max(ys)], projected, opacity
