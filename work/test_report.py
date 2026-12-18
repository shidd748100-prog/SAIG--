"""验证动态导出。仅在内存中生成测试数据，不读取或写入任何项目数据库。"""
from collections import Counter
from io import BytesIO
from pathlib import Path
import sys
import unittest
from xml.etree import ElementTree as ET
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from report import workbook, _SHEET, _TABLE, _XML


STAMP = '2026-12-18 15:47:24'
META = dict(name='会议中心会场布置', location='南湖会议中心二楼', manager='李主管',
            tip='安全通道保持畅通。请在正面完整拍摄，画面应包含底座。')


def fixtures(n):
    result = []
    for i in range(n):
        state = ['mismatch','done','review','missing'][i % 4]
        p = dict(id=str(10000+i), status=state, name='布置展板' + str(i), area='二楼',
                 landmark='中庭', hint='检查展板是否牢固。', photo=b'SECRETIMAGE', token='TOKENTEST',
                 reason='尚未提交现场照片')
        if state != 'missing':
            p.update(person='张师傅', source='现场上传', time=STAMP, reason='对照结果不明确，请按效果图角度补拍或人工复核',
                     score=75, automatic='review')
        if state in ('done','mismatch'):
            p.update(note='已核实现场。',reviewed=STAMP)
        result.append(p)
    return result


def read_export(points,meta=META,project='p123xY'):
    content = workbook(points, project, STAMP, meta)
    with ZipFile(BytesIO(content)) as z:
        assert z.testzip() is None
        parts = {name:z.read(name) for name in z.namelist()}
    assert not any('media' in path or 'externalLinks' in path for path in parts)
    for omitted in ('江岸生活节','武汉市江岸区','汉口江滩','模拟','主入口门楼','活动导览牌','迎宾合影墙',
                    '江汉门','出口道旗','粤汉码头','SECRETIMAGE','TOKENTEST'):
        assert not any(omitted.encode() in raw for raw in parts.values()), omitted
    assert len(ET.fromstring(parts['xl/sharedStrings.xml'])) == 0
    sheet = ET.fromstring(parts[_SHEET])
    assert len(list(sheet.iter(_XML+'f'))) == 8
    return sheet, ET.fromstring(parts[_TABLE]), {c.get('r'):c for c in sheet.iter(_XML+'c')}


class DynamicReport(unittest.TestCase):
    def test_variable_length(self):
        for n in (0,1,2,3,7,10,19,20,21,100,299,300):
            with self.subTest(n=n):
                pts = fixtures(n)
                sheet,table,cells = read_export(pts)
                last = 7+max(n,1)
                extent = f'A7:M{last}'
                self.assertEqual(table.get('ref'),extent)
                self.assertEqual(table.find(_XML+'autoFilter').get('ref'),extent)
                self.assertEqual(len(table.find(_XML+'tableColumns')),13)
                self.assertEqual(sheet.find(_XML+'conditionalFormatting').get('sqref'),f'D8:D{last}')
                self.assertEqual(len(list(sheet.iter(_XML+'cfRule'))),4)
                self.assertEqual(len(sheet.find(_XML+'sheetData')),last)
                self.assertEqual(len([k for k in cells if k[0]=='M']),1+max(n,1))
                self.assertEqual(cells['B5'].findtext(_XML+'f'),f'COUNTIFS($D$8:$D${last},B4)')
                tally = Counter(p['status'] for p in pts)
                expected = [n,tally['done'],tally['missing'],tally['mismatch'],tally['review'],
                            tally['done']/n if n else 0,n-tally['missing'],tally['done']+tally['mismatch']]
                self.assertEqual([float(cells[c+'5'].findtext(_XML+'v')) for c in 'ABCDEFGH'],expected)
                if not n:
                    self.assertTrue(all(len(cells[c+'8'])==0 for c in 'ABCDEFGHIJKLM'))
                for i,p in enumerate(pts,start=8):
                    for letter,key in [('A','id'),('C','name'),('M','hint'),('L','note')]:
                        self.assertEqual(''.join(cells[letter+str(i)].itertext()),p.get(key,''))
                for addr,key in [('A2','name'),('J2','location'),('H2','manager'),('B3','tip')]:
                    self.assertIn(META[key],''.join(cells[addr].itertext()))

    def test_boundary_and_literal_inputs(self):
        p = fixtures(1)[0]
        p.update(name='=1+2', area='区'*16, landmark='地址'*14, hint=('验收注意事项。'*40),
                 person='@测试',note='</x:t><x:f>TEST</x:f><x:t>')
        meta = dict(name='名'*48,location='地'*64,manager='人'*24,tip='提'*300)
        sheet,_,cells = read_export([p],meta)
        for addr in ('A2','B3','H2','J2','C8','E8','L8','M8'):
            self.assertEqual(cells[addr].get('t'),'inlineStr')
        self.assertEqual(''.join(cells['M8'].itertext()),p['hint'])
        self.assertEqual(''.join(cells['L8'].itertext()),p['note'])
        self.assertEqual(''.join(cells['B3'].itertext()),meta['tip'])
        read_export([],meta=None,project='live')
        read_export([],meta=None,project='p0')

    def test_invalid(self):
        for pts in (fixtures(301),fixtures(1)*2):
            with self.assertRaises(ValueError):
                workbook(pts,'p12',STAMP,META)


if __name__=='__main__':
    unittest.main(verbosity=2)
