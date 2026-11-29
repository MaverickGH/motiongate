"""Geometry checks for vertical previews, in the compositor's 1080×1920 coordinates."""
import json
from math import cos, radians, sin
from pathlib import Path

from editorial_panel import EDITORIAL_BOX
from presenter_stage import stage_states

# Conservative review guides, inspired by ad references; organic UI varies.
PROFILES = json.loads((Path(__file__).resolve().parents[1]/'editor/profiles.json').read_text())
GUIDES = {**PROFILES, 'frame': {'box': [0,0,1080,1920]}}


def editorial_box(effect, style):
    if effect.get('variant') == 'editorial':
        return effect.get('box', EDITORIAL_BOX)
    return effect.get('box', style.get('content_box', [96, 1080, 984, 1380]))


def frame_items(active, time, style, source_crop=None):
    placed = []
    last_stage = next(((index, effect) for index, effect in reversed(active)
                       if effect.get('variant') == 'presenter-stage' and effect['type'] == 'browser'), None)
    for index, effect in active:
        if effect['type'] == 'panel':
            placed.append({'id': f'panel:{index}', 'label': effect.get('title') or 'Плашка',
                           'bounds': list(editorial_box(effect, style)), 'guide': effect.get('safe_zone', True)})
    if not last_stage:
        placed.append({'id':'source-crop', 'label':'Кроп исходника', 'bounds':[0,0,1080,1920],
                       'crop':source_crop or [0,0,1,1], 'guide':False})
    if last_stage:
        index, effect = last_stage
        for layer, state, zoom in stage_states(effect, time):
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
                           'box': [x,y,w,h], 'zoom': zoom,
                           'guide': layer.get('safe_zone', layer['kind'] != 'presenter')})
    return placed


class PreviewCheck:
    def __init__(self, start, fps):
        self.start = start
        self.fps = fps
        self.issues = []
        self.previous = {}
        self.frames = []

    def add(self, index, items):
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
                key = (profile, item['id'], tuple(sides))
                issue = self.previous.get(key)
                if issue is None:
                    issue = {'profile': profile, 'id': item['id'], 'label': item['label'],
                             'sides': sides, 'start': self.start+index/self.fps}
                    self.issues.append(issue)
                issue['end'] = self.start+(index+1)/self.fps
                current[key] = issue
            if item.get('readability'):
                key = ('readability', item['id'])
                issue = self.previous.get(key)
                if issue is None:
                    issue = {'profile': 'readability', 'id': item['id'], 'label': item['label'],
                             'sides': [], 'start': self.start+index/self.fps}
                    self.issues.append(issue)
                issue['end'] = self.start+(index+1)/self.fps
                current[key] = issue
        self.previous = current

    def report(self):
        return {'profiles': PROFILES, 'start': self.start, 'fps': self.fps,
                'frames': self.frames, 'issues': self.issues}
