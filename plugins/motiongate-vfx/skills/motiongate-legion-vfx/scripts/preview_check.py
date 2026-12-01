"""Geometry checks for vertical previews, in the compositor's 1080×1920 coordinates."""
import json
from math import cos, radians, sin
from pathlib import Path

from editorial_panel import EDITORIAL_BOX
from effect_transform import projected_box
from presenter_stage import stage_states
from showcase import CTA_BOX, ICON_BOX, icon_boxes, phone_entries, phone_pose

# Conservative review guides, inspired by ad references; organic UI varies.
PROFILES = json.loads((Path(__file__).resolve().parents[1]/'editor/profiles.json').read_text())
GUIDES = {**PROFILES, 'frame': {'box': [0,0,1080,1920]}}


def editorial_box(effect, style):
    if effect.get('variant') == 'editorial':
        return effect.get('box', EDITORIAL_BOX)
    if effect.get('variant') == 'icon-strip':
        return effect.get('box', ICON_BOX)
    return effect.get('box', style.get('content_box', [96, 1080, 984, 1380]))


def frame_items(active, time, style, source_crop=None):
    placed = []
    last_stage = next(((index, effect) for index, effect in reversed(active)
                       if effect.get('variant') == 'presenter-stage' and effect['type'] == 'browser'), None)
    order = {index: rank for rank,(index,_) in enumerate(active)}
    def stack(index, effect):
        return order[index]+(len(active) if effect.get('plane','front')=='front' else 0)

    front_stage = last_stage if last_stage and last_stage[1].get('plane','front')=='front' else None
    for index, effect in active:
        if effect['type'] == 'cta' and effect.get('variant') == 'address-hold':
            placed.append({'id': f'cta:{index}', 'label': effect['url'],
                           'bounds': list(effect.get('box', CTA_BOX)),
                           'guide': effect.get('safe_zone', True), 'hit': False})
        variant = effect.get('variant')
        if variant == 'phone-showcase':
            count = len(effect['screens'])
            for slot, at in enumerate(phone_entries(effect)):
                if time < at:
                    continue
                x, y, w, h, tilt = phone_pose(slot, count, time-at)
                skew = abs(tilt)*w/4
                box = [x-w/2, y-h/2-skew, x+w/2, y+h/2+skew]
                placed.append({'id': f'phone:{index}:{slot}', 'label': effect['screens'][slot]['label'],
                               'bounds': box, 'guide': False, 'hit': True,
                               'order': stack(index,effect)+(slot+1)/(count+1)})
        if variant in ('signal-flow', 'icon-strip'):
            is_node = variant == 'signal-flow'
            group = effect['nodes'] if is_node else effect['items']
            boxes = [item['box'] for item in group] if is_node else icon_boxes(effect)
            selectable = not front_stage or (effect.get('plane','front') == 'front' and order[index] > order[front_stage[0]])
            for slot, (item, box) in enumerate(zip(group, boxes)):
                reveal = item.get('at', effect['start']+(0 if is_node else slot*.12))
                visible = time >= reveal
                placed.append({'id': f'{"node" if is_node else "glyph"}:{index}:{slot}', 'label': item['label'],
                               'bounds': list(box), 'visible': visible,
                               'guide': visible and effect.get('safe_zone', True), 'hit': visible and selectable,
                               'order': stack(index,effect)+(slot+1)/(len(group)+1)})
        if effect['type'] == 'metrics' and variant == 'editorial-stat':
            placed.append({'id': f'metric:{index}', 'label': effect['title'],
                           'bounds': list(effect['box']),
                           'guide': effect.get('safe_zone', True),
                           'hit': not front_stage or (effect.get('plane','front') == 'front' and order[index] > order[front_stage[0]]),
                           'order': stack(index,effect)})
        if effect['type'] == 'browser' and not variant and any(shot.get('transition') == 'focus' for shot in effect.get('shots', [])):
            placed.append({'id': f'focus:{index}', 'label': effect.get('title','Приближение'),
                           'bounds': list(effect.get('box',[60,224,1020,1360])),
                           'guide': effect.get('safe_zone', True),
                           'hit': not front_stage or (effect.get('plane','front') == 'front' and order[index] > order[front_stage[0]]),
                           'order': stack(index,effect)})
        if effect['type'] == 'panel':
            placed.append({'id': f'panel:{index}', 'label': effect.get('title') or 'Плашка',
                           'bounds': list(editorial_box(effect, style)), 'guide': effect.get('safe_zone', True),
                           'hit': not front_stage or (effect.get('plane','front') == 'front' and order[index] > order[front_stage[0]]),
                           'order': stack(index,effect)})
    for index, effect in active:
        if not effect.get('transform_keys'):
            continue
        for item in placed:
            parts = item['id'].split(':')
            if len(parts) < 2 or parts[1] != str(index):
                continue
            item['base_bounds'] = item['bounds']
            item['bounds'], item['corners'], opacity = projected_box(effect, item['bounds'], time)
            item['hit'] = item.get('hit', False) and opacity > .01
            item['guide'] = item.get('guide', False) and opacity > .01
    if not last_stage:
        placed.append({'id':'source-crop', 'label':'Кроп исходника', 'bounds':[0,0,1080,1920],
                       'crop':source_crop or [0,0,1,1], 'guide':False})
    if last_stage:
        index, effect = last_stage
        layers = list(stage_states(effect,time))
        for rank,(layer,state,zoom) in enumerate(layers):
            if state.get('alpha', 1) <= 0:
                continue
            x, y, w, h = state['box']
            a = radians(state.get('angle', 0))
            half_w = (abs(w*cos(a)) + abs(h*sin(a)))/2
            half_h = (abs(w*sin(a)) + abs(h*cos(a)))/2
            cx, cy = x+w/2, y+h/2
            label = layer.get('text') or layer['id']
            placed.append({'id': f'layer:{index}:{layer["id"]}', 'label': label,
                           'bounds': [cx-half_w, cy-half_h, cx+half_w, cy+half_h],
                           'box': [x,y,w,h], 'zoom': zoom, 'angle': state.get('angle',0),
                           'hit': layer['kind'] != 'presenter',
                           'order': stack(index,effect)+(rank+1)/(len(layers)+1),
                           'guide': layer.get('safe_zone', layer['kind'] != 'presenter')})
    return placed


