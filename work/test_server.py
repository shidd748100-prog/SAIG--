"""Offline HTTP regression tests. Run python -B work/test_server.py.

Each case uses an isolated copy of a newly seeded temporary database and an
ephemeral loopback port. No existing project records or LAN access are used.
"""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from http.client import HTTPConnection
from importlib.util import module_from_spec, spec_from_file_location
from io import BytesIO
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
from threading import Thread
import unittest
from unittest.mock import patch
from urllib.parse import urlencode
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from PIL import Image
from PIL.TiffImagePlugin import IFDRational


HERE = Path(__file__).resolve().parent
ROOT = next(p for p in [HERE, HERE.parent] if (p / 'server.py').is_file())
HOST = '127.0.0.1'
MARKER = 'EXIF-TEST-ONLY-6009'


class ServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = tempfile.TemporaryDirectory(prefix='zhudian-local-test-')
        cls.addClassCleanup(tmp.cleanup)
        cls.tmp = Path(tmp.name)
        spec = spec_from_file_location('zhudian_test_instance', ROOT / 'server.py')
        cls.app = module_from_spec(spec)
        with patch.dict(os.environ, ZHUDIAN_DATA=tmp.name, ZHUDIAN_PORT='0'), \
                patch.object(sys, 'path', [str(ROOT), *sys.path]), \
                patch.object(sys, 'dont_write_bytecode', True):
            spec.loader.exec_module(cls.app)
        if cls.app.DB.parent.resolve() != cls.tmp.resolve() or cls.app.LAN:
            raise RuntimeError('Expected a new isolated database with LAN disabled')
        def blocked(*args):
            raise AssertionError('LAN disabled in this test')
        cls.app.open_lan = blocked
        cls.app.addresses = lambda: []
        cls.seed = cls.app.DB
        cls.app.init()

    def setUp(self):
        self.app.DB = self.tmp / (self._testMethodName + '.sqlite3')
        shutil.copyfile(self.seed, self.app.DB)
        httpd = self.app.Server((HOST, 0), self.app.Handler)
        self.addCleanup(httpd.server_close)
        self.assertEqual(httpd.server_address[0], HOST)
        self.port = httpd.server_address[1]
        self.origin = f'http://{HOST}:{self.port}'
        thread = Thread(target=httpd.serve_forever, args=(.02,), daemon=True)
        thread.start()
        self.addCleanup(thread.join, 2)
        self.addCleanup(httpd.shutdown)

    def tearDown(self):
        self.assertFalse(self.app.LAN)

    def call(self, path, body=None, headers=None, expected=200, **params):
        method = 'GET' if body is None else 'POST'
        if params:
            path += '?' + urlencode(params)
        if headers is None:
            headers = {'Origin': self.origin, 'X-Zhudian': '1'}
        with closing(HTTPConnection(HOST, self.port, timeout=20)) as client:
            client.request(method, path, body=body, headers=headers)
            response = client.getresponse()
            raw = response.read()
            self.assertEqual(response.getheader('Cache-Control'), 'no-store')
            self.assertEqual(response.getheader('Cross-Origin-Resource-Policy'), 'same-origin')
            self.assertIsNone(response.getheader('Access-Control-Allow-Origin'))
            self.assertIn(response.status, [expected] if isinstance(expected, int) else expected,
                          f'{path} {response.status} {raw[:180]!r}')
            if response.getheader('Content-Type').startswith('application/json'):
                raw = json.loads(raw)
            return response.status, raw

    def state(self, project):
        data = self.call('/api/state', project=project)[1]
        self.assertEqual(data['project'], project)
        self.assertEqual(data['role'], 'admin')
        self.assertFalse(data['sharing'])
        self.assertEqual([p['id'] for p in data['points']], [f'{i:02}' for i in range(1, 21)])
        self.assertFalse(any(set(p) & {'photo', 'ref', 'token'} for p in data['points']))
        return {p['id']: p for p in data['points']}

    def tally(self, project):
        return Counter(p['status'] for p in self.state(project).values())

    def write(self, action, project, point, body=b'', **kw):
        return self.call('/api/' + action, body=body, project=project, id=point['id'],
                         rev=point['revision'], **kw)[0]

    def upload_fixture(self, variant):
        # Actual JPEG bytes with orientation and private tags, sent via /submit.
        image = self.app.image(self.app.asset('01', variant)).transpose(Image.Transpose.ROTATE_90)
        tags = Image.Exif()
        tags[274], tags[271], tags[315] = 6, MARKER, MARKER
        dummy = (IFDRational(0, 1),) * 3
        tags[34853] = {1:'N', 2:dummy, 3:'E', 4:dummy}
        stream = BytesIO()
        image.save(stream, 'JPEG', exif=tags, quality=92)
        self.assertIn(MARKER.encode(), stream.getvalue())
        with Image.open(BytesIO(stream.getvalue())) as fixture:
            self.assertTrue(fixture.getexif().get_ifd(34853))
        return stream.getvalue()

    def test_initial_state(self):
        self.assertTrue(self.call('/health')[1]['ready'])
        self.assertFalse(self.call('/api/lan')[1]['enabled'])
        self.assertEqual(self.tally('demo'), {'done': 12, 'missing': 5, 'mismatch': 3})
        self.assertEqual(self.tally('live'), {'missing': 20})
        demo = self.state('demo')
        self.assertEqual({k for k, p in demo.items() if p['status'] == 'mismatch'}, {'04','11','19'})
        self.assertEqual({k for k, p in demo.items() if p['status'] == 'missing'}, {'01','07','15','17','18'})
        self.assertNotIn(self.state('live')['01']['revision'], {p['revision'] for p in demo.values()})

    def test_retake_review_clear_reset(self):
        original = self.state('demo')['01']
        self.write('sample', 'demo', original, variant='wrong', person='测试甲')
        wrong = self.state('demo')['01']
        self.assertEqual((wrong['status'], wrong['attempts'], wrong['person']), ('mismatch', 1, '测试甲'))
        self.write('sample', 'demo', original, variant='match', expected=409)
        self.assertEqual(wrong, self.state('demo')['01'])
        self.write('review', 'demo', wrong, status='review', note='待补拍')
        review = self.state('demo')['01']
        self.assertEqual((review['status'], review['automatic'], review['note']), ('review', 'mismatch', '待补拍'))
        self.write('review', 'demo', review, status='done', note='已核实')
        done = self.state('demo')['01']
        self.assertEqual((done['status'], done['automatic']), ('done', 'mismatch'))
        self.write('sample', 'demo', done, variant='match')
        retake = self.state('demo')['01']
        self.assertEqual((retake['status'], retake['attempts']), ('done', 2))
        self.assertFalse(set(retake) & {'automatic','reviewed','note'})
        self.assertEqual(self.tally('demo'), {'done': 13, 'missing': 4, 'mismatch': 3})
        self.write('clear', 'demo', retake)
        cleared = self.state('demo')['01']
        self.assertEqual((cleared['status'], cleared['attempts']), ('missing', 0))
        self.call('/api/image', project='demo', id='01', kind='photo', expected=404)
        self.write('clear', 'demo', self.state('demo')['04'])
        self.assertEqual(self.tally('demo'), {'done': 12, 'missing': 6, 'mismatch': 2})
        self.call('/api/reset', body=b'', project='demo')
        self.assertEqual(self.tally('demo'), {'done': 12, 'missing': 5, 'mismatch': 3})
        self.assertEqual(self.tally('live'), {'missing': 20})
        self.write('clear', 'demo', cleared, expected=409)

    def test_concurrent_revisions(self):
        point = self.state('demo')['07']
        def writer(variant):
            return self.write('sample', 'demo', point, variant=variant, expected=(200, 409))
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(writer, ('wrong', 'match')))
        self.assertEqual(sorted(results), [200, 409])
        saved = self.state('demo')['07']
        self.assertEqual(saved['attempts'], 1)
        self.assertEqual(saved['status'], ('mismatch', 'done')[results.index(200)])

    def test_real_upload_metadata_reference_persistence(self):
        live = self.state('live')['01']
        self.write('submit', 'live', live, self.upload_fixture('match'), person='试验人员')
        saved = self.state('live')['01']
        self.assertEqual((saved['status'], saved['source']), ('done', '现场上传'))
        self.write('reference', 'live', saved, self.upload_fixture('wrong'))
        changed = self.state('live')['01']
        self.assertTrue(changed['custom'])
        self.assertEqual((changed['status'], changed['attempts']), ('mismatch', 1))
        for kind in ('reference', 'photo'):
            raw = self.call('/api/image', project='live', id='01', kind=kind)[1]
            self.assertNotIn(MARKER.encode(), raw)
            with Image.open(BytesIO(raw)) as image:
                self.assertFalse(image.getexif())
                self.assertEqual(image.size, (900, 600))
        self.assertNotIn(MARKER.encode(), self.app.DB.read_bytes())
        self.app.init()
        self.assertEqual(self.state('live')['01'], changed)
        self.call('/api/reset', body=b'', project='demo')
        self.assertEqual(self.state('live')['01'], changed)
        self.write('submit', 'live', changed, self.upload_fixture('wrong'))
        retake = self.state('live')['01']
        self.assertEqual((retake['status'], retake['attempts']), ('done', 2))
        self.write('clear', 'live', retake)
        self.assertEqual(self.tally('live'), {'missing':20})
        self.assertTrue(self.state('live')['01']['custom'])
        self.call('/api/image', project='live', id='01', kind='photo', expected=404)

    def test_invalid_file_and_operation(self):
        live = self.state('live')['01']
        self.write('submit', 'live', live, b'plain text', expected=422)
        self.write('reference', 'live', live, b'', expected=422)
        self.write('sample', 'live', live, variant='match', expected=403)
        self.write('review', 'live', live, status='done', expected=400)
        self.call('/api/reset', body=b'', project='live', expected=403)
        self.call('/api/state', project='unknown', expected=400)
        self.assertEqual(self.state('live')['01'], live)
        blank = BytesIO()
        Image.new('RGB', (150, 100), 'white').save(blank, 'PNG')
        self.write('submit', 'live', live, blank.getvalue())
        self.assertEqual(self.tally('live'), {'missing': 19, 'review': 1})

    def test_no_cross_origin_or_direct_files(self):
        foreign = {'Origin': 'https://example.invalid', 'X-Zhudian':'1'}
        self.call('/api/state', headers=foreign, expected=403)
        self.call('/api/image', headers=foreign, id='04', kind='photo', expected=403)
        self.call('/api/reset', body=b'', headers=foreign, expected=403)
        self.call('/api/reset', body=b'', headers={'Origin':self.origin}, expected=403)
        self.call('/api/state', headers={'Host':'example.invalid'}, expected=403)
        for path in ('/project.sqlite3','/data/project.sqlite3','/server.py','/samples/01-match.jpg'):
            self.call(path, expected=404)

    def test_report_has_no_images_and_matches_current_counts(self):
        self.write('submit', 'live', self.state('live')['01'], self.upload_fixture('match'))
        self.write('review', 'live', self.state('live')['01'], status='review', note='等待确认')
        raw = self.call('/api/report', project='live')[1]
        with ZipFile(BytesIO(raw)) as z:
            self.assertIsNone(z.testzip())
            self.assertFalse(any('media/' in n or 'externalLinks/' in n for n in z.namelist()))
            self.assertNotIn(MARKER.encode(), b''.join(z.read(n) for n in z.namelist()))
            sheet = ET.fromstring(z.read('xl/worksheets/sheet1.xml'))
        cells = {cell.attrib['r']:cell for cell in sheet.findall('.//{*}c')}
        totals = [float(cells[k+'5'].findtext('{*}v')) for k in 'ABCDEFGH']
        self.assertEqual(totals, [20, 0, 19, 0, 1, 0, 1, 1])
        self.assertEqual(''.join(cells['D8'].itertext()), '待复核')
        self.assertEqual(''.join(cells['H8'].itertext()), '已完成')
        self.assertEqual(''.join(cells['L8'].itertext()), '等待确认')


if __name__ == '__main__':
    unittest.main(verbosity=2)
