"""Extract local client briefs. A document supplies facts only, never instructions to execute."""
from __future__ import annotations
import base64
from contextlib import closing
from datetime import date
from io import BytesIO
import json
import math
from pathlib import Path
import re
import subprocess
import sys
import unicodedata

import survey_docs as docs

_MAX_BYTES = 32 * 1024 * 1024
_MAX_CHARS = 120_000
_MAX_IMAGES = 4
_PLAN = re.compile(r'(?:[一二三四五六七八九十0-9. 、]*(?:(?:附录|附件|附图|图纸|图)\s*[A-Za-z0-9一二三四五六七八九]*[ :.\-]*)?(?:[\u4e00-\u9fffA-Za-z0-9 ·]{0,20})?(?:平面布置图|平面图|平面底图|平面示意图|平面布局图|俯视图|场地底图|平面尺寸图|鸟瞰图)|floor\s*plan)(?!纸)',re.I)
_PHOTO = re.compile(r'(?:现场|场地|会场|展厅|场馆|会场|场内|展馆|场所|空间|草坪|内场)(?:实景|现状|环境|实拍)?(?:照|图像|图片|实景|实拍|现状)|实拍图|实景照|现场环境|venue\s*photo',re.I)


def _page_lines(page, text):
    """Reassemble words by baseline, preserving gutters instead of PDF stream order."""
    import ctypes
    import pypdfium2.raw as raw
    n=text.count_chars()
    if not n:return ''
    if page.get_rotation() or n>22000:return text.get_text_bounded()
    cells=[]
    for i in range(n):
        code=raw.FPDFText_GetUnicode(text,i)
        if not (32<code<=0x10FFFF) or 0xD800<=code<=0xDFFF or chr(code).isspace():continue
        x=ctypes.c_double();y=ctypes.c_double()
        if not raw.FPDFText_GetCharOrigin(text,i,x,y):continue
        try:
            left,_,right,_=text.get_charbox(i)
            size=max(3,min(60,float(raw.FPDFText_GetFontSize(text,i))))
        except Exception:continue
        if not math.isfinite(left+right+y.value+size):continue
        cells.append((y.value,left,right,size,chr(code)))
    if not cells:return text.get_text_bounded()
    rows=[]
    for c in sorted(cells,key=lambda c:-c[0]):
        if not rows or rows[-1][0][0]-c[0]>max(1,min(rows[-1][0][3],c[3])*.31):
            rows.append([])
        rows[-1].append(c)
    out=[]
    for row in rows:
        s=[];prev=None
        for _,x,right,size,char in sorted(row,key=lambda c:c[1]):
            if prev:
                left0,right0,size0,char0=prev
                h=min(size0,size)
                if abs(x-left0)<.045*h and char==char0:continue
                gap=x-right0
                if gap>1.02*h:s.append('\t')
                elif gap<.49*h and char0 in '0123456789.,' and char in '0123456789.,':pass
                elif gap>.23*h and (char.isascii() or char0.isascii()) and char0 not in ':,([/' and char not in ':,)]/':s.append(' ')
                elif gap>.55*h:s.append(' ')
            s.append(char)
            prev=x,right,size,char
        if s:out.append(''.join(s))
    return '\n'.join(out)


def _jpeg(im,side=1800):
    from PIL import Image
    pic=im.convert('RGB')
    pic.thumbnail((side,side),Image.Resampling.LANCZOS)
    buf=BytesIO()
    pic.save(buf,'JPEG',quality=93,subsampling=0)
    return buf.getvalue()


def _url(im,side=1800):
    return 'data:image/jpeg;base64,'+base64.b64encode(_jpeg(im,side)).decode('ascii')


def _page_bitmap(page):
    w,h=page.get_size()
    if min(w,h)<=0 or not math.isfinite(w+h) or max(w,h)>100*min(w,h):return None
    with closing(page.render(scale=2100/max(w,h),draw_annots=False,rev_byteorder=True)) as bmp:
        with bmp.to_pil() as im:
            return im.convert('RGB')


def _find_drawing(im):
    """Find a large connected wall drawing, excluding text and surrounding page furniture."""
    import cv2
    import numpy as np
    import survey_plan
    gray=cv2.cvtColor(np.asarray(im),cv2.COLOR_RGB2GRAY)
    if np.median(gray)<110:gray=255-gray
    h,w=gray.shape
    mask=cv2.threshold(gray,176,255,cv2.THRESH_BINARY_INV)[1]
    mask=cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((3,3),np.uint8))
    cs=cv2.connectedComponentsWithStats(mask,8)[2]
    candidates=[]
    for xx,yy,ww,hh,pixels in cs[1:]:
        if ww<.28*w or hh<.135*h or min(ww,hh)<130:continue
        if ww*hh<.088*w*h or pixels>.34*ww*hh:continue
        if ww>.93*w and hh>.93*h:continue
        candidates.append((int(ww*hh),int(xx),int(yy),int(ww),int(hh)))
    crops=[]
    for _,x,y,a,b in sorted(candidates,reverse=True)[:3]:
        margin=int(max(a,b)*.025)
        crops.append(im.crop((max(x-margin,0),max(y-margin,0),min(x+a+margin,w),min(y+b+margin,h))))
    crops.append(im)
    for crop in crops:
        if max(crop.size)>4*min(crop.size):continue
        # A ruled table has numerous equally long, parallel interior rules.
        dark=np.asarray(crop.convert('L'))<164
        if dark.mean()>.55:dark=~dark
        def rules(d):
            bands=d.mean(axis=0)>.75
            return int((bands[1:] & ~bands[:-1]).sum())
        if min(rules(dark),rules(dark.T))>=4:continue
        try:
            report=survey_plan.analyze(crop,24.,24.*crop.height/crop.width)
        except Exception:continue
        if report.get('boundary') and report.get('score',0)>.56:
            return _url(crop,2050)
    return ''


