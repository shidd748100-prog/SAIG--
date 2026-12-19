/* 筑景 · 本地照片四角校正。全部坐标相对原图归一，顺序为左后、右后、右前、左前。 */
(() => {
'use strict'
const limit=(v,a,b)=>Math.min(b,Math.max(a,v))
const clone=q=>q.map(pair=>pair.slice())
const pointNames=['左后','右后','右前','左前']
const directions=['入口 → 场内','左侧 → 场内','背面 → 入口','右侧 → 场内']
const layers={src:'原照片',heat:'深度',overlay:'地面覆盖'}
function valid(q){
 if(!Array.isArray(q)||q.length!==4||!q.every(pt=>Array.isArray(pt)&&pt.length===2&&pt.every(v=>Number.isFinite(v)&&v>=0&&v<=1)))return false
 for(let i=0;i<4;i++){
  const [a,b]=q[i],[c,d]=q[(i+1)%4],[e,f]=q[(i+2)%4]
  if((c-a)*(f-d)-(d-b)*(e-c)<.0008||Math.hypot(c-a,d-b)<.012)return false
 }
 return true
}
// 单应变换：把单位方形中的点投影到照片中的地面四边形。
function matrix(q){
 const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=q
 const a=x1-x2,b=x3-x2,m=y1-y2,n=y3-y2,s=x0-x1+x2-x3,t=y0-y1+y2-y3
 const det=a*n-b*m,g=(s*n-b*t)/det,k=(a*t-s*m)/det
 return [x1*(1+g)-x0,x3*(1+k)-x0,x0,y1*(1+g)-y0,y3*(1+k)-y0,y0,g,k]
}
async function source(url){
 if(!/^data:image\/(?:jpg|jpeg|png|webp);base64,/i.test(url)&&!/^\/assets\/[\w.-]+$/i.test(url))throw Error('请使用本地场地照片。')
 const img=new Image()
 img.src=url
 try{await img.decode()}catch{throw Error('图片无法读取，请重新选择。')}
 if(!img.naturalWidth||!img.naturalHeight)throw Error('图片尺寸无效。')
 const ratio=Math.min(1,1800/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas')
 c.width=Math.max(2,Math.round(img.naturalWidth*ratio));c.height=Math.max(2,Math.round(img.naturalHeight*ratio))
 const ctx=c.getContext('2d',{willReadFrequently:true})
 ctx.drawImage(img,0,0,c.width,c.height)
 return {img,width:c.width,height:c.height,data:ctx.getImageData(0,0,c.width,c.height).data}
}
// 反查源像素并双线性插值，避免投影后地面处出现未覆盖的像素。
function project(ctx,out,photo,M,turn){
 const {width:W,height:H,data:dest}=out,{width:w,height:h,data:src}=photo
 const [a,b,c,d,e,f,g,k]=M
 for(let y=0,ptr=0;y<H;y++){
  const t=y/(H-1)
  for(let x=0;x<W;x++,ptr+=4){
   const s=x/(W-1),u=turn===0?s:turn===1?t:turn===2?1-s:1-t,v=turn===0?t:turn===1?1-s:turn===2?1-t:s
   const den=1+g*u+k*v
   const X=limit((a*u+b*v+c)/den*(w-1),0,w-1),Y=limit((d*u+e*v+f)/den*(h-1),0,h-1)
   const i=Math.min(X|0,w-2),j=Math.min(Y|0,h-2),dx=X-i,dy=Y-j,p=(j*w+i)*4,r=p+w*4
   for(let l=0;l<4;l++)dest[ptr+l]=(src[p+l]*(1-dx)+src[p+4+l]*dx)*(1-dy)+(src[r+l]*(1-dx)+src[r+4+l]*dx)*dy
  }
 }
 ctx.putImageData(out,0,0)
}
async function mount(el,image,onapply){
 if(!el)throw Error('缺少标定区域')
 const hasQuad=valid(image?.quad),start=hasQuad?clone(image.quad):[[.23,.52],[.77,.52],[.94,.91],[.06,.91]]
 const firstTurn=Number.isInteger(image?.turn)&&image.turn>=0&&image.turn<=3?image.turn:0
 let quad=clone(start),turn=firstTurn,active=0,drag=null,photo=null,frame=0,zoom=4,busy=false,ref=null,version=0,mode='src'
 const available=Object.keys(layers).filter(k=>k==='src'||image?.[k])
 const tpl=(key,vals)=>vals.map((v,i)=>'<button type="button" data-za-'+key+'="'+i+'">'+v+'</button>').join('')
 el.innerHTML='<section class="za26"><div class="za26-head"><strong></strong><div class="za26-tabs">'+tpl('layer',available.map(k=>layers[k]))+'</div></div>'+
  '<div class="za26-main"><div class="za26-left"><div class="za26-holder"><div class="za26-stage"><div class="za26-picture"></div>'+
  '<svg viewBox="0 0 1000 1000" preserveAspectRatio="none"><path class="za26-dim" fill-rule="evenodd"></path><path class="za26-grid" vector-effect="non-scaling-stroke"></path><polygon vector-effect="non-scaling-stroke"></polygon></svg>'+
  pointNames.map((v,i)=>'<button type="button" data-za-handle="'+i+'" aria-label="角点 '+(i+1)+' '+v+'，方向键微调">'+(i+1)+'</button>').join('')+
  '</div></div><div class="za26-tabs za26-which">'+tpl('choose',pointNames.map((v,i)=>(i+1)+' '+v))+'</div>'+
  '<div class="za26-adjust"><canvas class="za26-lens" width="232" height="158"></canvas><div class="za26-box"><div class="za26-tools"><strong>局部放大</strong><button type="button" data-za-zoom="-1" aria-label="缩小">−</button><output>4×</output><button type="button" data-za-zoom="1" aria-label="放大">＋</button></div><span class="za26-pos"></span></div>'+
  '<div class="za26-move">'+tpl('move',['←','↑','↓','→'])+'</div></div></div>'+
  '<aside><div class="za26-label"><strong>正射预览</strong><span>地面归一化</span></div><div class="za26-preview"><canvas width="420" height="420"></canvas>'+
  '<span data-za-edge="0"></span><span data-za-edge="1"></span><span data-za-edge="2"></span><span data-za-edge="3"></span></div>'+
  '<strong>拍摄方向</strong><div class="za26-tabs za26-directions">'+tpl('turn',directions.map((v,i)=>v+' · '+(90*i)+'°'))+'</div>'+
  '<p>正射预览仅校正地面，不代表真实长宽比。请用现场实测尺寸定标。</p></aside></div>'+
  '<p class="za26-notice" role="status">正在载入照片…</p><div class="za26-footer"><button type="button" class="btn" data-za-reset>重置</button><button type="button" class="btn primary" data-za-apply disabled>应用校正</button></div></section>'
 const root=el.querySelector('.za26'),q=s=>root.querySelector(s),all=s=>[...root.querySelectorAll(s)]
 const stage=q('.za26-stage'),handles=all('[data-za-handle]'),notice=q('.za26-notice'),apply=q('[data-za-apply]')
 const ctx=q('.za26-preview canvas').getContext('2d'),out=ctx.createImageData(420,420),lens=q('.za26-lens').getContext('2d')
 const guide='将四角拖到同一地面范围，或先选角点再点照片定位。方向键微调 1 像素，按住 Shift 调整 10 像素。'
 const cache=new Map(),get=key=>{if(!cache.has(key))cache.set(key,source(image[key]));return cache.get(key)}
 q('.za26-head strong').textContent=image?.name||'现场照片'
 const message=(msg,bad=false)=>{notice.textContent=msg;notice.classList.toggle('warning',bad)}
 const select=(key,i)=>all('[data-za-'+key+']').forEach((b,j)=>{b.classList.toggle('za26-on',i===j);b.setAttribute('aria-pressed',i===j?'true':'false')})
 function draw(){
  frame=0;if(!photo)return
  const M=matrix(quad),[a,b,c,d,e,f,g,k]=M
  function vec(u,v){return 1000*(a*u+b*v+c)/(1+g*u+k*v)+','+1000*(d*u+e*v+f)/(1+g*u+k*v)}
  const coords=quad.map(([x,y])=>x*1000+','+y*1000).join(' ')
  q('polygon').setAttribute('points',coords)
  q('.za26-dim').setAttribute('d','M0 0H1000V1000H0Z M'+coords+'Z')
  q('.za26-grid').setAttribute('d',[.25,.5,.75].map(n=>'M'+vec(n,0)+'L'+vec(n,1)+'M'+vec(0,n)+'L'+vec(1,n)).join(' '))
  handles.forEach((b,i)=>{b.style.left=quad[i][0]*100+'%';b.style.top=quad[i][1]*100+'%'})
  select('choose',active);select('handle',active);select('turn',turn);select('layer',available.indexOf(mode))
  all('[data-za-edge]').forEach((n,i)=>n.textContent=(i+4-turn)%4+1)
  project(ctx,out,photo,M,turn)
  const [x,y]=quad[active],lw=lens.canvas.width,lh=lens.canvas.height,im=photo.img
  lens.fillStyle='#091422';lens.fillRect(0,0,lw,lh)
  const dw=stage.clientWidth*zoom*2||lw*4,dh=dw*ref.naturalHeight/ref.naturalWidth
  lens.drawImage(im,lw/2-dw*x,lh/2-dh*y,dw,dh)
  lens.beginPath();lens.moveTo(lw/2,0);lens.lineTo(lw/2,lh);lens.moveTo(0,lh/2);lens.lineTo(lw,lh/2)
  lens.strokeStyle='#071324a8';lens.lineWidth=5;lens.stroke();lens.strokeStyle='#ffd489';lens.lineWidth=2;lens.stroke()
  q('output').textContent=zoom+'×'
  q('.za26-pos').textContent='X '+Math.round(x*(ref.naturalWidth-1))+'  ·  Y '+Math.round(y*(ref.naturalHeight-1))+' px'
 }
 function refresh(){if(!frame)frame=requestAnimationFrame(draw)}
 async function show(key){
  const token=++version
  try{
   const next=await get(key)
   if(token!==version||!el.contains(root))return
   if(!ref){
    ref=next.img
    stage.style.aspectRatio=ref.naturalWidth+'/'+ref.naturalHeight
    stage.style.maxWidth=Math.round(322*ref.naturalWidth/ref.naturalHeight)+'px'
   }
   photo=next;mode=key;q('.za26-picture').replaceChildren(photo.img)
   apply.disabled=false;message(!hasQuad&&token===1?'暂未检测到完整四角，请按现场地面标定后再应用。':guide)
   draw()
  }catch(err){message(err.message,true)}
 }
 await show('src')
 if(!photo||!el.contains(root))return
 function place(x,y){
  const candidate=clone(quad)
  candidate[active]=[limit(x,0,1),limit(y,0,1)]
  if(!valid(candidate)){message('四个角需顺时针围合，不能交叉或重合。',true);return}
  quad=candidate;message(guide);refresh()
 }
 function nudge(i,step=1){
  const [x,y]=quad[active],[dx,dy]=[[-1,0],[0,-1],[0,1],[1,0]][i]
  place(x+dx*step/Math.max(1,ref.naturalWidth-1),y+dy*step/Math.max(1,ref.naturalHeight-1))
 }
 stage.onpointerdown=e=>{
  if(busy||drag||e.button!==0)return
  const b=e.target.closest('[data-za-handle]')
  const {left,top,width:w,height:h}=stage.getBoundingClientRect()
  if(!b){place((e.clientX-left)/w,(e.clientY-top)/h);return}
  active=+b.dataset.zaHandle;b.focus({preventScroll:true})
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,start:clone(quad),w,h}
  stage.setPointerCapture(e.pointerId);refresh()
 }
 stage.onpointermove=e=>{
  if(drag&&drag.id===e.pointerId)place(drag.start[active][0]+(e.clientX-drag.x)/drag.w,drag.start[active][1]+(e.clientY-drag.y)/drag.h)
 }
 stage.onpointerup=e=>{if(drag?.id===e.pointerId)drag=null}
 stage.onpointercancel=stage.onlostpointercapture=e=>{if(drag?.id===e.pointerId){quad=drag.start;drag=null;refresh()}}
 handles.forEach((b,i)=>{
  b.onfocus=()=>{active=i;refresh()}
  b.onkeydown=e=>{
   const idx=['ArrowLeft','ArrowUp','ArrowDown','ArrowRight'].indexOf(e.key)
   if(idx>=0&&!busy){e.preventDefault();active=i;nudge(idx,e.shiftKey?10:1)}
  }
 })
 all('[data-za-choose]').forEach((b,i)=>b.onclick=()=>{active=i;handles[i].focus({preventScroll:true});refresh()})
 all('[data-za-zoom]').forEach(b=>b.onclick=()=>{zoom=limit(zoom+Number(b.dataset.zaZoom),2,12);refresh()})
 all('[data-za-move]').forEach((b,i)=>b.onclick=e=>nudge(i,e.shiftKey?10:1))
 all('[data-za-layer]').forEach((b,i)=>b.onclick=()=>show(available[i]))
 all('[data-za-turn]').forEach((b,i)=>b.onclick=()=>{turn=i;refresh()})
 q('[data-za-reset]').onclick=()=>{quad=clone(start);turn=firstTurn;active=0;zoom=4;message(guide);refresh()}
 apply.onclick=async()=>{
  if(busy)return
  busy=true;root.inert=true;message('正在应用四角和拍摄方向…')
  try{
   await onapply({quad:clone(quad),turn})
   message('已应用校正。')
  }catch(e){message(e.message||'校正未完成，请重试。',true)}
  finally{busy=false;root.inert=false}
 }
}
window.ZAlign={mount}
})();

