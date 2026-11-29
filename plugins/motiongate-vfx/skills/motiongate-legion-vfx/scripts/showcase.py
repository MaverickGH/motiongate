"""Staggered phone showcases, address holds, diagrams and icon strips."""
from functools import lru_cache
from math import hypot, isfinite
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

from motion_primitives import CORAL, CREAM, MINT, smooth
from showcase_icons import ICONS, draw_icon

ICON_BOX = (76, 1100, 1004, 1340)
CTA_BOX = (76, 1084, 912, 1240)
LILAC = '#cdd1ff'
RULE = '#536078'


def number(value):
    return type(value) in (int, float) and isfinite(value)


def valid_box(box, width, height):
    return (isinstance(box, (tuple, list)) and len(box) == 4 and all(map(number, box)) and
            0 <= box[0] < box[2] <= 1080 and 0 <= box[1] < box[3] <= 1920 and
            box[2]-box[0] >= width and box[3]-box[1] >= height)


def phone_entries(effect):
    return [screen.get('at', effect['start'] + i*.96)
            for i, screen in enumerate(effect['screens'])]


def icon_boxes(effect):
    x, y, right, bottom = effect.get('box', ICON_BOX)
    width = (right-x)/len(effect['items'])
    return [item.get('box', (x+i*width, y, x+(i+1)*width, bottom))
            for i, item in enumerate(effect['items'])]


def edge_path(source, target):
    x, y, right, bottom = source
    tx, ty, tr, tb = target
    ax, ay, bx, by = (x+right)/2, (y+bottom)/2, (tx+tr)/2, (ty+tb)/2
    if bottom+20 <= ty or tb+20 <= y:
        start, end = (bottom, ty) if bottom+20 <= ty else (y, tb)
        mid = (start+end)/2
        return ((ax, start), (ax, mid), (bx, mid), (bx, end))
    if right+20 <= tx or tr+20 <= x:
        start, end = (right, tx) if right+20 <= tx else (x, tr)
        mid = (start+end)/2
        return ((start, ay), (mid, ay), (mid, by), (end, by))
    raise ValueError('Оставьте между связанными блоками хотя бы 20 px по одной из осей')


def validate_graphic_assets(motion, effect):
    if effect.get('variant') not in ('signal-flow', 'icon-strip'):
        return
    for item in effect.get('nodes', effect.get('items', [])):
        if not item.get('image'):
            continue
        path = Path(item['image'])
        if path.is_absolute() or '..' in path.parts or path.suffix.lower() not in ('.png', '.webp', '.jpg', '.jpeg'):
            raise ValueError('Укажите PNG, WebP или JPEG внутри папки ассетов проекта')
        resolved = (motion.asset_root/path).resolve()
        if motion.asset_root not in resolved.parents or not resolved.is_file():
            raise ValueError(f'Изображение не найдено в папке ассетов: {path}')
        try:
            with Image.open(resolved) as image:
                image.verify()
        except (OSError, SyntaxError) as error:
            raise ValueError(f'Не удалось прочитать изображение: {path}') from error


