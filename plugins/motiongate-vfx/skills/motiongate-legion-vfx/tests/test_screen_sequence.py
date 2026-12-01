import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageChops

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE/'scripts'))

from effects import Motion
from screen_sequence import render_sequence, validate_sequence

FONT = HERE/'assets/ubuntu-700.ttf'


class ScreenSequenceTests(unittest.TestCase):
    def effect(self):
        return {
            'type': 'browser', 'start': 1, 'end': 7, 'title': 'Screens',
            'shots': [{'at': 1, 'image': 'red.png'}, {'at': 4, 'image': 'blue.png'}],
        }

    def test_transition_clips_and_upscales_path_assets(self):
        with tempfile.TemporaryDirectory() as temp:
            for name in ['red', 'blue']:
                Image.new('RGBA', (30, 20), name).save(Path(temp)/f'{name}.png')
            motion = Motion(540, 960, str(FONT))
            motion.configure({}, temp)
            effect = self.effect()
            validate_sequence(effect)
            start = render_sequence(motion, effect, 2)
            middle = render_sequence(motion, effect, 4.16)
            end = render_sequence(motion, effect, 5)
            self.assertEqual(start.getpixel((120, 390))[:3], (255, 0, 0))
            self.assertEqual(middle.getpixel((140, 390))[:3], (255, 0, 0))
            self.assertEqual(middle.getpixel((435, 390))[:3], (0, 0, 255))
            self.assertEqual(end.getpixel((435, 390))[:3], (0, 0, 255))
            self.assertEqual(start.getpixel((20, 390))[3], 0)
            self.assertEqual(middle.getpixel((20, 390))[3], 0)

    def test_rejects_unsorted_shots_and_overlong_transition(self):
        effect = self.effect()
        with self.assertRaisesRegex(ValueError, 'rise strictly'):
            validate_sequence({**effect, 'shots': [effect['shots'][0], {'at': 1, 'image': 'blue.png'}]})
        with self.assertRaisesRegex(ValueError, 'stable reading'):
            validate_sequence({**effect, 'end': 4.2})

    def test_reveal_keeps_both_capture_positions_fixed(self):
        with tempfile.TemporaryDirectory() as temp:
            Image.new('RGBA', (40, 20), 'red').save(Path(temp)/'red.png')
            Image.new('RGBA', (40, 20), 'blue').save(Path(temp)/'blue.png')
            motion = Motion(540, 960, str(FONT))
            motion.configure({}, temp)
            effect = self.effect()
            effect['shots'][1]['transition'] = 'reveal'
            validate_sequence(effect)
            half = render_sequence(motion, effect, 4.16)
            self.assertEqual(half.getpixel((110, 390))[:3], (0, 0, 255))
            self.assertEqual(half.getpixel((410, 390))[:3], (255, 0, 0))

    def test_focus_interpolates_in_one_capture_with_a_stable_window(self):
        with tempfile.TemporaryDirectory() as temp:
            ramp = Image.linear_gradient('L').rotate(90).convert('RGBA')
            ramp.save(Path(temp)/'ramp.png')
            motion = Motion(540, 960, str(FONT))
            motion.configure({}, temp)
            effect = self.effect()
            effect['shots'] = [
                {'at': 1, 'image': 'ramp.png', 'fit': 'cover', 'crop': [0,0,180,180]},
                {'at': 4, 'image': 'ramp.png', 'fit': 'cover', 'crop': [130,90,230,190],
                 'transition': 'focus', 'transition_seconds': .8},
            ]
            validate_sequence(effect)
            wide, entering, moving, held = [render_sequence(motion,effect,t) for t in (3.99,4,4.4,4.8)]
            self.assertIsNone(ImageChops.difference(wide.crop((39,179,501,617)),
                                                   entering.crop((39,179,501,617))).getbbox(alpha_only=False))
            values = [frame.getpixel((270,380))[0] for frame in [wide,moving,held]]
            self.assertTrue(min(values[0],values[2]) < values[1] < max(values[0],values[2]))
            self.assertEqual(len([key for key in motion.cache if key[0]=='screen_sequence_tile']),2)
            effect['shots'][1]['image'] = 'another.png'
            with self.assertRaisesRegex(ValueError, 'same source image'):
                validate_sequence(effect)
