"""Check the shipped rolling strips, independent of the renderer's face mapping."""
import unittest
from pathlib import Path
from PIL import Image

DICE = Path(__file__).resolve().parents[1] / 'miniprogram/mahjong/assets/dice'


class DiceFaces(unittest.TestCase):
    def test_top_face_and_rim(self):
        for color in ('red', 'white'):
            for value in range(1, 7):
                with self.subTest(color=color, value=value):
                    with Image.open(DICE / f'{color}-{value}.png') as strip:
                        side = strip.height
                        face = strip.crop((strip.width-side, 0, strip.width, side)).convert('RGBA')
                    # Each distinct pip covers several pixels, even on the diagonal.
                    ink = {(x,y) for y in range(side) for x in range(side)
                           for r,g,b,a in [face.getpixel((x,y))] if a>200 and g<110}
                    groups = []
                    while ink:
                        group = [ink.pop()]
                        for x,y in group:
                            for point in ((x+1,y),(x-1,y),(x,y+1),(x,y-1)):
                                if point in ink:
                                    ink.remove(point)
                                    group.append(point)
                        if len(group) >= 5:
                            groups.append(group)
                    self.assertEqual(len(groups), value, 'only the upward face should show pips')
                    self.assertTrue(all(len(g) >= 22 for g in groups), 'foreshortened side pip')
                    self.assertTrue(all(20 < y < 58 for g in groups for x,y in g))
