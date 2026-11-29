"""Editable scene graph for a presenter and real screen captures on one stage."""
from bisect import bisect_right
from math import isfinite

from PIL import Image, ImageDraw, ImageOps

from motion_primitives import CORAL, CREAM, smooth

COVER_CENTER = (.49,.27)


def _state(keyframes, time):
    index = max(0, bisect_right([key['at'] for key in keyframes], time)-1)
    first = keyframes[index]
    if index == len(keyframes)-1 or time <= first['at']:
        return first
    second = keyframes[index+1]
    q = smooth((time-first['at'])/(second['at']-first['at']))
    lerp = lambda a,b: a+(b-a)*q
    return {
        'box': [lerp(a,b) for a,b in zip(first['box'],second['box'])],
        'alpha': lerp(first.get('alpha',1),second.get('alpha',1)),
        'angle': lerp(first.get('angle',0),second.get('angle',0)),
    }


def validate_stage(effect):
    bottom = effect.get('caption_bottom')
    if bottom is not None and (type(bottom) not in (int,float) or not 240 <= bottom <= 1920):
        raise ValueError('Scene caption_bottom must be 240–1920 design pixels')
    layers = effect.get('layers')
    if not isinstance(layers,list) or not layers:
        raise ValueError('Presenter stage needs a nonempty layer list')
    ids = set()
    for layer in layers:
        name = layer.get('id')
        if not name or name in ids:
            raise ValueError('Presenter stage needs unique layer IDs')
        ids.add(name)
        kind = layer.get('kind')
        if kind not in ('screen','presenter','text'):
            raise ValueError(f'Invalid presenter-stage layer: {kind}')
        if kind == 'screen' and not layer.get('image'):
            raise ValueError('Screen layer needs an original capture')
        if kind == 'text' and not layer.get('text'):
            raise ValueError('Text layer needs a label')
        if kind == 'presenter':
            crop = layer.get('crop', [0,0,1,1])
            if (not isinstance(crop,(list,tuple)) or len(crop)!=4 or
                    not all(type(v) in (int,float) and isfinite(v) for v in crop) or
                    not (0 <= crop[0] < crop[2] <= 1 and 0 <= crop[1] < crop[3] <= 1)):
                raise ValueError('Presenter crop must be normalized [left,top,right,bottom]')
            if layer.get('fit','cover') not in ('contain','cover'):
                raise ValueError('Presenter fit must be contain or cover')
            if type(layer.get('framed',True)) is not bool:
                raise ValueError('Presenter framed must be boolean')
        frames = layer.get('keyframes',[])
        if not frames or frames[0].get('at') != effect['start']:
            raise ValueError('Each layer needs an initial keyframe at scene start')
        previous = -float('inf')
        for frame in frames:
            at = frame.get('at')
            if not isinstance(at,(int,float)) or not isfinite(at) or not previous < at <= effect['end']:
                raise ValueError('Keyframes must have rising absolute times within the scene')
            box = frame.get('box',[])
            if len(box) != 4 or not all(isinstance(n,(int,float)) and isfinite(n) for n in box) or min(box[2:]) < 1:
                raise ValueError('Layer boxes are [x,y,width,height] with positive size')
            if not 0 <= frame.get('alpha',1) <= 1:
                raise ValueError('Layer alpha must be in [0,1]')
            previous = at
    camera = effect.get('camera',[])
    if camera:
        if camera[0].get('at') != effect['start']:
            raise ValueError('Camera needs an initial keyframe at scene start')
        previous = -float('inf')
        for key in camera:
            at = key.get('at')
            if not isinstance(at,(int,float)) or not previous < at <= effect['end']:
                raise ValueError('Camera keys must have rising absolute times')
            if not .8 <= key.get('scale',1) <= 1.25:
                raise ValueError('Camera zoom must be between .8 and 1.25')
            previous = at


