#!/usr/bin/env python3
"""Speech-timed Legion compositor. Local files only; Pillow + FFmpeg."""
import argparse, bisect, json, math, os, re, subprocess, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from caption_layout import CaptionRenderer
CORAL='#ff6559'; CREAM='#fff9ed'; MINT='#82c7c4'

def probe(src):
    return json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(src)]))

class Layout:
    def __init__(self,w,h,captions,timeline,font,caption_config=None):
        self.w,self.h=w,h; self.s=w/1080; self.captions=captions; self.starts=[c['start'] for c in captions]; self.timeline=timeline; self.fontpath=font; self.fonts={}
        self.caption_renderer=CaptionRenderer(w,h,font,caption_config)
        self.brand=json.loads((Path(__file__).resolve().parents[1]/'assets/legion-brand.json').read_text())
    def font(self,size):
        size=max(9,round(size*self.s))
        if size not in self.fonts: self.fonts[size]=ImageFont.truetype(self.fontpath,size)
        return self.fonts[size]
    def text(self,d,xy,text,size=40,fill=CREAM,anchor=None,width=None,stroke=0):
        text=text.replace("→", "/").replace("≠", "не значит")
        if width:
            while size>16 and d.textlength(text,font=self.font(size))>width*self.s: size-=1
        d.text((xy[0]*self.s,xy[1]*self.s),text,font=self.font(size),fill=fill,anchor=anchor,stroke_width=round(stroke*self.s),stroke_fill='#101114')
    def mark(self,img,x,y,size):
        d=ImageDraw.Draw(img)
        for p in self.brand['paths']:
            points=[(float(a),float(b)) for a,b in re.findall(r'([\d.]+)\s+([\d.]+)',p['d'])]
            d.polygon([((x+a/64*size)*self.s,(y+b/64*size)*self.s) for a,b in points],fill=p['fill'])
    def glass(self,img,box):
        box=tuple(round(a*self.s) for a in box); crop=img.crop(box).filter(ImageFilter.GaussianBlur(16*self.s)).convert('RGBA')
        tint=Image.new('RGBA',crop.size,(20,21,25,214)); crop=Image.alpha_composite(crop,tint)
        mask=Image.new('L',crop.size); ImageDraw.Draw(mask).rounded_rectangle((0,0,crop.width-1,crop.height-1),radius=24*self.s,fill=255)
        img.paste(crop,box[:2],mask); ImageDraw.Draw(img).rounded_rectangle(box,radius=24*self.s,outline=(115,112,113),width=max(1,round(self.s)))
    def effect(self,img,e,t):
        local=t-e['start']; duration=e['end']-e['start']; ease=1-(1-min(1,local/.35))**3; a=min(1,local/.18,(duration-local)/.22)
        original=img.copy(); typ=e['type']; y=round(1000+45*(1-ease)); d=ImageDraw.Draw(img)
        if typ=='spotlight':
            # Head remains below this headline in the supplied footage. No rotoscope implied.
            shade=Image.new('RGBA',img.size,(0,0,0,0)); sd=ImageDraw.Draw(shade)
            for yy in range(round(310*self.s)):
                sd.line((0,yy,self.w,yy),fill=(10,11,14,round(145*(1-yy/(310*self.s)))))
            img.paste(Image.alpha_composite(img.convert('RGBA'),shade).convert('RGB'))
            d=ImageDraw.Draw(img); self.text(d,(540,110+15*(1-ease)),e['title'],108,CORAL,'mt',980,2)
            if e.get('lines'): self.text(d,(540,245),e['lines'][0],30,CREAM,'mt',930)
        elif typ=='orbit':
            for i,line in enumerate(e['lines']):
                angle=(i/len(e['lines'])*math.tau)+local*.38
                x=540+300*math.cos(angle); cy=1120+95*math.sin(angle); ww=260
                self.glass(img,(x-ww/2,cy-85,x+ww/2,cy+85)); d=ImageDraw.Draw(img)
                self.text(d,(x,cy-25),f'0{i+1}',26,CORAL,'mm'); self.text(d,(x,cy+23),line,32,CREAM,'mm',ww-26)
        elif typ=='cta':
            self.glass(img,(80,y,1000,y+285)); self.mark(img,120,y+45,116); d=ImageDraw.Draw(img)
            self.text(d,(270,y+57),'ЛЕГИОН',72,CREAM,width=670)
            self.text(d,(270,y+149),e['title'],33,CORAL,width=655)
            if e.get('lines'): self.text(d,(120,y+235),e['lines'][0],27,MINT,width=830)
        else:
            lines=e.get('lines',[]); hh=130+len(lines)*68
            self.glass(img,(80,y,1000,y+hh)); d=ImageDraw.Draw(img)
            self.text(d,(120,y+30),e['title'],40,CORAL,width=820)
            for i,line in enumerate(lines):
                yy=y+103+i*68
                if typ in ('panel','timeline'):
                    color=MINT if local>i*.40+.4 else CORAL
                    d.ellipse(tuple(v*self.s for v in (123,yy+5,137,yy+19)),fill=color)
                    self.text(d,(160,yy-5),line,36,CREAM,width=785)
                else: self.text(d,(120,yy-5),line,40,CREAM,width=830)
            if typ=='timeline':
                prog=min(1,local/max(.1,duration-.5)); yy=y+hh-13
                d.rounded_rectangle(tuple(v*self.s for v in (115,yy,965,yy+4)),radius=2*self.s,fill='#42464d')
                d.rounded_rectangle(tuple(v*self.s for v in (115,yy,115+850*prog,yy+4)),radius=2*self.s,fill=CORAL)
        if a<1: img.paste(Image.blend(original,img,max(0,a)))
    def draw(self,img,t,caption_bottom=None):
        # All coordinates below use 1080-wide design space.
        for e in self.timeline:
            if e['start']<=t<e['end']: self.effect(img,e,t)
        self.mark(img,48,48,46); d=ImageDraw.Draw(img)
        self.text(d,(109,59),'ЛЕГИОН / CYBER',22,CREAM,stroke=1)
        index=bisect.bisect_right(self.starts,t)-1
        if index>=0:
            c=self.captions[index]
            if c['start']<=t<c['end']:
                if caption_bottom is None:
                    self.caption_renderer.draw(img,c,t)
                else:
                    self.caption_renderer.draw(img,c,t,bottom=caption_bottom)
        return img

