#!/usr/bin/env python3
"""Legion VFX v2 compositor: typed timelines, depth layers and large captions."""
import argparse,json,math,subprocess
from bisect import bisect_right
from pathlib import Path
from PIL import Image,ImageDraw,ImageOps
from render import Layout,probe
from legion_brand import ClipBrands, LEGACY
from effects import Motion,EFFECT_TYPES
from effect_transform import pose, validate_transform
from editorial_metric import validate_metric, validate_metric_fit
from caption_layout import CaptionRenderer, write_srt
from screen_sequence import validate_sequence, validate_sequence_assets
from font_roles import validate_font_roles
from presenter_stage import validate_stage
from orbit_emblems import validate_emblems
from showcase import SHOWCASE_RENDERERS, address_width, validate_showcase, validate_graphic_assets
from preview_check import PreviewCheck, frame_items
from head_review import examine

HERE=Path(__file__).resolve().parents[1]

def load_timeline(path):
    data=json.loads(Path(path).read_text());root=Path(path).resolve().parent
    if isinstance(data,list):return data,{},root
    if not isinstance(data,dict) or not isinstance(data.get('effects'),list):raise ValueError('Timeline must be an effect array or an object with effects')
    assets=Path(data.get('asset_root','.'));assets=assets if assets.is_absolute() else root/assets
    return data['effects'],data,assets.resolve()

def validate(effects,duration):
    for e in effects:
        if e.get('type') not in EFFECT_TYPES:raise ValueError(f"Unknown VFX type {e.get('type')}")
        if not 0<=e['start']<e['end']<=duration+.02:raise ValueError(f'Effect outside source: {e}')
        validate_transform(e)
        if e['type']=='metrics' and e.get('variant')=='editorial-stat':
            validate_metric(e)
        if (e['type'], e.get('variant')) in SHOWCASE_RENDERERS:
            validate_showcase(e)
            continue
        if e['type']=='browser' and e.get('variant')=='presenter-stage':validate_stage(e)
        if e['type']=='browser' and ('shots' in e or e.get('variant')=='motion-wall'):
            validate_sequence(e)
            if e.get('variant')=='motion-wall' and not 2<=len(e['shots'])<=3:
                raise ValueError('Motion wall needs two or three source images')
        if e['type']=='kinetic' and e.get('variant')=='metal':
            if not e.get('title') or len(e.get('lines',[]))>2:
                raise ValueError('Metal title needs a headline and up to two detail lines')
        if e.get('type')=='orbit' and not e.get('cards'):raise ValueError('Orbit needs explicit semantic cards')
        if e.get('type')=='orbit' and e.get('variant')=='emblem':validate_emblems(e)
        if e.get('track') and any(b['time']<=a['time'] for a,b in zip(e['track'],e['track'][1:])):raise ValueError('Track times must be strictly increasing')


def validate_source_crops(crops,duration):
    previous = 0
    for item in crops:
        if not previous <= item['start'] < item['end'] <= duration+.02:
            raise ValueError('Source crop windows must be ordered and within the source')
        crop = item['crop']
        if len(crop)!=4 or not (0<=crop[0]<=crop[2]-.04999 and crop[2]<=1
                              and 0<=crop[1]<=crop[3]-.04999 and crop[3]<=1):
            raise ValueError('Source crop must preserve at least 5% of the source on each axis')
        previous = item['end']


def crop_source(image, crop):
    box = tuple(round(v*size) for v,size in zip(crop,image.size*2))
    return ImageOps.fit(image.crop(box), image.size, resample_for(image))


def resample_for(image):
    return Image.Resampling.BILINEAR if image.mode == 'L' else Image.Resampling.LANCZOS

def color_matrix(settings):
    if settings is None:
        return None
    bounds = {'exposure': (-45,45), 'contrast': (.65,1.55), 'saturation': (.4,1.8),
              'warmth': (-30,30), 'tint': (-25,25)}
    if not isinstance(settings,dict) or any(
        type(settings.get(key)) not in (int,float) or not low<=settings[key]<=high
        for key,(low,high) in bounds.items()
    ):
        raise ValueError('Invalid color grade')
    exposure,contrast,saturation,warmth,tint = (settings[key] for key in bounds)
    if (exposure,contrast,saturation,warmth,tint)==(0,1,1,0,0):
        return None
    luma = (.2126,.7152,.0722)
    bias = (warmth,tint,-warmth)
    offset = 128*(1-contrast)+exposure-sum(w*v for w,v in zip(luma,bias))
    matrix = []
    for channel in range(3):
        matrix.extend((contrast-saturation)*weight+(saturation if channel==j else 0)
                      for j,weight in enumerate(luma))
        matrix.append(offset+bias[channel])
    return tuple(matrix)


