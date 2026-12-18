"""Run from the project root with python -B work/test_vision.py.

Tests in memory only. No access to user photos, database, files in data/, or network.
"""
import io
import json
import sys
import unittest
from pathlib import Path

from PIL import Image, ImageChops, ImageEnhance, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from art import render
from vision import compare


def jpeg(image):
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", quality=85)
    buffer.seek(0)
    with Image.open(buffer) as decoded:
        return decoded.copy()


class VisionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.points = json.loads((ROOT / "public" / "points.json").read_text(encoding="utf-8-sig"))
        cls.ref = render(cls.points[0])

    def assertStatus(self, ref, photo, status):
        result = compare(ref, photo)
        self.assertEqual(result["status"], status, result)
        self.assertTrue(result["reason"].strip())
        self.assertEqual(set(result["metrics"]), {"color", "layout", "structure"})
        for value in [result["score"], *result["metrics"].values()]:
            self.assertIs(type(value), int)
            self.assertTrue(0 <= value <= 100, result)
        json.dumps(result, allow_nan=False)
        return result

    def test_all_point_variants(self):
        self.assertEqual(len(self.points), 20)
        for point in self.points:
            ref = render(point)
            with self.subTest(point=point['id'], variant='match'):
                result = self.assertStatus(ref, jpeg(render(point, 'match')), 'done')
                self.assertGreaterEqual(result['score'], 80)
            with self.subTest(point=point['id'], variant='wrong'):
                result = self.assertStatus(ref, jpeg(render(point, 'wrong')), 'mismatch')
                self.assertLess(result['metrics']['color'], 49)

    def test_same_photo(self):
        result = self.assertStatus(self.ref, self.ref.copy(), 'done')
        self.assertEqual(result['score'], 100)

    def test_normal_variations(self):
        for photo in (ImageChops.offset(self.ref, 22, 19),
                      ImageEnhance.Brightness(self.ref).enhance(.78),
                      ImageEnhance.Brightness(self.ref).enhance(1.14),
                      self.ref.crop((40, 23, 856, 580))):
            with self.subTest(size=photo.size):
                self.assertStatus(self.ref, jpeg(photo), 'done')

    def test_same_palette_different_installation(self):
        other = dict(self.points[0], kind='booth' if self.points[0]['kind'] != 'booth' else 'arch')
        self.assertStatus(self.ref, render(other), 'mismatch')

    def test_grayscale_layout(self):
        gray = ImageOps.grayscale(self.ref)
        self.assertStatus(gray, gray.copy(), 'done')
        self.assertStatus(gray, ImageOps.flip(gray), 'mismatch')

    def test_unusable_photo(self):
        for image in (Image.new('RGB', (320, 240), 'white'),
                      Image.new('RGB', (320, 240), 'black'),
                      Image.new('RGB', (320, 240), '#807566'),
                      self.ref.filter(ImageFilter.GaussianBlur(32)),
                      self.ref.resize((20, 18))):
            with self.subTest(size=image.size):
                self.assertStatus(self.ref, image, 'review')

    def test_unusable_reference(self):
        self.assertStatus(Image.new('RGB', (320, 240), 'gray'), self.ref, 'review')


if __name__ == "__main__":
    unittest.main(verbosity=2)
