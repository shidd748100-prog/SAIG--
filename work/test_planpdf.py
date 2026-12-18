"""独立验证本地 PDF 转换。测试图纸在内存中自建，不涉及项目数据。"""
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
import subprocess

from PIL import Image
from reportlab.pdfgen.canvas import Canvas

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from planpdf import convert_pdf


def sample(encrypt=None):
    b = BytesIO()
    c = Canvas(b, pagesize=(600,300), encrypt=encrypt, invariant=True)
    for angle, color in [(0,(1,0,0)), (90,(0,0,1)), (180,(0,0.5,0)), (270,(1,0.65,0))]:
        c.setPageSize((300,600) if angle % 180 else (600,300))
        c.setPageRotation(angle)
        c.setFillColorRGB(*color)
        c.rect(0,0,120,60,fill=1,stroke=0)
        c.setStrokeColorRGB(0.12,0.23,0.32)
        c.setLineWidth(0.75)
        for i in range(5):
            c.rect(42+106*i,100,92,65)
            c.setFont('Helvetica-Bold',13)
            c.drawString(60+106*i,126,'P-%02d'%(i+1))
        c.drawString(49,235, 'Layout    %d'%angle)
        c.showPage()
    c.save()
    return b.getvalue()


class PlanPDFTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = sample()

    def test_parallel_rotation_and_colors(self):
        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(lambda n:convert_pdf(self.data, n), [1,2,3,4]))
        corners = [(300,1350),(150,300),(2700,150),(1350,2700)]
        colors = [(255,0,0),(0,0,255),(0,128,0),(255,166,0)]
        for idx,(data,n) in enumerate(results):
            self.assertEqual(n,4)
            with Image.open(BytesIO(data)) as picture:
                self.assertEqual(picture.format,'JPEG')
                self.assertEqual(picture.mode,'RGB')
                self.assertEqual(picture.size,(1500,3000) if idx%2 else (3000,1500))
                got=picture.getpixel(corners[idx])
                self.assertTrue(all(abs(a-b)<=5 for a,b in zip(got,colors[idx])),(idx,got))
                self.assertFalse(picture.getexif())
        self.assertEqual(convert_pdf(self.data),results[0])

    def test_invalid_input(self):
        for raw,num in [(b'',1),(b'abc',1),(b'%PDF-1.5\nbroken',1),(None,1),
                        (sample('locked'),1),(self.data,-1),(self.data,True),
                        (self.data,0),(self.data,'1'),(self.data,1.5)]:
            with self.assertRaisesRegex(ValueError,'[\u4e00-\u9fff]'):
                convert_pdf(raw,num)
        with self.assertRaisesRegex(ValueError,'只有 4 页'):
            convert_pdf(self.data,5)
        with patch('subprocess.run', side_effect=subprocess.TimeoutExpired('PDF',1)):
            with self.assertRaisesRegex(ValueError,'超时'):
                convert_pdf(self.data)


if __name__=='__main__':
    unittest.main(verbosity=2)
