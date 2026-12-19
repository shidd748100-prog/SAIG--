"""只读场地资料。文档、图片和提取文本均只在本机内存内处理。"""
from __future__ import annotations

import base64
import csv
from contextlib import closing
from io import BytesIO, StringIO
from pathlib import Path
import math
import os
import re
import subprocess
import sys
from threading import BoundedSemaphore
import unicodedata
from xml.etree import ElementTree as ET
from zipfile import BadZipFile, ZipFile

_MAX_BYTES = 32 * 1024 * 1024
_MAX_CHARS = 120_000
_MAX_XML = 24 * 1024 * 1024
_JOBS = BoundedSemaphore(2)
_OCR_SLOTS = BoundedSemaphore(1)


def _bounded(s):
    if len(s) > _MAX_CHARS:
        raise ValueError('文字超过 12 万字，请拆分或仅保留与场地有关的部分。')
    return s


def _clean(s):
    _bounded(s)
    return _bounded(re.sub('[\x00-\x08\x0b\x0c\x0e-\x1f\ufeff\u200b-\u200d]', '', s).strip(' \r\n'))


def _text(raw):
    if raw.startswith((b'\xff\xfe', b'\xfe\xff')):
        try:
            return raw.decode('utf-16')
        except UnicodeError:
            pass
    if b'\x00' not in raw:
        for codec in ('utf-8-sig', 'gb18030'):
            try:
                return raw.decode(codec)
            except UnicodeError:
                pass
    raise ValueError('文本编码无法识别，建议另存为 UTF-8。')


def _csv(s):
    sample = s[:8192]
    count = {c:sample.count(c) for c in (',','\t',';','，')}
    if not any(count.values()):
        return s
    delim=max(count,key=count.get)
    try:
        return '\n'.join('\t'.join(v.strip().replace('\n',' ') for v in values) for values in csv.reader(StringIO(s),delimiter=delim))
    except csv.Error as exc:
        raise ValueError('表格分隔符有误，请检查 CSV。') from exc


def _decode_xml(file, key):
    data=file.read(key)
    if len(data)>_MAX_XML:
        raise ValueError('文档内容过大，请另存为精简版。')
    # Ordinary Office XML needs neither a DTD nor user-defined entities.
    if data.startswith((b'\xff\xfe',b'\xfe\xff')):
        source=data.decode('utf-16')
    else:
        source=data.decode('utf-8-sig')
    if re.search(r'<!\s*(?:DOCTYPE|ENTITY)\b|\x00',source,flags=re.I):
        raise ValueError('文档含有不支持的 XML 声明，请另存为纯文本。')
    return ET.fromstring(source)


def _word(xml):
    ns='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
    def read(elem):
        return ''.join((n.text or '') if n.tag==ns+'t' else '\t' if n.tag==ns+'tab' else '\n' if n.tag in (ns+'br',ns+'cr') else '' for n in elem.iter()).strip()
    # Walk document order, retaining table cell boundaries without duplicating rows.
    def walk(el):
        if el.tag==ns+'p':
            yield read(el)
        elif el.tag==ns+'tr':
            yield '\t'.join(read(tc).replace('\n',' ') for tc in el.findall(ns+'tc'))
        else:
            for child in el:
                yield from walk(child)
    return '\n'.join(walk(xml))


def _excel(file):
    ns='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
    def string(el):
        return ''.join(t.text or '' for t in el.iter(ns+'t'))
    shared=[]
    if 'xl/sharedStrings.xml' in file.namelist():
        shared=[string(el) for el in _decode_xml(file,'xl/sharedStrings.xml').findall(ns+'si')]
    paths=[n for n in file.namelist() if re.fullmatch(r'xl/worksheets/sheet[0-9]{1,5}\.xml',n)]
    if not paths or len(paths)>60:
        raise ValueError('未找到电子表格或工作表多于 60 张，请单独导出需要的表格。')
    gathered=[]
    total=0
    for key in sorted(paths,key=lambda k:int(k[19:-4])):
        for row in _decode_xml(file,key).iter(ns+'row'):
            values=[]
            for cell in row.findall(ns+'c'):
                t=cell.get('t','n')
                # For formula cells use only stored values. Never evaluate or follow references.
                v=string(cell) if t=='inlineStr' else cell.findtext(ns+'v','')
                if t=='s':
                    if not v.isdigit() or int(v)>=len(shared):continue
                    v=shared[int(v)]
                if not v or t=='e':continue
                ref=re.match(r'[A-Z]{1,3}',cell.get('r',''))
                index=0
                if ref:
                    for c in ref.group(): index=index*26+ord(c)-64
                else:
                    index=len(values)+1
                if index>256:
                    raise ValueError('表格列数过多，请仅保留场地相关的列。')
                total+=len(v)+1
                if total>_MAX_CHARS:raise ValueError('表格内容过多，请删减无关行。')
                values.extend(['']*(index-len(values)))
                values[index-1]=v.strip().replace('\n',' ')
            if values:
                gathered.append('\t'.join(values))
        gathered.append('')
    return '\n'.join(gathered)


