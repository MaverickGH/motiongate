"""Data-driven Legion VFX. Semantic content comes from the edit timeline."""
import math
from pathlib import Path
from PIL import Image,ImageDraw,ImageFilter,ImageFont,ImageOps
from screen_sequence import render_sequence
from editorial_metric import render_metric
from editorial_panel import render_editorial_panel
from kinetic_tech import keyword, wall
from presenter_stage import render_presenter_stage
from motion_primitives import Primitives,orbit_pose,clamp,ease,CORAL,CREAM,MINT,DARK
from orbit_emblems import emblem
from showcase import SHOWCASE_RENDERERS
from effect_transform import transform

EFFECT_TYPES={'glass','orbit','spotlight','panel','timeline','cta','kinetic','callout','transition','terminal','metrics','comparison','browser','diagram','notifications','focus'}

class Motion(Primitives):
 def route(self,b,f,layer,plane='front'):
  if plane=='behind':b=Image.alpha_composite(b,layer)
  elif plane=='front':f=Image.alpha_composite(f,layer)
  else:raise ValueError('plane must be behind or front')
  return b,f
 def title_layer(self,title,y=250,size=220):
  layer=self.empty();self.text(layer,(540,y),title,size,CORAL,'mt',1010);glow=layer.filter(ImageFilter.GaussianBlur(10*self.s));glow.putalpha(glow.getchannel('A').point(lambda x:round(x*.32)));return Image.alpha_composite(glow,layer)
 def header(self,layer,box,e):
  x,y,x2,y2=box
  if e.get('eyebrow'):self.text(layer,(x+32,y+24),e['eyebrow'].upper(),23,MINT,maxw=x2-x-64)
  self.text(layer,(x+32,y+(58 if e.get('eyebrow') else 28)),e.get('title',''),46,CREAM,maxw=x2-x-64)
 def label_card(self,frame,box,title,body,light=False):
  l=self.plate(frame,box,light);x,y,x2,y2=box;self.text(l,(x+24,y+20),title,28,CORAL,maxw=x2-x-48);self.body(l,(x+24,y+66),body,34,x2-x-48,8,DARK if light else CREAM,3);return l
 def layers(self,frame,e,t):
  b,f=self.effect_layers(frame,e,t)
  return transform(self,e,b,t),transform(self,e,f,t)
 def effect_layers(self,frame,e,t):
  typ=e['type']
  if typ not in EFFECT_TYPES:raise ValueError(f'Unknown VFX type: {typ}')
  u=t-e['start'];dur=e['end']-e['start'];b,f=self.empty(),self.empty();p=ease(u/.42);dy=24*(1-p);fade=min(1,max(0,u/.18),max(0,(dur-u)/.18));box=e.get('box',self.config.get('content_box',[96,1080,984,1380]));plane=e.get('plane','front')
  showcase=SHOWCASE_RENDERERS.get((typ,e.get('variant')))
  if showcase:
   return self.route(b,f,showcase(self,e,t),plane)
  if typ=='glass':
   widgets=e.get('widgets') or [dict(box=[36,270,444,584],title=e.get('title',''),value=e.get('value',''),label=e.get('subtitle',''))]
   for i,w in enumerate(widgets):
    if u<i*.12:continue
    bounds=w.get('box',[36+i*620,270+i*180,444+i*620,584+i*180]);offset=12*math.sin(u*.9+i)+dy;bounds=[v+(offset if j%2 else 0) for j,v in enumerate(bounds)]
    l=self.widget(frame,bounds,w.get('title',''),str(w.get('value','')),w.get('label',''),w.get('progress'))
    if w.get('image'):
     x,y,x2,y2=bounds;self.paste_image(l,w['image'],[x+60,y+65,x2-60,y2-85],'contain',16)
    b,f=self.route(b,f,l,w.get('plane',e.get('plane','behind')))
  elif typ=='spotlight':b=self.title_layer(e.get('title',''),e.get('y',250)+dy,e.get('size',220))
  elif typ=='orbit':
   cards=e.get('cards')
   if not cards:raise ValueError('Orbit requires semantic cards; set cards with title and image (or an explicit symbol)')
   oc=e.get('orbit',{});reveal=ease(min(u/.42,(dur-u)/.28));poses=[]
   for i,item in enumerate(cards):
    q=orbit_pose(u,i,len(cards),oc);q['scale']*=max(.001,reveal);poses.append((q['z'],i,item,q))
   for _,i,item,q in sorted(poses):
    if e.get('variant')=='emblem':
     l=self.warp(emblem(self,item),q['x'],q['y'],q['scale'],q['tilt'],
                 height=280,width_factor=max(.45,1-.62*abs(q['tilt'])))
    else:l=self.warp(self.card(item),q['x'],q['y'],q['scale'],q['tilt'])
    b,f=self.route(b,f,l,q['plane'])
   fade=1  # Opaque cards move between depth planes offscreen, never crossfade through the face.
  elif typ=='panel' and e.get('variant')=='editorial':
   b,f=self.route(b,f,render_editorial_panel(self,e,t),plane)
  elif typ=='panel':
   rows=e.get('lines',[])
   if not 1<=len(rows)<=4:raise ValueError('Panel needs one to four concise rows')
   l=self.plate(frame,box,False);self.header(l,box,e);x,y,x2,y2=box;top=y+(126 if e.get('eyebrow') else 100);times=e.get('row_times',[e['start']+i*.33 for i in range(len(rows))]);row_h=min(70,(y2-top-20)/len(rows))
   for i,row in enumerate(rows):
    if t<times[i]:continue
    yy=top+i*row_h;z=ease((t-times[i])/.24);self.rr(l,(x+32,yy+4,x+60,yy+32),'#28333d',8,outline='#596a75');pts=[(x+39,yy+18),(x+45,yy+24),(x+55,yy+12)];self.line(l,pts[:2]+([pts[2]] if z>.5 else []),MINT,3);self.text(l,(x+82,yy),row,37,CREAM,maxw=x2-x-116)
   b,f=self.route(b,f,l,plane)
  elif typ in ('timeline','diagram'):
   nodes=e.get('nodes') or [{'label':x} for x in e.get('lines',[])];nodes=[{'label':x} if isinstance(x,str) else x for x in nodes]
   if not 2<=len(nodes)<=4:raise ValueError('Flow diagrams need 2–4 nodes')
   l=self.plate(frame,box,False);self.header(l,box,e);x,y,x2,y2=box
   if e.get('layout')=='merge':
    if len(nodes)!=3:raise ValueError('Merge layout needs two sources and one target')
    bounds=e.get('node_boxes',[[x+32,y+120,x+350,y+212],[x+32,y+280,x+350,y+372],[x2-330,y+200,x2-28,y+292]])
    edges=e.get('edges',[[0,2],[1,2]])
    for a,c in edges:
     aa,cc=bounds[a],bounds[c];start=(aa[2],(aa[1]+aa[3])/2);end=(cc[0],(cc[1]+cc[3])/2);mid=(start[0]+end[0])/2
     self.line(l,[start,(mid,start[1]),(mid,end[1]),end],MINT,3)
    for i,(node,nb) in enumerate(zip(nodes,bounds)):
     self.rr(l,nb,'#2d3846',18,outline=CORAL if i==2 else '#647286',width=2);self.text(l,((nb[0]+nb[2])/2,(nb[1]+nb[3])/2),node['label'],32,CREAM,'mm',nb[2]-nb[0]-30)
   else:
    cy=y+160;spacing=(x2-x-160)/(len(nodes)-1);xs=[x+80+i*spacing for i in range(len(nodes))];times=e.get('step_times',[e['start']+i*.5 for i in range(len(nodes))])
    for i in range(len(nodes)-1):
     self.line(l,[(xs[i]+35,cy),(xs[i+1]-35,cy)],'#414b59',4);q=clamp((t-times[i])/.6)
     if q>0:self.line(l,[(xs[i]+35,cy),(xs[i]+35+(xs[i+1]-xs[i]-70)*q,cy)],MINT,4)
    for i,node in enumerate(nodes):
     active=t>=times[i];d=ImageDraw.Draw(l);d.ellipse(self.xy((xs[i]-34,cy-34,xs[i]+34,cy+34)),fill=CORAL if active else '#303947',outline=CREAM if active else '#536174',width=max(1,round(self.s)))
     if node.get('image'):self.paste_image(l,node['image'],[xs[i]-22,cy-22,xs[i]+22,cy+22],radius=0)
     else:self.text(l,(xs[i],cy),str(i+1),31,DARK if active else CREAM,'mm')
     rows=self.wrap(node['label'],31,spacing-15)
     if len(rows)>2:raise ValueError('Shorten diagram labels for a mobile frame')
     for j,row in enumerate(rows):self.text(l,(xs[i],cy+61+j*39),row,31,CREAM,'mm',spacing-15)
   b,f=self.route(b,f,l,plane)
  elif typ=='cta':
   l=self.plate(frame,box,False);x,y,x2,y2=box;self.text(l,((x+x2)/2,y+35),e.get('title','ЛЕГИОН'),76,CREAM,'mt',x2-x-72)
   if e.get('subtitle'):self.text(l,((x+x2)/2,y+145),e['subtitle'],37,CORAL,'mt',x2-x-72)
   if e.get('url'):self.text(l,((x+x2)/2,y2-55),e['url'],28,MINT,'mm',x2-x-72)
   b,f=self.route(b,f,l,plane)
  elif typ=='kinetic' and e.get('variant')=='metal':
   b,f=self.route(b,f,keyword(self,frame,e,t),plane)
  elif typ=='kinetic':
   words=e.get('title','').split();times=e.get('word_times',[e['start']+i*.28 for i in range(len(words))]);l=self.empty()
   count=sum(t>=tt for tt in times);shown=' '.join(words[:count]);self.text(l,(540,e.get('y',270)+dy),shown,e.get('size',145),CORAL,'mt',1000)
   width=750*p;self.line(l,[(540-width/2,455),(540+width/2,455)],CREAM,4);b,f=self.route(b,f,l,e.get('plane','behind'))
  elif typ=='callout':
   ax,ay=e.get('anchor',[850,740]);track=e.get('track')
   if track:
    if t<=track[0]['time']:ax,ay=track[0]['x'],track[0]['y']
    elif t>=track[-1]['time']:ax,ay=track[-1]['x'],track[-1]['y']
    else:
     a,c=next((a,c) for a,c in zip(track,track[1:]) if a['time']<=t<c['time']);q=(t-a['time'])/(c['time']-a['time']);ax=a['x']+(c['x']-a['x'])*q;ay=a['y']+(c['y']-a['y'])*q
   lx,ly=e.get('label_position',[620,300]);l=self.empty();d=ImageDraw.Draw(l);r=18+4*math.sin(u*3);d.ellipse(self.xy((ax-r,ay-r,ax+r,ay+r)),outline=CORAL,width=max(1,round(3*self.s)));q=ease(u/.5);self.line(l,[(ax,ay),(ax+(lx-ax)*q,ay+(ly+80-ay)*q)],CORAL,3)
   card=self.label_card(frame,[lx,ly,lx+410,ly+150],e.get('title',''),e.get('subtitle',''),False);l=Image.alpha_composite(l,card);b,f=self.route(b,f,l,e.get('plane','behind'))
  elif typ=='transition' and e.get('variant') in ('dip-dark','dip-light'):
   q=math.sin(math.pi*clamp(u/dur))**1.15
   color=0 if e['variant']=='dip-dark' else 255
   return b,Image.new('RGBA',(self.w,self.h),(color,color,color,round(255*q)))
  elif typ=='transition':
   q=clamp(u/dur);cx=-400+1900*q;band=170*math.sin(math.pi*q);l=self.empty();ImageDraw.Draw(l).polygon([((cx-band)*self.s,0),((cx+band)*self.s,0),((cx+band-350)*self.s,self.h),((cx-band-350)*self.s,self.h)],fill=e.get('color',CORAL))
   if .2<q<.8:self.text(l,(540,280),e.get('title',''),110,CREAM,'mt',1000)
   b,f=self.route(b,f,l,e.get('plane','behind'));fade=1
  elif typ=='terminal':
   lines=e.get('code',[]);lines=lines.splitlines() if isinstance(lines,str) else lines
   if not 1<=len(lines)<=4:raise ValueError('Terminal pane supports 1–4 readable code lines')
   l=self.plate(frame,box,False);x,y,x2,y2=box
   for i,col in enumerate([CORAL,'#efce86',MINT]):ImageDraw.Draw(l).ellipse(self.xy((x+28+i*23,y+27,x+40+i*23,y+39)),fill=col)
   self.text(l,(x+122,y+22),e.get('title','TERMINAL'),25,'#c0c8d5',maxw=x2-x-154)
   mono=Path(__file__).resolve().parents[1]/'assets/ubuntu-mono.ttf';code_font=self.role_font('mono',e.get('code_size',40)) if self.config.get('fonts',{}).get('mono') else ImageFont.truetype(str(mono if mono.exists() else self.fontpath),round(e.get('code_size',40)*self.s));d=ImageDraw.Draw(l);width=x2-x-64
   times=e.get('line_times',[e['start']+i*.65 for i in range(len(lines))]);top=y+99
   for i,line in enumerate(lines):
    if code_font.getlength(line)>width*self.s:raise ValueError('Code line too long; wrap it explicitly or use a wider terminal pane')
    n=max(0,min(len(line),int((t-times[i])*e.get('characters_per_second',38))));shown=line[:n];yy=(top+i*63)*self.s;d.text(((x+32)*self.s,yy),shown,font=code_font,fill=MINT if line.startswith('$') else CREAM,anchor='lt')
    if i==min(len(lines)-1,max(0,sum(t>=tt for tt in times)-1)) and int(t*2)%2==0:
     xx=(x+32)*self.s+code_font.getlength(shown);d.rectangle((xx+4*self.s,yy,xx+17*self.s,yy+37*self.s),fill=CORAL)
   self.text(l,(x+32,y2-42),e.get('source_label','ПРИМЕР КОМАНДЫ'),22,'#a6afbd',maxw=x2-x-64);b,f=self.route(b,f,l,plane)
  elif typ=='metrics' and e.get('variant')=='editorial-stat':
   b,f=self.route(b,f,render_metric(self,e,t),plane)
   fade=1
  elif typ in ('metrics','comparison'):
   items=e.get('items',[])
   if not 1<=len(items)<=3:raise ValueError('Metrics need 1–3 explicit data items')
   if typ=='comparison' and len({i.get('unit','') for i in items})>1:raise ValueError('Comparison bars require identical units')
   l=self.plate(frame,box,False);self.header(l,box,e);x,y,x2,y2=box
   if e.get('mode')=='dial':
    item=items[0];cx,cy=x+170,y+180;r=77;d=ImageDraw.Draw(l);bounds=self.xy((cx-r,cy-r,cx+r,cy+r));d.arc(bounds,-90,270,fill='#34404d',width=max(1,round(11*self.s)));d.arc(bounds,-90,-90+360*p,fill=MINT,width=max(1,round(11*self.s)));self.text(l,(cx,cy-16),item.get('display',str(item['value'])),77,CREAM,'mm');self.text(l,(cx,cy+50),item.get('unit',''),26,MINT,'mm');self.body(l,(x+310,y+158),item.get('label',''),38,x2-x-352,10,CREAM,2)
   elif typ=='comparison':
    maximum=max(abs(float(i['value'])) for i in items)
    if maximum<=0:maximum=1
    for i,item in enumerate(items):
     yy=y+118+i*77;self.text(l,(x+32,yy),item['label'],30,CREAM,maxw=245);self.rr(l,(x+290,yy+9,x2-170,yy+31),'#343c49',6);ww=(x2-x-460)*abs(float(item['value']))/maximum*p
     if ww>0:self.rr(l,(x+290,yy+9,x+290+ww,yy+31),MINT if i==0 else CORAL,6)
     self.text(l,(x2-30,yy+20),str(item['value'])+' '+item.get('unit',''),28,CREAM,'rm')
   else:
    width=(x2-x-64)/len(items)
    for i,item in enumerate(items):
     cx=x+32+width*(i+.5);value=item.get('display',str(item['value']));self.text(l,(cx,y+105),value,96,CORAL,'mt',width-20);self.text(l,(cx,y+218),item.get('unit',''),29,MINT,'mt',width-20);self.text(l,(cx,y+266),item.get('label',''),24,'#c3cad5','mt',width-20)
   if e.get('source_label'):self.text(l,(x+32,y2-38),e['source_label'],22,'#a6afbd',maxw=x2-x-64)
   b,f=self.route(b,f,l,plane)
  elif typ=='browser' and e.get('variant')=='presenter-stage':
   b,f=self.route(b,f,render_presenter_stage(self,frame,e,t),plane)
  elif typ=='browser' and e.get('variant')=='motion-wall':
   b,f=self.route(b,f,wall(self,e,t),plane)
  elif typ=='browser' and 'shots' in e:
   b,f=self.route(b,f,render_sequence(self,e,t),plane)
  elif typ=='browser':
   l=self.plate(frame,box,e.get('theme')=='cream');x,y,x2,y2=box;light=e.get('theme')=='cream';self.rr(l,(x+24,y+19,x2-24,y+68),'#dededb' if light else '#303846',13);self.text(l,(x+44,y+31),e.get('url',e.get('title','')),25,DARK if light else '#d8dfe8',maxw=x2-x-90)
   if e.get('image'):
    image=self.image(e['image'])
    if e.get('crop'):image=image.crop(tuple(e['crop']))
    self.paste_image(l,image,[x+18,y+84,x2-18,y2-52],e.get('fit','contain'),12)
   elif e.get('address'):
    self.text(l,((x+x2)/2,y+132),e['address'],62,CORAL,'mt',x2-x-60);self.text(l,((x+x2)/2,y2-80),e.get('subtitle',''),31,DARK if light else CREAM,'mm',x2-x-60)
   else:raise ValueError('Browser needs a source screenshot or an explicit illustrative address')
   self.text(l,(x+28,y2-36),e.get('source_label',''),21,'#787e87' if light else '#a6afbd',maxw=x2-x-56);b,f=self.route(b,f,l,plane)
  elif typ=='notifications':
   items=e.get('items',[])
   if not 1<=len(items)<=3:raise ValueError('Notification stack supports 1–3 messages')
   for i,item in enumerate(items):
    at=item.get('time',e['start']+i*.55)
    if t<at:continue
    q=ease((t-at)/.4);x,y=item.get('position',[650,270+i*190]);x+=45*(1-q);bounds=[x,y,x+390,y+165];l=self.label_card(frame,bounds,item.get('title',''),item.get('body',''),True)
    if not item.get('evidence',False):self.text(l,(x+24,y+137),'ПРИМЕР',18,'#7c7e84')
    b,f=self.route(b,f,l,e.get('plane','behind'))
  elif typ=='focus':
   region=e.get('region',[720,520,1050,900]);x,y,x2,y2=region;l=self.empty();d=ImageDraw.Draw(l);size=26
   for ax,ay,sx,sy in [(x,y,1,1),(x2,y,-1,1),(x,y2,1,-1),(x2,y2,-1,-1)]:self.line(l,[(ax+size*sx,ay),(ax,ay),(ax,ay+size*sy)],CORAL,4)
   b=Image.alpha_composite(b,l);lens=e.get('lens_box',[96,1020,984,1376]);l=self.plate(frame,lens,False);lx,ly,lx2,ly2=lens;crop=self.image(e['image']) if e.get('image') else frame.crop(self.xy(region));self.paste_image(l,crop,[lx+16,ly+16,lx2-16,ly2-55],'contain',16);self.text(l,(lx+28,ly2-38),e.get('title','ФРАГМЕНТ КАДРА'),23,MINT,maxw=lx2-lx-56);b,f=self.route(b,f,l,plane)
  if fade<1:
   for l in (b,f):l.putalpha(l.getchannel('A').point(lambda a:round(a*fade)))
  return b,f
