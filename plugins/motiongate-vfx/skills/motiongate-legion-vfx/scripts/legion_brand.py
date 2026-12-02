"""Packaged project backgrounds and corner marks for the Legion editor."""
import json
import math
from pathlib import Path
from PIL import Image, ImageFilter, ImageOps, ImageStat

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'assets' / 'legion-brand'
CATALOG = json.loads((ROOT / 'presets' / 'legion-brand.json').read_text(encoding='utf-8'))
LEGACY = {'background': 'source', 'logo': 'classic'}


class LegionBrand:
    def __init__(self, selection, width, height):
        if not isinstance(selection, dict) or set(selection) != set(CATALOG):
            raise ValueError('Invalid Legion brand settings')
        for field, choices in CATALOG.items():
            if not isinstance(selection[field], str) or selection[field] not in choices:
                raise ValueError(f'Unknown Legion {field}')
        self.background = selection['background']
        self.logo = selection['logo']
        self.width, self.height = width, height
        self.scale = width / 1080
        self.plate = None
        self.marks = {}

    def background_frame(self, frame, time):
        if self.background == 'source':
            return frame
        moving = self.background in ('cool', 'warm', 'station')
        if self.plate is None:
            extra_x, extra_y = (round(42*self.scale), round(60*self.scale)) if moving else (0, 0)
            with Image.open(ASSETS / f'{self.background}.webp') as src:
                mode = 'RGBA' if self.background == 'practical' else 'RGB'
                self.plate = ImageOps.fit(src.convert(mode), (self.width+extra_x, self.height+extra_y), Image.Resampling.LANCZOS)
        if moving:
            x = round((21+15*math.sin(time*.20))*self.scale)
            y = round((30+19*math.sin(time*.17+.9))*self.scale)
            background = self.plate.crop((x,y,x+self.width,y+self.height))
        elif self.background == 'practical':
            background = Image.alpha_composite(frame.convert('RGBA'), self.plate).convert('RGB')
        else:
            background = self.plate
        return background

    def draw_site_mark(self, frame):
        x,y = round(58*self.scale),round(53*self.scale)
        w,h = max(1,round(214*self.scale)),max(1,round(61.5*self.scale))
        luminance = ImageStat.Stat(frame.crop((x,y,x+w,y+h)).convert('L')).mean[0]
        theme = 'day' if luminance > 177 else 'night'
        if theme not in self.marks:
            with Image.open(ASSETS / f'wordmark-{theme}.png') as src:
                mark = src.convert('RGBA').resize((w,h), Image.Resampling.LANCZOS)
            pad = max(4,round(10*self.scale))
            tile = Image.new('RGBA',(w+2*pad,h+2*pad))
            if theme == 'night':
                alpha = Image.new('L',tile.size)
                alpha.paste(mark.getchannel('A'), (pad,pad+round(self.scale)))
                edge = alpha.filter(ImageFilter.MaxFilter(2*max(1,round(self.scale))+1))
                tile.putalpha(edge.filter(ImageFilter.GaussianBlur(2*self.scale)).point(lambda v:round(v*.91)))
            tile.alpha_composite(mark,(pad,pad))
            self.marks[theme] = (tile,pad)
        tile,pad = self.marks[theme]
        frame.paste(tile,(x-pad,y-pad),tile)
