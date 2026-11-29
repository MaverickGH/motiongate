"""Convert one uploaded still to lossless WebP on stdout."""
from io import BytesIO
import sys

from PIL import Image, ImageOps

MAX_BYTES = 8 * 1024 * 1024
MAX_PIXELS = 25_000_000


def normalized(data):
    if not 0 < len(data) <= MAX_BYTES:
        raise ValueError('Invalid image byte count')
    with Image.open(BytesIO(data), formats=('PNG', 'WEBP', 'JPEG')) as source:
        if source.width * source.height > MAX_PIXELS or getattr(source, 'n_frames', 1) != 1:
            raise ValueError('Only still images up to 25 megapixels are supported')
        image = ImageOps.exif_transpose(source).convert('RGBA')
        image.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
        output = BytesIO()
        image.save(output, 'WEBP', lossless=True)
    return output.getvalue()


if __name__ == '__main__':
    try:
        sys.stdout.buffer.write(normalized(sys.stdin.buffer.read(MAX_BYTES + 1)))
    except (OSError, ValueError, Image.DecompressionBombError):
        sys.exit(1)
