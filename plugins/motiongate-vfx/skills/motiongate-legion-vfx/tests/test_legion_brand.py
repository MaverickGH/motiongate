import sys
import unittest
from pathlib import Path
from PIL import Image, ImageChops

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from legion_brand import CATALOG, LEGACY, LegionBrand, ClipBrands


class LegionBrandTest(unittest.TestCase):
    def test_bundled_backgrounds_and_marks(self):
        frame = Image.new('RGB',(180,320),'#546877')
        for choice in CATALOG['background']:
            style = LegionBrand({'background':choice,'logo':'site'},*frame.size)
            background = style.background_frame(frame,1.3)
            self.assertEqual(frame.size, background.size)
            if choice == 'source':
                self.assertIs(background,frame)
            else:
                self.assertIsNotNone(ImageChops.difference(background,frame).getbbox())
        for color in ('black','white'):
            surface = Image.new('RGB',frame.size,color)
            before = surface.copy()
            style.draw_site_mark(surface)
            bounds = ImageChops.difference(before,surface).getbbox()
            self.assertIsNotNone(bounds)
            self.assertLess(bounds[2],frame.width//3)
            self.assertLess(bounds[3],frame.height//8)

    def test_validated_selections(self):
        LegionBrand(LEGACY,180,320)
        for selection in (None, {}, {'background':'missing','logo':'site'}, {'background':'station','logo':[]}):
            with self.assertRaises(ValueError):
                LegionBrand(selection,180,320)

    def test_seek_inside_fade_matches_linear_blend_with_eased_weight(self):
        image = Image.new('RGB',(90,160),'#742A32')
        ranges = [
            dict(start=0,end=1,background='paper',logo='none'),
            dict(start=1,end=2,background='source',logo='classic',
                 transition={'from':'paper','start':1,'end':1.8})]
        track = ClipBrands(LEGACY,ranges,*image.size)
        paper = track.frame(image,.9)[0]
        for t, fraction in [(1.0,0),(1.2,.25),(1.4,.5),(1.8,1)]:
            blended, style = track.frame(image,t)
            weight = fraction ** 2 * (3-2*fraction)
            expected = Image.blend(paper,image,weight)
            delta = ImageChops.difference(blended,expected)
            self.assertLessEqual(max(hi for _,hi in delta.getextrema()),1)
            self.assertEqual('classic',style.logo)
        self.assertIs(track.frame(image,1.9)[0],image)
        self.assertIs(ClipBrands(LEGACY,[],*image.size).frame(image,0)[0],image)