class PreviewCheck:
    def __init__(self, start, fps):
        self.start = start
        self.fps = fps
        self.issues = []
        self.previous = {}
        self.frames = []
        self.head_counts = None

    def record(self, index, issue, current):
        key = (issue['profile'],issue['id'],tuple(issue['sides']))
        record = self.previous.get(key)
        if record is None:
            record = {**issue,'start':self.start+index/self.fps}
            self.issues.append(record)
        record['end'] = self.start+(index+1)/self.fps
        current[key] = record

    def add(self, index, items, head_state=None, head_issues=()):
        self.frames.append(items)
        current = {}
        for item in items:
            if not item['guide']:
                continue
            x, y, right, bottom = item['bounds']
            for profile, guide in GUIDES.items():
                l, t, r, b = guide['box']
                sides = [name for name, condition in (
                    ('left', x < l), ('top', y < t), ('right', right > r), ('bottom', bottom > b)
                ) if condition]
                if not sides:
                    continue
                self.record(index,{'profile':profile,'id':item['id'],'label':item['label'],
                                   'sides':sides},current)
            if item.get('readability'):
                self.record(index,{'profile':'readability','id':item['id'],'label':item['label'],
                                   'sides':[]},current)
        if head_state:
            if self.head_counts is None:
                self.head_counts = {'tracked':0,'missing':0,'cutaway':0}
            self.head_counts[head_state] += 1
        for issue in head_issues:
            self.record(index,issue,current)
        self.previous = current

    def report(self):
        return {'profiles': PROFILES, 'start': self.start, 'fps': self.fps,
                'frames': self.frames, 'issues': self.issues, 'head': self.head_counts}