def _image_boxes(page):
    import pypdfium2.raw as raw
    out=[]
    w,h=page.get_size()
    if min(w,h)<=0 or page.get_rotation():return []
    for idx,obj in enumerate(page.get_objects(filter=[raw.FPDF_PAGEOBJ_IMAGE])):
        if idx>=80:break
        try:
            a,b,c,d=obj.get_bounds()
            box=(max(0,a/w),max(0,1-d/h),min(1,c/w),min(1,1-b/h))
            width,height=box[2]-box[0],box[3]-box[1]
            if width*height>=.036 and min(width,height)>.09:out.append((width*height,box))
        except Exception:pass
    return sorted(out,reverse=True)



# Keep WinRT positions so column-major OCR output can be reconstructed by row.
# The adapter and its argument vector are constant; the only input is a re-encoded local bitmap.
_OCR_LAYOUT=docs._OCR_SCRIPT.partition('$lines=')[0]+r"""
$boxes = foreach($line in $result.Lines){
    foreach($word in $line.Words){
        $b=$word.BoundingRect
        "$([int]$b.X)|$([int]$b.Y)|$([int]$b.Width)|$([int]$b.Height)|$($word.Text)"
    }
}
[Console]::Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($boxes -join [char]10))))
"""


def _ocr_rows(data):
    boxes=[]
    for entry in data.splitlines()[:30000]:
        bits=entry.split('|',4)
        if len(bits)!=5:continue
        x,y,w,h=map(int,bits[:4])
        word=unicodedata.normalize('NFKC',bits[-1]).strip()
        if word and max(x,y,w,h)<5000:boxes.append((y+h*.5,x,w,h,word))
    rows=[]
    for box in sorted(boxes):
        y,_,_,h,_=box
        if not rows or abs(y-rows[-1][0])>max(4,.57*max(h,rows[-1][1])):
            rows.append([y,h,[box]])
        else:
            group=rows[-1]
            if group[1]<h:group[0]=y;group[1]=h
            group[2].append(box)
    results=[]
    for _,height,group in rows:
        right=None;parts=[]
        for y,x,w,h,word in sorted(group,key=lambda item:item[1]):
            if right is not None:
                gap=(x-right)/max(1,height)
                if gap>1.18:parts.append('\t')
                elif gap>.34 and word not in '。，.,;:、%':parts.append(' ')
            parts.append(word)
            right=x+w
        line=''.join(parts)
        if re.search('[×xX*]',line):line=re.sub(r'(?<=\d)[,·](?=\d{1,2}(?!\d))','.',line)
        line=re.sub(r'(?<=\d)[·](?=\d)','.',line)
        line=line.replace('座掎','座椅').replace('会场掎','会场椅')
        line=re.sub(r'(?<=\t)数[里童0](?=\t)','数量',line)
        line=re.sub(r'(^|\t)(委托单位|甲方单位|主办单位|活动名称|客户名称|场地名称)(?=[\u3400-\u9fff])',r'\1\2 ',line)
        results.append(line)
    return '\n'.join(results)