def validate_showcase(effect):
    mode = effect.get('variant')
    start, end = effect['start'], effect['end']
    if mode == 'phone-showcase':
        screens = effect.get('screens', [])
        if not isinstance(screens, list) or not 1 <= len(screens) <= 3:
            raise ValueError('Phone showcase needs one to three screens')
        for screen in screens:
            if not screen.get('image') or not screen.get('label'):
                raise ValueError('Each phone needs a local image and a label')
            if 'crop' in screen:
                crop = screen['crop']
                if (not isinstance(crop, (tuple, list)) or len(crop) != 4 or
                    not all(map(number, crop)) or not (0 <= crop[0] < crop[2] and 0 <= crop[1] < crop[3])):
                    raise ValueError('Phone crop must be a positive source rectangle')
        times = phone_entries(effect)
        if (not all(map(number, times)) or times[0] < start or times[-1]+1.46 > end+1e-6
            or any(b-a < .94-1e-6 for a, b in zip(times, times[1:]))):
            raise ValueError('Space phone entries by at least .94s and leave 1.46s after the last entry')
        items = screens
    elif mode == 'address-hold':
        url = effect.get('url')
        if not isinstance(url, str) or not url.strip() or not valid_box(effect.get('box', CTA_BOX), 430, 134):
            raise ValueError('Address hold needs a URL and a box at least 430 by 134')
        intro = effect.get('intro_seconds', .28)
        if not number(intro) or not 0 <= intro <= .8 or end-start-intro < 2-1e-6:
            raise ValueError('Leave at least 2s for the address after its entrance')
        return
    elif mode == 'signal-flow':
        items = effect.get('nodes', [])
        edges = effect.get('edges', [])
        if not isinstance(items, list) or not 2 <= len(items) <= 8:
            raise ValueError('Signal flow needs two to eight nodes')
        for node in items:
            if not node.get('label') or not valid_box(node.get('box'), 140, 116 if node.get('detail') else 78):
                raise ValueError('Each signal node needs a label, at least 140 by 78, or 140 by 116 with detail')
            at = node.get('at', start)
            if not number(at) or not start <= at < end:
                raise ValueError('Момент появления блока должен быть в пределах схемы')
        if not isinstance(edges, list) or len(edges) > 24:
            raise ValueError('Схема поддерживает до 24 связей')
        seen = set()
        for edge in edges:
            source, target = edge.get('from'), edge.get('to')
            at, seconds = edge.get('at', start+.2), edge.get('seconds', .55)
            if (type(source) is not int or type(target) is not int or
                not 0 <= source < len(items) or not 0 <= target < len(items) or
                source == target or (source, target) in seen):
                raise ValueError('Укажите разные блоки и избегайте дублирующих связей')
            seen.add((source, target))
            edge_path(items[source]['box'], items[target]['box'])
            if not number(at) or not number(seconds) or not start <= at < end or not 0 < seconds <= end-at+1e-6:
                raise ValueError('Signal flow edge timing must fit within the effect')
    else:
        items = effect.get('items', [])
        if not isinstance(items, list) or not 1 <= len(items) <= 4 or not valid_box(effect.get('box', ICON_BOX), 420, 178):
            raise ValueError('Icon strip needs one to four items and a box at least 420 by 178')
        for i, item in enumerate(items):
            at = item.get('at', start+i*.12)
            if not (item.get('icon') or item.get('image')) or not item.get('label') or not number(at) or not start <= at <= end-.24+1e-6:
                raise ValueError('Иконке нужны изображение или символ, подпись и 0,24 с на появление')
            if 'box' in item and not valid_box(item['box'], 96, 150):
                raise ValueError('Разместите иконку размером не менее 96 × 150 px внутри кадра')

    for item in items:
        if item.get('icon') is not None and item['icon'] not in ICONS:
            raise ValueError(f"Unknown showcase icon: {item['icon']}")
        if mode != 'phone-showcase' and item.get('image'):
            if item.get('origin') not in ('official', 'capture', 'generated') or not item.get('source'):
                raise ValueError('Добавьте происхождение и источник изображения')


def phone_pose(index, count, elapsed):
    """Return design-space center, chassis size, and tilt for a visible phone."""
    origin = -332 if index % 2 == 0 else 1412
    hero = (540, 824, 444, 964, 0)
    if count == 1:
        park = (540, 613, 328, 712, 0)
    elif index < 2:
        park = (215 if index == 0 else 865, 689, 240, 522, -.30 if index == 0 else .30)
    else:
        park = (540, 643, 305, 662, .04)
    depart = .90 if index == count-1 else .80
    entry = smooth(elapsed/.42)
    settle = smooth((elapsed-depart)/.56)
    offscreen = (origin, 872, 444, 964, -.64 if index % 2 == 0 else .64)
    return tuple((a+(b-a)*entry)*(1-settle)+c*settle for a, b, c in zip(offscreen, hero, park))


@lru_cache(maxsize=4)
def studio(size, color):
    base = ImageOps.colorize(Image.linear_gradient('L').resize(size), color, '#080c16')
    return base.convert('RGBA')


def phone_shell(motion, screen, accent):
    crop = tuple(screen['crop']) if 'crop' in screen else None
    key = ('showcase-phone', screen['image'], crop, accent)
    if key not in motion.cache:
        source = motion.image(screen['image'])
        if crop:
            if crop[2] > source.width or crop[3] > source.height:
                raise ValueError('Phone crop extends beyond its source image')
            source = source.crop(crop)
        chassis = Image.new('RGBA', (444, 964))
        draw = ImageDraw.Draw(chassis)
        draw.rounded_rectangle((0, 0, 443, 963), 38, fill='#101620', outline=accent, width=3)
        draw.line((34, 3, 400, 3), fill='#eef3ff', width=2)
        display = (418, 918)
        fit = ImageOps.contain(source, display, Image.Resampling.LANCZOS)
        glass = Image.new('RGBA', display, '#080e18')
        glass.alpha_composite(fit, ((display[0]-fit.width)//2, (display[1]-fit.height)//2))
        mask = Image.new('L', display)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, 417, 917), 26, fill=255)
        chassis.paste(glass, (13, 21), mask)
        draw.rounded_rectangle((189, 7, 255, 12), 3, fill='#6b7c96')
        draw.rounded_rectangle((174, 950, 269, 954), 2, fill='#67758d')
        motion.cache[key] = chassis
    return motion.cache[key]


