import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE/'scripts'))

from preview_check import PreviewCheck, frame_items


class GuideTests(unittest.TestCase):
    def test_keyframed_panel_crosses_the_shorts_guide(self):
        effect = {'type': 'browser', 'variant': 'presenter-stage', 'layers': [{
            'id': 'label', 'kind': 'text', 'keyframes': [
                {'at': 0, 'box': [75, 300, 820, 100]},
                {'at': 1, 'box': [175, 300, 820, 100]},
            ]}]}
        check = PreviewCheck(0, 4)
        for index in range(5):
            check.add(index, frame_items([(0, effect)], index/4, {}))
        issues = check.report()['issues']
        shorts = next(issue for issue in issues if issue['profile'] == 'shorts')
        self.assertEqual(shorts['sides'], ['right'])
        self.assertEqual(shorts['start'], .5)
        self.assertEqual(shorts['end'], 1.25)
        self.assertFalse(any(issue['profile'] == 'frame' for issue in issues))

    def test_issue_restarts_after_a_safe_frame(self):
        check = PreviewCheck(8, 30)
        item = {'id': 'caption:8', 'label': 'КРУПНЫЙ ТЕКСТ', 'guide': True, 'bounds': [100, 850, 950, 900]}
        check.add(0, [item])
        check.add(1, [])
        check.add(2, [item])
        reels = [i for i in check.issues if i['profile'] == 'reels']
        self.assertEqual(len(reels), 2)
        self.assertEqual(reels[1]['start'], 8+2/30)
