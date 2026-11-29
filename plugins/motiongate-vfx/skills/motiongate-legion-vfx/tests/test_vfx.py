import importlib.util,math,sys,unittest,tempfile
from pathlib import Path
from PIL import Image
HERE=Path(__file__).resolve().parents[1];sys.path.insert(0,str(HERE/'scripts'))
from motion_primitives import orbit_pose
from caption_layout import CaptionRenderer,write_srt
from effects import Motion,EFFECT_TYPES
from reference_motion import validate
spec=importlib.util.spec_from_file_location('captions',HERE.parent/'motiongate-caps-subtitles/scripts/captions.py');cap=importlib.util.module_from_spec(spec);spec.loader.exec_module(cap)
FONT=str(HERE/'assets/ubuntu-700.ttf')
def cue(text):
 words=[dict(text=w,start=i*.3,end=(i+1)*.3) for i,w in enumerate(text.split())]
 return dict(text=text,start=0,end=len(words)*.3,words=words)
class Regression(unittest.TestCase):
 def test_orbit_depth_handoff_is_continuous_and_offscreen(self):
  for cx in [300,540,800]:
   config={'cx':cx,'rx':1000}
   for boundary in [math.pi/2,3*math.pi/2]:
    a,b=[orbit_pose((boundary+e)/.44,0,1,config) for e in [-1e-5,1e-5]]
    self.assertNotEqual(a['plane'],b['plane']);self.assertLess(abs(a['y']-b['y']),.02)
    for q in [a,b]:self.assertTrue(q['x']+140*q['scale']<0 or q['x']-140*q['scale']>1080)
  with self.assertRaises(ValueError):orbit_pose(0,0,1,{'cx':800,'rx':780})
 def test_caption_phone_fit_and_protected_name(self):
  for width in [720,1080]:
   r=CaptionRenderer(width,round(width*16/9),FONT)
   for text in ['DOCKER DESKTOP','ЗАПУСКАЕТ КОНТЕЙНЕРЫ','НАПИШИ В КОММЕНТАРИЯХ']:
    c=cue(text);l=r.layout(c);self.assertLessEqual(len(l['lines']),2);self.assertFalse(l['overflow_below_min']);self.assertGreaterEqual(l['font_size'],84)
    self.assertGreaterEqual(l['bounds'][0],0);self.assertLessEqual(l['bounds'][2],width)
   self.assertEqual(len(r.layout(cue('DOCKER DESKTOP'))['lines']),1)
 def test_srt_has_actual_display_linebreaks(self):
  c=cue('ЗАПУСКАЕТ КОНТЕЙНЕРЫ');r=CaptionRenderer(1080,1920,FONT)
  with tempfile.TemporaryDirectory() as d:
   p=Path(d)/'x.srt';write_srt(p,[c],r);self.assertIn('ЗАПУСКАЕТ\nКОНТЕЙНЕРЫ',p.read_text())
 def test_grouping_preserves_words_and_product_pair(self):
  words=[dict(text=w,offsets={'from':i*400,'to':i*400+300}) for i,w in enumerate('это Docker Desktop работает с Docker Compose очень быстро'.split())]
  data={'transcription':words};cues=cap.build(data)
  original=cap.extract_words(data)
  self.assertEqual([w['text'] for w in original],[w['text'] for c in cues for w in c['words']])
  self.assertTrue(all(2<=len(c['words'])<=3 for c in cues))
  self.assertTrue(all(a['end']<=b['start'] for a,b in zip(cues,cues[1:])))
  for pair in [('DOCKER','DESKTOP'),('DOCKER','COMPOSE')]:self.assertTrue(any(' '.join(pair) in c['text'] for c in cues))
 def test_foreground_orbit_is_opaque(self):
  m=Motion(540,960,FONT);m.configure();frame=Image.new('RGB',(540,960))
  e=dict(type='orbit',start=0,end=10,cards=[dict(title='API',symbol='API')],orbit={'plane':'front','cx':540,'cy':690,'ry':0,'rx':780,'speed':0})
  b,f=m.layers(frame,e,2)
  self.assertIsNone(b.getbbox());self.assertEqual(f.getpixel((270,345))[3],255)
 def test_emblem_orbit_switches_layers_offscreen(self):
  with tempfile.TemporaryDirectory() as directory:
   mark=Path(directory)/'mark.png'
   Image.new('RGBA',(72,72),'#e94c3a').save(mark)
   motion=Motion(540,960,FONT);motion.configure({},directory)
   frame=Image.new('RGB',(540,960))
   effect=dict(type='orbit',variant='emblem',start=0,end=10,cards=[dict(image=mark.name)],
               orbit={'cx':540,'cy':690,'ry':0,'rx':980,'speed':1,'phase':0})
   validate([effect],10)
   back,front=motion.layers(frame,effect,math.pi*2)
   self.assertIsNone(back.getbbox())
   self.assertEqual(front.getpixel((270,345)),(233,76,58,255))
   back,front=motion.layers(frame,effect,math.pi)
   self.assertIsNone(front.getbbox())
   self.assertEqual(back.getpixel((270,345)),(233,76,58,255))
   for moment in (math.pi/2,math.pi*1.5):
    self.assertTrue(all(layer.getbbox() is None for layer in motion.layers(frame,effect,moment)))
 def test_invalid_evidence_and_paths_fail(self):
  m=Motion(540,960,FONT);m.configure();f=Image.new('RGB',(540,960))
  with self.assertRaises(ValueError):m.card({'title':'Meaningless filler'})
  with self.assertRaises(ValueError):m.layers(f,dict(type='comparison',start=0,end=5,items=[dict(value=1,unit='ms',label='A'),dict(value=2,unit='MB',label='B')]),1)
  with self.assertRaises(ValueError):validate([dict(type='callout',start=0,end=5,track=[dict(time=2,x=0,y=0),dict(time=1,x=2,y=2)])],10)
 def test_all_families_render_deterministically(self):
  import json
  data=json.loads((HERE/'examples/effects-gallery.json').read_text());m=Motion(270,480,FONT);m.configure({},HERE/'examples'/data.get('asset_root','.'));frame=Image.new('RGB',(270,480))
  self.assertEqual(set(e['type'] for e in data['effects']),EFFECT_TYPES)
  for e in data['effects']:
   with self.subTest(effect=e['type']):
    t=e['start']+1;a=m.layers(frame,e,t);b=m.layers(frame,e,t)
    self.assertEqual([x.tobytes() for x in a],[x.tobytes() for x in b]);self.assertTrue(any(x.getbbox() for x in a))
if __name__=='__main__':unittest.main()
