"""Combine survey notes, room drawings and camera observations in one metric frame."""
from io import BytesIO
import math,base64,json,re
from PIL import Image, ImageOps,UnidentifiedImageError
from pathlib import Path
import survey_docs as docs
BASE=Path(__file__).resolve().parent
def readimg(data):
    if data in ('/assets/hall.png','/assets/hall-left.png','/assets/garden.png','/assets/hall-plan.png','/assets/garden-plan.png'):
        raw=(BASE/'public'/data.lstrip('/')).read_bytes()
    else:
        if not isinstance(data,str) or not re.match(r'^data:image/(?:png|jpeg|webp);base64,',data):raise ValueError('图像格式不支持')
        raw=base64.b64decode(data.split(',',1)[-1],validate=True)
    try:
        img=Image.open(BytesIO(raw))
        if img.width*img.height>16000000:raise ValueError('图片分辨率过大')
        return ImageOps.exif_transpose(img).convert('RGB')
    except (OSError,Image.DecompressionBombError):raise ValueError('图像解码失败')
def photo(d):
    import survey_photo as vision
    return vision.assess(readimg(d['src']))
def document(raw,name):
    text=docs.read_file(raw,name)
    if not text.strip():raise ValueError('没有提取到文字，请使用含文字的资料或手动粘贴内容。')
    return dict(text=text[:45000],facts=docs.parse(text[:45000]),truncated=len(text)>45000)
def conflict(a,b):
    ix=min(a['x']+a['w'],b['x']+b['w'])-max(a['x'],b['x'])
    iy=min(a['y']+a['d'],b['y']+b['d'])-max(a['y'],b['y'])
    return max(ix,0)*max(iy,0)/min(a['w']*a['d'],b['w']*b['d'])
def normalize(b):
    if not b:return []
    s=sum(x*y1-y*x1 for ((x,y),(x1,y1)) in zip(b,b[1:]+b[:1]))
    return b if s>0 else b[::-1]
def compile_survey(d):
    from survey_plan import analyze
    from survey_photo import mosaic
    issues=[];sources={}; dims={}
    txt=str(d.get('text',''))[:120000]
    facts=docs.parse(txt)
    issues.extend(facts.pop('warnings',[]))
    pic=readimg(d['drawing']) if d.get('drawing') else None
    ocr={};result={};image={};projection=''
    if pic is not None:
        data=BytesIO();pic.save(data,'PNG')
        try:
            ocr_text=docs.get_ocr(data.getvalue())
            ocr=docs.parse(ocr_text)
        except Exception:issues.append('未能读取图纸文字。')
    for key,name,lo,hi,default in [('width','宽度',8,100,26),('depth','进深',8,100,18),('height','净高',2.8,40,6)]:
        v=float(d.get(key,0) or 0)
        explicit=d.get('explicit') and (not isinstance(d.get('fields'),list) or key in d['fields'])
        dim=facts.get(key) or ocr.get(key)
        label='资料' if facts.get(key) else '图面文字'
        if dim and not lo<=dim<=hi:
            issues.append(name+'超出工具支持范围，请按分区尺寸重新定标。')
            dim=None
        if dim and lo<=v<=hi and abs(v-dim)>.01 and explicit:
            issues.append(f'{name}有不同数值，表单 {v:g} m，{label} {dim:g} m。请核对。')
        if dim and (d.get('prefer',True) or not lo<=v<=hi):
            dims[key]=dim;sources[key]=label
        elif lo<=v<=hi:
            dims[key]=v;sources[key]='表单' if explicit else '参考值'
        else:dims[key]=default;sources[key]='参考值'
    w,z=dims['width'],dims['depth']
    if max(w/z,z/w)>4:raise ValueError('资料中的宽深比超过 4∶1，请分区制图或调整尺寸来源。')
    if '参考值' in sources.values():issues.append('含参考尺寸，使用前请录入实测值或在图板上标定。')
    if '图面文字' in sources.values():issues.append('图中文字由本机 OCR 识别，请核对小数点与单位。')
    if pic is not None:
        result=analyze(pic,w,z)
        issues.extend(result.get('warnings',[]))
    photos=[]
    for f in d.get('photos',[])[:8]:
        if f.get('disabled') or not f.get('quad'):continue
        photos.append({**f,'im':readimg(f['src'])})
    if photos:
        image=mosaic(photos,w,z)
        projection=image.get('background','')
        if any(not a['used'] for a in image.get('reports',[])):
            issues.append('部分视角缺少稳定的地面匹配，未自动拼接。请校正四角及方向后再融合。')
    if result.get('boundary'):
        boundary=normalize(result['boundary']);bg=result['background'];basis='平面图矢量化'
        if projection:issues.append('边界采用图纸。照片中识别的活动物件仅作对照，不自动覆盖图纸构件。')
    elif image.get('boundary'):
        boundary=normalize(image['boundary']);bg=projection;basis='照片地面投影'
        issues.append('推断轮廓表示可见地面，遮挡和镜头外区域可能缺失。请核对四角、边界和疑似障碍。')
    else:
        if not facts.get('features') and not (facts.get('width') and facts.get('depth')) and not (d.get('explicit') and (pic is not None or txt.strip() or d.get('manual'))):
            raise ValueError('资料中没有足够的场地边界。请调整照片四角、补充场地宽深，或上传更清楚的平面图。')
        boundary=[[0,0],[w,0],[w,z],[0,z]];bg='';basis='资料尺寸绘制'
        issues.append('按宽深绘制矩形外框。请对照现场增删折点及障碍物。')
    features=[]
    for f in facts.get('features',[])+result.get('features',[])+(image.get('features',[]) if basis=='照片地面投影' else []):
        if min(f['x'],f['y'])<0 or f['x']+f['w']>w+.001 or f['y']+f['d']>z+.001 or min(f['w'],f['d'])<=0:
            issues.append('已排除超出所选尺寸的构件 '+str(f['name'])[:40]);continue
        if any(conflict(f,b)>.48 and b['kind']==f['kind'] for b in features):continue
        features.append(f)
    if len(features)>120:issues.append('构件过多，仅保留前 120 个。建议按区域分别处理。')
    model=dict(**dims,boundary=boundary,features=features[:120],background=bg)
    return dict(model=model,basis=basis,sources=sources,warnings=list(dict.fromkeys(issues))[:18],
        facts={k:v for k,v in facts.items() if k in ('venue','guests','budget','height','width','depth')},
        registration=image.get('reports',[]),coverage=image.get('coverage',0),projection=projection if bg!=projection else '',
        drawingScore=result.get('score',0),rotation=result.get('rotation',0),photoCandidates=image.get('features',[]))

