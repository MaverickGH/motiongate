import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE/'scripts'))

from effects import Motion
from reference_motion import validate


class KineticTechTests(unittest.TestCase):
    def test_keyword_can_show_the_current_presenter(self):
        motion=Motion(270,480,str(HERE/'assets/ubuntu-700.ttf'))
        source=Image.new('RGB',(270,480),'#0838f0')
        effect={'type':'kinetic','variant':'metal','title':'HALLMARK','start':0,'end':4}
        validate([effect],4)
        before=motion.layers(source,{**effect,'presenter':False},1.5)[1]
        during=motion.layers(source,effect,1.5)[1]
        self.assertEqual(during.getpixel((200,250))[:3], (8,56,240))
        self.assertNotEqual(before.getpixel((200,250)),during.getpixel((200,250)))

    def test_wall_switches_to_new_primary_source(self):
        with tempfile.TemporaryDirectory() as folder:
            for color in ('red','blue'):
                Image.new('RGB',(70,40),color).save(Path(folder)/f'{color}.png')
            motion=Motion(270,480,str(HERE/'assets/ubuntu-700.ttf'))
            motion.configure({},folder)
            effect={'type':'browser','variant':'motion-wall','title':'50 ТЕМ','start':0,'end':4,
                    'shots':[{'at':0,'image':'red.png'},{'at':2,'image':'blue.png'}]}
            validate([effect],4)
            source=Image.new('RGB',(270,480))
            self.assertEqual(motion.layers(source,effect,1.5)[1].getpixel((140,245))[:3], (255,0,0))
            self.assertEqual(motion.layers(source,effect,2.8)[1].getpixel((140,245))[:3], (0,0,255))
            with self.assertRaisesRegex(ValueError,'two or three'):
                validate([{**effect,'shots':effect['shots'][:1]}],4)
