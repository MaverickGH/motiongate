"""Bundled font registry. Named variable instances preserve upstream font files."""
import json
from pathlib import Path

from PIL import ImageFont

ASSETS = Path(__file__).resolve().parents[1] / 'assets'
TYPEFACES = json.loads((ASSETS / 'typefaces.json').read_text(encoding='utf-8'))
FONTS = {name: (face['file'], face.get('instance')) for name, face in TYPEFACES.items()}
DEFAULT_ROLES = {'display': 'ubuntu-bold', 'caption': 'ubuntu-bold', 'body': 'ubuntu-bold', 'mono': 'ubuntu-mono'}


def load_named_font(name, size):
    file, instance = FONTS[name]
    font = ImageFont.truetype(str(ASSETS / file), size)
    if instance:
        font.set_variation_by_name(instance)
    return font


def validate_font_roles(roles):
    for role, name in roles.items():
        if role not in DEFAULT_ROLES or not isinstance(name, str) or name not in FONTS:
            raise ValueError(f'Unknown font role or font: {role}={name}')
        if role == 'caption' and TYPEFACES[name].get('latin_only'):
            raise ValueError('The selected font lacks Cyrillic. Choose a Cyrillic typeface for captions.')