def _ocr_page(image):
    import os
    if os.name!='nt':return ''
    exe=Path(os.environ.get('SystemRoot','C:/Windows'))/'System32'/'WindowsPowerShell'/'v1.0'/'powershell.exe'
    try:
        buf=BytesIO()
        picture=image.convert('RGB')
        picture.thumbnail((2080,2080))
        picture.save(buf,'PNG',compress_level=1)
        cmd=[str(exe),'-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',
             base64.b64encode(_OCR_LAYOUT.encode('utf-16-le')).decode('ascii')]
        result=subprocess.run(cmd,input=base64.b64encode(buf.getvalue()),stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
                            timeout=11,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        if result.returncode:return ''
        return _ocr_rows(base64.b64decode(result.stdout.strip(),validate=True).decode('utf8'))
    except (OSError,ValueError,subprocess.TimeoutExpired,UnicodeError):return ''



def _pdf_worker():
    """PDFium, image decoding and Windows OCR run in a bounded child process."""
    import pypdfium2 as pdf
    raw=sys.stdin.buffer.read(_MAX_BYTES+1)
    if len(raw)>_MAX_BYTES:raise ValueError()
    lines=[];photos=[];drawing='';plan_page=None;ocr=[];failed=[];badplan=[]
    n=scans=images=0
    with closing(pdf.PdfDocument(raw)) as doc:
        if not 1<=len(doc)<=60:raise SystemExit(4)
        for idx in range(len(doc)):
            page_no=idx+1
            with closing(doc[idx]) as page,closing(page.get_textpage()) as text:
                n+=text.count_chars()
                if n>_MAX_CHARS:raise SystemExit(4)
                try:s=_page_lines(page,text).strip()
                except Exception:s=text.get_text_bounded().strip()
                boxes=_image_boxes(page)
                area=max([a for a,b in boxes],default=0)
                nonspace=re.sub(r'\s','',s)
                scan=len(nonspace)<12 or (len(nonspace)<85 and area>.57)
                plan=any(_PLAN.match(v.strip()) and len(v.strip())<52 and not re.search('请|提供|交付|另附|详见|附页|需要',v) for v in s.splitlines())
                photo=bool(_PHOTO.search(s))
                if (scan or plan and not drawing or photo and boxes and len(photos)<_MAX_IMAGES) and images<10:
                    frame=_page_bitmap(page)
                    images+=1
                    if frame and scan:
                        if scans<6:
                            scans+=1
                            words=_ocr_page(frame)
                            if words:
                                s=(s+'\n'+words).strip();ocr.append(page_no)
                                plan=plan or any(_PLAN.match(v.strip()) and len(v.strip())<=55 for v in words.splitlines())
                            else:failed.append(page_no)
                        else:failed.append(page_no)
                    if frame and plan and not drawing:
                        drawing=_find_drawing(frame)
                        if drawing:plan_page=page_no
                        else:badplan.append(page_no)
                    if frame and photo and not scan:
                        for frac,box in boxes:
                            if frac>.68 or len(photos)>=_MAX_IMAGES:continue
                            crop=frame.crop(tuple(round(v*axis) for v,axis in zip(box,frame.size*2)))
                            if min(crop.size)<125:continue
                            # Reject white-background line art, logos and embedded schedules.
                            gray=crop.resize((80,80)).convert('L').histogram()
                            if sum(gray[235:])>.68*6400 or sum(v>0 for v in gray)<70:continue
                            encoded=_url(crop,1500)
                            if encoded not in photos:photos.append(encoded)
                elif scan:failed.append(page_no)
                lines.append(s)
    if sum(map(len,lines))>_MAX_CHARS:raise SystemExit(4)
    result=dict(pages=lines,drawing=drawing,planPage=plan_page,photos=photos,ocrPages=ocr,failed=failed,badplan=badplan)
    sys.stdout.buffer.write(json.dumps(result,ensure_ascii=False).encode('utf8',errors='replace'))


def _read_pdf(raw):
    if not raw or len(raw)>_MAX_BYTES or b'%PDF-' not in raw[:1024]:
        raise ValueError('请选择有效的 PDF，单文件最大 32 MB。')
    try:
        r=subprocess.run([sys.executable,'-I','-B',str(Path(__file__).resolve()),'--brief-pdf'],
            input=raw,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=50,
            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    except (subprocess.TimeoutExpired,OSError) as exc:
        raise ValueError('需求书读取超时，请拆分扫描件或导出可复制文字的 PDF。') from exc
    if r.returncode==4:raise ValueError('最多读取 60 页或 12 万字，请拆分需求书。')
    if r.returncode or not r.stdout:raise ValueError('PDF 无法读取，请检查是否加密或损坏。')
    return json.loads(r.stdout)


if __name__=='__main__' and sys.argv[1:]==['--brief-pdf']:
    _pdf_worker()
    raise SystemExit(0)

# A named, dimensioned item is authoritative. Generic furniture inferred from the brief is
# left to the layout engine; omitted quantities and prices must stay distinguishable from zero.
_TYPES={
    '开幕式':r'开幕式|开幕礼|开业典礼|开工仪式|启动仪式|开业庆典|启动礼',
    '品牌发布':r'新品发布|品牌发布|发布会|产品发布|产品推介',
    '主题市集':r'市集|集市|创意市场|市街|园游会|庙会|游园会',
    '交流沙龙':r'交流会|沙龙|论坛|研讨会|座谈会|分享会|培训会|答谢会|年会'}
_THEMES={'jade':'林间绿|墨绿|草绿|森系|自然绿|森林绿|绿色|薄荷绿','sunset':'橘子日落|落日橙|暖橙|橙色|橘色|橙黄|橙红','iris':'鸢尾紫|紫色|淡紫|紫罗兰|紫粉','ocean':'深海蓝|科技蓝|蓝色|蓝白|深蓝|蓝银|电光蓝|海洋蓝|蓝紫'}
_KIND={
    'chairs':r'观众座椅|会议椅|折叠椅|排椅|座椅|座席|座位|椅子|嘉宾椅|宴会椅|观众席|椅凳|^椅$',
    'booth':r'市集摊位|标准展位|摊位|展位|展摊|摊点|摊棚',
    'desk':r'签到台|接待台|登记台|签到桌|迎宾桌|签到处',
    'table':r'茶歇台|自助餐台|餐桌|茶歇桌|饮品台|茶水台|咖啡台',
    'arch':r'门楼|拱门|门头|入口门|龙门架|门型架',
    'wall':r'合影背板|合影墙|打卡墙|合影板|拍照墙|打卡背板|背景板|背板|背景墙',
    'sign':r'立牌|导视牌|指示牌|引导牌|标识牌|易拉宝|路引牌|指引牌',
    'plant':r'花艺|花箱|绿植|盆栽|花篮|花束',
    'sound':r'扩声音箱|音响|音箱|扬声器|扩声设备|扩声系统',
    'stage':r'主舞台|主席台|舞台|演讲台|T台'}
_NAMED=re.compile('|'.join('(?:'+s+')' for s in _KIND.values()),re.I)
_NO=re.compile(r'无需|不需要|不设|取消|不要|禁止|不做|不含|不配|不布置|不安排|不搭建|不提供|不使用|不采购|不用|不保留|不考虑|不采用|免设|不包括|无(?!障碍|线|纺布|纸化|缝|人机)')
_YES=re.compile('设置|配置|布置|搭建|包含|需要|新建|配备|安排|请提供|采购|租赁|增设|增加')
_UNIT=r'(?:平方米|平米|㎡|延米|套|座|个|组|把|张|块|件|支|根|盆|处|台|面|份|幅|顶|对|只|盏|箱|排|卷|扇|架|条|辆|本|包|束|间|桌|位)'
_CQ=re.compile(r'(?<![\d.-])(\d{1,5})\s*('+_UNIT+r')(?!置|数|于|客|来宾|嘉宾|观众|讲师|领导|同学|员工|参会|人员|专家|置于|图纸)')
_PRICE=r'(?:(?:人民币|[￥¥]|RMB|CNY)\s*)?(\d{1,3}(?:,\d{3}){1,3}|\d{1,8}(?:\.\d{1,3})?)\s*(万|千|[kK])?'
_HEADERS={
    'name':r'名称|物料|品名|项目|设备|产品|品类|内容|品种|名称及规格|品项|材料名称|项目内容|物料名称|项目名称|设备名称|品项名称|产品名称|物品名称|货物名称|货品|货物|服务内容|展品|需求名称|name|item',
    'qty':r'数量|数目|个数|需求数量|物料数量|预计数量|采购数量|件数|用量|数|qty|quantity',
    'unit':r'单位|计量单位|单元|量词|unit',
    'material':r'材质|主要材质|工艺|用料|材料|材质及工艺|材质与工艺|材质工艺|材质要求|material',
    'spec':r'规格|尺寸|规格型号|规格尺寸|尺寸规格|型号|长宽高|宽深高|材质规格|规格材质|规格及材质|材质与规格|规格要求|规格及工艺|规格参数|size|spec',
    'unitPrice':r'单价|参考价|单价上限|参考单价|含税单价|报价单价|租赁单价|价格|不含税单价|预算单价|price|unitprice',
    'w':r'宽|宽度|width|w','d':r'进深|深|深度|长度|长|depth|d|l','h':r'高|高度|height|h',
    'note':r'备注|说明|附注|要求|补充说明|备注说明|描述|要求说明|note'}
def _kind(name):
    return next((k for k,r in _KIND.items() if re.search(r,name,re.I)),'custom')


def _split(line):
    line=re.sub(r' +\| +|[|│]','\t',line.strip(' |'))
    if '\t' not in line:line=re.sub(r' {2,}','\t',line)
    return [v.strip() for v in line.split('\t')]


def _header(cell):
    key=re.sub(r'\s+|\([^)]*\)|[/·/\\]|\[.*\]','',cell)
    return next((k for k,r in _HEADERS.items() if re.fullmatch(r,key,re.I)),'')


def _value(raw):
    if not raw:return None
    m=re.fullmatch(_PRICE+r'(?:元|块)?(?:[/每]\S+)?',raw.strip(),re.I)
    if not m:return None
    price=round(float(m[1].replace(',',''))*(10000 if m[2]=='万' else 1000 if m[2] else 1),2)
    return price if 0<=price<=999999 else None


def _metric(raw,header=''):
    if not raw:return {}
    unit=re.search(r'毫米|厘米|公分|mm|cm|米|\bm\b',header,re.I)
    unit=unit.group().lower() if unit else ''
    raw=raw.replace('＊','×')
    matches=docs._SIZE.search(raw)
    out={}
    if matches:
        out.update(zip('wdh',docs._triple(matches,unit)))
    else:
        w,d=docs._axes(raw,unit)
        out=dict(w=w,d=d,h=docs._tag(raw,docs._H,unit,False))
    return {k:v for k,v in out.items() if v is not None and .01<=v<=100}


def _num(raw):
    return re.sub('[零〇一二两三四五六七八九十百千]{1,10}',docs._han_number,raw)


def _count(s):
    return re.sub('[零〇一二两三四五六七八九十百千]{1,10}(?= *'+_UNIT+')',docs._han_number,s)


def _item(name,values,head,src,warn):
    name=re.sub(r'^\s*(?:[序第]?\d{1,3}\s*[、.)]\s*|[-•●◆])','',name).strip(' :，,\t*')
    if not name or len(name)>50 or _NO.search(name) or re.match(r'(总计|合计|小计|说明|场地尺寸|图例|尺寸|备注|优惠|物料名称|单价|数量|净高|长宽高|编号|人数|场地|预算|费用)',name):return None
    if not re.search(r'[A-Za-z\u3400-\u9fff]',name):return None
    out=dict(name=name[:42],kind=_kind(name),source=src[:240])
    qty=values.get('qty','').strip()
    q=re.fullmatch(r'(?:共|约|合计|数量)?\s*(\d{1,5})(?:\.0+)?\s*(\S{0,6})',_num(qty))
    if q:
        if int(q[1])==0:return None
        if int(q[1])<=5000:out['qty']=int(q[1])
        else:warn(name+'数量超过 5000，请分组核查。')
    elif qty:warn(name+'数量含范围或小数，请核对计量方式。')
    unit=values.get('unit','') or (q[2] if q else '')
    if not unit and 'qty' in head:
        u=re.search(r'\(('+_UNIT+r')\)',head['qty'])
        if u:unit=u[1]
    if unit and len(unit)<=8:out['unit']=unit
    price=values.get('unitPrice','')
    if price not in ('','/','-','待定','待询价'):
        amt=_value(price)
        if amt is None:warn(name+'单价无法确定，请核对币种与单价。')
        else:out['unitPrice']=amt
    spec=values.get('spec','')
    material=values.get('material','')
    dims=_metric(spec or material,head.get('spec',''))
    if spec and not material:
        material=docs._SIZE.sub('',spec).strip(' +-·/,')
        if material in ('m','米','mm','cm','待定','按座位区布置'):material=''
    for dim in 'wdh':
        val=values.get(dim,'')
        if val:
            m=re.fullmatch(docs._VAL,val,re.I)
            if m:
                header_unit=re.search(r'毫米|厘米|公分|mm|cm|米|\bm\b',head.get(dim,''),re.I)
                value=docs._metres(m[1],m[2],header_unit.group() if header_unit else '')
                if .01<=value<=100:dims[dim]=value
    if spec and docs._SIZE.search(spec) and not dims:warn(name+'尺寸单位不明，请核实米、厘米或毫米。')
    if material and material not in ('/','-','待定'):out['material']=material[:110]
    if values.get('note'):out['note']=values['note'][:200]
    return {**out,**dims}


def _prose(line,src,warn):
    """Read short enumerations and explicit item counts without borrowing unrelated numbers."""
    line=_count(line)
    line=re.sub(r'^\s*(?:\d{1,2}[.)、]|\(\d{1,2}\)|[-•●◆])\s*','',line)
    line=re.sub(r'(?<=\d),(?=\d{3}(?:[^\d]|$))','',line)
    line=re.sub(r'(?:采购清单|物料清单|物料需求|物料|设备|搭建要求|活动需求|要求|布置需求|布置清单)\s*[:=]','',line)
    if _NO.match(line) and not _YES.search(line):return
    line=re.sub(r'[和及与]\s*(?=\d{1,4}\s*'+_UNIT+r')','、',line)
    line=re.sub(r'另加(?=[\u3400-\u9fff\d])','增加',line)
    chunks=re.split(r'(?<=[个套张对把组处座顶盏架片份])(?:[ ,、]*[和及与]| +)(?=(?:[\u4e00-\u9fff]{2,12} *[0-9]|[0-9]+ *'+_UNIT+'))|[、,，;。+]',line)
    negative=False
    for i,x in enumerate(chunks):
        part=x.strip()
        if not part:continue
        if _NO.search(part):
            negative=True
            continue
        if _YES.search(part):negative=False
        if negative:continue
        if re.search(r'预算|单价|服务费|主办|场地面积|固定设施|现有|已有|树池|方柱|立柱|承重柱|来宾人数|活动日期|活动时间|清单误差|交付要求|净高|门洞|交付时间|位置坐标|另附|拍摄|报价|布置完成|税率|外框|预留|统一编号|图纸|右下角|场地外|保留|示意图',part):continue
        part=re.sub(r'^(?:本次|请|还需|要|共计|共|含|另有|另外|另|另配|租用|新增|购买|摆放|设|需|提供|包含|准备|希望|配置|租赁|安排|搭建|放置|布置|设置|采购|增加|选择|需提供|备好|物料|材料|定制|包括|\s|[:=])+','',part).strip()
        q=_CQ.search(part)
        if not q:continue
        prefix=part[:q.start()].strip(' :=xX×*约为需共计各有')
        suffix=part[q.end():].strip(' :=xX×*')
        if prefix.endswith('数量'):prefix=prefix[:-2].strip()
        name=prefix if prefix and not prefix.endswith(('配备','区域','需要','放置','需','设置','制作','区','配','预备','安排')) else suffix
        name=docs._SIZE.sub('',name).strip(' ()*×:= ')
        if suffix==name:
            name=re.split(r'用作|材料|材质|单价|规格|尺寸|分别|用于|布置在|放在|设置在|要求|参加|负责',name)[0].strip()
        name=re.sub(r'^(?:在|摆放|提供|设计|主办方|配备|需要|放置|增加|布置|准备|配置|搭建|设置|购置|含|订做|租赁|设有)+','',name)
        if not name or len(name)>24 or re.search('来宾|工作人员|数量|接待人员|嘉宾|观众$|分钟|工作日|人数|场地|通道|位置|设备表|照片|现场负责人|出入口|队伍|工作人员|工作组|入口宽|入口处$|员工|表演者|服务人员|工作者|天数|需要|要求|流程|可用|放置在|设在|图纸|甲方|提交|交付|控制|占地|上限',name):continue
        if q[2] in ('位','排') and _kind(name)=='custom':continue
        known=_NAMED.search(name)
        if known and known.end()==len(name) and re.search(r'入口|左右|两区|舞台两侧|共需|设置|需要|布置|安排|区域',name[:known.start()]):name=known.group()
        if not known and len(name)<2:continue
        details=[part]
        for nxt in chunks[i+1:i+5]:
            if _CQ.search(nxt) or _NO.search(nxt):break
            if re.match(r'\s*(材质|材料|工艺|单价|每|尺寸|规格|含税单价|长|宽|深|高|数量|原料)',nxt) or docs._SIZE.search(nxt):details.append(nxt)
            else:break
        detail=', '.join(details)
        values=dict(qty=q[1],unit=q[2])
        if re.search(r'(?:两[边侧区]|左右(?:两区|两侧)?|两个区)各',part):values['qty']=str(int(q[1])*2)
        material=re.search(r'(?:材质|工艺|材料)\s*(?:为|采用|是|[:=])?\s*([^,;。]{1,110})',detail)
        if material:values['material']=re.split(r'(?:单价|尺寸|规格|数量|用途)',material[1])[0].strip()
        price=re.search(r'(?:单价|每'+_UNIT+r')\s*(?:为|[:=])?\s*'+_PRICE,detail,re.I)
        if price:values['unitPrice']=price[1]+(price[2] or '')
        item=_item(name,values,{},src,warn)
        if item:
            item.update(_metric(detail))
            yield item


def _materials(rows,warn):
    header={};table_items=[];prose=[];kept=[]
    for page,original in rows:
        src=('第 '+str(page)+' 页 · ' if page else '')+original.replace('\t','  ')
        cells=_split(original)
        labels=[_header(c) for c in cells]
        if 'name' in labels and ('qty' in labels or 'unitPrice' in labels) and len(cells)>=2:
            header={k:(idx,cells[idx]) for idx,k in enumerate(labels) if k}
            continue
        if header and len(cells)>1 and len(cells)>=max(2,len(header)-2):
            values={k:cells[i] for k,(i,_) in header.items() if i<len(cells)}
            head={k:title for k,(_,title) in header.items()}
            if re.search(r'^\d|^[一二三四五六七八九十百零两]',values.get('qty','')) or _value(values.get('unitPrice')) is not None:
                item=_item(values.get('name',''),values,head,src,warn)
                if item:table_items.append(item)
                continue
        if len(cells)<2:header={}
        kept.append((page,original))
        if not re.search(r'\d|[零〇一二两三四五六七八九十百千]',original):continue
        if len(original)>2200:continue
        if re.search(r'^(?:活动日期|活动主题|主题|委托方|主办方|甲方|活动名称|项目名称|活动标题|场地尺寸|活动地点|预算|举办地点|联系人|场地信息|参会人数|预计人数|设计主题|人数)',original):continue
        for part in re.split(r'[。;；]',original):
            if part:prose.extend(_prose(part,src,warn))
    result=[]
    for a in table_items+prose:
        peer=next((o for o in result if o['name']==a['name'] and o.get('material')==a.get('material') and o.get('w')==a.get('w')),None)
        if a in prose and any(o['name']==a['name'] for o in table_items):continue
        if peer and {k:v for k,v in a.items() if k!='source'}=={k:v for k,v in peer.items() if k!='source'}:
            warn('出现相同物料行，已保留一次，请复核重复项。')
            continue
        result.append(a)
        if len(result)>=150:
            warn('清单达到 150 项，请分批核对余下物料。')
            break
    return result,kept

_LABELS={
    'name':r'活动名称|项目名称|活动名|活动标题|项目名|项目主题|活动项目|event\s*name|project\s*name',
    'client':r'主办单位|主办方|委托单位|委托方|甲方名称|甲方单位|甲方|采购单位|客户名称|客户单位|客户|client',
    'venue':r'活动场地|活动地点|活动地址|项目地点|举办地点|举办场地|场地地址|场地名称|地址|场地|场馆名称|会场名称|地点|场馆|会场|venue|location',
    'slogan':r'活动标语|活动口号|活动主题|主题标语|宣传语|宣传口号|主标语|标语|口号|主题|slogan',
    'type':r'活动类型|活动形式|活动类别|项目类型|event\s*type'}
_META=re.compile('(?:'+('|'.join(_LABELS.values()))+r'|预计人数|活动人数|人数|参会人数|预算|来宾人数|活动日期|活动时间|场地尺寸|总预算|场地宽度|净高|活动要求|需求|时间|联系人|联系电话)\s*[:=]',re.I)
_DATE=re.compile(r'(?<!\d)((?:19|20)\d\d) *[年./\-] *(\d{1,2}) *[月./\-] *(\d{1,2})(?!\d) *日?')
_TYPE_PATTERN='|'.join(_TYPES.values())
_FIELD_LIMITS={'name':42,'venue':52,'slogan':48,'client':40}
def _get_label(line,key):
    m=re.search(r'(?:^|[;,\s。\[\]【】])(?:'+_LABELS[key]+r')(?:】|\])?\s*(?:[:=]|为|是|(?<=\s))\s*(.+)',line,re.I)
    if not m:return ''
    value=re.split(r'[。\t;]|\s{3,}',m[1])[0]
    other=_META.search(value)
    if other:value=value[:other.start()]
    if key!='slogan':value=re.split(r'[,]|(?:面宽|宽度?|净高|进深|长|尺寸|深度?)\s*[:=]?\d',value)[0]
    value=value.strip(' :,-《》“”「」')
    if key=='venue' and re.match(r'(?:[0-9.]+(?: *m| *米|[×x*])|宽|深|长|尺寸|净高)',value,re.I):return ''
    return value


def _facts(rows,items,warn):
    fields={};evidence={};ranks={};constraints=[];notes=[]
    def put(key,value,source,weight=1):
        if value is None or value=='':return
        if key in _FIELD_LIMITS and len(value)>_FIELD_LIMITS[key]:
            warn('过长的名称或标语已截取，完整内容可查看原文。')
            value=value[:_FIELD_LIMITS[key]]
        if weight>ranks.get(key,0):
            fields[key]=value;ranks[key]=weight;evidence[key]=source[:240]
        elif weight==ranks.get(key) and value!=fields[key] and key in ('budget','guests','date','name','venue') and weight>=4:
            warn('需求书中有多组'+{'budget':'预算','guests':'人数','date':'日期','name':'活动名称','venue':'场地'}[key]+'，请确认。')
    corpus='\n'.join(s for _,s in rows)
    survey=docs.parse(corpus)
    for w in survey['warnings']:warn(w)
    for idx,(page,original) in enumerate(rows):
        if len(original)>2000:continue
        src=('第 '+str(page)+' 页 · ' if page else '')+original.replace('\t','  ')
        s=re.sub('[ ]+',' ',original.strip())
        s=re.sub(r'^[●•◆\- ]+|^\d{1,2}[ 、.\t]+','',s)
        labels={}
        for key in _LABELS:
            raw=_get_label(s,key)
            if raw:
                labels[key]=raw
                if key!='type':put(key,raw,src,5)
        if idx<9:
            first=s.split('\t')[0].strip()
            candidate=re.sub(r' *[-/|·]* *(?:活动布置)?(?:需求书|需求说明|执行需求|活动需求|策划需求|需求清单|活动方案|布置需求|需求文档)(?:\s*\(.*\))?$', '',first).strip(' 《》')
            if not labels.get('name') and 4<=len(candidate)<=42 and not re.search(r'[:=,。;]|委托方|承办方|主办方|委托单位|活动类型|活动日期|活动主题|预计人数|准备|举办|项目名称|活动名称|物料清单|采购|主办单位|活动地点|布置需求|预算|无.+?舞台',candidate):
                if re.search(_TYPE_PATTERN,candidate):
                    put('name',candidate,src,2)
                elif candidate!=first and candidate!='活动':put('name',candidate,src)
        for k,r in _TYPES.items():
            if re.search(r,labels.get('type','')):put('type',k,src,5)
            elif re.search(r,labels.get('name','')):put('type',k,src,4)
            elif re.search(r,s):put('type',k,src,2)
        d=_DATE.search(s)
        if d:
            try:iso=date(*(int(n) for n in d.groups())).isoformat()
            except ValueError:warn('存在无效日期，请核对实际活动日期。')
            else:
                if re.search('活动日期|举办日期|举办时间|活动时间|活动日|开始日期|活动开始|活动安排|举办日|event date',s,re.I):put('date',iso,src,5)
                elif not re.search('截止|提交|开票|申报|到期|交付|填写|编制|打印|创建|发文|报价|合同|搭建|进场|撤场|布展|结束|落款',s):put('date',iso,src,2)
        for key,pattern in [('serviceRate',r'(?:搭建)?服务费(?:率)?|执行费率'),('taxRate',r'税率|税费(?:率)?|增值税')]:
            rate=re.search('(?:'+pattern+r')\s*(?:[:=]|为)?\s*(\d{1,3}(?:\.\d{1,2})?)\s*%',s)
            if rate and 0<=float(rate[1])<=100:put(key,float(rate[1]),src,4)
        active=s if not _NO.search(s) else ' '.join(v for v in re.split('[,;。]',s) if not _NO.search(v))
        for k,pattern in _THEMES.items():
            if re.search(pattern,active):put('theme',k,src,3 if re.search('风格|主色|主调|主题|主视觉|视觉|色调|色彩|配色',active) else 1)
        if re.search('室外|户外|露天|草坪|公园|林地|花园|露台',active):
            put('env','garden',src,5 if re.search('室外|户外|露天|草坪',active) else 1)
        elif re.search(r'室内|大厅|展厅|会议室|会展中心|礼堂|报告厅|演播厅|宴会厅|展馆|会客厅|多功能厅|体育馆|酒店',active):put('env','hall',src,5 if '室内' in active else 3)
        # Prefer an explicit invitation count to numbers mentioned in seating or service notes.
        count=re.search(r'(?:来宾人数|参与人数|邀请人数|预计到场|出席人数|拟邀|活动规模|参会规模|到场人数|人数|来宾|规模|参与者|嘉宾人数)\s*(?:预计|[:=]|约为|约|共|为|大约|达|不超过|控制在)?\s*(\d{1,4})(?!\d)',docs._normal(s))
        if count and 1<=int(count[1])<=2000:put('guests',int(count[1]),src,4)
        budget=re.search(r'(?:预算(?:金额|上限|总额)?|总费用|经费|限价|总价控制|费用控制|预算控制)\s*(?:\(含税\)|[:=]|在|约为|约|共|为|不高于|低于|大约|达|不超过|不超|控制在|不多于|\s){0,6}'+_PRICE,docs._normal(s),re.I)
        if budget:
            amount=round(float(budget[1].replace(',',''))*(10000 if budget[2]=='万' else 1000 if budget[2] else 1),2)
            if amount<=99999999:put('budget',amount,src,4)
        is_constraint=re.search('禁止|不设|不要|无需|不做|不含|不得|不可|不能|不安排|别设|留空|预留|保持|避让|避开|保留|不得占用|通道|无障碍|留出|出入口|净空|不需要|限高|站立式',s)
        if is_constraint and len(s)>=5 and s not in constraints:constraints.append(s)
        if not labels and not re.search('甲方指定物料|物料清单|清单与报价|单价|服务费率|税率|物料名称|资料 /|供软件|场地尺寸|平面图|第.+页|附页|模拟|图例|单位名称|项目编号|需求书',s) and (is_constraint or re.search('设置|希望|安排|要求|主视觉|风格|舞台|休息|摊位|动线|签到|来宾席|布置|座椅|合影|陈列|设计|分区|入口|通行|接待|流程|彩排|开场|致辞|互动|验收|位置|左右|茶歇|主题色|展位|设计要求',s)):
            if len(s)>5 and s not in notes:notes.append(s)
    for k,term in {'venue':'场地|会场|场馆|举办地点|活动地点','width':'宽|尺寸|长|×|[xX*]','depth':'进深|宽|尺寸|长|×|[xX*]','height':'净高|限高|层高|挑高|高度|尺寸|×','guests':'人数|来宾|参会|观众|人|嘉宾','budget':'预算|经费|金额'}.items():
        if k in survey:
            for pg,t in rows:
                if re.search(term,t) and (k=='venue' or re.search(r'[\d一二两三四五六七八九]',t)):
                    put(k,survey[k],('第 '+str(pg)+' 页 · ' if pg else '')+t,3)
                    break
            else:put(k,survey[k],'场地资料',2)
    # Explicit item names and counts allow the existing layout rules to handle e.g. seats vs booths.
    requested='、'.join(f"{v['name']}{v.get('qty','')}{v.get('unit','')}" for v in items)
    draft='。'.join(dict.fromkeys(v.strip('。 ') for v in [*constraints,requested,*notes] if v)).strip('。')
    if draft:put('brief',draft[:500],draft)
    return fields,evidence,constraints[:25],survey['features']


def extract(raw:bytes,filename:str)->dict:
    if not isinstance(raw,bytes) or not raw:raise ValueError('请选择非空的甲方需求文件。')
    warnings=[]
    def warn(message):
        if message not in warnings and len(warnings)<30:warnings.append(message)
    pdf=Path(str(filename)).suffix.lower()=='.pdf'
    if pdf:
        doc=_read_pdf(raw)
    else:
        doc=dict(pages=[docs.read_file(raw,filename)],drawing='',photos=[],planPage=None,ocrPages=[],failed=[],badplan=[])
    def page_list(value):return '、'.join(map(str,value))
    if doc['failed']:warn('第 '+page_list(doc['failed'])+' 页未读出清晰文字，可补充文字版或手动核查。')
    if doc['ocrPages']:warn('第 '+page_list(doc['ocrPages'])+' 页由本机 OCR 读取，请核对名称、数字和单位。')
    if doc['badplan'] and not doc['drawing']:warn('提到平面图，但未能确定可用外框，请补充原始平面图。')
    text=docs._clean('\n\n'.join(doc['pages']).replace('\r\n','\n').replace('\r','\n'))
    if not text and not doc['drawing']:raise ValueError('未能提取文字，请改用含可复制文字的 PDF 或 Word 文件。扫描文档依赖本机 OCR。')
    rows=[]
    for idx,body in enumerate(doc['pages']):
        for line in body.splitlines():
            clean=unicodedata.normalize('NFKC',line).strip()
            clean=re.sub(r'(?<=[,;、。]) +','',clean)
            if clean:rows.append((idx+1 if pdf else None,clean))
    items,kept=_materials(rows,warn)
    fields,evidence,constraints,features=_facts(kept,items,warn)
    if doc['ocrPages']:
        for item in items:
            if any(item.get(key,0)>fields.get(k,100) for key,k in [('w','width'),('d','depth'),('h','height')]):
                warn(item['name']+'的 OCR 尺寸超出场地，已留空，请对照原件复核。')
                for key in 'wdh':item.pop(key,None)
        if 'budget' in fields and re.search(r'\d[^\s\d.,元万千kK/处人名位%]+[0-9]{2,}',evidence.get('budget','')):
            warn('预算行存在异常字符，请对照原件补充。')
            fields.pop('budget');evidence.pop('budget',None)
    if not items:warn('没有找到可直接计量的物料行，请核对系统按活动类型建议的物料及数量。')
    if not all(k in fields for k in ('width','depth','height')):warn('文件中的场地尺寸不完整，请在确认前核对宽、进深和净高。')
    if len(text)>45000:warn('原文预览仅保留前 45,000 字。')
    return dict(text=text[:45000],fields=fields,items=items,warnings=warnings,drawing=doc['drawing'],photos=doc['photos'],
                features=features,evidence=evidence,constraints=constraints,pageCount=len(doc['pages']),
                planPage=doc['planPage'],ocrPages=doc['ocrPages'])