def phone_showcase(motion, effect, t):
    layer = motion.empty()
    if effect.get('background'):
        source = motion.image(effect['background'])
        key = ('showcase-background', effect['background'])
        if key not in motion.cache:
            motion.cache[key] = ImageOps.fit(source.convert('RGB'), layer.size, Image.Resampling.LANCZOS).convert('RGBA')
        layer.alpha_composite(motion.cache[key])
    elif effect.get('full_stage', True):
        layer.alpha_composite(studio(layer.size, '#1f2b43'))

    screens = effect['screens']
    times = phone_entries(effect)
    colors = (MINT, CORAL, LILAC)
    if effect.get('title'):
        motion.text(layer, (76, 144), effect['title'], 58, CREAM, 'lt', 928)
        motion.line(layer, ((76, 230), (1004, 230)), RULE, 2)
    index = -1
    for i, (screen, at) in enumerate(zip(screens, times)):
        if t < at:
            break
        index = i
        x, y, w, h, tilt = phone_pose(i, len(screens), t-at)
        shell = phone_shell(motion, screen, screen.get('accent', colors[i]))
        layer.alpha_composite(motion.warp(shell, x, y, w/280, tilt, height=h*280/w))
    if index < 0:
        return layer
    if t < times[-1]+1.46:
        screen = screens[index]
        color = screen.get('accent', colors[index])
        if screen.get('icon'):
            draw_icon(motion, layer, screen['icon'], 77, 274, 55, color)
        motion.text(layer, (150 if screen.get('icon') else 76, 274), screen['label'], 57, color, 'lt', 850)
    else:
        for i, screen in enumerate(screens):
            color = screen.get('accent', colors[i])
            x = phone_pose(i, len(screens), 2)[0]
            if screen.get('icon'):
                draw_icon(motion, layer, screen['icon'], x-19, 988, 38, color)
            motion.text(layer, (x, 1046), screen['label'], 40, CREAM, 'mm', 262)
    return layer


def address_width(motion, effect):
    x, _, right, _ = effect.get('box', CTA_BOX)
    width = right-x-(102 if effect.get('arrow', True) else 48)
    if motion.font(48).getlength(effect['url']) > width*motion.s:
        raise ValueError('Сократите адрес или увеличьте его плашку')
    return width


def address_hold(motion, effect, t):
    layer = motion.empty()
    x, y, right, bottom = effect.get('box', CTA_BOX)
    accent = effect.get('accent', CORAL)
    intro = effect.get('intro_seconds', .28)
    progress = smooth((t-effect['start'])/intro) if intro else 1
    if effect.get('backplate', True):
        motion.rr(layer, (x, y, right, bottom), '#0b1321', 16)
    motion.line(layer, ((x+16, y+2), (x+16+(right-x-32)*progress, y+2)), accent, 3)
    subtitle = effect.get('subtitle')
    if subtitle:
        motion.text(layer, (x+24, y+20), subtitle, 32, LILAC, 'lt', right-x-48)
    if effect.get('arrow', True):
        draw_icon(motion, layer, 'arrow', right-62, (y+bottom)/2-17+(22 if subtitle else 0), 42, accent)
    width = address_width(motion, effect)
    motion.text(layer, (x+24, (y+bottom)/2+(23 if subtitle else 0)), effect['url'],
                min(110, int((bottom-y)*(.61 if subtitle else .75))), CREAM, 'lm', width)
    if progress < 1:
        layer.putalpha(layer.getchannel('A').point(lambda alpha: round(alpha*progress)))
    return layer


