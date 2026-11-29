import sys
import unittest
from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE/'scripts'))

from effects import Motion
from caption_layout import CaptionRenderer
from presenter_stage import render_presenter_stage, validate_stage, _state


class StageTests(unittest.TestCase):
    def state(self, fixed=False):
        return {'id':'face','kind':'presenter','fixed':fixed,'keyframes':[
            {'at':0,'box':[0,400,360,440],'alpha':1},
            {'at':2,'box':[200,400,360,440],'alpha':1},
        ]}

    def test_time_interpolation_and_no_alpha_jump(self):
        middle = _state(self.state()['keyframes'],1)
        self.assertEqual(middle,{'box':[100,400,360,440],'alpha':1,'angle':0})
        with self.assertRaisesRegex(ValueError,'initial keyframe'):
            validate_stage({'start':1,'end':3,'layers':[self.state()]})

    def test_parent_camera_moves_world_but_not_fixed_speaker(self):
        motion=Motion(270,480,str(HERE/'assets/ubuntu-700.ttf'))
        frame=Image.new('RGB',(270,480),'#00aaf3')
        spec={'start':0,'end':3,'camera':[{'at':0,'x':540},{'at':2,'x':700}],'layers':[self.state()]}
        validate_stage(spec)
        on_camera=render_presenter_stage(motion,frame,spec,2)
        spec['layers']=[self.state(True)]
        kept=render_presenter_stage(motion,frame,spec,2)
        self.assertEqual(on_camera.getpixel((34,150))[:3],(0,170,243))
        self.assertNotEqual(kept.getpixel((34,150))[:3],(0,170,243))
        self.assertEqual(kept.getpixel((93,150))[:3],(0,170,243))

    def test_full_width_fixed_crop_preserves_both_ends(self):
        motion = Motion(270,480,str(HERE/'assets/ubuntu-700.ttf'))
        frame = Image.new('RGB',(270,480),'black')
        draw = ImageDraw.Draw(frame)
        draw.rectangle((0,120,269,149),fill='red')
        draw.rectangle((0,330,269,359),fill='blue')
        layer = {'id':'presenter','kind':'presenter','fixed':True,'framed':False,
                 'crop':[0,.25,1,.75],'fit':'contain','keyframes':[{'at':0,'box':[0,960,1080,960]}]}
        effect = {'start':0,'end':3,'layers':[layer]}
        validate_stage(effect)
        picture = render_presenter_stage(motion,frame,effect,1)
        self.assertEqual(picture.getpixel((0,244)),(255,0,0,255))
        self.assertEqual(picture.getpixel((269,475)),(0,0,255,255))
        layer['crop'] = [0,.75,1,.25]
        with self.assertRaisesRegex(ValueError,'normalized'):
            validate_stage(effect)

    def test_scene_caption_position_does_not_replace_default(self):
        captions = CaptionRenderer(540,960,str(HERE/'assets/ubuntu-700.ttf'))
        cue = {'words':[{'text':'ПРОВЕРЬ'},{'text':'КАДР'}]}
        default = captions.layout(cue)
        raised = captions.layout(cue,936)
        self.assertEqual(raised['bounds'][3],468)
        self.assertEqual(default['bounds'][3],845)
        self.assertEqual(raised['lines'][0]['indices'],default['lines'][0]['indices'])
        self.assertIs(captions.layout(cue),default)
