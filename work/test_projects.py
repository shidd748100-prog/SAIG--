"""Offline regression tests for project configuration and field check-ins.

Run python -B work/test_projects.py. All database files are temporary. Each
case starts with a fresh database copy and a random loopback-only HTTP port.
The fixture images are prepackaged demonstration assets, never project data.
"""
import base64
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from http.client import HTTPConnection
from importlib.util import find_spec, module_from_spec, spec_from_file_location
from io import BytesIO
import json
import os
from pathlib import Path
import shutil
import sqlite3
import sys
from tempfile import TemporaryDirectory
from threading import Barrier, Thread
import unittest
from unittest.mock import patch
from urllib.parse import urlencode
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from PIL import Image


HERE = Path(__file__).resolve().parent
ROOT = next(p for p in (HERE, HERE.parent) if (p / 'server.py').is_file())
HOST = '127.0.0.1'
META = dict(name='南湖会场指引', location='展览中心三层', manager='陈主管',
            tip='请从正面拍全设施。\n请避开人流。')
POINT = dict(name='来宾入口', area='东厅', landmark='一号扶梯', hint='核对门楼颜色。\n拍全底座。')


def data_url(raw):
    return 'data:image/jpeg;base64,' + base64.b64encode(raw).decode('ascii')


def forbidden(*args):
    raise AssertionError('Network access must remain disabled in this suite')


class ProjectTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = TemporaryDirectory(prefix='zhudian-v2-tests-')
        cls.addClassCleanup(tmp.cleanup)
        cls.folder = Path(tmp.name).resolve()
        spec = spec_from_file_location('zhudian_isolated_projects', ROOT / 'server.py')
        cls.app = module_from_spec(spec)
        paths = patch.object(sys, 'path', [str(ROOT), *sys.path])
        paths.start()
        cls.addClassCleanup(paths.stop)
        with patch.dict(os.environ, ZHUDIAN_DATA=str(cls.folder), ZHUDIAN_PORT='0'):
            spec.loader.exec_module(cls.app)
        if cls.app.DB.parent.resolve() != cls.folder or cls.app.LAN:
            raise RuntimeError('An isolated temporary database is required')
        cls.app.open_lan = forbidden
        cls.app.addresses = lambda: []
        cls.base = cls.app.DB
        cls.app.init()
        cls.ref, cls.match, cls.wrong = [cls.app.asset('01', k) for k in ('reference','match','wrong')]

    def setUp(self):
        self.app.DB = self.folder / (self._testMethodName + '.sqlite3')
        if self._testMethodName != 'test_legacy_migration':
            shutil.copyfile(self.base, self.app.DB)
        server = self.app.Server((HOST, 0), self.app.Handler)
        self.addCleanup(server.server_close)
        self.assertEqual(server.server_address[0], HOST)
        self.port = server.server_address[1]
        thread = Thread(target=server.serve_forever, args=(.025,), daemon=True)
        thread.start()
        self.addCleanup(thread.join, 2)
        self.addCleanup(server.shutdown)

    def tearDown(self):
        self.assertFalse(self.app.LAN)

    def req(self, action, project='demo', payload=None, expected=200, **args):
        path = '/api/' + action + '?' + urlencode(dict(project=project, **args))
        headers = {'Origin':f'http://{HOST}:{self.port}', 'X-Zhudian':'1'}
        if isinstance(payload, dict):
            payload = json.dumps(payload, ensure_ascii=False).encode()
            headers['Content-Type'] = 'application/json'
        with closing(HTTPConnection(HOST, self.port, timeout=20)) as client:
            client.request('GET' if payload is None else 'POST', path, payload, headers)
            response = client.getresponse()
            data = response.read()
            statuses = (expected,) if isinstance(expected,int) else expected
            self.assertIn(response.status, statuses, f'{path} -> {response.status}, {data[:150]!r}')
            self.assertEqual(response.getheader('Cache-Control'), 'no-store')
            if response.getheader('Content-Type').startswith('application/json'):
                return json.loads(data)
            return data

    def state(self, key):
        result = self.req('state', key)
        self.assertEqual(result['project'], key)
        self.assertEqual(result['role'], 'admin')
        self.assertFalse(result['sharing'])
        ids = [p['id'] for p in result['points']]
        self.assertEqual(ids, sorted(set(ids), key=int))
        self.assertTrue(all(not set(p) & {'photo','ref','matchSample','wrongSample'} for p in result['points']))
        return result['meta'], {p['id']:p for p in result['points']}

    def new(self, **changes):
        return self.req('new-project', payload={**META, **changes})['project']

    def add(self, key, **changes):
        meta = self.state(key)[0]
        data = {**POINT, 'x':600, 'y':310, **changes}
        return self.req('add', key, data, rev=meta['revision'])['id']

    def point(self, key, pid='01'):
        return self.state(key)[1][pid]

    def change(self, action, key, p, payload, expected=200, **args):
        return self.req(action, key, payload, expected, id=p['id'], rev=p['revision'], **args)

    def edit(self, key, p, expected=200, **changes):
        data = {k:p[k] for k in POINT}
        return self.change('edit', key, p, {**data, **changes}, expected)

    def sheet(self, key, totals):
        raw = self.req('report', key)
        with ZipFile(BytesIO(raw)) as archive:
            self.assertIsNone(archive.testzip())
            self.assertFalse(any('media/' in n or 'externalLinks/' in n for n in archive.namelist()))
            parts = {n:archive.read(n) for n in archive.namelist()}
        contents = b''.join(parts.values())
        for omitted in ['江岸生活节','汉口江滩','模拟样例','主入口门楼','入口道旗','江汉门','data:image/']:
            self.assertNotIn(omitted.encode(), contents, omitted)
        sheet = ET.fromstring(parts['xl/worksheets/sheet1.xml'])
        cells = {c.get('r'):c for c in sheet.findall('.//{*}c')}
        self.assertEqual([float(cells[c+'5'].findtext('{*}v')) for c in 'ABCDEFGH'], totals)
        self.assertEqual(len(sheet.findall('.//{*}row')), max(totals[0], 1)+7)
        return {name:''.join(cell.itertext()) for name,cell in cells.items()}

    def test_legacy_migration(self):
        # Reproduce the six-column v1 schema, with a custom field reference,
        # uploaded evidence and a manual review, plus stock unfilled points.
        info = dict(status='done', source='现场上传', person='迁移测试员', attempts=3,
                    time='2026-12-17 14:10:00', automatic='mismatch', reviewed='2026-12-17 14:12:00',
                    reason='原始结果', note='现场核实过', score=39)
        rows = []
        for project in ('demo','live'):
            for i in range(1,21):
                pid = f'{i:02}'
                custom = project == 'live' and i == 1
                rows.append((project,pid,project+'-old-'+pid,self.wrong if custom else None,
                             self.match if custom else None,json.dumps(info if custom else {})))
        with closing(sqlite3.connect(self.app.DB)) as db, db:
            db.execute('CREATE TABLE points(project text, id text, revision text, ref blob, photo blob, '
                       'info text, primary key(project,id))')
            db.executemany('INSERT INTO points VALUES(?,?,?,?,?,?)', rows)
        self.app.init()
        before = self.state('live')
        self.app.init()
        self.assertEqual(self.state('live'), before)
        with closing(sqlite3.connect(self.app.DB)) as db:
            self.assertEqual(db.execute('SELECT project,id,revision,ref,photo,info FROM points '
                                        'ORDER BY project,id').fetchall(), rows)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM points WHERE config IS NULL').fetchone()[0], 0)
        self.assertEqual(before[0]['nextId'], '21')
        self.assertEqual(len(before[1]), 20)
        p = before[1]['01']
        self.assertEqual({k:p[k] for k in info}, info)
        self.assertTrue(p['hasRef'] and p['custom'])
        self.assertEqual(self.req('image','live',id='01',kind='ref'), self.wrong)
        self.assertEqual(self.req('image','live',id='01',kind='photo'), self.match)
        self.assertEqual(self.add('live'), '21')
        self.assertEqual(self.point('live'), p)
        self.assertEqual(self.point('demo')['status'], 'missing')

    def test_blank_plan_replace_remove_and_persist(self):
        key = self.new()
        meta, pts = self.state(key)
        self.assertEqual(pts, {})
        self.assertEqual((meta['nextId'],meta['layout']), ('01','blank'))
        self.assertEqual({k:meta[k] for k in META}, META)
        self.req('plan',key,expected=404)
        self.sheet(key, [0]*8)
        self.req('project',key,{**META,'plan':data_url(self.ref)},rev=meta['revision'])
        updated = self.state(key)[0]
        self.assertEqual((updated['layout'],updated['width'],updated['height']), ('image',900,600))
        raw = self.req('plan',key)
        with Image.open(BytesIO(raw)) as im:
            self.assertEqual(im.format,'JPEG')
            self.assertEqual(im.size,(900,600))
        self.req('project',key,{**META,'plan':None},rev=meta['revision'],expected=409)
        self.req('project',key,{**META,'plan':data_url(b'bad image')},rev=updated['revision'],expected=422)
        self.req('project',key,{**META,'tip':'第二版\n逐一复核'},rev=updated['revision'])
        self.app.init()
        self.assertEqual(self.req('plan',key),raw)
        self.assertEqual(self.state(key)[0]['tip'],'第二版\n逐一复核')
        self.add(key)
        before, pts = self.state(key)
        self.req('project',key,{**META,'plan':data_url(self.wrong)},rev=before['revision'])
        self.assertNotEqual(self.req('plan',key), raw)
        self.req('project',key,{**META,'plan':None},rev=self.state(key)[0]['revision'])
        meta, after = self.state(key)
        self.assertEqual(meta['layout'],'blank')
        self.assertEqual(pts,after)
        self.req('plan',key,expected=404)

    def test_variable_count_batch_atomicity_numeric_order(self):
        key = self.new()
        meta, empty = self.state(key)
        origin = dict(x=0,y=0)
        for coords in ([], [origin,dict(x=1201,y=25)], [dict(x=True,y=21)]):
            self.req('batch',key,{'coords':coords},rev=meta['revision'],expected=400)
        self.req('add',key,dict(x=20,y=30,name=' ',area='甲'),rev=meta['revision'],expected=400)
        self.assertEqual(self.state(key),(meta,empty))
        for count in (3, 23, 100, 300):
            current, pts = self.state(key)
            coords = [dict(x=i*4,y=i%15*40) for i in range(len(pts),count)]
            batch = self.req('batch',key,{'coords':coords},rev=current['revision'])
            self.assertEqual(batch['ids'],[f'{i:02}' for i in range(len(pts)+1,count+1)])
            self.assertEqual(len(self.state(key)[1]),count)
            sheet = self.sheet(key,[count,0,count,0,0,0,0,0])
            self.assertEqual(sheet['A'+str(7+count)], str(count).zfill(2))
        meta, pts = self.state(key)
        self.req('batch',key,{'coords':[origin]},rev=meta['revision'],expected=400)
        self.assertEqual(self.state(key),(meta,pts))
        self.change('remove',key,pts['99'],{})
        self.req('batch',key,{'coords':[origin]},rev=meta['revision'],expected=409)
        self.assertEqual(self.add(key,x=1200,y=620),'301')
        after = self.state(key)[1]
        self.assertNotIn('99',after)
        self.assertEqual(len(after),300)
        self.assertEqual(list(after)[-2:],['300','301'])

    @unittest.skipUnless(find_spec('pypdfium2'), 'PDF support requires the bundled runtime')
    def test_pdf_choose_page_upload_and_persist(self):
        from reportlab.pdfgen.canvas import Canvas
        buffer = BytesIO()
        canvas = Canvas(buffer, invariant=True)
        for w, h in [(400,200),(200,400)]:
            canvas.setPageSize((w,h))
            canvas.rect(10,10,w-20,h-20)
            for i in range(3):
                canvas.rect(22+i*60,40,35,50)
            canvas.showPage()
        canvas.save()
        raw = buffer.getvalue()
        self.req('pdf',payload=raw,page=3,expected=422)
        rendered = self.req('pdf',payload=raw,page=2)
        self.assertEqual(rendered['total'],2)
        self.assertTrue(rendered['image'].startswith('data:image/jpeg;base64,'))
        key = self.new(plan=rendered['image'])
        self.add(key,x=878.3,y=598.4)
        self.app.init()
        meta, points = self.state(key)
        self.assertEqual((meta['width'],meta['height']),(1500,3000))
        self.assertEqual((points['01']['x'],points['01']['y']),(878.3,598.4))
        with Image.open(BytesIO(self.req('plan',key))) as im:
            self.assertEqual(im.size,(1500,3000))
            self.assertEqual(im.format,'JPEG')

    def test_move_hint_conflicts_and_removal(self):
        key = self.new()
        self.add(key)
        p = self.point(key)
        self.change('move',key,p,dict(x=-1,y=8),expected=400)
        self.change('move',key,p,dict(x=10.234,y=87.659))
        moved = self.point(key)
        self.assertEqual((moved['x'],moved['y']),(10.23,87.66))
        self.edit(key,p,hint='旧窗口',expected=409)
        self.edit(key,moved,hint='验'*281,expected=400)
        self.edit(key,moved,hint='检查两侧标识\n核对文字',area='南厅',name='南入口',landmark='')
        edited = self.point(key)
        self.assertEqual((edited['hint'],edited['area'],edited['name'],edited['landmark']),
                         ('检查两侧标识\n核对文字','南厅','南入口',''))
        self.assertEqual((edited['x'],edited['y']),(10.23,87.66))
        self.change('remove',key,moved,{},expected=409)
        self.change('submit',key,moved,self.match,expected=409)
        self.app.init()
        self.assertEqual(self.point(key),edited)
        self.change('remove',key,edited,{})
        self.assertFalse(self.state(key)[1])
        self.app.init()
        self.assertEqual(self.add(key),'02')
        self.req('image',key,id='01',kind='ref',expected=404)

    def test_reference_recheck_and_manual_fallback(self):
        key = self.new()
        self.add(key)
        bare = self.point(key)
        self.assertFalse(bare['hasRef'] or bare['hasMatch'] or bare['hasWrong'])
        self.req('image',key,id='01',kind='ref',expected=404)
        self.change('submit',key,bare,self.match,person='测试甲')
        pending = self.point(key)
        self.assertEqual((pending['status'],pending['score'],pending['attempts']),('review',None,1))
        self.change('review',key,pending,b'',status='done',note='已核对')
        self.edit(key,self.point(key),ref=data_url(self.wrong))
        wrong = self.point(key)
        self.assertEqual(wrong['status'],'mismatch')
        self.assertNotIn('reviewed',wrong)
        self.edit(key,wrong,ref=data_url(self.ref))
        passed = self.point(key)
        self.assertEqual(passed['status'],'done')
        self.assertTrue(passed['custom'] and passed['hasRef'])
        self.edit(key,passed,ref=None)
        removed = self.point(key)
        self.assertFalse(removed['hasRef'] or removed['custom'])
        self.assertEqual((removed['status'],removed['score']), ('review',None))
        for item in (wrong,passed,removed):
            self.assertEqual([item[f] for f in ('source','person','time','attempts')],
                             [pending[f] for f in ('source','person','time','attempts')])
        saved = self.req('image',key,id='01',kind='photo')
        self.app.init()
        self.assertEqual(self.req('image',key,id='01',kind='photo'), saved)
        self.assertEqual(self.point(key), removed)
        cells = self.sheet(key,[1,0,0,0,1,0,1,0])
        for address, content in (('A2',META['name']),('H2',META['manager']),('B3',META['tip']),
                                 ('J2',META['location']),('M8',POINT['hint']),('C8',POINT['name']),
                                 ('E8','测试甲'),('D8','待复核')):
            self.assertIn(content,cells[address])

    def test_demo_sample_slots_are_independent(self):
        p = self.point('demo')
        def read(kind):
            return self.req('image','demo',id='01',kind=kind)
        before = {k:read(k) for k in ('match','wrong','ref')}
        self.edit('demo',p,match=data_url(self.wrong))
        self.assertNotEqual(read('match'), before['match'])
        self.assertEqual(read('wrong'),before['wrong'])
        self.assertEqual(read('ref'),before['ref'])
        self.change('sample','demo',self.point('demo'),b'',variant='match')
        self.assertEqual(self.point('demo')['status'],'mismatch')
        snapshot = read('photo')
        self.edit('demo',self.point('demo'),match=None,wrong=data_url(self.match))
        self.assertEqual(read('photo'),snapshot)
        p = self.point('demo')
        self.assertFalse(p['hasMatch'])
        self.assertTrue(p['hasWrong'])
        self.change('sample','demo',p,b'',variant='match',expected=404)
        self.change('sample','demo',p,b'',variant='wrong')
        self.assertEqual(self.point('demo')['status'],'done')
        self.edit('demo',self.point('demo'),wrong=None,ref=None)
        p = self.point('demo')
        self.assertFalse(p['hasWrong'] or p['hasMatch'] or p['hasRef'])
        self.assertEqual(p['status'],'review')
        self.req('image','demo',id='01',kind='wrong',expected=404)
        self.req('reset','demo',b'')
        self.assertEqual({k:read(k) for k in before},before)
        live = self.point('live')
        self.edit('live',live,wrong=data_url(self.wrong),expected=403)
        self.change('sample','live',live,b'',variant='match',expected=403)
        self.assertEqual(self.point('live'),live)

    def test_project_switch_delete_and_isolation(self):
        one = self.new(plan=data_url(self.ref))
        two = self.new(name='第二个会场')
        self.assertNotEqual(one,two)
        self.add(one,ref=data_url(self.ref))
        self.add(two,name='另一个入口')
        self.change('submit',one,self.point(one),self.match)
        self.assertEqual(self.point(one)['status'],'done')
        second = self.state(two)
        self.assertEqual(second[1]['01']['status'],'missing')
        self.assertEqual(second[1]['01']['name'],'另一个入口')
        self.req('image',two,id='01',kind='photo',expected=404)
        self.req('plan',two,expected=404)
        listed = {p['id']:p['total'] for p in self.req('projects')['projects']}
        self.assertEqual(listed, {'live':20,'demo':20,one:1,two:1})
        for key in ('demo','live'):
            m = self.state(key)[0]
            self.req('delete-project',key,{'name':m['name']},rev=m['revision'],expected=400)
        meta = self.state(one)[0]
        self.req('delete-project',one,{'name':'另一个名字'},rev=meta['revision'],expected=409)
        self.req('project',one,{**META,'tip':'改过的提示'},rev=meta['revision'])
        self.req('delete-project',one,{'name':META['name']},rev=meta['revision'],expected=409)
        deleted = self.req('delete-project',one,{'name':META['name']},rev=self.state(one)[0]['revision'])
        self.assertEqual(deleted['project'],'demo')
        self.app.init()
        self.assertEqual(self.state(two),second)
        self.assertNotIn(one,[p['id'] for p in self.req('projects')['projects']])
        self.req('state',one,expected=400)
        self.req('image',one,id='01',kind='photo',expected=404)
        self.req('plan',one,expected=404)
        with closing(sqlite3.connect(self.app.DB)) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM points WHERE project=?',(one,)).fetchone()[0],0)

    def test_concurrent_edits_reject_stale_revision(self):
        key = self.new()
        self.add(key)
        point = self.point(key)
        def operation(i):
            return self.edit(key,point,hint=f'并发修改 {i}',expected=(200,409))
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(operation, (0,1)))
        self.assertEqual(sum(bool(r.get('ok')) for r in results),1)
        winner = next(i for i,r in enumerate(results) if r.get('ok'))
        self.assertEqual(self.point(key)['hint'],f'并发修改 {winner}')

    def test_stale_project_delete_after_point_activity(self):
        # Confirmation entered in an old tab cannot discard a more recent
        # location, acceptance instruction, photograph or manual review.
        key = self.new()
        self.add(key)
        for action in ('move','edit','submit','review','clear'):
            with self.subTest(action=action):
                old, points = self.state(key)
                point = points['01']
                if action == 'move':
                    self.change(action,key,point,dict(x=22,y=33))
                elif action == 'edit':
                    self.edit(key,point,hint='更新要求')
                elif action == 'submit':
                    self.change(action,key,point,self.match)
                elif action == 'review':
                    self.change(action,key,point,b'',status='done')
                else:
                    self.change(action,key,point,b'')
                current = self.state(key)
                self.assertNotEqual(current[0]['revision'],old['revision'])
                self.req('delete-project',key,{'name':old['name']},rev=old['revision'],expected=409)
                self.assertEqual(self.state(key),current)

    def test_race_delete_and_checkin_never_both_commit(self):
        key = self.new()
        self.add(key)
        meta, points = self.state(key)
        start = Barrier(2, timeout=5)

        def submit():
            start.wait()
            return self.change('submit',key,points['01'],self.match,expected=(200,404,409))

        def delete():
            start.wait()
            return self.req('delete-project',key,{'name':meta['name']},
                            rev=meta['revision'],expected=(200,409))

        with ThreadPoolExecutor(max_workers=2) as pool:
            first, second = pool.submit(submit), pool.submit(delete)
            saved, removed = first.result(), second.result()
        self.assertNotEqual(bool(saved.get('ok')),bool(removed.get('ok')))
        if saved.get('ok'):
            self.assertEqual(self.point(key)['attempts'],1)
            self.assertTrue(self.req('image',key,id='01',kind='photo'))
        else:
            self.req('state',key,expected=400)
            self.req('image',key,id='01',kind='photo',expected=404)


if __name__ == '__main__':
    unittest.main(verbosity=2)
