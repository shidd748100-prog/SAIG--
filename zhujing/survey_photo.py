"""Local relative depth, visible floor and plan-space projection. No network."""
from pathlib import Path
import os, numpy as np, cv2, json, base64, threading, hashlib, math
from PIL import Image, ImageOps
from io import BytesIO
from functools import lru_cache
BASE=Path(__file__).resolve().parent
cv2.setNumThreads(2)
@lru_cache(maxsize=1)
def get_model():
    import onnxruntime as ort
    o=ort.SessionOptions()
    o.intra_op_num_threads=min(4,os.cpu_count() or 2)
    o.inter_op_num_threads=1
    o.graph_optimization_level=ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
    o.log_severity_level=3
    return ort.InferenceSession(str(BASE/'models'/'depth-v2.onnx'),sess_options=o,providers=['CPUExecutionProvider'])
def depth(image):
    h,w=image.shape[:2]
    nh,nw=[max(154,round(x*518/max(h,w)/14)*14) for x in (h,w)]
    a=cv2.resize(image,(nw,nh),interpolation=cv2.INTER_AREA).astype(np.float32)/255
    inp=((a-np.array([.485,.456,.406],np.float32))/np.array([.229,.224,.225],np.float32)).transpose(2,0,1)[None]
    result=get_model().run(None,{'pixel_values':np.ascontiguousarray(inp)})[0][0]
    d=cv2.resize(result,(w,h),interpolation=cv2.INTER_CUBIC)
    lo,hi=np.percentile(d,[1,99])
    return np.clip((d-lo)/max(hi-lo,.0001),-.08,1.12).astype('float32')
def picture(rgb,quality=84):
    ok,buf=cv2.imencode('.jpg',cv2.cvtColor(np.ascontiguousarray(rgb),cv2.COLOR_RGB2BGR),[cv2.IMWRITE_JPEG_QUALITY,quality])
    if not ok:raise ValueError('无法编码预览')
    return 'data:image/jpeg;base64,'+base64.b64encode(buf).decode()
def small(pic):
    pic=ImageOps.exif_transpose(pic).convert('RGB')
    pic.thumbnail((720,540),Image.Resampling.LANCZOS)
    return np.asarray(pic)
def colored(d):
    return cv2.applyColorMap(np.uint8(np.clip(d,0,1)*255),cv2.COLORMAP_MAGMA)[:,:,::-1]