def _draw_screen(primitives, asset, size):
    # Resize precisely in both directions. The photographed person and real
    # screenshots have distinct fit behavior.
    ratio = min(size[0]/asset.width,size[1]/asset.height)
    picture = asset.resize((max(1,round(asset.width*ratio)),max(1,round(asset.height*ratio))),
                           Image.Resampling.LANCZOS)
    return picture


def _layer(p, frame, entry, state):
    x,y,w,h = state['box']
    dims = max(1,round(w*p.s)), max(1,round(h*p.s))
    alpha = state.get('alpha',1)
    if alpha <= 0:
        return None
    texture=Image.new('RGBA',dims)
    kind=entry['kind']
    if kind == 'text':
        size=entry.get('size',51)
        role=entry.get('role','display')
        font=p.role_font(role,size)
        text=entry['text']
        while font.getlength(text)>dims[0] and size>20:
            size-=1
            font=p.role_font(role,size)
        ImageDraw.Draw(texture).text((0,0),text,font=font,fill=entry.get('color',CREAM),anchor='lt')
    else:
        framed = entry.get('framed',True) if kind=='presenter' else True
        if framed:
            ImageDraw.Draw(texture).rounded_rectangle((0,0,dims[0]-1,dims[1]-1),radius=max(1,round(10*p.s)),
                fill='#101a27',outline=entry.get('edge','#65788e'),width=max(1,round(2*p.s)))
        edge=max(1,round(7*p.s)) if framed else 0
        usable=max(1,dims[0]-edge*2),max(1,dims[1]-edge*2)
        if kind == 'presenter':
            source=frame.convert('RGBA')
            crop=entry.get('crop')
            if crop:
                left,top,right,bottom=[round(v*(frame.width if i%2==0 else frame.height)) for i,v in enumerate(crop)]
                if left>=right or top>=bottom:
                    raise ValueError('Presenter crop is smaller than a pixel at this output width')
                source=source.crop((left,top,right,bottom))
            if entry.get('fit')=='contain':
                picture=_draw_screen(p,source,usable)
            else:
                picture=ImageOps.fit(source,usable,Image.Resampling.LANCZOS,centering=COVER_CENTER)
        else:
            picture=_draw_screen(p,p.image(entry['image']),usable)
        texture.alpha_composite(picture,((dims[0]-picture.width)//2,(dims[1]-picture.height)//2))
    if alpha < 1:
        texture.putalpha(texture.getchannel('A').point(lambda value: round(value*alpha)))
    angle=state.get('angle',0)
    if abs(angle)>.1:
        texture=texture.rotate(angle,Image.Resampling.BICUBIC,expand=True)
    cx,cy=p.xy((x+w/2,y+h/2))
    return texture,(cx-texture.width//2,cy-texture.height//2)


def stage_states(effect,time):
    camera=effect.get('camera',[])
    cx,cy,zoom=540,810,1
    if camera:
        keys=[{**k,'box':[k.get('x',540),k.get('y',810),k.get('scale',1),1]} for k in camera]
        cx,cy,zoom,_=_state(keys,time)['box']
    # Camera is a parent transform shared by every non-fixed layer.
    for entry in sorted(effect['layers'],key=lambda item:item.get('z',0)):
        state=_state(entry['keyframes'],time)
        if not entry.get('fixed'):
            x,y,w,h=state['box']
            state={**state,'box':[(x-cx)*zoom+540,(y-cy)*zoom+810,w*zoom,h*zoom]}
        yield entry,state,(1 if entry.get('fixed') else zoom)


def render_presenter_stage(p,frame,effect,time):
    stage=Image.new('RGBA',(p.w,p.h),'#0a1018')
    world=Image.new('RGBA',stage.size)
    for entry,state,_ in stage_states(effect,time):
        placed=_layer(p,frame,entry,state)
        if placed:
            world.alpha_composite(*placed)
    p.line(stage,[(55,147),(1025,147)],'#34475b',2)
    p.line(stage,[(55,147),(173,147)],CORAL,4)
    stage.alpha_composite(world)
    return stage
