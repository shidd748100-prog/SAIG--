"""筑景 · 从客户图纸提取可编辑的场地边线和设施候选。

工作坐标为从左上角起的 (x,y)，图纸净宽深由使用者提供，程序不猜测图纸比例尺。
仅解析传入的位图，不访问外部路径，不执行文档中的内容。
"""
from __future__ import annotations
from io import BytesIO
import base64
import math
import numpy as np
from PIL import Image, ImageOps
import cv2

MAX_SIDE = 2100
MIN_SCORE = .56

def _prepare(image):
    if image.width*image.height > 42_000_000:
        raise ValueError('平面图不能超过 4200 万像素，请先按场地区域裁切。')
    im = ImageOps.exif_transpose(image)
    if 'A' in im.getbands() or 'transparency' in im.info:
        alpha = im.convert('RGBA')
        im = Image.new('RGB', alpha.size, 'white')
        im.paste(alpha, mask=alpha.getchannel('A'))
    im = im.convert('RGB')
    im.thumbnail((MAX_SIDE,MAX_SIDE),Image.Resampling.LANCZOS)
    return np.array(im)

def _jpeg(rgb):
    buf=BytesIO()
    Image.fromarray(rgb).save(buf,'JPEG',quality=93,subsampling=0)
    return 'data:image/jpeg;base64,'+base64.b64encode(buf.getvalue()).decode('ascii')

def _binary(gray):
    # 用主背景与深色笔画分布分离图纸，兼容深底 CAD 截图。
    paper,black=np.percentile(gray,[77,.38])
    cut=paper-max(23,(paper-black)*.30)
    return (gray<cut).astype('uint8')*255

