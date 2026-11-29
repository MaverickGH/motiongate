import sys
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from PIL import Image, ImageChops

KIT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(KIT / 'scripts'))

from effects import Motion
from effect_transform import pose, projected_box, transform, validate_transform
from reference_motion import load_timeline, validate
from showcase import edge_path, phone_pose, validate_graphic_assets
from preview_check import frame_items


class ShowcaseTests(unittest.TestCase):
    def setUp(self):
        self.motion = Motion(270, 480, str(KIT / 'assets' / 'ubuntu-700.ttf'))
        self.frame = Image.new('RGB', (270, 480))

    def layer(self, effect, time):
        behind, front = self.motion.layers(self.frame, effect, time)
        self.assertIsNone(behind.getbbox())
        return front

    def test_phone_focus_uses_each_supplied_capture_in_order(self):
        with TemporaryDirectory() as directory:
            screens = []
            colors = ('#cb1329', '#134cd2', '#c8a013')
            for index, color in enumerate(colors):
                name = f'capture-{index}.png'
                Image.new('RGB', (90, 196), color).save(Path(directory) / name)
                screens.append({'image': name, 'label': str(index)})
            self.motion.configure(asset_root=directory)
            effect = dict(type='browser', variant='phone-showcase', start=0, end=5,
                          screens=screens, full_stage=False)
            validate([effect], 5)
            for index, color in enumerate(colors):
                x, _, width, _, _ = phone_pose(index, 3, 0)
                self.assertTrue(x+width/2 < 0 or x-width/2 > 1080)
                focal = self.layer(effect, .56+.96*index)
                self.assertEqual(focal.getpixel((135, 200)), tuple(bytes.fromhex(color[1:]))+(255,))
            self.assertIsNone(self.layer(effect, 0).crop((0, 85, 270, 480)).getbbox())
            self.assertEqual(len({phone_pose(i, 3, 2)[0] for i in range(3)}), 3)

    def test_address_remains_opaque_and_pixel_identical_until_cut(self):
        effect = dict(type='cta', variant='address-hold', start=1, end=4,
                      url='demo.example', subtitle='НОВЫЙ ПРОЕКТ')
        validate([effect], 4)
        first = self.layer(effect, 1.3)
        last = self.layer(effect, 3.99)
        self.assertIsNone(ImageChops.difference(first, last).convert('RGB').getbbox())
        self.assertEqual(first.getchannel('A').tobytes(), last.getchannel('A').tobytes())
        self.assertTrue(first.getbbox())
        with self.assertRaisesRegex(ValueError, '2s'):
            validate([{**effect, 'end': 3.2}], 4)

    def test_example_signals_change_and_icons_reveal(self):
        effects, _, assets = load_timeline(KIT / 'examples' / 'showcase.json')
        validate(effects, 9.4)
        self.motion.configure(asset_root=assets)
        graph, icons, _, _ = effects
        early = self.layer(graph, .05)
        revealed = self.layer(graph, 1.65)
        self.assertIsNotNone(ImageChops.difference(early, revealed).convert('RGB').getbbox())
        self.assertLess(self.layer(icons, .75).getbbox()[3],
                        self.layer(icons, 2.2).getbbox()[3])

    def test_editable_graph_bounds_and_ports(self):
        source = [80, 290, 310, 410]
        target = [460, 320, 690, 440]
        self.assertEqual(edge_path(source, target)[::3], ((310, 350), (460, 380)))
        self.assertEqual(edge_path(target, source)[::3], ((460, 380), (310, 350)))
        effect = {'type': 'diagram', 'variant': 'signal-flow', 'start': 0, 'end': 3,
                  'nodes': [{'label': 'A', 'box': source, 'at': .5}, {'label': 'B', 'box': target}],
                  'edges': [{'from': 0, 'to': 1, 'at': .65, 'seconds': .55}]}
        validate([effect], 3)
        for time, visible in ((.2, False), (.6, True)):
            report = frame_items([(0, effect)], time, {})
            item = next(item for item in report if item['id'] == 'node:0:0')
            self.assertEqual(item['hit'], visible)
            self.assertEqual(item['bounds'], source)

    def test_generated_asset_preserves_local_source_record_and_renders(self):
        with TemporaryDirectory() as directory:
            Image.new('RGB', (30, 30), 'red').save(Path(directory) / 'concept.png')
            self.motion.configure(asset_root=directory)
            item = {'image': 'concept.png', 'label': 'Иллюстрация', 'origin': 'generated',
                    'source': 'Concept prompt', 'box': [100, 500, 320, 710], 'at': .4}
            effect = {'type': 'panel', 'variant': 'icon-strip', 'start': 0, 'end': 2, 'items': [item]}
            validate([effect], 2)
            validate_graphic_assets(self.motion, effect)
            self.assertEqual(self.layer(effect, 1).getpixel((35, 138)), (255, 0, 0, 255))
            item['image'] = '../concept.png'
            with self.assertRaisesRegex(ValueError, 'внутри папки'):
                validate_graphic_assets(self.motion, effect)

    def test_transform_interpolation_matches_pixels_and_preview_geometry(self):
        from PIL import ImageDraw
        frame = self.motion.empty()
        ImageDraw.Draw(frame).rectangle((115, 115, 135, 135), fill=(255, 64, 0, 255))
        effect = {'type':'panel', 'start':0, 'end':4, 'transform_anchor':[500,500],
                  'transform_keys':[{'at':0,'x':500,'y':500,'scale':1,'angle':0,'opacity':1},
                                    {'at':2,'x':700,'y':620,'scale':1.8,'angle':90,'opacity':.4}]}
        validate_transform(effect)
        self.assertEqual(pose(effect, 1), (600,560,1.4,45,.7))
        box, corners, opacity = projected_box(effect, [460,460,540,540], 1)
        midpoint = [(a+b)/2 for a,b in zip(corners[0],corners[2])]
        self.assertEqual(midpoint, [600,560])
        self.assertAlmostEqual(opacity, .7)
        result = transform(self.motion, effect, frame, 1)
        rendered = result.getchannel('A').point(lambda alpha: 255 if alpha > 90 else 0).getbbox()
        self.assertIsNotNone(rendered)
        self.assertLessEqual(max(abs(actual-desired/4) for actual,desired in zip(rendered,box)), 3)
        self.assertLessEqual(abs(result.getpixel((150,140))[3]-179),1)
        self.assertEqual(result.getpixel((117,117))[3],0)
        first, last = effect['transform_keys']
        for ease, fraction in [('ease-in', .25**3), ('ease-out', 1-.75**3), ('ease-in-out', .15625)]:
            first.update(ease=ease, ease_strength=.6)
            validate_transform(effect)
            progress = .25+(fraction-.25)*.6
            expected = (500+200*progress, 500+120*progress, 1+.8*progress, 90*progress, 1-.6*progress)
            for actual, desired in zip(pose(effect, .5), expected):
                self.assertAlmostEqual(actual, desired)
            self.assertEqual(pose(effect, 2), tuple(last[k] for k in ('x','y','scale','angle','opacity')))
        first['ease_strength'] = 1.2
        with self.assertRaisesRegex(ValueError, 'плавности'):
            validate_transform(effect)
        first['ease_strength'] = 1
        effect['transform_keys'][1]['opacity']=0
        self.assertIsNone(transform(self.motion, effect, frame, 2).getbbox())
