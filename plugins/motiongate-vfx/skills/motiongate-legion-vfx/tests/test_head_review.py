import sys
import unittest
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE/'scripts'))

from caption_layout import CaptionRenderer
from head_review import examine


class HeadReviewTests(unittest.TestCase):
    sample = {'head':[.32,.23,.68,.62], 'face':[.38,.34,.62,.59]}

    def test_source_crop_detects_head_cut_instead_of_moving_it(self):
        tracked, issues, _ = examine(self.sample,[],2,[0,.31,1,.82],[],[])
        self.assertEqual(tracked,'tracked')
        self.assertIn('top',issues[0]['sides'])
        self.assertEqual(issues[0]['profile'],'head-crop')
        _, clear, _ = examine(self.sample,[],2,[0,0,1,1],[],[])
        self.assertEqual(clear,[])

    def test_actual_alpha_occludes_face_and_can_be_allowed(self):
        pixels=Image.new('RGBA',(180,320),'#ffffff')
        _, issues, _ = examine(self.sample,[],2,None,[],[(1,{'type':'orbit'},pixels)])
        self.assertEqual(issues[0]['target'],{'index':1})
        self.assertEqual(issues[0]['profile'],'face-overlap')
        _, allowed, _ = examine(self.sample,[],2,None,[],[(1,{'type':'orbit','allow_face_overlap':True},pixels)])
        self.assertEqual(allowed[0]['profile'],'face-allowed')
        _, invisible, _ = examine(self.sample,[],2,None,[],[(1,{'type':'orbit'},Image.new('RGBA',(180,320)))])
        self.assertEqual(invisible,[])

    def test_condensed_single_word_keeps_minimum_vertical_size(self):
        cue = {'start':0,'end':1,'words':[{'start':0,'end':1,'text':'СОСТАВЛЯЮЩЕЙ,'}]}
        renderer = CaptionRenderer(540,960,str(HERE/'assets/ubuntu-700.ttf'),{'max_width':690})
        self.assertTrue(renderer.layout(cue)['overflow_below_min'])
        cue['compact']=True
        layout=renderer.layout(cue)
        self.assertEqual(layout['font_size'],84)
        self.assertFalse(layout['overflow_below_min'])
        self.assertLess(layout['stretch'],1)
        renderer.draw(Image.new('RGB',(540,960)),cue,.3)