def _fit(d):
    """Inverse depth over a planar surface is approximately affine in image coordinates."""
    H,W=d.shape
    Y,X=np.mgrid[:H,:W].astype(np.float32)
    X/=W;Y/=H
    pick=(Y>.59)&(X>.08)&(X<.92)
    pts=np.stack((X[pick],Y[pick],np.ones_like(X[pick])),axis=1)[::39]
    z=d[pick][::39]
    rng=np.random.default_rng(9147)
    best=None; quality=-1
    for i in range(190):
        idx=rng.choice(len(pts),3,replace=False)
        try:
            b=np.linalg.solve(pts[idx],z[idx])
        except np.linalg.LinAlgError:continue
        if not .35<b[1]<6 or abs(b[0])>b[1]*.43:continue
        err=np.abs(pts@b-z)
        score=np.sum((err<.033)*(1+pts[:,1]))
        if score>quality:quality=score;best=b
    if best is None:return None
    for limit in [.055,.038,.028]:
        ok=np.abs(pts@best-z)<limit
        if ok.sum()<30:return None
        best=np.linalg.lstsq(pts[ok],z[ok],rcond=None)[0]
    if best[1]<.35 or ok.mean()<.17:return None
    pred=best[0]*X+best[1]*Y+best[2]
    delta=d-pred
    k=max(2,int(.016*H))
    grad=(np.roll(d,-k,axis=0)-np.roll(d,k,axis=0))*H/(2*k)
    grad[-k:]=best[1]
    close=(abs(delta)<.065)&(pred>-.07)&(grad>.17*best[1])&(grad<2.2*best[1])&(Y>.22)
    m=cv2.morphologyEx(close.astype(np.uint8),cv2.MORPH_CLOSE,np.ones((9,13),np.uint8))
    m=cv2.morphologyEx(m,cv2.MORPH_OPEN,np.ones((5,7),np.uint8))
    n,l,stats,_=cv2.connectedComponentsWithStats(m)
    near=np.unique(l[int(.76*H):,int(.08*W):int(.92*W)])
    ids=[i for i in near if i>0 and stats[i,4]>H*W*.009]
    floor=np.isin(l,ids).astype(np.uint8)
    if floor.mean()<.055:return None
    y,x=np.where(floor)
    # Approximate the far floor contact line, allowing small camera roll.
    yr=y+best[0]/best[1]*(x-W/2)*H/W
    top=float(np.percentile(yr,2))
    near_top=x[yr<top+.025*H]
    x1,x2=np.percentile(near_top,[2,98])/W
    if x2-x1<.19:
        x1,x2=np.percentile(x[yr<top+.09*H],[2,98])/W
    def ycoord(t):
        return float(np.clip(top/H-best[0]/best[1]*(t-.5),.12,.87))
    x1=min(.65,x1);x2=max(x1+.14,x2)
    q=np.array([[x1,ycoord(x1)],[x2,ycoord(x2)],[.996,.994],[.004,.994]],np.float32)
    # Detect foreground objects with a depth discontinuity and visible floor contact.
    obstacle=(delta>.095)&(pred>-.04)&(Y>.30)
    labels=cv2.morphologyEx(obstacle.astype(np.uint8),cv2.MORPH_OPEN,np.ones((7,7),np.uint8))
    n,l,stats,_=cv2.connectedComponentsWithStats(labels)
    objects=[]
    for i,(x0,y0,w,h,area) in enumerate(stats[1:],1):
        if w<W*.022 or h<H*.045 or w>.56*W or area<.0014*H*W:continue
        if x0<3 or x0+w>=W-3 or y0+h>H-3:continue
        lx=np.arange(x0,x0+w)
        bottom=H-1-np.argmax(l[::-1,x0:x0+w]==i,axis=0)
        touch=np.array([np.any(floor[min(y+1,H-1):min(y+int(.12*H),H),xx]) for y,xx in zip(bottom,lx)])
        if touch.mean()<.34:continue
        # Determine the object footprint from its visible contact with the floor.
        edge=np.clip(np.percentile(bottom[touch],75)+.03*H,0,H-1)
        objects.append([float(x0/W),float(edge/H),float(w/W),float(h/H)])
    return floor,q,objects[:10],float(np.clip(ok.mean(),.1,.96))
