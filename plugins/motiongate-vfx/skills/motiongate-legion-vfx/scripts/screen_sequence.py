"""Speech-timed screenshot edits with a stable presentation window."""
from bisect import bisect_right
from math import isfinite

from PIL import Image, ImageOps

from effect_transform import EASINGS, segment_progress
from motion_primitives import CORAL, CREAM, MINT, smooth


def validate_sequence(effect):
    shots = effect.get('shots')
    if not isinstance(shots, list) or not shots:
        raise ValueError('Browser sequence requires at least one shot')
    box = effect.get('box', [60, 224, 1020, 1360])
    if len(box) != 4 or not (0 <= box[0] < box[2] <= 1080 and 0 <= box[1] < box[3] <= 1920):
        raise ValueError('Browser sequence box must fit the design canvas')
    if box[2] - box[0] < 320 or box[3] - box[1] < 360:
        raise ValueError('Browser sequence box needs at least 320×360 design pixels')
    previous_time = None
    previous_shot = None
    for index, shot in enumerate(shots):
        time = shot.get('at')
        if not isinstance(time, (int, float)) or not isfinite(time):
            raise ValueError('Every browser shot needs a finite absolute time')
        if index == 0 and time != effect['start']:
            raise ValueError('First browser shot must start with the effect')
        if (previous_time is not None and time <= previous_time) or time >= effect['end']:
            raise ValueError('Browser shot times must rise strictly within the effect')
        if not isinstance(shot.get('image'), str) or not shot['image'].strip():
            raise ValueError('Every browser shot needs a source image')
        if shot.get('fit', 'contain') not in ('contain', 'cover'):
            raise ValueError('Browser shot fit must be contain or cover')
        transition = shot.get('transition', 'slide')
        if transition not in ('cut', 'slide', 'reveal', 'focus'):
            raise ValueError('Browser shot transition must be cut, slide, reveal or focus')
        if transition == 'focus' and (
            previous_shot is None or shot['image'] != previous_shot['image'] or
            shot.get('fit') != 'cover' or previous_shot.get('fit') != 'cover'
        ):
            raise ValueError('Focus needs two consecutive cover shots of the same source image')
        transition_seconds = shot.get('transition_seconds', .32)
        limit = 3 if transition == 'focus' else 1
        if not isinstance(transition_seconds, (int, float)) or not 0 <= transition_seconds <= limit:
            raise ValueError(f'Browser shot transition must be 0–{limit} seconds')
        if transition == 'focus' and shot.get('focus_ease', 'ease-in-out') not in EASINGS:
            raise ValueError('Invalid focus easing curve')
        if index and transition in ('slide', 'reveal', 'focus'):
            next_time = shots[index+1].get('at') if index + 1 < len(shots) else effect['end']
            if isinstance(next_time, (int, float)) and time + transition_seconds >= next_time:
                raise ValueError('Browser shot needs a stable reading interval after its transition')
        if 'crop' in shot:
            crop = shot['crop']
            if len(crop) != 4 or not (0 <= crop[0] < crop[2] and 0 <= crop[1] < crop[3]):
                raise ValueError('Browser shot crop must be [left, top, right, bottom] source pixels')
        previous_time = time
        previous_shot = shot


def validate_sequence_assets(renderer, effect):
    for shot in effect['shots']:
        image = renderer.image(shot['image'])
        crop = shot.get('crop')
        if crop and (crop[2] > image.width or crop[3] > image.height):
            raise ValueError(f'Browser crop exceeds source dimensions: {shot["image"]}')


