"""填入项目进度模板。报表只写明细白名单字段，不含任何照片、路径或令牌。"""
from collections import Counter
from copy import deepcopy
from datetime import datetime
from io import BytesIO
from math import ceil
from pathlib import Path
import re
from xml.etree import ElementTree as ET
from zipfile import ZIP_DEFLATED, ZipFile

_TEMPLATE = Path(__file__).with_name('progress.xlsx')
_SHEET = 'xl/worksheets/sheet1.xml'
_TABLE = 'xl/tables/table1.xml'
_XML = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
_HINT = '点位验收提示'
_LABEL = dict(done='已完成', missing='缺项', mismatch='效果图不符', review='待复核')
_BAD = re.compile(r'[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]')
ET.register_namespace('x', _XML[1:-1])
ET.register_namespace('r', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships')


def _time(raw):
    if not raw:
        return None
    # Excel 1900 日期系统。服务端已用北京时间标记所有时刻。
    return (datetime.fromisoformat(raw) - datetime(1899, 12, 30)).total_seconds() / 86400


def _fill(cell, value):
    # 保留模板单元格样式，用户输入一律为 inlineStr，绝不拼入公式。
    cell[:] = []
    cell.attrib.pop('t', None)
    if value is None or value == '':
        return
    if isinstance(value, (int, float)):
        cell.set('t', 'n')
        ET.SubElement(cell, _XML+'v').text = str(value)
        return
    cell.set('t', 'inlineStr')
    text = ET.SubElement(ET.SubElement(cell, _XML+'is'), _XML+'t')
    text.set('{http://www.w3.org/XML/1998/namespace}space', 'preserve')
    text.text = _BAD.sub('', str(value))


def _xml(root):
    return ET.tostring(root, encoding='utf-8', xml_declaration=True)


def _height(row, fields, line_height=17):
    # 取字段中的最大换行数，保留模板的最小行高。Excel 的行高上限约 409 磅。
    lines = max(sum(max(1, ceil(len(part) / width)) for part in str(value or '').split('\n'))
                for value, width in fields)
    row.set('ht', str(min(409, max(float(row.get('ht')), 7 + lines * line_height))))


def _head(root, rows, styles, project, stamp, meta):
    cells = {c.get('r'): c for c in root.iter(_XML+'c')}
    demo = project == 'demo'
    name = meta.get('name') or ('江岸生活节' if demo else '')
    location = meta.get('location') or ('武汉市江岸区汉口江滩' if demo else '')
    manager = meta.get('manager') or ''
    tip = meta.get('tip') or ''
    values = {
        'A2': name + '施工进度表', 'D2': '演示项目（模拟数据）' if demo else '现场项目',
        'G2': _time(stamp), 'H2': '　负责人　' + (manager or '未填写'),
        'J2': '地点　' + (location or '未填写'), 'L2': '限项目内部使用，本表不含照片。',
    }
    for addr, value in values.items():
        _fill(cells[addr], value)
    _height(rows[2], [(values['A2'],13)], line_height=23)
    _height(rows[2], [(values['H2'],12),(values['J2'],28)])
    # 只扩展呈现项目名称和背景信息的区域，明细及计算栏始终按单元格筛选。
    spans = ['A2:C2','D2:E2','H2:I2','J2:K2','L2:M2']
    wrapped = ['A2','H2','J2']
    if tip:
        _fill(cells['A3'],'项目提示')
        _fill(cells['B3'],tip)
        spans.append('B3:H3')
        _height(rows[3], [(tip,50)])
        wrapped.append('B3')
    merges = ET.Element(_XML+'mergeCells',count=str(len(spans)))
    for area in spans:
        ET.SubElement(merges, _XML+'mergeCell', ref=area)
    root.insert(list(root).index(root.find(_XML+'sheetData'))+1, merges)
    formats = styles.find(_XML+'cellXfs')
    for addr in wrapped:
        cell = cells[addr]
        style = deepcopy(formats[int(cell.get('s'))])
        style.find(_XML+'alignment').set('wrapText','1')
        cell.set('s',str(len(formats)))
        formats.append(style)
    formats.set('count',str(len(formats)))
    ET.SubElement(root.find(_XML+'cols'), _XML+'col', min='13', max='13',
                  width='42', customWidth='1')
    header = deepcopy(cells['L7'])
    header.set('r','M7')
    _fill(header,_HINT)
    rows[7].append(header)
    cells['L7'].set('s',cells['K7'].get('s'))
    return cells


def _detail(point):
    if not point:
        return (None,)*13
    state = point['status']
    auto = _LABEL[point.get('automatic') or state] if state != 'missing' else None
    score = point.get('score')
    region = '　'.join(filter(None, (point.get('area'),point.get('landmark'))))
    return (
        str(point['id']), region, point['name'], _LABEL[state],
        point.get('person'), point.get('source'), _time(point.get('time')), auto,
        score / 100 if score is not None else None, point.get('reason'),
        _time(point.get('reviewed')), point.get('note'), point.get('hint')
    )


def _sheet(root, styles, table, points, project, stamp, meta):
    body = root.find(_XML+'sheetData')
    rows = {int(row.get('r')): row for row in body}
    # 移除模板所有样例，之后只复用行样式，不保留原始数据。
    del body[7:]
    cells = _head(root, rows, styles, project, stamp, meta)
    # 空项目保留一行真正的空单元格，维持 Excel 表格、筛选和计数范围合法。
    last = 7 + max(1,len(points))
    for i, p in enumerate(points or [None], start=8):
        row = deepcopy(rows[8 + (i-8)%10])
        row.set('r', str(i))
        row.append(deepcopy(row[-1]))
        values = _detail(p)
        for col, cell, val in zip('ABCDEFGHIJKLM',row,values):
            if col in 'BC':
                cell.set('s',row[4].get('s'))
            cell.set('r',col+str(i))
            _fill(cell,val)
        _height(row, [(values[n],width) for n,width in ((1,8),(2,8),(4,6),(9,19),(11,15),(12,19))])
        body.append(row)
    extent = f'A7:M{last}'
    table.set('ref',extent)
    table.find(_XML+'autoFilter').set('ref',extent)
    cols = table.find(_XML+'tableColumns')
    ET.SubElement(cols, _XML+'tableColumn', id='13',name=_HINT)
    cols.set('count',str(len(cols)))
    root.find(_XML+'conditionalFormatting').set('sqref',f'D8:D{last}')

    # 同步公式和缓存，便于手机只读预览与 Excel 自动重算显示一致。
    tally = Counter(p['status'] for p in points)
    totals = (len(points), tally['done'], tally['missing'], tally['mismatch'], tally['review'],
              tally['done']/len(points) if points else 0, sum(bool(p.get('time')) for p in points),
              sum(bool(p.get('reviewed')) for p in points))
    formulas = [f'COUNTA(A8:A{last})', *(f'COUNTIFS($D$8:$D${last},{c}4)' for c in 'BCDE'),
                'IF(A5=0,0,B5/A5)', f'COUNT(G8:G{last})', f'COUNT(K8:K{last})']
    for letter, number, formula in zip('ABCDEFGH', totals, formulas):
        cell = cells[letter+'5']
        cell.find(_XML+'f').text = formula
        cell.find(_XML+'v').text = str(number)
    # 横向打印，长备注换页时保持文本可读。
    ET.SubElement(root.find(_XML+'sheetPr'), _XML+'pageSetUpPr', fitToPage='1')
    root.find(_XML+'sheetViews/'+_XML+'sheetView').set('zoomScale','85')
    margins = root.find(_XML+'pageMargins')
    margins.attrib.update(left='0.30',right='0.30',top='0.40',bottom='0.40')
    setup = ET.Element(_XML+'pageSetup', orientation='landscape', paperSize='8',
                       fitToWidth='1', fitToHeight='0')
    root.insert(list(root).index(margins)+1, setup)


def workbook(points, project, stamp, meta=None):
    """把单次数据库快照转为适合 Excel / WPS 的项目进度表。"""
    if not re.fullmatch(r'demo|live|p[A-Za-z0-9]+',project):
        raise ValueError('项目编号无效')
    ids = {str(p['id']) for p in points}
    if len(points) > 300 or len(ids) != len(points) or '' in ids:
        raise ValueError('最多支持 300 个点位，编号必须唯一且非空')
    out = BytesIO()
    with ZipFile(_TEMPLATE) as source, ZipFile(out, 'w', ZIP_DEFLATED) as target:
        parts = {path: ET.fromstring(source.read(path)) for path in (_SHEET,_TABLE,'xl/styles.xml')}
        _sheet(parts[_SHEET],parts['xl/styles.xml'],parts[_TABLE],points,project,stamp,meta or {})
        # 模板标签为内联文本。显式清空共享字符串，避免携带旧项目的不可见值。
        parts['xl/sharedStrings.xml'] = ET.Element(_XML+'sst')
        for name in source.namelist():
            target.writestr(name, _xml(parts[name]) if name in parts else source.read(name))
    return out.getvalue()
