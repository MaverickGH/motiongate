"""Large, measured, two-line CAPS captions; coordinates use a 1080-wide stage."""
import re
from math import ceil, floor
from font_roles import load_named_font
from PIL import Image,ImageColor,ImageDraw,ImageFont

FUNCTION_WORDS=set('В НА С К ПО ИЗ ДЛЯ ПРИ БЕЗ ОТ ОБ О У ДО ЗА НАД ПОД И ИЛИ НО А НЕ'.split())
PROTECTED={('DOCKER','DESKTOP'),('DOCKER','COMPOSE'),('OPEN','SOURCE'),('APPLE','SILICON')}

def normalize(word):return re.sub(r'[^\w-]','',word.upper())

class CaptionRenderer:
    def __init__(self,w,h,font_path,config=None):
        self.w,self.h=w,h;self.s=w/1080;self.font_path=font_path;self.fonts={};self.layouts={}
        self.cfg={'size':96,'min_size':84,'max_width':900,'bottom':1690,'line_gap':12,'padding_x':24,'padding_y':16,'style':'editorial','highlight':'word','text':'#fff9ed','accent':'#ff6559','plate_alpha':225,'plate_color':'#0c0e13'}
        self.cfg.update(config or {})
        if not 0<self.cfg['min_size']<=self.cfg['size']:raise ValueError('Caption minimum size must be positive and no larger than target size')
        if self.cfg['max_width']<=0:raise ValueError('Caption width must be positive')
    def font(self,size):
        px=max(10,round(size*self.s))
        if px not in self.fonts:
            name=self.cfg.get('font_role')
            self.fonts[px]=load_named_font(name,px) if name else ImageFont.truetype(self.font_path,px)
        return self.fonts[px]
    def measure(self,text,size):return self.font(size).getlength(text)
    def layout(self,cue,bottom=None):
        bottom=cue.get('bottom', self.cfg['bottom'] if bottom is None else bottom)
        target_size=cue.get('size',self.cfg['size'])
        min_size=min(target_size,self.cfg['min_size'])
        compact=cue.get('compact',False)
        key=(bottom,target_size,compact,tuple(w['text'] for w in cue['words']))
        if key in self.layouts:return self.layouts[key]
        words=cue['words'];n=len(words);maxw=self.cfg['max_width']*self.s;size=target_size;groups=[list(range(n))]
        def width(indices,sz):return self.measure(' '.join(words[i]['text'] for i in indices),sz)
        # Prefer two lines to tiny type. Function words and product names stay together.
        keep_pair=n==2 and (normalize(words[0]['text']) in FUNCTION_WORDS or tuple(normalize(w['text']) for w in words) in PROTECTED)
        if keep_pair and width(groups[0],min_size)<=maxw:
            while width(groups[0],size)>maxw:size-=1
        if width(groups[0],size)>maxw and n>1:
            candidates=[]
            for cut in range(1,n):
                a,b=list(range(cut)),list(range(cut,n));wa,wb=width(a,size),width(b,size)
                score=abs(wa-wb)+max(0,max(wa,wb)-maxw)*8
                if normalize(words[cut-1]['text']) in FUNCTION_WORDS:score+=maxw*4
                if (normalize(words[cut-1]['text']),normalize(words[cut]['text'])) in PROTECTED:score+=maxw*5
                candidates.append((score,[a,b]))
            groups=min(candidates,key=lambda x:x[0])[1]
        while max(width(g,size) for g in groups)>maxw and size>min_size:size-=1
        reduced=size<target_size
        # Never truncate a technical name; report exceptional fitting for review.
        def horizontal_scale():
            longest=max(width(g,size) for g in groups)
            return max(.875,min(1,maxw/longest)) if compact and longest else 1

        stretch=horizontal_scale()
        overflow=max(width(g,size) for g in groups)*stretch>maxw+.01
        while max(width(g,size) for g in groups)*stretch>maxw+.01 and size>30:
            size-=1
            stretch=horizontal_scale()
        f=self.font(size);ink=[f.getbbox(w['text'],anchor='ls') for w in words];cap_top=min(b[1] for b in ink);cap_bottom=max(b[3] for b in ink);line_h=cap_bottom-cap_top;gap=self.cfg['line_gap']*self.s;py=self.cfg['padding_y']*self.s;px=self.cfg['padding_x']*self.s
        total=line_h*len(groups)+gap*(len(groups)-1)+py*2
        bottom=bottom*self.h/1920;top=bottom-total
        lines=[]
        for row,g in enumerate(groups):
            ww=width(g,size)*stretch;x=(self.w-ww)/2;y=top+py+row*(line_h+gap)
            lines.append(dict(indices=g,x=x,y=y,baseline=y-cap_top,width=ww,box=[x-px,y-py,x+ww+px,y+line_h+py]))
        result=dict(font_size=size,font_px=f.size,stretch=stretch,lines=lines,bounds=[min(l['box'][0] for l in lines),top,max(l['box'][2] for l in lines),bottom],reduced=reduced,overflow_below_min=overflow)
        self.layouts[key]=result;return result
    def draw(self,img,cue,t,bottom=None):
        data=self.layout(cue) if bottom is None else self.layout(cue,bottom)
        size=data['font_size'];f=self.font(size);style=self.cfg['style'];accent=self.cfg['accent'];cream=self.cfg['text'];s=self.s
        layer=Image.new('RGBA',img.size);d=ImageDraw.Draw(layer)
        if style in ('editorial','glass'):
            plate = ImageColor.getrgb(self.cfg['plate_color']) + (self.cfg['plate_alpha'],)
            for line in data['lines']:
                box=line['box'];d.rounded_rectangle(box,radius=17*s,fill=plate)
                if style=='glass':d.rounded_rectangle(box,radius=17*s,outline=(230,234,240,70),width=max(1,round(s)))
        stretch=data['stretch']
        space=f.getlength(' ')*stretch
        for line in data['lines']:
            x,y=line['x'],line['y'];baseline=line['baseline']
            for i in line['indices']:
                word=cue['words'][i];next_start=cue['words'][i+1]['start'] if i+1<len(cue['words']) else cue['end'];active=word['start']<=t<max(word['end'],next_start);ww=f.getlength(word['text'])*stretch
                if active and style=='punch':d.rounded_rectangle((x-8*s,y-6*s,x+ww+8*s,line['box'][3]-10*s),radius=9*s,fill=accent)
                fill=('#141519' if style=='punch' else accent) if active else cream
                color = '#141519' if not(active and style=='punch') else accent
                stroke = max(1,round((3 if style=='punch' else 1.5)*s))
                if stretch == 1:
                    d.text((x,baseline),word['text'],font=f,fill=fill,anchor='ls',stroke_width=stroke,stroke_fill=color)
                else:
                    l,t,r,b = f.getbbox(word['text'],anchor='ls',stroke_width=stroke)
                    l,t,r,b = floor(l),floor(t),ceil(r),ceil(b)
                    tile = Image.new('RGBA',(max(1,r-l),max(1,b-t)))
                    ImageDraw.Draw(tile).text((-l,-t),word['text'],font=f,fill=fill,anchor='ls',
                                              stroke_width=stroke,stroke_fill=color)
                    tile = tile.resize((max(1,round(tile.width*stretch)),tile.height),Image.Resampling.LANCZOS)
                    layer.alpha_composite(tile,(round(x+l*stretch),round(baseline+t)))
                x+=ww+space
        img.paste(Image.alpha_composite(img.convert('RGBA'),layer).convert('RGB'))
        return img


def write_srt(path,cues,renderer,renderer_for=None):
    from pathlib import Path
    def stamp(t):
        n=round(t*1000);h,n=divmod(n,3600000);m,n=divmod(n,60000);s,ms=divmod(n,1000)
        return f'{h:02}:{m:02}:{s:02},{ms:03}'
    blocks=[]
    for i,cue in enumerate(cues):
        layout=(renderer_for(cue) if renderer_for else renderer).layout(cue)
        text='\n'.join(' '.join(cue['words'][j]['text'] for j in line['indices']) for line in layout['lines'])
        blocks.append(f"{i+1}\n{stamp(cue['start'])} --> {stamp(cue['end'])}\n{text}")
    Path(path).write_text('\n\n'.join(blocks)+'\n')