def _tile(primitives, shot, size):
    key = ('screen_sequence_tile', shot['image'], tuple(shot.get('crop', ())), shot.get('fit', 'contain'), size)
    if key not in primitives.cache:
        picture = primitives.image(shot['image'])
        if 'crop' in shot:
            crop = tuple(shot['crop'])
            if crop[2] > picture.width or crop[3] > picture.height:
                raise ValueError(f'Browser crop exceeds source dimensions: {shot["image"]}')
            picture = picture.crop(crop)
        if shot.get('fit', 'contain') == 'cover':
            tile = ImageOps.fit(picture, size, Image.Resampling.LANCZOS)
        else:
            # Resize explicitly in both directions to make small crops legible.
            scale = min(size[0] / picture.width, size[1] / picture.height)
            picture = picture.resize(
                (max(1, round(picture.width * scale)), max(1, round(picture.height * scale))),
                Image.Resampling.LANCZOS,
            )
            tile = Image.new('RGBA', size, '#0b1017')
            tile.alpha_composite(picture, ((size[0]-picture.width)//2, (size[1]-picture.height)//2))
        primitives.cache[key] = tile
    return primitives.cache[key]


def _focus_box(picture, shot, size):
    left, top, right, bottom = shot.get('crop', (0,0,picture.width,picture.height))
    if right > picture.width or bottom > picture.height:
        raise ValueError(f'Browser crop exceeds source dimensions: {shot["image"]}')
    width, height = right-left, bottom-top
    aspect = size[0]/size[1]
    if width > height*aspect:
        margin = (width-height*aspect)/2
        left,right = left+margin,right-margin
    else:
        margin = (height-width/aspect)/2
        top,bottom = top+margin,bottom-margin
    return left,top,right,bottom


def _focus(primitives, previous, shot, size, progress):
    picture = primitives.image(shot['image'])
    a = _focus_box(picture, previous, size)
    b = _focus_box(picture, shot, size)
    visible = tuple(start+(end-start)*progress for start,end in zip(a,b))
    # In-between frames are disposable. Only held shots use the tile cache.
    return picture.resize(size,Image.Resampling.LANCZOS,box=visible)


def render_sequence(primitives, effect, time):
    shots = effect['shots']
    index = max(0, bisect_right([shot['at'] for shot in shots], time) - 1)
    shot = shots[index]
    x, y, right, bottom = effect.get('box', [60, 224, 1020, 1360])
    view = primitives.xy((x+18, y+133, right-18, bottom-125))
    size = (view[2]-view[0], view[3]-view[1])
    window = Image.new('RGBA', size, '#0b1017')
    duration = shot.get('transition_seconds', .32)
    q = 1
    transition = shot.get('transition', 'slide')
    if index and duration and transition in ('slide', 'reveal', 'focus'):
        progress = min(1,(time - shot['at']) / duration)
        if transition == 'focus' and 'focus_ease' in shot:
            q = segment_progress({'ease':shot['focus_ease']},progress)
        else:
            q = smooth(progress)
    if q < 1 and transition == 'focus':
        window.alpha_composite(_focus(primitives,shots[index-1],shot,size,q))
    elif q < 1:
        offset = round(size[0] * q)
        previous, incoming = _tile(primitives, shots[index-1], size), _tile(primitives, shot, size)
        if transition == 'reveal':
            window.alpha_composite(previous)
            if offset:
                window.alpha_composite(incoming.crop((0, 0, offset, size[1])))
        else:
            window.alpha_composite(previous, (-offset, 0))
            window.alpha_composite(incoming, (size[0]-offset, 0))
    else:
        window.alpha_composite(_tile(primitives, shot, size))

    design = primitives.config.get('design', {})
    accent = design.get('accent', CORAL)
    text = design.get('text', CREAM)
    muted = design.get('muted', MINT)
    layer = Image.new('RGBA', (primitives.w, primitives.h), design.get('stage', '#10151d')) if effect.get('full_stage') else primitives.empty()
    primitives.rr(layer, (x, y, right, bottom), design.get('panel', '#19222e'), 26, design.get('edge', '#48586b'), 2)
    primitives.line(layer, [(x+26, y+25), (x+167, y+25)], accent, 4)
    primitives.role_text(layer, (x+26, y+54), effect.get('title', ''), 57, text, 'display', right-x-168)
    displayed_index = index-1 if q < .5 else index
    counter = f'{displayed_index+1:02d} / {len(shots):02d}'
    counter_width = primitives.role_font('mono', 24).getlength(counter)/primitives.s
    primitives.role_text(layer, (right-25-counter_width, y+61), counter, 24, muted, 'mono')
    layer.alpha_composite(window, view[:2])
    displayed = shots[displayed_index]
    has_focus = any(shot.get('transition') == 'focus' for shot in shots)
    if has_focus:
        primitives.rr(layer, (x+16,bottom-115,right-16,bottom-14), '#0a151f', 12, '#587180', 1)
        primitives.role_text(layer, (x+36,bottom-101), displayed.get('label', ''), 43, '#fff8ee', 'display', right-x-72)
        primitives.role_text(layer, (x+36,bottom-44), effect.get('source_label', ''), 25, '#a9ecde', 'mono', right-x-72)
        for cx,cy,dx,dy in [(x+18,y+133,1,1),(right-18,y+133,-1,1),
                            (x+18,bottom-125,1,-1),(right-18,bottom-125,-1,-1)]:
            primitives.line(layer, [(cx,cy+dy*24),(cx,cy),(cx+dx*24,cy)], '#7ff1d5', 4)
        if transition == 'focus' and q < 1:
            primitives.line(layer, [(x+22,bottom-123),(x+22+(right-x-44)*q,bottom-123)], '#7ff1d5', 4)
    else:
        primitives.role_text(layer, (x+26, bottom-102), displayed.get('label', ''), 39, text, 'body', right-x-52)
        primitives.role_text(layer, (x+26, bottom-45), effect.get('source_label', ''), 23, muted, 'mono', right-x-52)
    return layer
