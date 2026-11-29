"""Legion VFX design primitives. All design coordinates use a 1080×1920 stage."""
import math
from pathlib import Path
import numpy as np
from font_roles import load_named_font
from PIL import Image,ImageDraw,ImageFont,ImageFilter,ImageOps,ImageChops

CORAL='#ff6559';CREAM='#fff9ed';MINT='#82c7c4';DARK='#141519'

def clamp(x):return max(0,min(1,x))
def ease(x):return 1-(1-clamp(x))**3
def smooth(x):x=clamp(x);return x*x*(3-2*x)

class Primitives:
 def __init__(self,w,h,font,thumbs=None):
  self.w,self.h=w,h;self.s=w/1080;self.fontpath=font;self.fonts={};self.cache={};self.asset_root=Path.cwd();self.config={}
 def configure(self,config=None,asset_root=None):
  self.config=config or {};self.asset_root=Path(asset_root or Path.cwd()).resolve()
 def font(self,size):
  px=max(10,round(size*self.s))
  if px not in self.fonts:
   name=self.config.get('fonts',{}).get('display')
   self.fonts[px]=load_named_font(name,px) if name else ImageFont.truetype(self.fontpath,px)
  return self.fonts[px]
 def role_font(self, role, size):
  name=self.config.get('fonts',{}).get(role)
  if not name:return self.font(size)
  px=max(10,round(size*self.s));key=(name,px)
  if key not in self.fonts:self.fonts[key]=load_named_font(name,px)
  return self.fonts[key]
 def role_text(self,img,xy,text,size,color,role,max_width=None):
  face=self.role_font(role,size)
  while max_width and size>20 and face.getlength(text)>max_width*self.s:
   size-=1;face=self.role_font(role,size)
  ImageDraw.Draw(img).text(self.xy(xy),text,font=face,fill=color,anchor='lt')
 def empty(self):return Image.new('RGBA',(self.w,self.h))
 def xy(self,box):return tuple(round(v*self.s) for v in box)
 def text(self,img,xy,text,n=40,color=CREAM,anchor=None,maxw=None):
  text=str(text);d=ImageDraw.Draw(img)
  if maxw:
   while n>20 and d.textlength(text,font=self.font(n))>maxw*self.s:n-=1
  d.text((xy[0]*self.s,xy[1]*self.s),text,font=self.font(n),fill=color,anchor=anchor)
 def rr(self,img,box,fill,r=18,outline=None,width=1):
  ImageDraw.Draw(img).rounded_rectangle(self.xy(box),radius=r*self.s,fill=fill,outline=outline,width=max(1,round(width*self.s)))
 def line(self,img,points,fill=CORAL,width=3):
  ImageDraw.Draw(img).line([(x*self.s,y*self.s) for x,y in points],fill=fill,width=max(1,round(width*self.s)),joint='curve')
 def wrap(self,text,size,width):
  rows=[];row=''
  for word in str(text).split():
   candidate=(row+' '+word).strip()
   if row and self.font(size).getlength(candidate)>width*self.s:rows.append(row);row=word
   else:row=candidate
  if row:rows.append(row)
  return rows
 def body(self,img,xy,text,size=40,width=760,line_gap=12,color=CREAM,max_lines=3):
  rows=self.wrap(text,size,width)
  if len(rows)>max_lines:raise ValueError(f'Text needs {len(rows)} lines; shorten the visual label: {text}')
  for i,row in enumerate(rows):self.text(img,(xy[0],xy[1]+i*(size+line_gap)),row,size,color,maxw=width)
  return len(rows)*(size+line_gap)
 def plate(self,frame,box,light=True):
  # Blur only the local surface and its local shadow, not a full 2 MP canvas.
  x,y,x2,y2=self.xy(box);ww,hh=x2-x,y2-y
  if ww<1 or hh<1:raise ValueError('Surface must have positive dimensions')
  crop=frame.crop((x,y,x2,y2)).convert('RGBA').filter(ImageFilter.GaussianBlur(15*self.s));tint=(255,249,237,228) if light else (19,23,31,232)
  crop=Image.alpha_composite(crop,Image.new('RGBA',crop.size,tint));radius=24*self.s;mask=Image.new('L',crop.size);ImageDraw.Draw(mask).rounded_rectangle((0,0,ww-1,hh-1),radius=radius,fill=255)
  pad=max(2,round(40*self.s));shadow=Image.new('RGBA',(ww+pad*2,hh+pad*2));ImageDraw.Draw(shadow).rounded_rectangle((pad,pad+9*self.s,pad+ww,pad+hh+9*self.s),radius=radius,fill=(0,0,0,64));shadow=shadow.filter(ImageFilter.GaussianBlur(13*self.s));out=self.empty();out.paste(shadow,(x-pad,y-pad));out.paste(crop,(x,y),mask)
  d=ImageDraw.Draw(out);d.rounded_rectangle((x,y,x2,y2),radius=radius,outline=(255,255,255,200) if light else (153,164,181,96),width=max(1,round(self.s)))
  # Short top rim, rather than a gradient pasted over every surface.
  d.line((x+25*self.s,y+1*self.s,x2-25*self.s,y+1*self.s),fill=(255,255,255,130),width=max(1,round(self.s)))
  return out
 def widget(self,frame,box,title,big,label,progress=None):
  out=self.plate(frame,box,True);x,y,x2,y2=box;self.text(out,(x+28,y+25),title,29,DARK,maxw=x2-x-56);self.text(out,(x+26,y+76),big,100,CORAL,maxw=x2-x-52);self.text(out,(x+28,y2-65),label,25,'#6e727a',maxw=x2-x-56)
  if progress is not None:
   self.rr(out,(x+28,y2-25,x2-28,y2-19),'#d5d1c9',3);p=clamp(progress)
   if p>0:self.rr(out,(x+28,y2-25,x+28+(x2-x-56)*p,y2-19),CORAL,3)
  return out
 def resolve(self,path):
  p=Path(path);p=p if p.is_absolute() else self.asset_root/p
  if not p.is_file():raise FileNotFoundError(f'Visual asset not found: {p}')
  return p
 def image(self,path):
  key=('image',str(self.resolve(path)))
  if key not in self.cache:self.cache[key]=Image.open(key[1]).convert('RGBA')
  return self.cache[key]
 def paste_image(self,img,image,box,fit='contain',radius=14):
  if isinstance(image,(str,Path)):image=self.image(image)
  x,y,x2,y2=self.xy(box);size=(max(1,x2-x),max(1,y2-y));source=image.copy().convert('RGBA')
  if fit=='cover':source=ImageOps.fit(source,size,Image.Resampling.LANCZOS)
  else:
   source.thumbnail(size,Image.Resampling.LANCZOS);stage=Image.new('RGBA',size);stage.alpha_composite(source,((size[0]-source.width)//2,(size[1]-source.height)//2));source=stage
  mask=Image.new('L',size);ImageDraw.Draw(mask).rounded_rectangle((0,0,size[0]-1,size[1]-1),radius=radius*self.s,fill=255);source.putalpha(ImageChops.multiply(source.getchannel('A'),mask));img.alpha_composite(source,(x,y))
 def card(self,item):
  if isinstance(item,str):item={'title':item}
  key=('card',repr(sorted(item.items())))
  if key in self.cache:return self.cache[key]
  w,h=560,880;theme=item.get('theme','cream');light=theme!='dark';img=Image.new('RGBA',(w,h),CREAM if light else '#1c222d');d=ImageDraw.Draw(img);font=lambda n:ImageFont.truetype(self.fontpath,n)
  d.rounded_rectangle((1,1,w-2,h-2),radius=36,outline='#ffffff' if light else '#667386',width=3)
  badge=item.get('badge','ЛЕГИОН');bw=min(460,int(font(23).getlength(badge))+36);d.rounded_rectangle((28,27,28+bw,68),radius=8,fill=CORAL);d.text((46,35),badge,font=font(23),fill=DARK)
  if item.get('image'):
   image=self.image(item['image']).copy();area=(500,510)
   if item.get('crop'):image=image.crop(tuple(item['crop']))
   if item.get('fit','contain')=='cover':image=ImageOps.fit(image,area,Image.Resampling.LANCZOS)
   else:image.thumbnail(area,Image.Resampling.LANCZOS)
   img.alpha_composite(image,((w-image.width)//2,105+(510-image.height)//2))
  elif item.get('symbol'):
   d.text((280,330),item['symbol'],font=font(118),fill=CORAL,anchor='mm')
  else:raise ValueError(f"Card '{item.get('title')}' needs relevant imagery or an explicit symbol; no random stock fallback")
  title=item.get('title','');n=68
  while font(n).getlength(title)>492 and n>34:n-=1
  d=ImageDraw.Draw(img);d.line((238,648,322,648),fill=CORAL,width=5);d.text((280,706),title,font=font(n),fill=DARK if light else CREAM,anchor='mm')
  if item.get('subtitle'):d.text((280,780),item['subtitle'],font=font(24),fill='#717883' if light else '#afb8c8',anchor='mm')
  if item.get('source_label'):d.text((280,835),item['source_label'],font=font(19),fill='#7a7e85' if light else '#8e9aaf',anchor='mm')
  sheen=Image.new('RGBA',(w,h));ImageDraw.Draw(sheen).polygon([(0,0),(350,0),(80,880),(0,880)],fill=(255,255,255,15));img=Image.alpha_composite(img,sheen);mask=Image.new('L',(w,h));ImageDraw.Draw(mask).rounded_rectangle((0,0,w-1,h-1),radius=36,fill=255);img.putalpha(mask);self.cache[key]=img;return img
 def warp(self,img,cx,cy,scale,tilt,*,height=440,width_factor=1):
  ww=280*width_factor*scale*self.s;hh=height*scale*self.s
  if ww<.5 or hh<.5:return self.empty()
  skew=tilt*ww*.25;q=[(-ww/2,-hh/2-skew),(ww/2,-hh/2+skew),(ww/2,hh/2+skew),(-ww/2,hh/2-skew)]
  left=math.floor(cx*self.s-ww*.65);top=math.floor(cy*self.s-hh*.7);bw=max(1,math.ceil(ww*1.3));bh=max(1,math.ceil(hh*1.4))
  if left>=self.w or left+bw<=0 or top>=self.h or top+bh<=0:return self.empty()
  dst=[(x+cx*self.s-left,y+cy*self.s-top) for x,y in q];src=[(0,0),(img.width,0),(img.width,img.height),(0,img.height)];A=[];B=[]
  for (x,y),(u,v) in zip(dst,src):A.extend([[x,y,1,0,0,0,-u*x,-u*y],[0,0,0,x,y,1,-v*x,-v*y]]);B.extend([u,v])
  coeff=np.linalg.solve(np.asarray(A),np.asarray(B));warped=img.transform((bw,bh),Image.Transform.PERSPECTIVE,coeff,Image.Resampling.BICUBIC)
  alpha=warped.getchannel('A');shadow=Image.new('RGBA',(bw,bh),(0,0,0,0));shadow.putalpha(alpha.point(lambda v:round(v*.2)).filter(ImageFilter.GaussianBlur(7*self.s)));out=self.empty();out.paste(shadow,(left,top));out.alpha_composite(warped,(left,top));return out

def orbit_pose(u,index,count,config=None):
 c={'cx':540,'cy':690,'rx':780,'ry':430,'speed':.44,'phase':0,'back_scale':.60,'front_scale':1.10,'tilt':.24,'plane':'mixed'};c.update(config or {})
 if c['plane'] not in ('mixed','behind','front'):raise ValueError('Orbit plane must be mixed, behind or front')
 if count<1 or c['rx']<=0 or c['ry']<0 or min(c['front_scale'],c['back_scale'])<=0:raise ValueError('Orbit needs cards, positive radius/scales and nonnegative vertical radius')
 mid=(c['front_scale']+c['back_scale'])/2
 if c['plane']=='mixed' and c['rx']<max(c['cx'],1080-c['cx'])+140*mid+35:raise ValueError('Mixed orbit must swap planes offscreen; increase rx or select behind-only')
 a=u*c['speed']+c['phase']+index*math.tau/count;z=math.cos(a)
 return dict(x=c['cx']+c['rx']*math.sin(a),y=c['cy']+c['ry']*z,z=z,scale=c['back_scale']+(c['front_scale']-c['back_scale'])*(z+1)/2,tilt=c['tilt']*math.sin(a),plane=('front' if z>=0 else 'behind') if c['plane']=='mixed' else c['plane'])
