"""Vertical Legion adaptation of the Kinetic Tech presenter and media-wall grammar."""
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageOps

from font_roles import load_named_font
from motion_primitives import CORAL, CREAM, smooth

ASSETS = Path(__file__).resolve().parents[1]/'assets'
INK = '#080b11'
EDGE = '#25364a'
BLUE = '#99b7cf'


def _structure(p, label, time):
    key = ('kinetic_tech_stage', p.w, p.h)
    if key not in p.cache:
        stage = Image.new('RGBA', (p.w,p.h), INK)
        draw = ImageDraw.Draw(stage)
        for x in range(52, 1032, 54):
            draw.line(p.xy((x,147,x,1360)),fill='#101923',width=1)
        for y in range(147, 1360, 54):
            draw.line(p.xy((52,y,1028,y)),fill='#101923',width=1)
        glow = p.empty()
        ImageDraw.Draw(glow).ellipse(p.xy((158,215,983,1180)),fill='#15283e70')
        stage.alpha_composite(glow.filter(ImageFilter.GaussianBlur(150*p.s)))
        pattern = Image.open(ASSETS/'kinetic-tech/grain.png').convert('RGBA')
        pattern.putalpha(pattern.getchannel('A').point(lambda a: round(a*.075)))
        for y in range(0,p.h,pattern.height):
            for x in range(0,p.w,pattern.width):
                stage.alpha_composite(pattern,(x,y))
        p.cache[key] = stage
    layer = p.cache[key].copy()
    p.line(layer,[(55,162),(1025,162)],EDGE,2)
    p.line(layer,[(55,162),(55+142*smooth(time/.5),162)],CORAL,4)
    p.role_text(layer,(58,195),label,31,BLUE,'mono',950)
    return layer


def _metal_word(p, layer, word, xy, size, time):
    family = p.config.get('text_font') or ('anton' if word.isascii() else 'inter-black')
    face = load_named_font(family,round(size*p.s))
    while face.getlength(word) > 962*p.s and size > 50:
        size -= 2
        face = load_named_font(family,round(size*p.s))
    position = xy[0]*p.s
    glyph_layer = Image.new('L', layer.size)
    draw = ImageDraw.Draw(glyph_layer)
    for i, ch in enumerate(word):
        q = smooth((time-i*.035)/.35)
        if q:
            y = (xy[1]+44*(1-q))*p.s
            draw.text((position,y),ch,font=face,fill=round(255*q),anchor='lt')
        position += face.getlength(ch)
    bounds = glyph_layer.getbbox()
    if bounds is None:
        return
    color = p.empty()
    brush = ImageDraw.Draw(color)
    for y in range(bounds[1],bounds[3]):
        u = (y-bounds[1])/max(1,bounds[3]-bounds[1])
        shine = int(21*math.exp(-((u-.31)/.14)**2))
        brush.line((bounds[0],y,bounds[2],y),fill=(235-round(69*u)+shine,241-round(65*u)+shine//2,249-round(52*u),255))
    color.putalpha(glyph_layer)
    layer.alpha_composite(color)


def keyword(p, frame, effect, time):
    elapsed=time-effect['start']
    layer=_structure(p,effect.get('eyebrow','КЛЮЧЕВАЯ ИДЕЯ'),elapsed)
    _metal_word(p,layer,effect['title'],(56,296),205,elapsed)
    details=effect.get('lines',[])
    if details:
        reveal=smooth((elapsed-.48)/.4)
        text=p.empty()
        for i,line in enumerate(details[:2]):
            p.role_text(text,(61,559+i*69),line,49,CREAM,'body',958)
        text.putalpha(text.getchannel('A').point(lambda a:round(a*reveal)))
        layer.alpha_composite(text)
    if effect.get('presenter',True):
        # An explicit crop keeps the filmed speaker visible beside the graphics.
        q=smooth((elapsed-.28)/.48)
        if q:
            x,y=604+78*(1-q),772
            box=p.xy((x,y,x+418,y+524))
            picture=ImageOps.fit(frame.convert('RGBA'),(box[2]-box[0],box[3]-box[1]),
                                 Image.Resampling.LANCZOS,centering=(.48,.30))
            p.rr(layer,(x-7,y-7,x+426,y+532),'#344657',12)
            layer.alpha_composite(picture,box[:2])
    draw_len=466*smooth((elapsed-.52)/.56)
    p.line(layer,[(58,816),(58+draw_len,816)],CORAL,4)
    p.role_text(layer,(58,852),effect.get('source_label',''),30,BLUE,'mono',520)
    return layer


def _shot_picture(p, shot, size):
    cache_key=('wall_tile',shot['image'],tuple(shot.get('crop',())),size)
    if cache_key not in p.cache:
        asset=p.image(shot['image'])
        if shot.get('crop'):
            asset=asset.crop(tuple(shot['crop']))
        # Evidence is framed as a whole. Crops are explicit in the timeline.
        w,h=size
        factor=min(w/asset.width,h/asset.height)
        picture=asset.resize((max(1,round(asset.width*factor)),max(1,round(asset.height*factor))),Image.Resampling.LANCZOS)
        mat=Image.new('RGBA',size,'#0b111a')
        mat.alpha_composite(picture,((w-picture.width)//2,(h-picture.height)//2))
        p.cache[cache_key]=mat
    return p.cache[cache_key]


def _wall_tile(p, layer, shot, box, angle, opacity=1):
    x,y,w,h=box
    size=p.xy((w,h))
    picture=_shot_picture(p,shot,size)
    tile=Image.new('RGBA',(size[0]+8,size[1]+8),'#43566a')
    tile.alpha_composite(picture,(4,4))
    if abs(angle)>.2:
        tile=tile.rotate(angle,Image.Resampling.BICUBIC,expand=True)
    if opacity<1:
        tile.putalpha(tile.getchannel('A').point(lambda a:round(a*opacity)))
    cx,cy=p.xy((x+w/2,y+h/2))
    layer.alpha_composite(tile,(cx-tile.width//2,cy-tile.height//2))


def wall(p,effect,time):
    elapsed=time-effect['start']
    shots=effect['shots']
    index=max(i for i,shot in enumerate(shots) if shot['at']<=time)
    shot=shots[index]
    q=smooth((time-shot['at'])/.39)
    layer=_structure(p,effect.get('eyebrow','ГАЛЕРЕЯ ПРИМЕРОВ'),elapsed)
    _metal_word(p,layer,effect['title'],(55,282),132,elapsed)
    # The two other frames establish a moving scene, with one primary hold.
    for i,other in enumerate(shots[:3]):
        if i==index:
            continue
        x=45 if i<index else 527
        drift=math.sin(elapsed*.8+i)*13
        _wall_tile(p,layer,other,(x+drift,519+11*i,486,290),(-7 if i<index else 6),.52)
    _wall_tile(p,layer,shot,(58+112*(1-q),732+83*(1-q),964,523),-7*(1-q),.65+.35*q)
    p.role_text(layer,(59,1284),shot.get('label',''),38,CREAM,'body',906)
    p.role_text(layer,(59,1343),effect.get('source_label',''),24,BLUE,'mono',929)
    return layer