class ClipLooks:
    """Resolve half-open sequence ranges in the same design space as the project."""
    def __init__(self, ranges, duration, grade, default_renderer, caption_style, caption_size):
        self.starts = []
        self.ranges = []
        self.default = (grade, default_renderer)
        renderers = {}
        previous_end = 0
        if not isinstance(ranges,list):
            raise ValueError('Clip looks must be an array of ordered ranges')
        for item in ranges:
            start,end = item['start'],item['end']
            if not (previous_end <= start < end <= duration+.02):
                raise ValueError('Clip looks must be ordered and within the montage')
            previous_end = end
            matrix = color_matrix(item['color_grade']) if 'color_grade' in item else grade
            renderer = self.default[1]
            if 'caption_look' in item:
                settings = {**default_renderer.cfg,**item['caption_look']}
                validate_font_roles({'caption':settings['font_role']})
                if caption_style:
                    settings['style'] = caption_style
                if caption_size:
                    settings['size'] = caption_size
                settings['min_size'] = min(settings.get('min_size',84),settings['size'])
                key = json.dumps(settings,sort_keys=True)
                if key not in renderers:
                    renderers[key] = CaptionRenderer(default_renderer.w,default_renderer.h,default_renderer.font_path,settings)
                renderer = renderers[key]
            self.starts.append(start)
            self.ranges.append((end,matrix,renderer))

    def at(self,t):
        index = bisect_right(self.starts,t+1e-8)-1
        if index >= 0:
            end,matrix,renderer = self.ranges[index]
            if t+1e-8 < end:
                return matrix,renderer
        return self.default


def demo_stage(w,h,t,brand,label=None):
    img=Image.new('RGB',(w,h),'#14171e');d=ImageDraw.Draw(img);s=w/1080
    if label:
        brand.text(d,(540,145),label.upper(),58,'#fff9ed','mt',990)
        brand.text(d,(540,225),'ДЕМОНСТРАЦИОННЫЙ СТЕНД',24,'#82c7c4','mt',950)
    d.line((70*s,285*s,w-70*s,285*s),fill='#2b3543',width=max(1,round(s)))
    # Abstract branded object, explicitly a graphic demo rather than filmed person.
    layer=Image.new('RGBA',(w,h));mask=Image.new('L',(w,h));ld,md=ImageDraw.Draw(layer),ImageDraw.Draw(mask)
    cy=530+12*math.sin(t*.45);x,y,size=400,cy-140,280
    ld.rounded_rectangle((x*s,y*s,(x+size)*s,(y+size)*s),radius=40*s,fill='#252d39',outline='#586577',width=max(1,round(2*s)));md.rounded_rectangle((x*s,y*s,(x+size)*s,(y+size)*s),radius=40*s,fill=255)
    brand.mark(layer,x+45,y+45,size-90);img=Image.alpha_composite(img.convert('RGBA'),layer).convert('RGB')
    return img,mask

