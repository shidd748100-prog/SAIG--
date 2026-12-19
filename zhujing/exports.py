"""筑景 | 本地生成客户提案与可重算的物料报价工作簿。"""
from __future__ import annotations

from base64 import b64decode
from copy import deepcopy
from decimal import Decimal, ROUND_HALF_UP
from io import BytesIO
from pathlib import Path
from threading import RLock
from functools import lru_cache
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZIP_DEFLATED
import os
import re
import unicodedata

from PIL import Image
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.utils import ImageReader
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

_BAD = re.compile(r'[\x00-\x08\x0B-\x0C\x0E-\x1F\uD800-\uDFFF\uFFFE\uFFFF]')
_LOCK = RLock()
_CENT = Decimal('0.01')


def _text(x):
    return _BAD.sub('', str(x if x is not None else '')).replace('\r\n', '\n').replace('\r', '\n').strip()


def _num(x):
    return f'{float(x):.3f}'.rstrip('0').rstrip('.')


def _money(x):
    return f'{float(x):,.2f}'


def _dec(x):
    n = Decimal(str(x))
    if not n.is_finite() or n < 0 or n > 10**13:
        raise ValueError('请检查数量、单价及费率。')
    return n


def _round(n):
    return n.quantize(_CENT, rounding=ROUND_HALF_UP)


def _material_refs(p):
    """Primary point rows, followed by materials at their parent's location."""
    for pt in p['points']:
        yield pt, pt, str(pt['id'])
    for pt in p['points']:
        for j, extra in enumerate(pt.get('extras', []), 1):
            yield pt, extra, f"{pt['id']}-{j}"


def _quote(p, q):
    """Use decimal arithmetic to independently check UI calculations before publishing."""
    rows = q['rows']
    if not rows or len(rows) > 500 or len(rows) != sum(1 for _ in _material_refs(p)):
        raise ValueError('请先生成点位并核对物料。')
    subtotal = Decimal(0)
    for (pt, material, code), row in zip(_material_refs(p), rows):
        if str(row['id']) != code or (material is not pt and row.get('parentId')!=pt['id']):
            raise ValueError('点位编号与清单不一致，请刷新后重新导出。')
        if any(row[k] != material[k] for k in ('name','material','qty','unit','unitPrice')):
            raise ValueError('点位物料和报价内容不一致，请刷新后重新导出。')
        amount = _round(_dec(row['qty']) * _dec(row['unitPrice']))
        if amount != _dec(row['amount']):
            raise ValueError('点位金额与单价、数量不一致。')
        subtotal += amount
    service = _round(subtotal * _dec(q['serviceRate']) / 100)
    tax = _round((subtotal + service) * _dec(q['taxRate']) / 100)
    if [subtotal, service, tax, subtotal+service+tax] != [_dec(q[k]) for k in ('subtotal','service','tax','total')]:
        raise ValueError('费用合计与报价明细不一致，请重新核对。')


def _wrap(s, width, measure):
    """Break rich Chinese or unspaced text using actual glyph advances."""
    for para in _text(s).split('\n'):
        if not para:
            yield ''
            continue
        line = ''
        w = 0
        for ch in para:
            advance = measure(ch)
            if w + advance > width and line:
                if ch in '，。、！）》：？！；」”' and len(line)>1:
                    yield line[:-1]
                    line = line[-1]
                    w = measure(line)
                else:
                    yield line.rstrip()
                    line = ''
                    w = 0
            if ch != ' ' or line:
                line += ch
                w += advance
        if line:
            yield line.rstrip()


def _cell_lines(s, width):
    def measure(c):
        return 2 if unicodedata.east_asian_width(c) in 'FWA' else 1.1
    return list(_wrap(s, width, measure))


def _pair(p):
    return f"{_num(p['width'])} × {_num(p['depth'])} m"


def _raw_image(s,photo=False):
    if not isinstance(s, str) or not re.match(r'^data:image/(?:png|jpe?g|webp);base64,',s,re.I):
        raise ValueError('图像必须是本机可读取的 JPEG、PNG 或 WebP。')
    encoded = s.partition(',')[2]
    if len(encoded) > 30*1024*1024:
        raise ValueError('图片过大，请缩小后再试。')
    b = b64decode(encoded, validate=True)
    with Image.open(BytesIO(b)) as im:
        if im.format not in ('JPEG','PNG','WEBP') or im.width*im.height > 20_000_000:
            raise ValueError('图片格式不符或尺寸过大。')
        im.verify()
    if photo and b[:2] != b'\xff\xd8':
        with Image.open(BytesIO(b)) as im:
            im.thumbnail((2400,1500),Image.Resampling.LANCZOS)
            if 'A' in im.getbands():
                rgb=Image.new('RGB',im.size,'white')
                rgb.paste(im,mask=im.getchannel('A'))
            else: rgb=im.convert('RGB')
            jpg=BytesIO()
            rgb.save(jpg,format='JPEG',quality=94,subsampling=0)
            b=jpg.getvalue()
    return ImageReader(BytesIO(b))