def assess(pic):
    im=small(pic);H,W=im.shape[:2]
    if min(W,H)<100 or im.std()<4:raise ValueError('图片过小或没有清晰画面，请换一张能看见地面的场地照。')
    d=depth(im)
    result=_fit(d)
    if result is None:
        return dict(heat=picture(colored(d)),overlay=picture(im),mask='',quad=[],objects=[],score=0,ratio=0)
    floor,q,objects,score=result
    # Prefer a long straight back-wall contact over the full span of the floor mask.
    edges=cv2.Canny(cv2.GaussianBlur(cv2.cvtColor(im,cv2.COLOR_RGB2GRAY),(5,5),0),33,93)
    lines=cv2.HoughLinesP(edges,1,np.pi/360,threshold=30,minLineLength=max(22,W//4),maxLineGap=10)
    options=[]
    if lines is not None:
        for x1,y1,x2,y2 in lines[:,0]:
            if x2<=x1 or abs(y1-y2)>.038*H or x1>W*.48 or x2<W*.52:continue
            diff=abs((y1+y2)/(2*H)-np.mean(q[:2,1]))
            if diff<.05 and x2-x1<.9*W:options.append((diff-.012*(x2-x1)/W,x1,y1,x2,y2))
    if options:
        _,x1,y1,x2,y2=min(options)
        q[0]=[x1/W,y1/H];q[1]=[x2/W,y2/H]
    # Refine outdoor grass perimeter by local colour evidence.
    hsv=cv2.cvtColor(im,cv2.COLOR_RGB2HSV)
    grass=((hsv[:,:,0]>20)&(hsv[:,:,0]<80)&(hsv[:,:,1]>75)&(floor>0)).astype(np.uint8)
    grass=cv2.morphologyEx(grass,cv2.MORPH_CLOSE,np.ones((8,8),np.uint8))
    if grass.mean()>.13 and grass[round(H*.74):round(H*.85)].mean()>.42:
        floor*=cv2.dilate(grass,np.ones((7,7),np.uint8))
        ys,xs=np.where(floor)
        yL,yR=np.percentile(ys,[3,99])
        if yR-yL>.19*H:
            xi=xs[(ys>=yL)&(ys<yL+H*.035)]
            if len(xi)>10:
                l,r=np.percentile(xi,[4,96])
                if (r-l)>.25*W:
                    q[:2]=[[l/W,yL/H],[r/W,yL/H]]
                    q[2:,1]=min(.994,yR/H)
    mask=cv2.imencode('.png',floor*255)[1].tobytes()
    overlay=im.copy()
    overlay[floor>0]=overlay[floor>0]*.54+np.array([36,213,192])*.46
    for x,y,w,h in objects:cv2.rectangle(overlay,(int(W*x),int(H*(y-h))),(int(W*(x+w)),int(H*y)),(255,182,72),2)
    return dict(heat=picture(colored(d)),overlay=picture(overlay),mask=base64.b64encode(mask).decode('ascii'),quad=q.round(4).tolist(),
        objects=objects,score=round(score,2),ratio=round(float(floor.mean()),3))
def _align(main,other):
    """Register two overlapping photographs from ground-plane keypoints only."""
    a,mask,q=main
    b,mask2,_=other
    sift=cv2.SIFT_create(nfeatures=2500,contrastThreshold=.015)
    k1,d1=sift.detectAndCompute(cv2.cvtColor(a,cv2.COLOR_RGB2GRAY),mask)
    k2,d2=sift.detectAndCompute(cv2.cvtColor(b,cv2.COLOR_RGB2GRAY),mask2)
    if d1 is None or d2 is None or min(len(d1),len(d2))<15:return None
    pairs=cv2.BFMatcher().knnMatch(d1,d2,k=2)
    ok=[m for m,n in pairs if m.distance<n.distance*.73]
    if len(ok)<12:return None
    aa=np.float32([k1[m.queryIdx].pt for m in ok])
    bb=np.float32([k2[m.trainIdx].pt for m in ok])
    M,keep=cv2.findHomography(aa,bb,cv2.RANSAC,3.)
    if M is None or keep.sum()<10 or keep.mean()<.55:return None
    good=aa[keep.ravel().astype(bool)]
    if cv2.contourArea(cv2.convexHull(good))<.025*a.shape[0]*a.shape[1]:return None
    mapped=cv2.perspectiveTransform(q[None],M)[0]
    if not cv2.isContourConvex(mapped) or cv2.contourArea(mapped,oriented=True)<b.shape[0]*b.shape[1]*.04:return None
    norm=mapped/np.array(b.shape[:2][::-1])
    if np.max(norm)>1.65 or np.min(norm)<-.65:return None
    return mapped,int(keep.sum())
def _valid_quad(q):
    return q.shape==(4,2) and np.isfinite(q).all() and cv2.isContourConvex(q) and cv2.contourArea(q,oriented=True)>.008
def mosaic(photos,width,depth):
    """Rectify photos, align overlapping views and combine evidence in a metric frame."""
    sx=1080/max(width,depth)
    W,H=round(width*sx),round(depth*sx)
    box=np.float32([[0,0],[W-1,0],[W-1,H-1],[0,H-1]])
    acc=np.zeros((H,W,3),np.float32)
    count=np.zeros((H,W),np.float32)
    candidates=[];reports=[];ref=None;bestMask=None
    for j,item in enumerate(photos):
        im=small(item['im']);h,w=im.shape[:2]
        q=np.asarray(item['quad'],np.float32)
        if not _valid_quad(q):continue
        q*=np.float32([w,h])
        mask=cv2.imdecode(np.frombuffer(base64.b64decode(item['mask']),dtype='uint8'),0) if item.get('mask') else None
        if mask is None or mask.shape!=(h,w):mask=np.full((h,w),255,np.uint8)
        turn=int(item.get('turn') or 0)%4
        report={'id':item.get('id'),'matches':0,'used':True,'registered':False,'turn':turn}
        if ref is None:ref=((im,mask,q),turn)
        elif not item.get('manual') and item.get('angle','auto')=='auto':
            result=_align(ref[0],(im,mask,q))
            if result:
                q,report['matches']=result
                turn=ref[1];report.update(registered=True,turn=turn)
            else:
                report['used']=False
                reports.append(report)
                continue
        reports.append(report)
        dst=np.roll(box,-turn,axis=0).copy()
        mat=cv2.getPerspectiveTransform(q,dst)
        rgb=cv2.warpPerspective(im,mat,(W,H))
        seen=cv2.warpPerspective(mask,mat,(W,H),flags=cv2.INTER_NEAREST)>0
        # A known, manually calibrated quadrilateral may lie partly outside the inferred floor.
        if item.get('manual') and seen.mean()<.12:
            seen=cv2.warpPerspective(np.full_like(mask,255),mat,(W,H))>0
        weight=cv2.distanceTransform(np.pad(seen.astype('uint8'),1),cv2.DIST_L2,3)[1:-1,1:-1]
        weight=np.clip(weight/38,0,1)*max(float(item.get('score',.3)),.4)
        count+=weight;acc+=rgb*weight[:,:,None]
        for x,y,bw,bh in item.get('objects',[])[:10]:
            floor_edge=np.float32([[[x*w,y*h],[(x+bw)*w,y*h]]])
            edge=cv2.perspectiveTransform(floor_edge,mat)[0]/sx
            length=float(np.linalg.norm(edge[1]-edge[0]))
            if not .18<length<max(width,depth)*.62:continue
            edge=np.clip(edge,[.03,.03],[width-.03,depth-.03])
            length=float(np.linalg.norm(edge[1]-edge[0]))
            if length<.16:continue
            mid=np.mean(edge,axis=0)
            wide,deep=length,max(.35,min(1.5,.52*length))
            if turn%2:wide,deep=deep,wide
            xx=mid[0]-wide/2;yy=mid[1]-deep/2
            if xx<0 or yy<0 or xx+wide>=width or yy+deep>=depth:continue
            existing=next((f for f in candidates if math.hypot(xx-f['x'],yy-f['y'])<max(.42,.35*length)),None)
            if existing:existing['score']=.77;continue
            candidates.append(dict(kind='fixed',x=round(float(xx),2),y=round(float(yy),2),w=round(wide,2),d=round(deep,2),source='照片',score=.49,name='疑似障碍 '+str(len(candidates)+1)))
    if not reports:return dict(background='',boundary=[],features=[],reports=[],coverage=0)
    final=np.uint8(np.clip(acc/np.maximum(count[:,:,None],.001),0,255))
    final[count==0]=[29,40,58]
    # Only trace the portion supported by visible ground. Leave occluded corners for review.
    m=np.uint8(count>0)
    m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((17,17),np.uint8))
    curves,_=cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    area=float(m.mean());boundary=[]
    if curves and area>.17:
        curve=max(curves,key=cv2.contourArea)
        hull=curve if cv2.contourArea(curve)>.45*H*W else cv2.convexHull(curve)
        coarse=cv2.approxPolyDP(hull,.021*cv2.arcLength(hull,True),True)
        if cv2.contourArea(coarse,oriented=True)<0:coarse=coarse[::-1]
        for i,j in coarse.reshape(-1,2):
            x,y=float(i/(W-1)),float(j/(H-1))
            x=0 if x<.034 else 1 if x>.966 else x
            y=0 if y<.034 else 1 if y>.966 else y
            pt=[round(x*width,2),round(y*depth,2)]
            if pt not in boundary:boundary.append(pt)
    return dict(background=picture(final),boundary=boundary if len(boundary)>=3 else [],features=candidates,reports=reports,coverage=round(area,3))