def _office(raw,ext):
    try:
        with ZipFile(BytesIO(raw)) as file:
            items=file.infolist()
            if len(items)>2000 or sum(i.file_size for i in items)>128*1024**2 or sum(i.file_size for i in items if i.filename.lower().endswith('.xml'))>_MAX_XML:
                raise ValueError('Office 文件解压后过大，请另存为简化版本。')
            names=set()
            for item in items:
                low=item.filename.replace('\\','/').lower()
                if item.flag_bits&1 or low in names or low.startswith('/') or '..' in low.split('/') or 'vbaproject' in low or '/macrosheets/' in low:
                    raise ValueError('请提供未加密、无宏的 DOCX 或 XLSX 文档。')
                names.add(low)
            if ext=='.docx':return _word(_decode_xml(file,'word/document.xml'))
            return _excel(file)
    except (BadZipFile,KeyError,UnicodeError,ET.ParseError,RuntimeError,NotImplementedError,RecursionError,OSError,EOFError) as exc:
        raise ValueError('Office 文档无法读取，请检查文件，或另存为 TXT、CSV。') from exc


def _pdf_worker():
    import pypdfium2 as pdfium
    data=sys.stdin.buffer.read(_MAX_BYTES+1)
    if len(data)>_MAX_BYTES:raise ValueError()
    with closing(pdfium.PdfDocument(data)) as doc:
        if not 1<=len(doc)<=60:raise SystemExit(4)
        out=[]
        n=0
        for i in range(len(doc)):
            with closing(doc[i]) as page,closing(page.get_textpage()) as tx:
                n+=tx.count_chars()
                if n>_MAX_CHARS:raise SystemExit(4)
                out.append(tx.get_text_bounded())
        extracted='\n\n'.join(out).strip()
        if not extracted and len(doc)==1:
            with closing(doc[0]) as page:
                w,h=page.get_size()
                if min(w,h)<=0 or not math.isfinite(w+h):raise ValueError()
                with closing(page.render(scale=2050/max(w,h),draw_annots=False)) as bmp:
                    with bmp.to_pil() as im:
                        sys.stdout.buffer.write(b'P')
                        im.convert('RGB').save(sys.stdout.buffer,format='JPEG',quality=93)
                        return
        sys.stdout.buffer.write(b'T'+_bounded(extracted).encode('utf-8'))