@lru_cache(maxsize=1)
def _fonts():
    fonts = Path(os.environ.get('WINDIR','C:/Windows'))/'Fonts'
    for alias, ttc in [('ZJ','msyh.ttc'),('ZJB','msyhbd.ttc')]:
        options = [fonts/ttc, fonts/'simhei.ttf', fonts/'simsun.ttc',
                   Path('/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc')]
        dest = next((n for n in options if n.is_file()), None)
        if dest is None:
            from reportlab.pdfbase.cidfonts import UnicodeCIDFont
            pdfmetrics.registerFont(UnicodeCIDFont('STSong-Light'))
            return 'STSong-Light','STSong-Light'
        pdfmetrics.registerFont(TTFont(alias, str(dest), subfontIndex=0))
    return 'ZJ','ZJB'


@lru_cache(maxsize=8)
def _backdrop(accent):
    """A small cached raster backdrop keeps PDF page rendering fast."""
    import numpy as np
    yy,xx = np.mgrid[0:486,0:772]
    grid = np.zeros((486,772,3),dtype=np.float32)+[9,15,28]
    for cx,cy,w,h,alpha,rgb in [(663,-35,238,155,.23,accent), (751,470,244,184,.135,(131,121,255)), (0,301,140,235,.085,(81,134,220))]:
        opacity = np.exp(-((xx-cx)/w)**2-((yy-cy)/h)**2)*alpha
        grid += opacity[:,:,None]*rgb
    im=Image.fromarray(np.clip(grid,0,255).astype('uint8'))
    buf=BytesIO()
    im.save(buf,'JPEG',quality=94)
    return buf.getvalue()


W,H=1180,760
M=52
BW=W-2*M
WHITE='#F3F6FF'
INK='#D8E2F5'
SUB='#ADBDD6'
SOFT='#9BB0D6'
RULE='#34445E'
BRAND='#B3CBFF'



# Codes follow the exported drawing, including independent counters per feature kind.
_SURVEY_GROUPS={
    'wall':('W','墙体','保留墙体占地'),
    'door':('D','入口','预留进出通道'),
    'window':('F','窗户','临墙位置参考'),
    'column':('C','立柱','保留立柱占地'),
    'fixed':('S','固定设施','保留设施占地'),
    'zone':('R','预留区','保持区域净空'),
}


def _survey(p):
    """Whitelist model geometry. No source document, OCR result, path or photo is copied."""
    survey=p.get('survey')
    model=survey.get('model') if isinstance(survey,dict) else None
    if not isinstance(model,dict) or not model:return None
    boundary=model.get('boundary')
    objects=model.get('features') or []
    if not isinstance(boundary,list) or len(boundary)<3 or not isinstance(objects,list):
        raise ValueError('请先在测绘图上确认场地边界和构件。')
    def coord(x):
        try:return float(_dec(x))
        except (ValueError,TypeError,ArithmeticError):raise ValueError('测绘坐标无效，请返回测绘图检查。') from None
    points=[(coord(x),coord(y)) for x,y in boundary]
    width,depth=(coord(model.get(k,p[k])) for k in ('width','depth'))
    if any(abs(float(p[k])-v)>.005 for k,v in [('width',width),('depth',depth)]):
        raise ValueError('场地尺寸与确认底图不一致，请更新测绘图。')
    if any(x>width+.0001 or y>depth+.0001 for x,y in points):
        raise ValueError('边界点超出外框，请返回测绘图检查。')
    area=abs(sum(x*v-y*u for (x,y),(u,v) in zip(points,points[1:]+points[:1])))/2
    counts={}
    entries=[]
    for f in objects:
        kind=f['kind']
        if kind not in _SURVEY_GROUPS:raise ValueError('测绘构件类型不支持。')
        x,y,w,d=(coord(f[k]) for k in ('x','y','w','d'))
        if not w or not d or x+w>width+.0001 or y+d>depth+.0001:
            raise ValueError('测绘构件超出外框或尺寸无效，请返回测绘图检查。')
        letter,label,usage=_SURVEY_GROUPS[kind]
        counts[kind]=counts.get(kind,0)+1
        tag=f'{letter}{counts[kind]:02}'
        origin=_text(f.get('source'))
        source=next((s for s in ('图纸','资料','照片','手工') if s in origin),'用户确认')
        entries.append((tag,_text(f.get('name'))[:80] or label,label,x,y,w,d,source,usage))
    return dict(points=points,entries=entries,area=area,counts=counts)


