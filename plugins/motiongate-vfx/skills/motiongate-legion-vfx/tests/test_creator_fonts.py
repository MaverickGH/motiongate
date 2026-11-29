import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE/'scripts'))

from caption_layout import CaptionRenderer
from font_roles import load_named_font, validate_font_roles


class CreatorFontTests(unittest.TestCase):
    def test_creator_uses_inter_black_for_russian_captions(self):
        preset = json.loads((HERE/'presets/legion-creator.json').read_text())
        roles = preset['fonts']
        validate_font_roles(roles)
        caption = CaptionRenderer(1080, 1920, str(HERE/'assets/ubuntu-700.ttf'),
                                  {**preset['captions'], 'font_role': roles['caption']})
        self.assertEqual(caption.font(101).getname(), ('Inter', 'Black'))
        self.assertNotEqual(
            bytes(caption.font(101).getmask('Ё')),
            bytes(caption.font(101).getmask('\U0010ffff')),
        )
        self.assertEqual(load_named_font(roles['mono'],40).getname()[0],'IBM Plex Mono')

    def test_latin_only_font_is_rejected_for_captions(self):
        with self.assertRaisesRegex(ValueError,'lacks Cyrillic'):
            validate_font_roles({'caption':'albert-sans-bold'})
