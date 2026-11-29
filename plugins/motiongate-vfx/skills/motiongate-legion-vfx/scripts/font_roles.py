"""Bundled font registry. Named variable instances preserve upstream font files."""
from pathlib import Path

from PIL import ImageFont

ASSETS = Path(__file__).resolve().parents[1] / 'assets'
FONTS = {
    'anton': ('fonts/Anton-Regular.ttf', None),
    'ubuntu-bold': ('ubuntu-700.ttf', None),
    'ubuntu-mono': ('ubuntu-mono.ttf', None),
    'geist-bold': ('fonts/Geist-Bold.ttf', None),
    'geist-regular': ('fonts/Geist-Regular.ttf', None),
    'inter-bold': ('fonts/Inter-Variable.ttf', 'Bold'),
    'inter-black': ('fonts/Inter-Variable.ttf', 'Black'),
    'ibm-plex-mono': ('fonts/IBMPlexMono-Regular.ttf', None),
    'albert-sans-bold': ('fonts/AlbertSans-VariableFont_wght.ttf', 'Bold'),
}
DEFAULT_ROLES = {'display': 'ubuntu-bold', 'caption': 'ubuntu-bold', 'body': 'ubuntu-bold', 'mono': 'ubuntu-mono'}


def load_named_font(name, size):
    file, instance = FONTS[name]
    font = ImageFont.truetype(str(ASSETS / file), size)
    if instance:
        font.set_variation_by_name(instance)
    return font


def validate_font_roles(roles):
    for role, name in roles.items():
        if role not in DEFAULT_ROLES or name not in FONTS:
            raise ValueError(f'Unknown font role or font: {role}={name}')
        if role == 'caption' and name in ('albert-sans-bold','anton'):
            raise ValueError('The selected font lacks Cyrillic. Choose Geist, Inter or Ubuntu for captions.')