def main():
    p=argparse.ArgumentParser(); p.add_argument('--input',required=True); p.add_argument('--captions',required=True); p.add_argument('--timeline',required=True); p.add_argument('--output',required=True); p.add_argument('--width',type=int,default=1080); p.add_argument('--fps',type=int,default=30); p.add_argument('--limit',type=float); p.add_argument('--still',type=float); p.add_argument('--font'); p.add_argument('--overlay',help='RGBA movie from render-3d.mjs, aligned to the source'); a=p.parse_args()
    font=a.font or os.environ.get('MOTIONGATE_FONT')
    if not font:
        for candidate in [str(Path(__file__).resolve().parents[1]/'assets/ubuntu-700.ttf'),'/System/Library/Fonts/Supplemental/Arial Bold.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf','C:/Windows/Fonts/arialbd.ttf']:
            if Path(candidate).exists(): font=candidate; break
    if not font: raise ValueError('Set --font to a bold Cyrillic TTF file')
    info=probe(a.input); video=next(s for s in info['streams'] if s['codec_type']=='video'); duration=float(info['format']['duration'])
    if a.width<=0 or a.width%2 or a.fps<=0: raise ValueError('Positive even width and positive FPS required')
    w=a.width; h=round(w*video['height']/video['width']/2)*2
    captions=json.loads(Path(a.captions).read_text()); timeline=json.loads(Path(a.timeline).read_text())
    for e in timeline:
        if e['type'] not in ('glass','panel','timeline','spotlight','orbit','cta') or not 0<=e['start']<e['end']<=duration+.1: raise ValueError(f'Invalid effect {e}')
    if captions!=sorted(captions,key=lambda c:c['start']): raise ValueError('Unsorted captions')
    layout=Layout(w,h,captions,[] if a.overlay else timeline,font); out=Path(a.output); out.parent.mkdir(parents=True,exist_ok=True)
    if a.still is not None:
        buf=subprocess.check_output(['ffmpeg','-v','error','-ss',str(a.still),'-i',a.input,'-vf',f'scale={w}:{h}','-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'])
        layout.draw(Image.frombytes('RGB',(w,h),buf),a.still).save(out); return
    count=round(min(duration,a.limit or duration)*a.fps)
    decode=subprocess.Popen(['ffmpeg','-v','error','-i',a.input,'-an','-vf',f'scale={w}:{h},fps={a.fps}','-frames:v',str(count),'-f','rawvideo','-pix_fmt','rgb24','pipe:1'],stdout=subprocess.PIPE)
    alpha=subprocess.Popen(['ffmpeg','-v','error','-i',a.overlay,'-vf',f'scale={w}:{h},fps={a.fps}','-frames:v',str(count),'-f','rawvideo','-pix_fmt','rgba','pipe:1'],stdout=subprocess.PIPE) if a.overlay else None
    encode=subprocess.Popen(['ffmpeg','-y','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{w}x{h}','-r',str(a.fps),'-i','pipe:0','-i',a.input,'-map','0:v','-map','1:a?','-c:v','libx264','-preset','fast','-crf','19','-pix_fmt','yuv420p','-c:a','copy','-t',str(count/a.fps),'-movflags','+faststart',str(out)],stdin=subprocess.PIPE)
    try:
        for i in range(count):
            buf=decode.stdout.read(w*h*3)
            if len(buf)!=w*h*3: raise RuntimeError(f'Unexpected EOF at frame {i}/{count}')
            frame=Image.frombytes('RGB',(w,h),buf)
            if alpha:
                rgba=alpha.stdout.read(w*h*4)
                if len(rgba)!=w*h*4: raise RuntimeError(f'Overlay EOF at frame {i}')
                frame=Image.alpha_composite(frame.convert('RGBA'),Image.frombytes('RGBA',(w,h),rgba)).convert('RGB')
            frame=layout.draw(frame,i/a.fps); encode.stdin.write(frame.tobytes())
            if i%300==0: print(f'{i}/{count}',flush=True)
        encode.stdin.close(); decode.stdout.close()
        if alpha:
            alpha.stdout.close()
            if alpha.wait()!=0: raise RuntimeError('Overlay decoder failed')
        if decode.wait()!=0 or encode.wait()!=0: raise RuntimeError('FFmpeg failed')
    except BaseException:
        decode.kill(); encode.kill(); decode.wait(); encode.wait()
        if alpha: alpha.kill(); alpha.wait()
        raise
    result=probe(out); print(json.dumps(dict(output=str(out),frames=count,duration=result['format']['duration'],width=w,height=h),ensure_ascii=False))
if __name__=='__main__': main()