def _deskew(rgb,gray):
    small=min(gray.shape)
    segs=cv2.HoughLinesP(_binary(gray),1,np.pi/720,threshold=max(28,small//8),
                          minLineLength=max(22,small*.17),maxLineGap=max(3,small*.009))
    if segs is None:return rgb,gray,0.
    a=segs[:,0,:].astype(float)
    dx,dy=a[:,2]-a[:,0],a[:,3]-a[:,1]
    angles=(np.degrees(np.arctan2(dy,dx))+45)%90-45
    weights=np.hypot(dx,dy)
    bins,h=np.histogram(angles,bins=180,range=(-45,45),weights=weights)
    peak=h[int(np.argmax(bins))]+.25
    use=abs(angles-peak)<.76
    if weights[use].sum()<weights.sum()*.62 or weights[use].sum()<small*1.2:return rgb,gray,0.
    angle=float(np.average(angles[use],weights=weights[use]))
    if not .5<abs(angle)<21:return rgb,gray,0.
    H,W=gray.shape
    mat=cv2.getRotationMatrix2D((W/2,H/2),angle,1)
    co,si=abs(mat[0,0]),abs(mat[0,1])
    nw,nh=math.ceil(W*co+H*si),math.ceil(H*co+W*si)
    mat[0,2]+=(nw-W)*.5
    mat[1,2]+=(nh-H)*.5
    bg=tuple(int(v)for v in np.median(rgb.reshape(-1,3)[::47],axis=0))
    return (cv2.warpAffine(rgb,mat,(nw,nh),borderValue=bg),
            cv2.warpAffine(gray,mat,(nw,nh),borderValue=255),round(angle,2))

def _line_morph(a,n,horizontal,operation=cv2.MORPH_OPEN):
    size=max(3,int(n)|1)
    shape=(1,size) if horizontal else (size,1)
    out=cv2.morphologyEx(a,operation,np.ones(shape,dtype='uint8'))
    if operation==cv2.MORPH_CLOSE:
        # OpenCV 默认的闭运算会把未触页边的墙延长到页边；保留行列中的原始首末墨迹。
        axis=1 if horizontal else 0
        out&=np.maximum.accumulate(a,axis=axis)
        rev=(slice(None),slice(None,None,-1)) if horizontal else (slice(None,None,-1),slice(None))
        out&=np.maximum.accumulate(a[rev],axis=axis)[rev]
    return out

def _simplify(contour,scale):
    poly=cv2.approxPolyDP(contour,max(1.65,.007*scale),True)[:,0].astype(float)
    if not 3<=len(poly)<=54:return None
    # 轻微倾斜的墙端与折角对齐，保留真正的斜边。
    for a,b in zip(poly,np.roll(poly,-1,axis=0)):
        delta=abs(a-b)
        for i in (0,1):
            if delta[i]<max(1.5,min(.012*scale,delta[1-i]*.04)):
                matched=(a[i]+b[i])*.5
                ind=np.abs(poly[:,i]-matched)<max(2,.006*scale)
                poly[ind,i]=matched
    for _ in range(len(poly)):
        n=len(poly)
        for i in range(n):
            a,b,c=poly[i-1],poly[i],poly[(i+1)%n]
            v,t=b-a,c-b
            if n>3 and (np.linalg.norm(v)<1.3 or
                         abs(v[0]*t[1]-v[1]*t[0])<=.002*scale*np.linalg.norm(c-a) and np.dot(v,t)>=0):
                poly=np.delete(poly,i,axis=0)
                break
        else:break
    if cv2.contourArea(poly.astype('float32'),oriented=True)<0:poly=poly[::-1]
    # 首点靠近图面左上角。
    index=int(np.argmin(poly[:,0]+poly[:,1]))
    return np.roll(poly,-index,axis=0)

def _outline(mask,w,d):
    H,W=mask.shape
    s=min(H,W)
    h=_line_morph(mask,s*.036,True)
    v=_line_morph(mask,s*.036,False)
    hv=h|v
    strong=cv2.morphologyEx(mask,cv2.MORPH_OPEN,np.ones((3,3),np.uint8),borderType=cv2.BORDER_CONSTANT,borderValue=0)
    # 仅沿已有墙的走向接续门洞，避免用大面积闭运算填平凹形轮廓。
    variants=[]
    for source in [hv,strong]:
        a=source&h;b=source&v
        if not np.any(a) or not np.any(b):continue
        repaired=_line_morph(a,W*.265,True,cv2.MORPH_CLOSE)|_line_morph(b,H*.265,False,cv2.MORPH_CLOSE)
        variants.append(cv2.dilate(repaired,np.ones((3,3),np.uint8)))
    joined=_line_morph(h,W*.26,True,cv2.MORPH_CLOSE)|_line_morph(v,H*.26,False,cv2.MORPH_CLOSE)
    variants.append(cv2.dilate(mask|joined,np.ones((3,3),np.uint8)))
    variants.append(mask)
    candidates=[]
    near=cv2.dilate(mask,np.ones((7,7),np.uint8))
    thick=cv2.dilate(strong,np.ones((9,9),np.uint8))
    for vi,variant in enumerate(variants):
        cs=cv2.findContours(variant,cv2.RETR_LIST,cv2.CHAIN_APPROX_SIMPLE)[0]
        for c in sorted(cs,key=cv2.contourArea,reverse=True)[:16]:
            area=cv2.contourArea(c)
            if area<.06*W*H:break
            x,y,a,b=cv2.boundingRect(c)
            if min(a/W,b/H)<.15 or area/(a*b)<.23:continue
            poly=_simplify(c,min(a,b))
            if poly is None or len(set(map(tuple,np.rint(poly))))!=len(poly):continue
            sample=[];straight=0;total=0
            for i,pt in enumerate(poly):
                end=poly[(i+1)%len(poly)]
                dv=np.abs(end-pt);length=np.linalg.norm(dv)
                total+=length
                if min(dv)<length*.04:straight+=length
                sample.extend(np.linspace(pt,end,max(2,round(length/3))))
            q=np.rint(sample).astype(int)
            ix,iy=q[:,0],q[:,1]
            support=np.mean(near[iy,ix]>0)
            solid=np.mean(thick[iy,ix]>0)
            axis=straight/max(1,total)
            if support<.60 or axis<.48:continue
            fraction=area/(W*H)
            aspect=min((a/b)/(w/d),(w/d)/(a/b))
            confidence=.50*support+.14*axis+.13*aspect+.11*min(1,fraction*2.4)+.12*solid
            rank=confidence+.21*math.sqrt(fraction)+.12*solid-.008*max(0,len(poly)-8)
            if vi<2:rank+=.025
            if len(poly)==4 and fraction>.85 and axis>.996 and support>.996:
                # 规则满页封闭边框可能只是图纸外框，优先选取页面内部的高质量场地线。
                rank-=.108
            if a/W>.965 and b/H>.965 and solid<.38:
                rank-=.14
            candidates.append((rank,confidence,poly))
    if not candidates:return None,0,h,v
    rank,confidence,poly=max(candidates,key=lambda q:q[0])
    return poly,float(confidence),h,v

def _runs(mask):
    padded=np.pad(np.asarray(mask,dtype='int8'),(1,1))
    return list(zip(np.flatnonzero(np.diff(padded)>0),np.flatnonzero(np.diff(padded)<0)))

def _edge_features(poly,hm,vm,sx,sy,origin):
    features=[]
    for a,b in zip(poly,np.roll(poly,-1,axis=0)):
        dx,dy=b-a
        is_h=abs(dy)<2
        if not is_h and abs(dx)>2:continue
        along,cross=(sx,sy) if is_h else (sy,sx)
        lines=hm if is_h else vm.T
        i=0 if is_h else 1
        start,end=sorted([int(round(a[i])),int(round(b[i]))])
        start+=origin[i];end+=origin[i]
        if end-start<1.45/along:continue
        positive=dx>0 if is_h else dy<0
        loc=int(round(a[1-i])) + origin[1-i]
        strip=max(4,round(.34/cross))
        lo=max(0,loc-strip);hi=min(lines.shape[0],loc+strip+1)
        band=lines[lo:hi,start:end+1]>0
        if not band.size:continue
        presence=band.any(axis=0)
        if presence.mean()<.45:continue
        # 闭合掩膜仅用于外轮廓；门洞按原图中真实的缺线段求宽。
        for gap1,gap2 in _runs(~presence):
            size=(gap2-gap1)*along
            if not .58<=size<=min(8,(end-start)*along*.36):continue
            if gap1<.18/along or gap2>len(presence)-.18/along:continue
            clear=min(.95,max(.55,.48*size))
            edge=(loc-origin[1-i])*cross-(0 if positive else clear)
            pos=(start+gap1-origin[i])*along
            rect=(pos,edge,size,clear) if is_h else (edge,pos,clear,size)
            features.append(('door',rect,.79))
        # 三条平行线连续覆盖外围墙段，作为窗带候选；不把单根尺寸线标为窗。
        bands=_runs(band.mean(axis=1)>.65)
        if len(bands)>=3 and .085<=(bands[-1][1]-bands[0][0])*cross<=.39 and np.all(presence[3:-3]):
            depth=max(.06,min(.25,(bands[-1][1]-bands[0][0])*cross))
            edge=(loc-origin[1-i])*cross-(0 if positive else depth)
            pos=(start-origin[i])*along
            size=(end-start)*along
            rect=(pos,edge,size,depth) if is_h else (edge,pos,depth,size)
            features.append(('window',rect,.68))
    return features

def _objects(mask,poly,sx,sy):
    H,W=mask.shape
    features=[]
    keep=np.zeros_like(mask)
    cv2.fillPoly(keep,[np.int32(np.rint(poly))],255)
    # 框外尺寸标注、轮廓本身及门扇细线不属于独立内墙。
    keep=cv2.erode(keep,np.ones((max(5,round(.65/sy)),max(5,round(.65/sx))),np.uint8),
                   borderType=cv2.BORDER_CONSTANT,borderValue=0)
    inside=mask&keep
    if not np.any(inside):return []
    # 识别含表格分隔线和密集小字的矩形图签，禁止把边框及分格线计入内墙。
    boxes=cv2.findContours(inside,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)[0]
    for c in boxes:
        x,y,a,b=cv2.boundingRect(c)
        if a<b*1.55 or a*b>.10*W*H or min(a,b)<16 or cv2.contourArea(c)<a*b*.74:continue
        part=inside[y:y+b,x:x+a]
        if np.mean(part>0)>.48:continue
        center=part[round(b*.08):round(b*.92),round(a*.05):round(a*.95)]
        n=cv2.connectedComponents(center,connectivity=8)[0]
        if n>=5 and (np.any((center>0).mean(axis=0)>.91) or np.any((center>0).mean(axis=1)>.91)):
            part[:]=0
    # 实心柱、固定设施。根据原始墨迹密度剔除汉字、尺寸刻度及空心图签框。
    size=max(3,min(7,int(.066/max(sx,sy))|1))
    cores=cv2.morphologyEx(inside,cv2.MORPH_OPEN,np.ones((size,size),np.uint8))
    count,labels,stats,_=cv2.connectedComponentsWithStats(cores,connectivity=8)
    for idx in np.flatnonzero(stats[1:,4]>=25)+1:
        x,y,a,b,area=map(int,stats[idx])
        u,t=a*sx,b*sy
        if min(u,t)<.165 or max(u,t)>4.5:continue
        ratio=min(u,t)/max(u,t)
        if ratio<.31:continue
        fill=area/(a*b)
        if fill<.66:continue
        raw=inside[y:y+b,x:x+a]
        cut=raw[b//4:b-b//4,a//4:a-a//4]
        if np.mean(cut>0)<.87:continue
        corners=[cv2.pointPolygonTest(poly.astype('float32'),(float(xx),float(yy)),False)
                 for xx in (x,x+a-1) for yy in (y,y+b-1)]
        if min(corners)<0:continue
        is_col=max(u,t)<=1.65 and ratio>=.53
        if not is_col and fill<.85:continue
        features.append(('column' if is_col else 'fixed',(x*sx,y*sy,u,t),.87 if is_col else .67))
    # 细描边方柱，只提取围合、内部留白且尺寸接近正方形的区域。
    contours=cv2.findContours(inside,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)[0]
    for c in contours:
        x,y,a,b=cv2.boundingRect(c);u,t=a*sx,b*sy
        if min(a,b)<9 or min(u,t)<.22 or max(u,t)>1.35 or min(u,t)/max(u,t)<.82:continue
        if cv2.contourArea(c)/(a*b)<.78:continue
        q=inside[y:y+b,x:x+a]>0
        if q[b//3:b-b//3,a//3:a-a//3].mean()>.1:continue
        if min(q[:2].any(axis=0).mean(),q[-2:].any(axis=0).mean(),q[:,:2].any(axis=1).mean(),q[:,-2:].any(axis=1).mean())<.87:continue
        features.append(('column',(x*sx,y*sy,u,t),.69))
    # 按方向分解内墙，十字及丁字交点不会合并成大面积矩形。
    for horiz in (True,False):
        src=inside if horiz else inside.T
        along,cross=(sx,sy) if horiz else (sy,sx)
        thin=_line_morph(src,max(11,1.28/along,W*.042 if horiz else H*.042),True)
        walls=cv2.morphologyEx(thin,cv2.MORPH_OPEN,np.ones((max(3,round(.052/cross)),1),np.uint8))
        cc=cv2.connectedComponentsWithStats(walls,connectivity=8)[2]
        for x,y,a,b,area in cc[1:]:
            x,y,a,b,area=map(int,(x,y,a,b,area))
            length,depth=a*along,b*cross
            if length<max(1.22,depth*4.5) or not .04<=depth<=.93 or area/(a*b)<.75:continue
            # 如果端点在边缘抑制带内，沿墙心线回溯至真实端点，避免缩短贯通隔墙。
            trace=(mask if horiz else mask.T)[y+b//2]
            rb=round(.44/along)
            if x<=rb and np.all(trace[:x]>0):
                length+=x*along;x=0
            side=int(round(length/along))+x
            if len(trace)-side<=rb and np.all(trace[side:]>0):
                length=(len(trace)-x)*along
            rect=(x*sx,y*sy,length,depth)if horiz else(y*sx,x*sy,depth,length)
            if any(all(abs(k1-k2)<.16 for k1,k2 in zip(rect,q[1]))for q in features):continue
            features.append(('wall',rect,.81))
    return features

def analyze(image:Image.Image,width:float,depth:float)->dict:
    """识别场地轮廓并裁正底图。低置信时返回空边界，交由使用者框选。"""
    w,d=float(width),float(depth)
    if not (.5<=w<=500 and .5<=d<=500):
        raise ValueError('请先提供有效的实际宽度和深度（米）。')
    rgb=_prepare(image)
    H,W=rgb.shape[:2]
    warnings=[]
    def reject(reason):
        return dict(boundary=[],features=[],score=0.,background=_jpeg(rgb),
                    warnings=[reason+'。请手动框选可用场地并核对尺寸。'])
    if min(H,W)<90:return reject('图纸分辨率不足')
    gray=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY)
    if np.median(gray)<115:gray=255-gray
    ink=_binary(gray)
    density=np.mean(ink>0)
    if density<.0007:return reject('图上没有清晰线条')
    if density>.41:return reject('线条过密或输入为现场照片')
    rgb,gray,angle=_deskew(rgb,gray)
    if angle:warnings.append('已按主要墙线纠偏 '+str(abs(angle))+'°，请复核朝向。')
    mask=_binary(gray)
    poly,score,hm,vm=_outline(mask,w,d)
    if poly is None or score<MIN_SCORE:return reject('未检测到可靠的闭合场地边界')
    left,top=np.floor(poly.min(axis=0)).astype(int)
    right,bottom=np.ceil(poly.max(axis=0)).astype(int)
    if right-left<50 or bottom-top<50:return reject('检测到的区域过小')
    if abs((right-left)/(bottom-top)/(w/d)-1)>.08:
        warnings.append('检测宽深比与填写的实测尺寸相差较大，已按实测宽深分别定标，请检查图纸选区与单位。')
        score*=.80
    if score<.71:warnings.append('场地轮廓证据较弱，建议框选主要区域后重试或手动调整。')
    sx,sy=w/int(right-left),d/int(bottom-top)
    region=np.s_[top:bottom+1,left:right+1]
    poly=poly-[left,top]
    for idx,span in enumerate((right-left,bottom-top)):
        poly[poly[:,idx]<1,idx]=0
        poly[poly[:,idx]>span-1,idx]=span
    boundary=[[round(float(x)*sx,2),round(float(y)*sy,2)]for x,y in poly]
    raw=_edge_features(poly,hm,vm,sx,sy,(int(left),int(top)))+_objects(mask[region],poly,sx,sy)
    if len(raw)>72:
        warnings.append('图内密集标记过多，仅保留置信度较高的 72 个候选，请核对图例。')
        raw=sorted(raw,key=lambda q:-q[2])[:72]
    names={'column':'柱','wall':'内墙','door':'出入口','window':'窗带','fixed':'固定设施'}
    features=[]
    for kind,(x,y,a,b),prob in raw:
        x=max(0.,min(w,x));y=max(0.,min(d,y))
        a=min(a,w-x);b=min(b,d-y)
        if a<.035 or b<.035:continue
        n=1+sum(q['kind']==kind for q in features)
        features.append(dict(kind=kind,name=names[kind]+' '+str(n),source='图纸',score=prob,
                             x=round(float(x),2),y=round(float(y),2),w=round(float(a),2),d=round(float(b),2)))
    if any(q['kind']=='door' for q in features):
        warnings.append('门洞按外墙缺口推定，向内预留不超过 0.95 m 的参考区，请根据实测核对门宽、开启方向和通道。')
    warnings.append('按填写的场地宽、深换算为米。外框、柱墙及门窗候选请与原图逐项核对。')
    return dict(boundary=boundary,features=features,background=_jpeg(rgb[region]),score=round(min(.97,score),2),
                warnings=warnings,rotation=angle,crop=[int(v)for v in (left,top,right+1,bottom+1)])