def main():
    p=argparse.ArgumentParser();p.add_argument('--input');p.add_argument('--mask');p.add_argument('--captions');p.add_argument('--timeline',required=True);p.add_argument('--output');p.add_argument('--width',type=int,default=1080);p.add_argument('--fps',type=int,default=30);p.add_argument('--limit',type=float);p.add_argument('--start',type=float,default=0);p.add_argument('--still',type=float);p.add_argument('--config');p.add_argument('--assets');p.add_argument('--caption-style',choices=['editorial','punch','glass']);p.add_argument('--caption-size',type=int);p.add_argument('--demo',action='store_true');p.add_argument('--audit');p.add_argument('--srt-out');p.add_argument('--preview-check');p.add_argument('--head-track');p.add_argument('--validate-only',action='store_true');p.add_argument('--progress',action='store_true');p.add_argument('--validate-duration',type=float);p.add_argument('--ignore-source-audio',action='store_true');a=p.parse_args()
    if not a.validate_only and (not a.output or a.validate_duration is not None):p.error('Set --output for rendering; --validate-duration is validation only')
    if a.width<=0 or a.width%2 or a.fps<=0:raise ValueError('Use positive even width and positive FPS')
    effects,data,asset_root=load_timeline(a.timeline);cfg=data.get('style',{})
    if a.config:
        preset=json.loads(Path(a.config).read_text())
        sections={key:{**cfg.get(key,{}),**preset.get(key,{})} for key in ('captions','fonts','design')}
        cfg={**cfg,**preset,**sections}
    roles=cfg.get('fonts',{})
    validate_font_roles(roles)
    caption_cfg=dict(cfg.get('captions',{}))
    if 'caption' in roles:caption_cfg['font_role']=roles['caption']
    if 'caption_look' in data:
        caption_cfg.update(data['caption_look'])
        validate_font_roles({'caption':caption_cfg['font_role']})
    grade = color_matrix(data.get('color_grade'))
    if a.caption_style:caption_cfg['style']=a.caption_style
    if a.caption_size:caption_cfg['size']=a.caption_size
    if 'caption_look' in data:
        caption_cfg['min_size']=min(caption_cfg.get('min_size',84),caption_cfg.get('size',96))
    captions=json.loads(Path(a.captions).read_text()) if a.captions else []
    audio={} if a.ignore_source_audio else data.get('source_audio',{})
    if not isinstance(audio,dict):
        raise ValueError('Invalid source audio settings')
    gain=audio.get('gain_db',0); muted=audio.get('mute',False)
    if type(muted) is not bool or type(gain) not in (int,float) or not -36<=gain<=12:
        raise ValueError('Audio gain must be between -36 and 12 dB')
    has_audio=False
    if a.validate_duration is not None:
        duration=a.validate_duration
        if not math.isfinite(duration) or duration<=0:raise ValueError('Montage duration must be positive')
        w,h=a.width,round(a.width*16/9/2)*2
    elif a.demo:duration=max(e['end'] for e in effects);w,h=a.width,round(a.width*16/9/2)*2
    else:
        if not a.input or not a.mask:raise ValueError('Filmed source requires --input and a per-frame --mask; --demo is only for a nonpersonal graphic stage')
        meta=probe(a.input);v=next(s for s in meta['streams'] if s['codec_type']=='video');duration=float(meta['format']['duration']);w=a.width;h=round(w*v['height']/v['width']/2)*2
        has_audio=any(stream['codec_type']=='audio' for stream in meta['streams'])
    if abs(h/w-16/9)>.015:raise ValueError('Default layout requires 9:16 footage; redesign the layout for other aspect ratios')
    validate(effects,duration)
    source_crops=data.get('source_crops',[])
    validate_source_crops(source_crops,duration)
    track = None
    if a.head_track:
        tracked = json.loads(Path(a.head_track).read_text())
        track = tracked['frames']
        if tracked['fps'] != a.fps or len(track)!=round(duration*a.fps):
            raise ValueError('Head track must match the source frame count and FPS')
        for row in track:
            if row is None:
                continue
            for name in ('face','head'):
                box=row[name]
                if len(box)!=4 or not all(type(v) in (int,float) and math.isfinite(v) and -1<v<2 for v in box) or not (box[0]<box[2] and box[1]<box[3]):
                    raise ValueError('Invalid head-track bounds')
    font=str(HERE/'assets/ubuntu-700.ttf')
    # A compositor caches text widths and pre-rendered artwork. Share it only
    # among effects using the same typography, including during fit checks.
    motions_by_font = {}
    effect_motions = []
    project_font = data.get('text_font')
    if project_font is not None:
        validate_font_roles({'caption': project_font})
    for effect in effects:
        chosen = effect.get('text_font') or project_font
        if chosen is not None:
            validate_font_roles({'caption': chosen})
        if chosen not in motions_by_font:
            style = cfg
            if chosen is not None:
                style = {**cfg, 'text_font': chosen,
                         'fonts': {'mono': 'ubuntu-mono', **roles, 'display': chosen, 'body': chosen}}
            motion = Motion(w,h,font,[])
            motion.configure(style, a.assets or asset_root)
            motions_by_font[chosen] = motion
        motion = motions_by_font[chosen]
        effect_motions.append(motion)
        if effect['type']=='browser' and effect.get('shots') and any(s.get('transition')=='focus' for s in effect['shots']):
            validate_sequence_assets(motion,effect)
        if (effect['type'], effect.get('variant')) == ('metrics', 'editorial-stat'):
            validate_metric_fit(motion, effect)
        if (effect['type'], effect.get('variant')) == ('cta', 'address-hold'):
            address_width(motion, effect)
        if effect.get('variant')=='phone-showcase':
            for screen in effect['screens']:
                motion.resolve(screen['image'])
        validate_graphic_assets(motion, effect)
    brands=ClipBrands(data.get('legion_brand',LEGACY),data.get('clip_brands',[]),w,h)
    cap=Layout(w,h,captions,[],font,caption_cfg)
    looks = ClipLooks(data.get('clip_looks',[]),duration,grade,cap.caption_renderer,a.caption_style,a.caption_size)
    if a.validate_only:return
    start=a.still if a.still is not None else a.start
    if not 0<=start<duration:raise ValueError('Start outside source')
    count=1 if a.still is not None else round(min(duration-start,a.limit or duration)*a.fps)
    audit={'width':w,'height':h,'fps':a.fps,'frames':count,'fonts':roles,'caption_layout':[],'mask_mode':'graphic demo' if a.demo else 'provided per-frame matte','effects':[e['type'] for e in effects]}
    caption_stages=[e for e in effects if e['type']=='browser' and e.get('variant')=='presenter-stage' and e.get('caption_bottom') is not None]
    for c in captions:
        caption_renderer = looks.at(c['start'])[1]
        l=caption_renderer.layout(c);audit['caption_layout'].append(dict(text=c['text'],start=c['start'],font_size=l['font_size'],lines=len(l['lines']),bounds=l['bounds'],display_lines=[' '.join(c['words'][j]['text'] for j in line['indices']) for line in l['lines']],review=l['overflow_below_min']))
        positions=sorted({e['caption_bottom'] for e in caption_stages if e['start']<c['end'] and e['end']>c['start']})
        if positions:
            audit['caption_layout'][-1]['scene_bounds']=[
                {'bottom':bottom,'bounds':caption_renderer.layout(c,bottom)['bounds']} for bottom in positions
            ]
    if a.srt_out:write_srt(a.srt_out,captions,cap.caption_renderer,lambda cue:looks.at(cue['start'])[1])
    check=PreviewCheck(start,a.fps) if a.preview_check else None
    out=Path(a.output);out.parent.mkdir(parents=True,exist_ok=True)
    def decoder(file,pix):return subprocess.Popen(['ffmpeg','-v','error','-ss',str(start),'-i',file,'-an','-vf',f'scale={w}:{h},fps={a.fps}','-frames:v',str(count),'-f','rawvideo','-pix_fmt',pix,'pipe:1'],stdout=subprocess.PIPE)
    source=masks=enc=None
    if not a.demo:source=decoder(a.input,'rgb24');masks=decoder(a.mask,'gray')
    if a.still is None:
        cmd=['ffmpeg','-y','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{w}x{h}','-r',str(a.fps),'-i','pipe:0']
        if not a.demo:cmd+=['-ss',str(start),'-i',a.input,'-map','0:v','-map','1:a?','-c:a','aac']
        if has_audio and (muted or gain):cmd+=['-af','volume=0' if muted else f'volume={gain}dB']
        cmd+=['-c:v','libx264','-crf','18','-preset','fast','-pix_fmt','yuv420p','-t',str(count/a.fps),'-movflags','+faststart',str(out)];enc=subprocess.Popen(cmd,stdin=subprocess.PIPE)
    try:
        for i in range(count):
            t=start+i/a.fps
            if a.demo:original,mask=demo_stage(w,h,t,cap,next((e['type'] for e in effects if e['start']<=t<e['end']),''))
            else:
                raw=source.stdout.read(w*h*3);rawmask=masks.stdout.read(w*h)
                if len(raw)!=w*h*3 or len(rawmask)!=w*h:raise RuntimeError(f'Source/matte EOF at frame {i}/{count}')
                original=Image.frombytes('RGB',(w,h),raw);mask=Image.frombytes('L',(w,h),rawmask)
            matrix,caption_renderer = looks.at(t)
            if matrix is not None:
                original=original.convert('RGB',matrix)
            active=sorted(((index,e) for index,e in enumerate(effects) if e['start']<=t<e['end']),
                          key=lambda indexed:indexed[1].get('z_index',0));back=front=None
            stage_active=any(e['type']=='browser' and e.get('variant')=='presenter-stage' for _,e in active)
            crop=next((item['crop'] for item in source_crops if item['start']<=t<item['end']),None)
            if crop and not stage_active:
                original,mask=crop_source(original,crop),crop_source(mask,crop)
            row = track[min(round(t*a.fps),len(track)-1)] if track is not None else None
            zoom = next((e for _,e in reversed(active) if e.get('variant')=='source-zoom'),None)
            if zoom is not None and not stage_active:
                x,y,scale,_,_ = pose(zoom,t)
                side = min(1,1/scale)
                left = min(1-side,max(0,x/1080-side/2))
                top = min(1-side,max(0,y/1920-side/2))
                window = (left,top,left+side,top+side)
                original,mask=crop_source(original,window),crop_source(mask,window)
                if crop:
                    a0,b0,a1,b1 = crop
                    crop = (a0+left*(a1-a0),b0+top*(b1-b0),a0+window[2]*(a1-a0),b0+window[3]*(b1-b0))
                else:
                    crop = window
            fronts=[]
            for effect_index,e in active:
                if e.get('variant')=='source-zoom':
                    continue
                b,f=effect_motions[effect_index].layers(original,e,t);back=b if back is None else Image.alpha_composite(back,b);front=f if front is None else Image.alpha_composite(front,f)
                if row is not None:
                    fronts.append((effect_index,e,f))
            img, branding = brands.frame(original,t)
            restore_person = img is not original
            if back is not None:
                img=Image.alpha_composite(img.convert('RGBA'),back).convert('RGB')
            if back is not None or restore_person:
                img=Image.composite(original,img,mask)
            if front is not None:img=Image.alpha_composite(img.convert('RGBA'),front).convert('RGB')
            position=next((e['caption_bottom'] for _,e in reversed(active)
                if e['type']=='browser' and e.get('variant')=='presenter-stage' and e.get('caption_bottom') is not None),None)
            cap.classic_mark = branding.logo == 'classic'
            if branding.logo == 'site':
                branding.draw_site_mark(img)
            img=cap.draw(img,t,caption_bottom=position,caption_renderer=caption_renderer)
            if check is not None:
                items=frame_items(active,t,cfg,crop)
                index=bisect_right(cap.starts,t)-1
                if index>=0 and t<captions[index]['end']:
                    cue=captions[index]
                    layout=caption_renderer.layout(cue,position)
                    items.append({'id':f'caption:{cue["start"]:.6f}', 'label':cue['text'],
                                  'bounds':[v/f for v,f in zip(layout['bounds'],[w/1080,h/1920]*2)],
                                  'guide':True,'readability':layout['overflow_below_min']})
                if track is None:
                    check.add(i,items)
                else:
                    state,issues,head = examine(row,active,t,None if stage_active else crop,items,fronts)
                    if head is not None:
                        items.append({'id':'presenter-head','label':'Оценка головы','bounds':list(head),'guide':False})
                    check.add(i,items,state,issues)
            if a.still is not None:img.save(out)
            else:enc.stdin.write(img.tobytes())
            if i%(a.fps if a.progress else 150)==0:print(f'{i}/{count}',flush=True)
        if source:source.stdout.close();masks.stdout.close()
        if enc:enc.stdin.close()
        for proc in [source,masks,enc]:
            if proc and proc.wait()!=0:raise RuntimeError('FFmpeg failed')
    except BaseException:
        for proc in [source,masks,enc]:
            if proc and proc.poll() is None:proc.kill();proc.wait()
        raise
    if check is not None:Path(a.preview_check).write_text(json.dumps(check.report(),ensure_ascii=False))
    if a.audit:Path(a.audit).write_text(json.dumps(audit,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps({'output':str(out),'frames':count,'seconds':count/a.fps,'caption_review':sum(c['review'] for c in audit['caption_layout'])},ensure_ascii=False))

if __name__=='__main__':main()