class Proposal:
    """Fixed-size landscape pages. Coordinates are measured from the top left."""
    def __init__(self,p,q,images):
        self.p,self.q,self.images=p,q,images
        self.survey=_survey(p)
        self.reg,self.bold=_fonts()
        self.out=BytesIO()
        self.c=Canvas(self.out,pagesize=(W,H),pageCompression=1)
        self.c.setTitle(_text(p['name'])+' · 活动布置方案')
        self.c.setAuthor('筑景')
        self.c.setCreator('筑景 · 活动布置方案')
        self.i=0
        self.accent=p.get('accent') or '#91b4ff'
        if not re.fullmatch(r'#[a-fA-F0-9]{6}',self.accent): self.accent='#91b4ff'
        c=bytes.fromhex(self.accent[1:])
        self.tint='#'+''.join('%02X'%round(144+x*.435) for x in c)
        self.bg=ImageReader(BytesIO(_backdrop(tuple(c))))
        self.readers={}

    def width(self,s,size,bold=False):
        return pdfmetrics.stringWidth(str(s),self.bold if bold else self.reg,size)

    def lines(self,s,width,size,bold=False):
        measure=lambda ch: self.width(ch,size,bold)
        lines = list(_wrap(s,width,measure))
        if len(lines)>1 and 0<len(lines[-1])<=3 and len(lines[-2])>7 and '\n' not in _text(s):
            prev,last = lines[-2:]
            marks = [prev.rfind(c) for c in '，、。']
            split = max(marks)+1
            if split<3 or split>len(prev)-3:
                split=len(prev)-4
            if self.width(prev[split:]+last,size,bold)<=width:
                lines[-2:]=[prev[:split],prev[split:]+last]
        return lines

    def text(self,x,y,s,size=15,col=INK,bold=False,right=False,maxwidth=None):
        val=_text(s).replace('\n',' ')
        if maxwidth:
            actual=self.width(val,size,bold)
            if actual > maxwidth:
                size=max(10,size*maxwidth/actual)
                if self.width(val,size,bold)>maxwidth:
                    val=self.lines(val,maxwidth-14,size,bold)[0]+'…'
        self.c.setFont(self.bold if bold else self.reg,size)
        self.c.setFillColor(HexColor(col))
        fn=self.c.drawRightString if right else self.c.drawString
        fn(x,H-y,val)

    def rule(self,x,y,to,col=RULE):
        self.c.setStrokeColor(HexColor(col))
        self.c.setLineWidth(.75)
        self.c.line(x,H-y,to,H-y)

    def rect(self,x,y,w,h,col,r=0):
        self.c.setFillColor(HexColor(col))
        self.c.roundRect(x,H-y-h,w,h,r,stroke=0,fill=1)

    def image(self,data,x,y,w,h,r=9,photo=False):
        if not data:return
        if data not in self.readers:self.readers[data]=_raw_image(data,photo)
        im=self.readers[data]
        iw,ih=im.getSize()
        f=min(w/iw,h/ih)
        sx,sy=x+(w-iw*f)/2,y+(h-ih*f)/2
        self.c.saveState()
        path=self.c.beginPath()
        path.roundRect(sx,H-sy-ih*f,iw*f,ih*f,r)
        self.c.clipPath(path,stroke=0)
        self.c.drawImage(im,sx,H-sy-ih*f,width=iw*f,height=ih*f,mask='auto')
        self.c.restoreState()

    def page(self,title,caption='',topic=''):
        if self.i: self.c.showPage()
        self.i+=1
        self.c.drawImage(self.bg,0,0,W,H)
        self.rect(M,26,7,17,self.accent,2)
        self.rect(M+10,20,7,23,self.tint,2)
        self.text(M+29,41,'筑景',18,WHITE,True)
        self.text(M+87,40,topic or '活动布置方案',13,SUB)
        self.text(W-M,40,self.p['date'] or '活动日期待定',13,INK,right=True,maxwidth=310)
        self.rule(M,61,W-M)
        if title:self.text(M,111,title,30,WHITE,True,maxwidth=550)
        if caption:self.text(W-M,108,caption,14,self.tint,right=True,maxwidth=515)
        self.rule(M,705,W-M)
        self.text(M,735,self.p['name'],13,SUB,maxwidth=550)
        self.text(W-M-65,735,self.p['venue'],13,SUB,right=True,maxwidth=440)
        self.text(W-M,735,f'{self.i:02}',14,WHITE,True,True)
        self.c.bookmarkPage('page'+str(self.i))
        self.c.addOutlineEntry(title or '提案概览','page'+str(self.i),level=0)

    def cover(self):
        p=self.p
        self.page('',topic='活动布置方案')
        art=self.images.get('concept') or self.images['hero']
        self.image(art,M,84,BW,453,photo=True)
        self.text(M,573,p['type']+'   /   '+str(p['guests'])+' 人   /   '+_pair(p),15,self.tint,True,maxwidth=680)
        self.text(W-M,573,'主视觉效果图 · 示意' if self.images.get('concept') else '现场效果图 · 示意',14,SUB,right=True)
        self.text(M,629,p['name'],42,WHITE,True,maxwidth=762)
        self.text(M,673,p.get('slogan') or p['venue'],19,INK,maxwidth=665)
        self.text(W-M,618,'委托方',13,SUB,right=True)
        self.text(W-M,650,p.get('client') or '待确认',19,WHITE,True,True,332)

    def brief(self):
        p=self.p
        refs=[(p.get('photo'),'场地参考图 · 示意'),(p.get('plan'),'原始平面图')]
        refs=[] if self.survey else [(data,label) for data,label in refs if data]
        content=[('设计需求',p.get('brief') or '按下列场地尺寸和人员规模布置。')]
        scheme=_text(p.get('scheme'))
        parts=[s.split('｜',1) for s in scheme.splitlines() if s.strip()]
        if len(parts) in (3,4,5) and all(len(line)==2 and len(line[0])<=12 for line in parts):
            content.extend(parts)
        elif scheme:
            content.append(('布置说明',scheme))
        if p.get('blocks') and not self.survey:
            content.append(('预留区域','\n'.join(
                f"{b.get('name','预留区')}　左上角 ({_num(b['x'])}, {_num(b['y'])}) m　宽 {_num(b['w'])} m，深 {_num(b['d'])} m" for b in p['blocks'])))
        def new(continuation=False):
            self.page('空间布置方案'+('（续）' if continuation else ''),f"{_pair(p)}　/　净高 {_num(p['height'])} m　/　{p['guests']} 人")
            if not continuation and self.survey:self.survey_summary()
            if not continuation and refs:
                each=545/len(refs)
                for i,(data,label) in enumerate(refs):
                    y=135+i*each
                    self.rect(699,y,429,each-42,'#10192A',10)
                    self.image(data,706,y+7,415,each-56,5,photo=label.startswith("场地"))
                    self.text(700,y+each-17,label,13,SUB)
            return 156
        y=new()
        for heading,body in content:
            if not body: continue
            if y>620:y=new(True)
            self.text(M,y,heading,20,self.tint,True)
            y+=30
            width=612 if (refs or self.survey) and self.i==2 else BW
            for line in self.lines(body,width,17):
                if y>681:
                    y=new(True)
                    self.text(M,y,heading+'（续）',20,self.tint,True)
                    y+=34
                if line:
                    self.text(M,y,line,17,INK)
                    y+=27
                else:y+=9
            y+=15


    def survey_summary(self):
        s=self.survey
        x=696
        self.rect(x,139,432,495,'#152136',12)
        self.text(x+26,180,'已确认场地',19,self.tint,True)
        self.text(x+26,231,f"{s['area']:,.2f} m²",32,WHITE,True,maxwidth=340)
        self.text(x+26,257,'按边界围合面积统计，含构件及预留区。',14,SUB)
        self.rule(x+26,284,W-M-26)
        rows=[('边界折点',f"{len(s['points'])} 个"),('场地构件',f"{len(s['entries'])} 处")]
        rows.extend((_SURVEY_GROUPS[k][1],f'{n} 处') for k,n in s['counts'].items())
        for i,(name,value) in enumerate(rows):
            y=316+34*i
            self.text(x+26,y,name,15,WHITE if i<2 else SUB,i<2)
            self.text(W-M-26,y,value,15,WHITE if i<2 else INK,i<2,True)
        self.rule(x+26,580,W-M-26)
        self.text(x+26,612,'坐标及来源详见工作簿“场地测绘”页。',14,self.tint)

    def survey_page(self):
        if not self.survey or not self.images.get('survey'):return
        s=self.survey
        self.page('场地测绘底图',f"{_pair(self.p)}　/　{len(s['points'])} 个边界折点　/　{len(s['entries'])} 处构件")
        self.image(self.images['survey'],M,126,BW,534,0)
        self.text(M,688,'本图经用户确认，仅供布置方案参考。请按标注尺寸核对，搭建前须现场复尺。',13,SUB)
        self.text(W-M,688,'图面随页面缩放，单位为米',13,self.tint,right=True)

    def layout(self):
        p=self.p
        reserved = len(p.get('blocks', []))
        self.page('点位平面图',f"{_pair(p)}　/　{len(p['points'])} 个点位"+(f"　/　{reserved} 处预留区" if reserved else ""))
        self.image(self.images['plan'],M,128,BW,532)
        self.text(M,688,'场地左上角为原点。X 轴向右，Y 轴向下，尺寸单位为米。实际搭建前请现场复尺。',13,SUB)
        self.text(W-M,688,'点位编号与物料清单对应',13,self.tint,right=True)

    def views(self):
        views=[('hero','入场视角'),('aerial','全场鸟瞰')]
        if self.images.get('photoView'):
            views.append(('photoView','场地照片合成'))
        for key,name in views:
            self.page('',topic=name+'效果图 · 示意')
            self.image(self.images[key],M,80,BW,604)


    def table(self,title,caption,heads,widths,data,align,limit,foot):
        assert sum(widths)==BW
        def start(again=False):
            self.page(title+('（续）' if again else ''),caption)
            self.rect(M,135,BW,39,'#25334D',5)
            x=M
            for k,(name,w) in enumerate(zip(heads,widths)):
                self.text(x+(w-13 if k in align else 13),161,name,14,WHITE,True,k in align)
                x+=w
            return 174
        y=start()
        base=27 if limit==527 else 29
        if len(data)<=11:base=31 if limit==527 else 32
        if limit==527 and 12<=len(data)<=14:base=25
        for number,row in enumerate(data):
            cells=[self.lines(s,w-26,14) if k not in align else [str(s)] for k,(s,w) in enumerate(zip(row,widths))]
            while any(cells):
                n=max(map(len,cells))
                h=base+20*(n-1)
                if y+h>limit and y>174:y=start(True)
                n=min(n,1+int((limit-174-base)//20))
                h=base+20*(n-1)
                if number%2==0:self.rect(M,y,BW,h,'#141F32')
                x=M
                for j,(ls,w) in enumerate(zip(cells,widths)):
                    for z,val in enumerate(ls[:n]):
                        self.text(x+(w-13 if j in align else 13),y+19+20*z,val,14,
                                  self.tint if j==0 else INK,j==0,j in align,w-25)
                    del ls[:n]
                    x+=w
                y+=h
                self.rule(M,y,W-M,'#263449')
        if foot:self.text(M,687,foot,13,SUB,maxwidth=1050)
        return y

    def materials(self):
        data=[]
        for (pt,material,_),row in zip(_material_refs(self.p),self.q['rows']):
            location=_num(pt['x'])+' , '+_num(pt['y']) if material is pt else '随点位 '+str(pt['id'])
            data.append([row['id'],row['name'],location,row['spec'],row['material'],_num(row['qty'])+' '+str(row['unit']),row.get('note') or ''])
        self.table('物料清单与定位',f"共 {len(data)} 项　/　宽 × 深 × 高　/　单位 m",
                   ['编号','点位 / 物料','左上角 X , Y','尺寸 / 规格','材质与工艺','数量','说明'],
                   [85,156,139,187,207,116,186],data,{5},664,
                   '尺寸为整体布置范围，高度含顶部构件。带连字符的编号为附属物料，随主点位交付。')

    def pricing(self):
        q=self.q
        data=[[r['id'],r['name'],r['spec'],r['unit'],_num(r['qty']),_money(r['unitPrice']),_money(r['amount'])] for r in q['rows']]
        y=self.table('执行报价单','人民币元　/　单项金额按数量 × 单价计算',
                     ['编号','点位 / 物料','尺寸 / 规格','单位','数量','单价（元）','金额（元）'],
                     [85,193,214,89,99,187,209],data,{4,5,6},527,'')
        y=max(549,y+20)
        specs=[('物料小计',q['subtotal']),('服务费　'+_num(q['serviceRate'])+'%',q['service']),('税额　'+_num(q['taxRate'])+'%',q['tax'])]
        for i,(name,v) in enumerate(specs):
            x=M+i*225
            self.text(x,y+23,name,14,SUB)
            self.text(x,y+59,_money(v),23,WHITE,True,maxwidth=201)
        self.rect(751,y-3,377,82,'#243A5C',9)
        self.text(773,y+24,'含税合计',15,self.tint,True)
        self.text(W-M-23,y+59,'¥ '+_money(q['total']),28,WHITE,True,True,326)
        self.text(M,y+107,'服务费按物料小计计取，税额按物料小计与服务费之和计取，各项四舍五入至分。',13,SUB)
        notes=self.lines(self.p.get('notes',''),BW,14)
        # Group the last lines with their heading rather than orphaning one line.
        if len(notes)>1:
            self.page('报价说明')
            y=28
        y+=132
        for line in notes:
            if y>692:
                self.page('报价说明')
                y=157
            self.text(M,y,line,14,INK)
            y+=23

    def render(self):
        self.cover()
        self.brief()
        self.survey_page()
        self.layout()
        self.views()
        self.materials()
        self.pricing()
        self.c.save()
        return self.out.getvalue()


def pdf(p,q,images):
    _quote(p,q)
    # ReportLab's font subset registry is shared. Serialize document construction only.
    with _LOCK:
        return Proposal(p,q,images).render()


# Spreadsheet style/template generated once with @oai/artifact-tool.
# The local Python runtime fills a copy so an end user needs neither Node nor Office.
_TEMPLATE = b"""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
IGVuY29kaW5nPSJ1dGYtOCI/PjxSZWxhdGlvbnNoaXBzIHhtbG5zPSJodHRwOi8vc2NoZW1hcy5vcGVueG1sZm9ybWF0cy5v
cmcvcGFja2FnZS8yMDA2L3JlbGF0aW9uc2hpcHMiPjxSZWxhdGlvbnNoaXAgVHlwZT0iaHR0cDovL3NjaGVtYXMub3Blbnht
bGZvcm1hdHMub3JnL29mZmljZURvY3VtZW50LzIwMDYvcmVsYXRpb25zaGlwcy9vZmZpY2VEb2N1bWVudCIgVGFyZ2V0PSIv
eGwvd29ya2Jvb2sueG1sIiBJZD0iUjNhNDE2ZjEyMzJjODRjYzIiIC8+PC9SZWxhdGlvbnNoaXBzPlBLAwQUAAAACAD3tJJd
R209yUMBAADPBAAAGgAAAHhsL19yZWxzL3dvcmtib29rLnhtbC5yZWxzzdRNboMwEAXgqyDvizEejKlCsumm2zQXGMzwowBG
2GnJ2brokXqFqk1VQdVFN5Gy8eJZevo80vj99W2zm/sueKbJtXbImQgjFtBgbNkOdc5OvrrTbLfd7KlD39rBNe3ogrnvBpez
xvvxnnNnGurRhXakYe67yk49ehfaqeYjmiPWxOMoUnxadrB1Z3A4j/SfRltVraEHa049Df6PYu78uSPHggNONfmc8bn7zsK5
71jwWOZsn5oiRhGjyjADKQQL+NVAvqGe1p6v6HKKhQpQRWlUaIhRgk6Ka6pcgxOVT35qh/r3tJZXC14hFSWFlhKzBAyU1+S9
2OnoGiK/pv3Enw8g8svpadApkUwyURgAFd8AL17wjEEDWYJSlAIKvIXpyQWvAi0jmSlQUkMRqxvgwXI1ZJyWiAKUBijTy8Ly
1be0/QBQSwMEFAAAAAgA97SSXcPFICgiAQAA7gQAABMAAABbQ29udGVudF9UeXBlc10ueG1szZTBSgMxEIZfZclVmrRVRKTb
HtSrCvoCITu7G5pMQma6bp/Ng4/kK0hTKSLCUtxCL5nL5P++/zKf7x+LVe9d0UEiG7AUMzkVBaAJlcWmFBuuJzditVy8biNQ
0XuHVIqWOd4qRaYFr0mGCNh7V4fkNZMMqVFRm7VuQM2n02tlAjIgT3iXIZaLe6j1xnHx0DPgHtt7J4q7/d4OVQodo7NGsw2o
Oqx+QSahrq2BKpiNB2RJMYGuqAVg72Se0muLFzlY/clM4Og46HcrmcDlHWptpAPiqYOUbAXFs078qD2UQvVOEW8dkBy5YQ4d
QnMLHvbv7N8COWawbKsTVC+cLDajd/6ZPSTyFtI6fySVx2xkmUP+sSLzcxG5PBeRq5OLqHy9ll9QSwECFAMUAAAACAD3tJJd
h/5G9jQBAADaAgAADwAAAAAAAAAAAAAApIEAAAAAeGwvd29ya2Jvb2sueG1sUEsBAhQDFAAAAAgA97SSXTbgcc3BAwAALT8A
AA0AAAAAAAAAAAAAAKSBYQEAAHhsL3N0eWxlcy54bWxQSwECFAMUAAAACAD3tJJd+lwBWQMDAADaDQAAEwAAAAAAAAAAAAAA
pIFNBQAAeGwvdGhlbWUvdGhlbWUxLnhtbFBLAQIUAxQAAAAIAPe0kl0NHrnoZQAAAHMAAAAUAAAAAAAAAAAAAACkgYEIAAB4
bC9zaGFyZWRTdHJpbmdzLnhtbFBLAQIUAxQAAAAIAPe0kl3Ot3oi5wQAAJkTAAAYAAAAAAAAAAAAAACkgRgJAAB4bC93b3Jr
c2hlZXRzL3NoZWV0MS54bWxQSwECFAMUAAAACAD3tJJdjq4q8HMDAAAhDQAAGAAAAAAAAAAAAAAApIE1DgAAeGwvd29ya3No
ZWV0cy9zaGVldDIueG1sUEsBAhQDFAAAAAgA97SSXdkNEsBVAwAA5AsAABgAAAAAAAAAAAAAAKSB3hEAAHhsL3dvcmtzaGVl
dHMvc2hlZXQzLnhtbFBLAQIUAxQAAAAIAPe0kl0pKqIIugMAAE4PAAAYAAAAAAAAAAAAAACkgWkVAAB4bC93b3Jrc2hlZXRz
L3NoZWV0NC54bWxQSwECFAMUAAAAAAD3tJJdMYIhNigBAAAoAQAACwAAAAAAAAAAAAAApIFZGQAAX3JlbHMvLnJlbHNQSwEC
FAMUAAAACAD3tJJdR209yUMBAADPBAAAGgAAAAAAAAAAAAAApIGqGgAAeGwvX3JlbHMvd29ya2Jvb2sueG1sLnJlbHNQSwEC
FAMUAAAACAD3tJJdw8UgKCIBAADuBAAAEwAAAAAAAAAAAAAApIElHAAAW0NvbnRlbnRfVHlwZXNdLnhtbFBLBQYAAAAACwAL
ANUCAAB4HQAAAAA="""
_NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
ET.register_namespace('x',_NS[1:-1])
ET.register_namespace('r','http://schemas.openxmlformats.org/officeDocument/2006/relationships')


def _xml(root):
    return ET.tostring(root,encoding='utf-8',xml_declaration=True)


def _write(row,col,value,formula=None):
    cell=row[ord(col)-65]
    del cell[:]
    if isinstance(value,str):
        cell.set('t','inlineStr')
        t=ET.SubElement(ET.SubElement(cell,_NS+'is'),_NS+'t')
        t.set('{http://www.w3.org/XML/1998/namespace}space','preserve')
        t.text=_text(value)
    else:
        cell.set('t','n')
        if formula:
            ET.SubElement(cell,_NS+'f').text=formula
        ET.SubElement(cell,_NS+'v').text=str(_dec(value))


def _sheet(src,ix,p,q):
    root=ET.fromstring(src)
    ET.SubElement(root.find(_NS+'sheetPr'),_NS+'pageSetUpPr',fitToPage='1')
    data=root.find(_NS+'sheetData')
    patterns=list(data)
    del data[:]
    def row(template,idx):
        elem=deepcopy(patterns[template-1])
        elem.set('r',str(idx))
        for cell in elem:
            cell.set('r',cell.get('r')[0]+str(idx))
        data.append(elem)
        return elem
    n=len(q['rows'])
    heads=[row(i,i) for i in range(1,7)]
    title=['报价单','物料清单','价格表','点位坐标'][ix]
    _write(heads[1],'A',f"{title}    {_text(p['name'])[:23]}")
    _write(heads[2],'A','    '.join(filter(None,[_text(p.get(k)) for k in ['client','venue','date']])))
    guidance=[
        '人民币元。黄色单元格可编辑。数量取自物料清单，单价取自价格表，服务费与税额按百分比计算。',
        '黄色数量可编辑。尺寸为点位整体范围，带连字符的编号为附属物料，随相应主点位交付。',
        '单价取自当前项目的点位计价设置。调整黄色单元格中的单价后，报价单自动重算。',
        f"场地 {_pair(p)}，净高 {_num(p['height'])} m。以场地左上角为原点，X 向右，Y 向下，全部尺寸单位为米。"
    ][ix]
    _write(heads[3],'A',guidance)
    if ix==0:_write(heads[1],'G',q['total'],'G'+str(n+10))
    # Coordinates list physical points only. The other sheets also include attached items.
    for index,((pt,material,_),r) in enumerate(zip(_material_refs(p),q['rows'])):
        if ix==3 and material is not pt:continue
        j=index+7
        line=row(7+index%2,j)
        identifier=str(r['id'])
        a,b,c,d,e,f=identifier,r['name'],r['spec'],r['material'],r['unit'],r['qty']
        if ix==0:vals=[a,b,c,f,e,r['unitPrice'],r['amount']]
        elif ix==1:vals=[a,b,c,d,f,e,r.get('note') or '']
        elif ix==2:vals=[a,b,c,d,e,r['unitPrice']]
        else:vals=[a,b]+[pt[k] for k in ['x','y','w','d','h']]
        for col,v in zip('ABCDEFGHI',vals):_write(line,col,v)
        if ix==0:
            _write(line,'D',f,f"'物料清单'!E{j}")
            _write(line,'F',r['unitPrice'],f"'价格表'!F{j}")
            _write(line,'G',r['amount'],f'ROUND(D{j}*F{j},2)')
        elif ix==3:
            for col,x,w in [('H','C','E'),('I','D','F')]:
                value=round(float(vals[ord(x)-65])+float(vals[ord(w)-65]),2)
                _write(line,col,value,f'ROUND({x}{j}+{w}{j},2)')
        maxlines=max(1,len(_cell_lines(b,18)))
        if ix!=3:maxlines=max(maxlines,len(_cell_lines(c,23)))
        if ix in (1,2):maxlines=max(maxlines,len(_cell_lines(d,27)))
        if ix==1:maxlines=max(maxlines,len(_cell_lines(r.get('note',''),34)))
        line.set('ht',str(min(400,12+maxlines*17)))
    if ix==0:
        j=n+7
        for k,(field,formula) in enumerate([
           ('subtotal',f'ROUND(SUM(G7:G{j-1}),2)'),
           ('service',f'ROUND(G{j}*F{j+1},2)'),
           ('tax',f'ROUND((G{j}+G{j+1})*F{j+2},2)'),
           ('total',f'ROUND(SUM(G{j}:G{j+2}),2)')]):
            line=row(9+k,j+k)
            if k in (1,2):_write(line,'F',_dec(q[field+'Rate'])/100)
            _write(line,'G',q[field],formula)
        for k,note in enumerate(_cell_lines(p.get('notes',''),109)):
            _write(row(13,j+4+k),'A',note)
    margins=root.find(_NS+'pageMargins')
    margins.attrib.update(left='.32',right='.32',top='.40',bottom='.40',header='.15',footer='.15')
    ET.SubElement(root,_NS+'pageSetup',paperSize='9',orientation='landscape',fitToWidth='1',fitToHeight='0')
    validate=[('F'+str(n+8)+':F'+str(n+9),'decimal','0','1'),('E7:E'+str(n+6),'whole','1','1000000'),('F7:F'+str(n+6),'decimal','0','999999999.99')]
    if ix<len(validate):
        sq,t,lo,hi=validate[ix]
        rules=ET.Element(_NS+'dataValidations',count='1')
        rule=ET.SubElement(rules,_NS+'dataValidation',type=t,operator='between',sqref=sq,allowBlank='0',showErrorMessage='1',error='请按单元格格式输入有效的非负数值。')
        ET.SubElement(rule,_NS+'formula1').text=lo
        ET.SubElement(rule,_NS+'formula2').text=hi
        root.insert(list(root).index(margins),rules)
    return _xml(root)



def _survey_sheet(template,p,s):
    """Reuse the coordinate sheet's frozen headers, typography and numeric styles."""
    root=ET.fromstring(template)
    props=root.find(_NS+'sheetPr')
    ET.SubElement(props,_NS+'pageSetUpPr',fitToPage='1')
    props.find(_NS+'tabColor').set('rgb','FF4A688C')
    data=root.find(_NS+'sheetData')
    patterns=list(data)
    del data[:]
    for col,w in zip(root.find(_NS+'cols'),[11,27,15,13,13,13,13,16,26]):
        col.set('width',str(w))
    def append(pattern,values):
        idx=len(data)+1
        row=deepcopy(patterns[pattern-1])
        row.set('r',str(idx))
        for j,cell in enumerate(row):
            col=chr(j+65)
            cell.set('r',col+str(idx))
            if pattern in (7,8) and col in 'CHI':
                cell.set('s',row[1 if col=='I' else 0].get('s'))
            value=values[j] if j<len(values) else None
            if value is None:
                del cell[:]
                cell.attrib.pop('t',None)
            else:_write(row,col,value)
        if pattern in (7,8):
            lines=max(1,len(_cell_lines(values[1],23)))
            row.set('ht',str(min(400,12+lines*17)))
        data.append(row)
    append(1,[])
    append(2,[f"场地测绘    {_text(p['name'])[:40]}"])
    append(3,[f"用户确认的参考底图    场地 {_pair(p)}    净高 {_num(p['height'])} m    搭建前请现场复尺。"])
    append(4,['以场地左上角为原点，X 向右、Y 向下。边界折点按编号顺次闭合，构件坐标取左上角，单位均为米。'])
    append(5,[])
    append(6,['编号','名称','类别','X（m）','Y（m）','宽（m）','深（m）','来源','定位说明'])
    for i,(x,y) in enumerate(s['points']):
        nxt=(i+1)%len(s['points'])+1
        append(7+i%2,[f'P{i+1:02}','场地轮廓','边界折点',x,y,None,None,'用户确认',f'连接 P{nxt:02}'])
    for i,entry in enumerate(s['entries']):
        append(7+(len(s['points'])+i)%2,entry)
    merged=ET.Element(_NS+'mergeCells',count='3')
    for i in (2,3,4):ET.SubElement(merged,_NS+'mergeCell',ref=f'A{i}:I{i}')
    root.insert(list(root).index(data)+1,merged)
    margins=root.find(_NS+'pageMargins')
    margins.attrib.update(left='.32',right='.32',top='.40',bottom='.40',header='.15',footer='.15')
    ET.SubElement(root,_NS+'pageSetup',paperSize='9',orientation='landscape',fitToWidth='1',fitToHeight='0')
    return _xml(root)


def xlsx(p,q):
    """Generate a formula-linked workbook and add the optional confirmed site survey."""
    _quote(p,q)
    survey=_survey(p)
    buffer=BytesIO()
    with ZipFile(BytesIO(b64decode(_TEMPLATE))) as src, ZipFile(buffer,'w',ZIP_DEFLATED) as out:
        for path in src.namelist():
            raw=src.read(path)
            match=re.fullmatch(r'xl/worksheets/sheet([1-4])\.xml',path)
            if match:raw=_sheet(raw,int(match.group(1))-1,p,q)
            if path=='xl/workbook.xml':
                book=ET.fromstring(raw)
                if survey:
                    attrs={'name':'场地测绘','sheetId':'5','{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id':'rSurvey'}
                    ET.SubElement(book.find(_NS+'sheets'),_NS+'sheet',attrs)
                ET.SubElement(book,_NS+'calcPr',calcMode='auto',fullCalcOnLoad='1')
                raw=_xml(book)
            if survey and path=='xl/_rels/workbook.xml.rels':
                link=b'<Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet5.xml" Id="rSurvey"/>'
                raw=raw.replace(b'</Relationships>',link+b'</Relationships>')
            if survey and path=='[Content_Types].xml':
                part=b'<Override PartName="/xl/worksheets/sheet5.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
                raw=raw.replace(b'</Types>',part+b'</Types>')
            out.writestr(path,raw)
        if survey:
            out.writestr('xl/worksheets/sheet5.xml',_survey_sheet(src.read('xl/worksheets/sheet4.xml'),p,survey))
    return buffer.getvalue()