def wire(motion, layer, points, progress, accent):
    motion.line(layer, points, RULE, 3)
    if progress <= 0:
        return
    lengths = [hypot(b[0]-a[0], b[1]-a[1]) for a, b in zip(points, points[1:])]
    remaining = sum(lengths)*progress
    visible = [points[0]]
    for a, b, length in zip(points, points[1:], lengths):
        if remaining < length:
            visible.append(tuple(x+(y-x)*remaining/length for x, y in zip(a, b)))
            break
        remaining -= length
        visible.append(b)
    motion.line(layer, visible, accent, 4)
    if progress < 1:
        x, y = visible[-1]
        draw = ImageDraw.Draw(layer)
        draw.ellipse(motion.xy((x-7, y-7, x+7, y+7)), outline=accent, width=max(1, round(2*motion.s)))
        draw.ellipse(motion.xy((x-3, y-3, x+3, y+3)), fill=CREAM)


def signal_flow(motion, effect, t):
    layer = motion.empty()
    nodes = effect['nodes']
    if effect.get('full_stage'):
        layer.alpha_composite(studio(layer.size, '#262039'))
    if effect.get('title'):
        motion.text(layer, (76, 172), effect['title'], 85, CREAM, 'lt', 928)
    edge_labels = []
    for edge in effect.get('edges', []):
        source, target = (nodes[edge[key]] for key in ('from','to'))
        if t < source.get('at', effect['start']):
            continue
        points = edge_path(source['box'], target['box'])
        at = edge.get('at', effect['start']+.2)
        p = smooth((t-at)/edge.get('seconds', .55))
        wire(motion, layer, points, p, edge.get('accent', MINT))
        if edge.get('label') and t >= at:
            a, b = points[1:3]
            center = ((a[0]+b[0])/2, (a[1]+b[1])/2)
            edge_labels.append((center, edge['label']))
    for (x, y), label in edge_labels:
        width = min(355, motion.font(25).getlength(label)/motion.s+28)
        motion.rr(layer, (x-width/2, y-17, x+width/2, y+17), '#171e30', 8)
        motion.text(layer, (x, y), label, 25, CREAM, 'mm', width-20)
    for node in nodes:
        if t < node.get('at', effect['start']):
            continue
        x, y, right, bottom = node['box']
        color = node.get('accent', LILAC)
        cy = (y+bottom)/2
        motion.rr(layer, node['box'], '#171e30', 17, outline=color, width=2)
        indent = 19
        if node.get('image'):
            width = min(154, (right-x)*.34)
            height = min(116, bottom-y-20)
            motion.paste_image(layer, node['image'], (x+15, cy-height/2, x+15+width, cy+height/2), radius=6)
            indent = width+26
        elif node.get('icon'):
            draw_icon(motion, layer, node['icon'], x+18, cy-20, 40, color)
            indent = 72
        motion.text(layer, (x+indent, cy-(15 if node.get('detail') else 0)), node['label'],
                    51, CREAM, 'lm', right-x-indent-13)
        if node.get('detail'):
            motion.text(layer, (x+indent, cy+30), node['detail'], 29, color, 'lm', right-x-indent-13)
    return layer


def icon_strip(motion, effect, t):
    layer = motion.empty()
    x, y, right, _ = effect.get('box', ICON_BOX)
    motion.line(layer, ((x,y), (right,y)), RULE, 2)
    for i, (item, box) in enumerate(zip(effect['items'], icon_boxes(effect))):
        at = item.get('at', effect['start']+i*.12)
        progress = smooth((t-at)/.24)
        if not progress:
            continue
        tile = motion.empty()
        left, top, right, bottom = box
        width = right-left
        if i and 'box' not in item:
            motion.line(tile, ((left,top+16), (left,bottom-14)), RULE, 2)
        color = item.get('accent', (LILAC, MINT, CORAL, LILAC)[i])
        offset = (1-progress)*12
        size = min(68, (bottom-top)*.31, width*.46)
        if item.get('image'):
            motion.paste_image(tile, item['image'], (left+15, top+17+offset, left+15+size, top+17+offset+size), radius=5)
        else:
            draw_icon(motion, tile, item['icon'], left+15, top+17+offset, size, color)
        motion.text(tile, (left+15, top+size+31+offset), item['label'], 40, CREAM, 'lt', width-28)
        if item.get('detail'):
            motion.text(tile, (left+15, bottom-29), item['detail'], 25, color, 'lt', width-28)
        if progress < 1:
            tile.putalpha(tile.getchannel('A').point(lambda alpha: round(alpha*progress)))
        layer.alpha_composite(tile)
    return layer


SHOWCASE_RENDERERS = {
    ('browser', 'phone-showcase'): phone_showcase,
    ('cta', 'address-hold'): address_hold,
    ('diagram', 'signal-flow'): signal_flow,
    ('panel', 'icon-strip'): icon_strip,
}