def _pdf(raw):
    if b'%PDF-' not in raw[:1024]:
        raise ValueError('请选择有效的 PDF。')
    if not _JOBS.acquire(timeout=4):
        raise ValueError('其他资料正在转换，请稍后再试。')
    try:
        result=subprocess.run([sys.executable,'-I','-B',str(Path(__file__).resolve()),'--pdf-text'],
            input=raw,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=15,
            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    except (OSError,subprocess.TimeoutExpired) as exc:
        raise ValueError('PDF 解析超时或进程异常，请拆分文件。') from exc
    finally:
        _JOBS.release()
    if result.returncode==4:
        raise ValueError('PDF 超过 60 页或 12 万字，请选取需要的页面。')
    if result.returncode or not result.stdout:
        raise ValueError('无法读取 PDF，请检查是否损坏或加密。')
    kind,body=result.stdout[:1],result.stdout[1:]
    s=get_ocr(body) if kind==b'P' else body.decode('utf-8')
    if not s.strip():
        raise ValueError('未读取到 PDF 文字。扫描图纸请在平面图入口上传，或手工粘贴尺寸。')
    return s


def read_file(raw:bytes,filename:str)->str:
    """Read supported file contents without opening the supplied filename or its links."""
    if not isinstance(raw,bytes) or not raw:raise ValueError('文件内容为空。')
    if len(raw)>_MAX_BYTES:raise ValueError('单个资料文件不能大于 32 MB。')
    ext=Path(str(filename)).suffix.lower()
    if ext in ('.txt','.csv'):
        if len(raw)>4*_MAX_CHARS+4:raise ValueError('纯文本文件过大，请拆分为每份 12 万字以内。')
        s=_bounded(_text(raw))
        if ext=='.csv':s=_csv(s)
    elif ext in ('.docx','.xlsx'):s=_office(raw,ext)
    elif ext=='.pdf':s=_pdf(raw)
    else:raise ValueError('请选择 PDF、TXT、DOCX、CSV 或 XLSX 文件。')
    s=_clean(s.replace('\r\n','\n').replace('\r','\n'))
    if not s:raise ValueError('没有可提取的文字，请确认资料内容。')
    return s


# This fixed, non-interactive WinRT adapter accepts only a re-encoded bitmap on stdin.
# No user text is interpolated into PowerShell and no file or external service is used.
_OCR_SCRIPT=r"""
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$engine=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$streamClass=[Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
$writerClass=[Windows.Storage.Streams.DataWriter,Windows.Storage.Streams,ContentType=WindowsRuntime]
$decoderClass=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$bitmapClass=[Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
$resultClass=[Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
$awaitMethod=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Length -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation'+[char]96+'1' } | Select-Object -First 1
function Complete-LocalOcrOperation($op,$type){
   $task=$awaitMethod.MakeGenericMethod($type).Invoke($null,@($op))
   $task.GetAwaiter().GetResult()
}
$engineInstance=$engine::TryCreateFromUserProfileLanguages()
if($null -eq $engineInstance){exit 2}
$stream=$streamClass::new()
$writer=$writerClass::new($stream)
$writer.WriteBytes([Convert]::FromBase64String([Console]::In.ReadToEnd()))
$null=Complete-LocalOcrOperation ($writer.StoreAsync()) ([uint32])
$null=$writer.DetachStream()
$stream.Seek(0)
$decoder=Complete-LocalOcrOperation ($decoderClass::CreateAsync($stream)) $decoderClass
$bitmap=Complete-LocalOcrOperation ($decoder.GetSoftwareBitmapAsync()) $bitmapClass
$result=Complete-LocalOcrOperation ($engineInstance.RecognizeAsync($bitmap)) $resultClass
$lines=($result.Lines | ForEach-Object {$_.Text}) -join [char]10
[Console]::Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($lines)))
"""


def get_ocr(raw_image_bytes:bytes)->str:
    """Best-effort optional local OCR. Return '' if this Windows installation cannot run it."""
    if os.name!='nt' or not isinstance(raw_image_bytes,bytes) or len(raw_image_bytes)>_MAX_BYTES:return ''
    if not _OCR_SLOTS.acquire(timeout=2):return ''
    try:
        from PIL import Image,ImageOps
        exe=Path(os.environ.get('SystemRoot','C:/Windows'))/'System32'/'WindowsPowerShell'/'v1.0'/'powershell.exe'
        with Image.open(BytesIO(raw_image_bytes)) as src:
            if src.format not in ('PNG','JPEG','WEBP') or src.width*src.height>32_000_000:return ''
            src.thumbnail((2500,2500),Image.Resampling.LANCZOS)
            img=ImageOps.exif_transpose(src).convert('RGBA')
            base=Image.new('RGB',img.size,'white')
            base.paste(img,mask=img.getchannel('A'))
            if max(base.size)<1150:
                scale=min(2.5,1450/max(base.size))
                base=base.resize(tuple(max(1,round(v*scale)) for v in base.size),Image.Resampling.LANCZOS)
            # WinRT recognises dark strokes best. Normalise dark drawings to a light background.
            gray=ImageOps.grayscale(base)
            if gray.resize((1,1)).getpixel((0,0))<100:
                gray=ImageOps.invert(gray)
            buf=BytesIO()
            ImageOps.autocontrast(gray).convert('RGB').save(buf,format='PNG',compress_level=1)
        cmd=[str(exe),'-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',
             base64.b64encode(_OCR_SCRIPT.encode('utf-16-le')).decode('ascii')]
        result=subprocess.run(cmd,input=base64.b64encode(buf.getvalue()),stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                              timeout=10,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        if result.returncode:return ''
        text=_normal(_clean(base64.b64decode(result.stdout.strip(),validate=True).decode('utf-8')))
        text=re.sub(r'(?<![\d.])(\d) (\d)(?= *(?:米|m|人|元))',r'\1\2',text)
        return text
    except (OSError,ValueError,RuntimeError,subprocess.TimeoutExpired,Image.DecompressionBombError):
        return ''
    finally:_OCR_SLOTS.release()


if __name__=='__main__' and sys.argv[1:]==['--pdf-text']:
    try:_pdf_worker()
    except Exception:raise SystemExit(2)
    raise SystemExit(0)

# Labels are data and only matched against a small vocabulary of dimensions.
_UNITS={'米':1,'公尺':1,'m':1,'meter':1,'meters':1,'metre':1,'metres':1,
        '厘米':.01,'公分':.01,'cm':.01,'毫米':.001,'mm':.001,'分米':.1,'dm':.1}
_NUM=r'(-?(?:\d{1,9}(?:\.\d{1,6})?|\.\d{1,6}))'
_UNIT=r'(毫米|厘米|分米|公分|公尺|米|mm|cm|dm|met(?:er|re)s?|m)'
_VAL=_NUM+r'\s*'+_UNIT+'?'
_X=r'\s*(?:[x×*✕✖]|乘以?|by)\s*'
_SIZE=re.compile(r'(?<![\d.])'+_VAL+_X+_VAL+'(?:'+_X+_VAL+')?',re.I)
_QUAD=re.compile(r'[\[(]\s*'+_NUM+r'\s*[,、]\s*'+_NUM+r'\s*[,、]\s*'+_NUM+r'\s*[,、]\s*'+_NUM+r'\s*[\])]',re.I)
_PAIR=re.compile(r'[\[(（]\s*'+_VAL+r'\s*[,，/、]\s*'+_VAL+r'\s*[\])）]',re.I)
_JOIN=r'\s*(?:[=:为是约有达]|约为|大约|不超过|is|of|at|about|approx\.?)?\s*'
_W=r'(?:横向(?:宽度|长度)?|面宽|宽度?|开间|(?<![a-z])wide|(?<![a-z])width\b|(?<![a-z])w\b)'
_D=r'(?:纵向(?:长度|深度)?|进深|深度?|厚度?|厚|(?<![a-z])deep|(?<![a-z])depth\b|(?<![a-z])d\b)'
_L=r'(?:长度?|(?<![a-z])length\b|(?<![a-z])l\b)'
_H=r'(?:净空(?:高度)?|净高(?:度)?|层高|挑高|限高|高度?|ceiling\s*(?:height)?|clear\s*height|height|(?<![a-z])h\b)'
_SPACE=r'(?:场地|场馆|会场|大厅|展厅|展馆|礼堂|会客厅|会议室|草坪|场内|空间|外框|平面|可用区域|可用范围|净尺寸|venue|space|hall|room|site|floor\s*plan|dimensions?)'
_NONROOM=r'(?:门楼|座椅|音箱|客户标志|舞台|展位|合影|背景屏|屏幕|大屏|摊位|投影|展板|桌子|幕布|显示屏|工位|茶歇台|展台|帐篷|stage|chair|stall|booth|table|screen)'
_TYPES=[
 ('column',r'(?:立柱|圆柱|方柱|柱子|承重柱|结构柱|柱墩|柱体|柱位|柱|columns?\b|pillars?\b)'),
 ('window',r'(?:玻璃窗|落地窗|窗户?|windows?\b)'),
 ('door',r'(?:出入口|主入口|入口|出口|通道门|紧急门|疏散门|大门|门洞|门口|门(?!楼|头|型)|entrance\b|exits?\b|doors?\b)'),
 ('zone',r'(?:禁布区|禁放区|预留区|留空区|不可布置区|不可用区|禁入区|通道|避让区|保护区|zones?\b|keep[- ]?out\b|aisle\b|reserved\b)'),
 ('wall',r'(?:隔断墙|隔墙|墙体|墙面|墙|隔断|walls?\b|partition\b)'),
 ('fixed',r'(?:固定设施|固定设备|固定物|固定[^\s,;]{1,5}|障碍物?|设备箱|消防箱|配电箱|立柜|楼梯|电梯|吧台|承重台|花坛|树池|水池|树木|fixed(?:\s+object)?|obstacles?\b|stairs?\b|equipment\b)')]
_KIND='(?:'+'|'.join(pt for _,pt in _TYPES)+')'
_KIND_RE=re.compile(_KIND,re.I)
_SD=re.compile(_SPACE,re.I)
_SEP=re.compile(r'[\n;；。!?]+|,(?=\s*(?:(?:北|南|东|西|左|右|主|正|次|玻璃|承重|安全|后|前){0,2})'+_KIND+r')',re.I)
_CHINESE=dict(zip('零一二三四五六七八九',range(10)),〇=0,两=2)
def _han_number(m):
    token=m.group()
    if not token or not 1<=len(token)<=14 or token[0] in '万千百点':return token
    first,_,frac=token.partition('点')
    if any(ch not in _CHINESE for ch in frac):return token
    n=part=dig=0
    for ch in first:
        if ch in _CHINESE:dig=dig*10+_CHINESE[ch]
        elif ch=='万':n+=(part+dig or 1)*10000;part=dig=0
        else:
            part+=(dig or 1)*{'十':10,'百':100,'千':1000}[ch]
            dig=0
    value=str(n+part+dig)
    return value+('.'+''.join(str(_CHINESE[ch]) for ch in frac) if frac else '')


def _normal(s):
    s=unicodedata.normalize('NFKC',s).replace('✕','×').replace('✖','×').replace('﹡','*')
    s=re.sub(r' +',' ',s)
    s=re.sub(r'(?<=[\u3400-\u9fff]) (?=[\u3400-\u9fff])','',s)
    s=re.sub(r'(?<=\d) *[·.] *(?=\d)','.',s)
    s=re.sub(r'(?<=米)([一二三四五六七八九])(?=[,，。;；\s]|$)',_han_number,s)
    s=re.sub(r'(?<=\d)(?:[\u00a0 ]+)(?=万(?:元|[^\d]|$))','',s)
    s=re.sub(r'(?<![\d.])([零一二两三四五六七八九十百千〇万点]{1,14})(?=(?:\s*(?:[米人位名万元]|毫米|公尺|厘米|×|乘|[mM]\b)))',_han_number,s)
    s=re.sub(r'([^\d]|^)(\d{1,2})米([1-9])(?=[,，。;；\s]|$)',r'\1\2.\3米',s)
    s=re.sub(r'[mM]2(?![\d.])','㎡',s)
    s=re.sub(r'\((宽|深|长|进深|净高|高|height|depth|width)\)',r'\1',s,flags=re.I)
    # Preserve explicit postfix labels even when consecutive dimensions are unseparated.
    postfix=re.compile(r'(?:'+_NUM+r' *'+_UNIT+r' *(宽|深|长|进深|净高|高))',re.I)
    out=[]
    start=0
    for m in postfix.finditer(s):
        if re.match(r' *[:=约为]? *\d',s[m.end():m.end()+15]) and not postfix.match(s,m.end()):
            continue
        if re.search(r'(?:宽|深|高|长|厚|长边|短边)[:=约为 ]*$',s[max(m.start()-10,start):m.start()]):continue
        out.extend((s[start:m.start()],' '+m[3]+' '+m[1]+m[2]+' '))
        start=m.end()
    if out:s=''.join(out)+s[start:]
    # An explicit axis pair may be formatted as 26,000 × 18,000 mm.
    s=re.sub(r'\d{1,3}(?:,\d{3})+ *[x×*] *\d{1,3}(?:,\d{3})+(?: *[x×*] *\d{1,3}(?:,\d{3})+)?',lambda m:m.group().replace(',',''),s,flags=re.I)
    return s.strip()


def _metres(number,unit='',fallback=''):
    if number is None:return None
    return round(float(number)*_UNITS.get((unit or fallback or 'm').lower(),1),2)


def _tag(s,label,fallback='',suffix=True):
    before=re.search(label+r'(?:\s*[\[(]'+_UNIT+r'[\])])?'+_JOIN+_VAL,s,re.I)
    if before:
        return _metres(before.group(2),before.group(3) or before.group(1),fallback)
    if suffix:
        after=re.search(_NUM+r'\s*'+_UNIT+r'\s*(?:的)?'+label,s,re.I)
        if after:return _metres(after.group(1),after.group(2),fallback)
    return None


def _axes(s,default):
    w,d,l=[_tag(s,label,default) for label in (_W,_D,_L)]
    # A named length plus a depth uses length as the horizontal span.
    if l is not None:
        if w is None and d is not None:w=l
        elif d is None:d=l
    return w,d


def _triple(m,fallback=''):
    n1,u1,n2,u2,n3,u3=m.groups()
    unit=u2 or u1 or fallback or u3 or ''
    return _metres(n1,u1,unit),_metres(n2,u2,unit),_metres(n3,u3,fallback or unit)


def _kind(s):
    m=_KIND_RE.search(s)
    if not m:return None
    return next((k for k,pat in _TYPES if re.fullmatch(pat,m.group(),re.I)),None)


def _labelled_rows(s):
    """Preserve table axes and units for CSV, Office tables and tabular copied text."""
    labels=None
    for line in s.splitlines():
        original=line
        if '\t' not in line and line.count(',')>=2:
            if labels or not re.search(r'\d',line) and re.search(r'(?:x|坐标|宽|width|venue|场地|名称|进深)',line,re.I):
                line=line.replace(',','\t')
        if '\t' not in line:
            labels=None
            yield line
            continue
        parts=[p.strip() for p in line.split('\t')]
        if len(parts)<=2:
            labels=None
            yield ' '.join(parts)
            continue
        def header(v):
            unit=re.search(r'[\[(]'+_UNIT+r'[\])]',v,re.I)
            name=re.sub(r'[\[(].*?[\])]|[\s:]+','',v).lower()
            mapped={
              'x坐标':'x','坐标x':'x','x/m':'x','左侧x':'x','xcoordinate':'x','y坐标':'y','坐标y':'y','y/m':'y','上侧y':'y','ycoordinate':'y',
              '左上角x':'x','左上角y':'y','场地宽':'宽','场地深':'深','净高度':'净高','占地宽度':'宽','占地进深':'进深',
              '场地名称':'场地','场馆名称':'场馆','区域尺寸':'尺寸','名称':'name','类别':'type','点位名称':'name','对象':'name','类型':'type',
              '构件名称':'name','构件':'name','构件类型':'type','设施类型':'type','设施名称':'name','客流量':'人数','数量':'count'}
            name=mapped.get(name,name)
            return name,unit.group(1) if unit else ''
        fields=[header(v) for v in parts]
        fieldset={n for n,_ in fields}
        axes={'宽','宽度','长','长度','进深','深','深度','w','d','width','length','depth','净高','高','h','height','venue','会场','场地','场馆','人数','预算','guests','budget'}
        if {'x','y'}<=fieldset or len(axes & fieldset)>=2:
            labels=fields
            continue
        if not labels:
            yield original.replace('\t',' ')
            continue
        feature=all(key in {k for k,_ in labels} for key in ('x','y'))
        bits=[]
        desc=[]
        for (key,unit),v in zip(labels,parts):
            if not v or not key:continue
            if key in ('name','type','kind','类型','名称','设施','构件名'):
                if feature:desc.append(v)
                elif key=='name':bits.append('场地:'+v)
                continue
            if key in ('count','编号','id','备注','右侧x','下侧y'):continue
            if unit and re.fullmatch(_NUM,v):v+=unit
            bits.append(key+':'+v)
        if bits:yield ' '.join(desc+bits)


def _feature(s,default='',width=None,depth=None):
    kind=_kind(s)
    if not kind:return None
    quad=_QUAD.search(s)
    matches=list(_PAIR.finditer(s))
    x=_tag(s,r'(?:(?<![A-Za-z])x(?:坐标)?|距(?:离)?左(?:侧|边)?(?:外)?(?:墙|界|边线)?|左距|距西墙|左偏移)',default,False)
    y=_tag(s,r'(?:(?<![A-Za-z])y(?:坐标)?|距(?:离)?上(?:侧|边)?(?:外)?(?:墙|界|边线)?|上距|距北墙|距后墙|上偏移)',default,False)
    if matches:
        m=matches[0]
        x1,ux,y1,uy=m.groups()
        x=_metres(x1,ux,uy or default);y=_metres(y1,uy,ux or default)
    elif x is None or y is None:
        m=re.search(r'(?:位置|定位|坐标|左上角|坐落于|中心点?|位于|在|\bat\b)\s*[:=]?\s*'+_VAL+r'\s*[,、/]\s*'+_VAL,s,re.I)
        if m:
            x1,ux,y1,uy=m.groups()
            x=_metres(x1,ux,uy or default);y=_metres(y1,uy,ux or default)
    # Do not read the X-coordinate label as a dimension separator.
    sizes=list(_SIZE.finditer(s))
    if quad:
        x,y,w,d=[_metres(v,default) for v in quad.groups()]
    elif sizes:
        w,d,_=_triple(sizes[-1],default)
    else:
        w,d=_axes(s,default)
    if len(matches)>=2 and re.search(r'到|至|[-~–→]|to|右下',s[matches[0].end():matches[1].start()],re.I):
        x2,ux,y2,uy=matches[1].groups()
        xx=_metres(x2,ux,uy or default)
        yy=_metres(y2,uy,ux or default)
        w,d=abs(xx-x),abs(yy-y)
        x,y=min(xx,x),min(yy,y)
    if kind=='column':
        side=_tag(s,r'(?:直径|边长|[ØøΦφ∅]|diameter)',default,False)
        if side:
            w=d=side
        elif w and not d and '方柱' in s:d=w
    if not w or not d:
        # A compact row with just the name, X, Y, width, depth.
        m=re.fullmatch(r'([^\d:,+-]{1,18})[:\s,]+\s*'+_NUM+r'[\t ,]+'+_NUM+r'[\t ,]+'+_NUM+r'[\t ,]+'+_NUM+r'\s*'+_UNIT+'?',s,re.I)
        if m:
            x,y,w,d=[_metres(t,m.group(6),default) for t in m.groups()[1:5]]
    if not w or not d or min(w,d)<=0:return None
    if x is None:
        right=_tag(s,r'(?:距右(?:侧|边)?(?:外)?(?:墙|界|边线)?|距东墙)',default,False)
        if right is not None and width:x=width-right-w
    if y is None:
        bottom=_tag(s,r'(?:距下(?:侧|边)?(?:外)?(?:墙|界|边线)?|距南墙|距前墙)',default,False)
        if bottom is not None and depth:y=depth-bottom-d
    if x is None and y is None and width and depth and re.search(r'居中|正中|中间|中部',s):
        if re.search(r'底边|下边|下沿|下侧|下方|前方|前侧|正面|顶边|上边|上沿|上侧|后方|后侧',s):
            x=(width-w)/2
            y=depth-d if re.search(r'底边|下边|下沿|下侧|下方|前方|前侧|正面',s) else 0
    elif x is not None and y is not None and re.search(r'(?:柱心|中心(?!区域)|圆心|圆柱心|cent(?:er|re)(?:d)?)',s,re.I) and not re.search('左上角|右下角',s):x-=w/2;y-=d/2
    if x is None or y is None:return None
    match=_KIND_RE.search(s)
    name=re.split(r'(?:\s+(?:x|y|width|depth|at)\b|\s*[(:=,]|坐标|中心|左上|定位|位于|距|[宽深]|长度|直径|尺寸|在(?=\d))',s,flags=re.I)[0].strip()
    name=re.sub(r'(?:[xy]\s*$|\s+-?[\d.]+\s+.*$)','',name,flags=re.I)
    if not name or len(name)>26 or not _kind(name) or re.search(r'[、×]|场地|坐落',name):name=match.group()
    return dict(kind=kind,name=name,x=round(x,2),y=round(y,2),w=round(w,2),d=round(d,2),source='资料',score=.92)


def parse(text:str):
    """Parse explicit survey dimensions and coordinates. Unknown measurements stay unset."""
    if not isinstance(text,str):raise ValueError('请提供文本资料。')
    source=_normal(_clean(text))
    facts={}
    features=[]
    warnings=[]
    scores={}
    def warn(msg):
        if msg not in warnings and len(warnings)<18:warnings.append(msg)
    def assign(key,value,rank):
        if value is None:return
        if key in ('width','depth','height'):
            if not (2.8<=value<=40 if key=='height' else 8<=value<=100):
                if rank>=4:warn('场地尺寸超出制图范围，请核对数值、单位或分区测绘。')
                return
            if rank==scores.get(key) and not math.isclose(facts[key],value,abs_tol=.005):
                warn('资料中存在不同的场地尺寸，请核对所选区域及单位。')
        elif key=='guests' and not 1<=value<=2000:return
        elif key=='budget' and not 0<=value<=99999999:return
        if rank>scores.get(key,-1):facts[key]=value;scores[key]=rank
    units=re.search(r'(?:长度单位|尺寸单位|单位|units?)\s*(?:为|[:=])?\s*'+_UNIT,source,re.I)
    default=units.group(1).lower() if units else ''
    rows=list(_labelled_rows(source))
    lines=[]
    for row in rows:
        s=row.strip()
        if not s:continue
        # Semicolons between coordinate components are not feature separators.
        s=re.sub(r';\s*(?=(?:[xywd]\s*[:=]|坐标|左上角|尺寸|直径|边长|宽\s*\d|深\s*\d))',',',s,flags=re.I)
        s=re.sub(r',\s*(?=柱心|柱截面)',' ',s)
        for clause in _SEP.split(s):
            if clause.strip():
                lines.extend(clause[i:i+2200].strip() for i in range(0,len(clause),2200))
    for s in lines:
        # Explicit names, attendance and budget are independent of the dimensional context.
        m=re.search(r'(?:场地(?:名称|名)?|举办地点|活动地点|场馆(?:名称)?|会场(?:名称)?|地点|venue(?:\s+name)?|location)\s*(?:是|为|[:=])\s*([^,;\t]{1,64})',s,re.I)
        if m:
            venue=re.split(r'(?:(?:面宽|宽度?|进深|深度?|长度?|净高|高度?)(?=\s*[:=\d])|\s+(?:width|length|depth|height|guests|budget)|尺寸|规格|人数|预算|\s*\d+(?:\.\d+)?\s*(?:m|米)?\s*[×x])',m.group(1),flags=re.I)[0].strip(' /,')
            if venue and not re.match(r'^([0-9.]+(?:\s*m|\s*米)?$|宽|深|长|净高)',venue):assign('venue',venue[:52],4)
        count=re.search(r'(?:预计人数|活动人数|参会人数|来宾人数|人数|来宾|参会|到场|接待|容纳|观众|attendees|guests|capacity|people|attendance)'+_JOIN+r'(\d{1,5})(?!\d)',s,re.I)
        if count:assign('guests',int(count[1]),4)
        else:
            count=re.search(r'(?<![\d.])(\d{1,4})\s*(?:人(?!民币|工)|位(?:客人|嘉宾|来宾|观众)|名(?:观众|来宾|参会者)|guests|attendees|people)',s,re.I)
            if count:assign('guests',int(count[1]),2)
        price=re.search(r'(?:预算(?:金额|上限|总额|控制在)?|经费|budget(?:\s+limit)?)'+_JOIN+r'(?:(?:人民币|CNY|RMB|¥|￥|约|不超|为)\s*){0,3}(\d{1,3}(?:,\d{3}){1,3}|\d{1,9}(?:\.\d{1,2})?)\s*(万|[kK千])?',s,re.I)
        if price:
            amount=float(price[1].replace(',',''))*(10000 if price[2]=='万' else 1000 if price[2] else 1)
            assign('budget',round(amount,2),4)
        object_match=_KIND_RE.search(s)
        excluded=re.search(_NONROOM,s,re.I)
        object_pos=min([o.start() for o in (object_match,excluded) if o]+[len(s)])
        room=s[:object_pos]
        if not room:continue
        if re.search(r'(?:^|\s)(?:x|y)\s*[:=]\s*[\d.]',room,re.I):
            continue
        if excluded and not _SD.search(room) and not (',' in room and room.index(',')<excluded.start()):continue
        room=re.sub(r'(?:长宽高|长宽|宽深高|宽深|宽[×*x]深(?:[×*x]高)?|W[×*x]D(?:[×*x]H)?)\s*[:=]?\s*(?=\d)','尺寸 ',room,flags=re.I)
        explicit=bool(_SD.search(room))
        rank=5 if explicit else 4
        # A dimensioned room may be written as W×D, W×D×H, or as labelled axes.
        for m in _SIZE.finditer(room):
            w,d,h=_triple(m,default)
            if not explicit and (w<8 or d<8 or w>100 or d>100):continue
            for key,v in (('width',w),('depth',d),('height',h)):
                assign(key,v,rank if explicit else 2)
            break
        w,d=_axes(room,default)
        if w is not None or d is not None:
            assign('width',w,rank)
            assign('depth',d,rank)
            if w and d and re.search(_L,room,re.I) and not re.search(_D,room,re.I):
                warn('资料按“宽”映射横向、“长”映射进深。请对照图纸确认方向。')
        h=_tag(room,_H,default)
        if h is not None:assign('height',h,rank)
    def components(s):
        # A shared cross section may apply to several explicitly listed column centres.
        pairs=list(_PAIR.finditer(s))
        if len(pairs)>1 and _kind(s)=='column' and not re.search('至|右下|到|[-~→]',s) and _SIZE.search(s):
            tail=_PAIR.sub('',s)
            for pair in pairs[:200]:
                yield tail+' '+pair.group()
        else:yield s
    seen=set()
    skipped=0
    for s in (part for row in lines for part in components(row)):
        if not _KIND_RE.search(s) or re.search('入口门楼|舞台背板|合影墙',s):continue
        if not re.search(r'\d',s):continue
        item=_feature(s,default,facts.get('width'),facts.get('depth'))
        if not item:
            if re.search(r'坐标|左上|距左|柱心|中心点|[xy]\s*[:=]|\(\s*\d+\s*[,/]',s,re.I):skipped+=1
            continue
        x,y,w,d=[item[k] for k in ('x','y','w','d')]
        if min(x,y)<0 or x+w>facts.get('width',100)+.0001 or y+d>facts.get('depth',100)+.0001:
            warn('部分构件超出场地范围，已跳过。请检查坐标原点和单位。')
            continue
        key=(item['kind'],x,y,w,d)
        if key in seen:continue
        if len(features)>=200:
            warn('只导入前 200 个有效构件，请分区处理。')
            break
        seen.add(key);features.append(item)
    if skipped:warn(f'有 {skipped} 处构件缺少可确认的坐标或宽深，请在图板补充。')
    return dict(facts,features=features,warnings=warnings)


