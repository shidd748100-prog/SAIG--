/* 筑景 · 平面测绘。图像仅作为参考，所有坐标均保存在同一米制坐标系。 */
(() => {
'use strict'
const groups={
 wall:['墙体','W','#b6c9e5',3,.2],door:['入口','D','#6ae2bd',1.8,1.1],
 window:['窗户','F','#79d7ff',2,.15],column:['立柱','C','#ffc580',.55,.55],
 fixed:['固定设施','S','#c6a7ff',1.8,.95],zone:['预留区','R','#fd9a9d',2.6,1.6]
}
const keys=Object.keys(groups)
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v))
const round=v=>Math.round((v+Number.EPSILON)*100)/100
const fmt=n=>String(round(n))
const len=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1])
const vector=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
const area=b=>b.reduce((n,a,i)=>n+vector([0,0],a,b[(i+1)%b.length]),0)/2
const frame=m=>[[0,0],[m.width,0],[m.width,m.depth],[0,m.depth]]
const copy=v=>JSON.parse(JSON.stringify(v))
const code=(n)=>String(n+1).padStart(2,'0')
const boundCode=i=>'P'+code(i)
const epsilon=1e-7
const num=Number.isFinite
function tags(m){
 const n={}
 return m.features.map(f=>{
  const kind=f.kind
  n[kind]=(n[kind]||0)+1
  return (groups[kind]?.[1]||'?')+code(n[kind]-1)
 })
}
function closest(a,b,p){
 const dx=b[0]-a[0],dy=b[1]-a[1]
 const t=clamp(((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1),0,1)
 return [a[0]+dx*t,a[1]+dy*t]
}
function nearest(b,p){
 let distance=Infinity,point,index
 for(const [i,a] of b.entries()){
  const v=closest(a,b[(i+1)%b.length],p),d=len(v,p)
  if(d<distance){distance=d;point=v;index=i}
 }
 return {distance,point,index}
}
function lies(a,b,p){
 return Math.abs(vector(a,b,p))<epsilon&&len(closest(a,b,p),p)<epsilon
}
function crosses(a,b,c,d){
 if(lies(a,b,c)||lies(a,b,d)||lies(c,d,a)||lies(c,d,b))return true
 return vector(a,b,c)*vector(a,b,d)<0&&vector(c,d,a)*vector(c,d,b)<0
}
function dimensionErrors({width:w,depth:d,height:h}){
 const r=[]
 if(!num(w)||!num(d)||Math.min(w,d)<8||Math.max(w,d)>100)r.push('场地宽度和进深须为 8–100 m。')
 else if(Math.max(w,d)>4*Math.min(w,d))r.push('场地长短边之比不能大于 4，请分区测绘。')
 if(!num(h)||h<2.8||h>40)r.push('场地净高须为 2.8–40 m。')
 return r
}
function validate(m){
 if(!m||typeof m!=='object')return ['缺少场地数据。']
 const errors=dimensionErrors(m)
 const {boundary:b,width:w,depth:d,features}=m
 if(!Array.isArray(b)||b.length<3||!b.every(pt=>Array.isArray(pt)&&num(pt[0])&&num(pt[1]))){
  errors.push('边界至少需要三个有效顶点。')
 }else{
  if(b.some(([x,y])=>x<0||y<0||x>w+epsilon||y>d+epsilon))errors.push('顶点超出场地外框。')
  const signed=area(b)
  if(Math.abs(signed)<.01)errors.push('边界没有围合出有效面积。')
  else if(signed<0)errors.push('边界方向须为顺时针，请反转顺序。')
  for(let i=0;i<b.length;i++){
   const a=b[i],next=b[(i+1)%b.length],prev=b[(i+b.length-1)%b.length]
   if(len(a,next)<.0099){errors.push(boundCode(i)+' 与下一顶点重合。');break}
   if(lies(prev,a,next)||lies(a,next,prev)){errors.push(boundCode(i)+' 附近存在回折边。');break}
   let conflict=false
   for(let j=i+2;j<b.length;j++){
    if(i===0&&j===b.length-1)continue
    if(crosses(a,next,b[j],b[(j+1)%b.length])){
      errors.push(boundCode(i)+' 和 '+boundCode(j)+' 起始的边相交，请调整顶点。')
      conflict=true;break
    }
   }
   if(conflict)break
  }
 }
 if(!Array.isArray(features))errors.push('缺少场地构件清单。')
 else features.forEach((f,i)=>{
  const label=String(f?.name||'构件 '+(i+1)).slice(0,36)
  if(!f||!keys.includes(f.kind))errors.push(label+' 的类别无效。')
  else if(![f.x,f.y,f.w,f.d].every(num)||f.w<=0||f.d<=0)errors.push(label+' 的坐标或尺寸无效。')
  else if(f.x<0||f.y<0||f.x+f.w>w+epsilon||f.y+f.d>d+epsilon)errors.push(label+' 超出外框，请调整位置或尺寸。')
 })
 return errors
}
function drawing(m,mode){
 const layout=mode==='layout',print=mode==='print'
 const W=layout?1100:1240,L=layout?0:70,T=layout?0:print?145:64,K=1100/m.width
 const B=T+m.depth*K,R=L+1100,H=B+(layout?0:print?164:59)
 const map=pt=>[L+pt[0]*K,T+pt[1]*K]
 return {W,H,L,T,B,R,K,map}
}
async function backdrop(url){
 if(!url)return null
 if(!/^(?:data:image\/(?:jpg|jpeg|webp|png);base64,|\/assets\/[\w-]+\.(?:jpg|jpeg|webp|png)$)/i.test(url))return null
 const img=new Image();img.src=url
 try{await img.decode();return img}catch{return null}
}
function paint(canvas,m,mode,px,opts={}){
 const {W,H,L,T,B,R,K,map}=drawing(m,mode),layout=mode==='layout',print=mode==='print',edit=mode==='edit'
 const width=Math.floor(clamp(px,1,Math.min(5500,8192*W/H,Math.sqrt(18000000*W/H))))
 const height=Math.max(1,Math.round(width*H/W))
 if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
 const c=canvas.getContext('2d'),scale=width/W
 c.setTransform(scale,0,0,scale,0,0);c.lineJoin='round';c.lineCap='round'
 const boundary=m.boundary.map(map),codes=tags(m),extents=m.features.map(f=>[L+K*f.x,T+K*f.y,K*f.w,K*f.d])
 const white='#e6f0ff',soft='#afc6e4',ice='#90caff',dim='#829fbf'
 function line(x,y,a,b,col=dim,weight=1,dash=[]){
  c.beginPath();c.moveTo(x,y);c.lineTo(a,b);c.setLineDash(dash)
  c.strokeStyle=col;c.lineWidth=weight;c.stroke();if(dash.length)c.setLineDash([])
 }
 function box(x,y,w,h,fill,r=0,stroke='',s=1){
  c.beginPath();c.roundRect(x,y,w,h,r)
  if(fill){c.fillStyle=fill;c.fill()}
  if(stroke){c.strokeStyle=stroke;c.lineWidth=s;c.stroke()}
 }
 function circle(x,y,r,fill,stroke='',s=1){
  c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=fill;c.fill()
  if(stroke){c.strokeStyle=stroke;c.lineWidth=s;c.stroke()}
 }
 function font(size,weight){c.font=weight+' '+size+'px "Segoe UI","Microsoft YaHei","PingFang SC",sans-serif'}
 function text(s,x,y,color=soft,size=16,bold=500,align='center'){
  font(size,bold);c.fillStyle=color;c.textBaseline='middle';c.textAlign=align;c.fillText(String(s),x,y)
 }
 function poly(){
  c.beginPath()
  boundary.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y))
  c.closePath()
 }
 function hatch(x,y,w,h,col,step=14){
  c.save();c.beginPath();c.rect(x,y,w,h);c.clip()
  for(let u=-h;u<w;u+=step)line(x+u,y+h,x+u+h,y,col,1.25)
  c.restore()
 }
 function dimension(x,y,size,label,vertical){
  c.save();c.translate(x,y);if(vertical)c.rotate(-Math.PI/2)
  font(18,600);const gap=c.measureText(label).width/2+12
  line(0,0,size/2-gap,0,dim);line(size/2+gap,0,size,0,dim)
  for(const u of [0,size]){line(u,-9,u,9,dim);line(u-5,6,u+5,-6,soft,1.8)}
  text(label,size/2,-1,white,18,600)
  c.restore()
 }
 const bg=c.createLinearGradient(0,0,W,H)
 bg.addColorStop(0,'#11233a');bg.addColorStop(1,'#0e1628')
 box(0,0,W,H,bg)
 if(!layout){
  box(L,T,R-L,B-T,'#0b1324')
  c.save();c.beginPath();c.rect(L,T,R-L,B-T);c.clip()
  hatch(L,T,R-L,B-T,'#30435d66',16)
  c.restore()
 }
 poly();c.fillStyle='#172e47';c.fill()
 if(opts.image&&opts.opacity>0){
  c.save()
  c.globalAlpha=opts.opacity
  c.drawImage(opts.image,L,T,R-L,B-T)
  c.restore()
 }
 if(!layout){
  const step=K>=42?.5:K>=24?1:2,major=step*5
  for(const horizontal of [true,false]){
   const long=horizontal?m.width:m.depth
   for(let i=0;i*step<=long+epsilon;i++){
    const v=i*step,u=v*K,big=i%5===0,s=big?8:4,col=big?'#98bde038':'#81a8d21a'
    if(horizontal){
     line(L+u,T,L+u,B,col,big?1.3:1)
     line(L+u,T-s,L+u,T,dim)
     if(big)text(fmt(v),L+u,T-23,soft,15)
    }else{
     line(L,T+u,R,T+u,col,big?1.3:1)
     line(L-s,T+u,L,T+u,dim)
     if(big)text(fmt(v),L-24,T+u,soft,15)
    }
   }
  }
  for(let u=major;u<m.width;u+=major)for(let v=major;v<m.depth;v+=major){
   const x=L+u*K,y=T+v*K
   line(x-4,y,x+4,y,'#cfebff6b',1.2);line(x,y-4,x,y+4,'#cfebff6b',1.2)
  }
  text('X →',R,T-46,ice,15,600,'right');text('Y ↓',L-46,T+13,ice,15,600)
  line(L-8,T-8,R+8,T-8,'#abc9f02d');line(L-8,T-8,L-8,B+8,'#abc9f02d')
  for(const x of [L,R])line(x,B+7,x,B+41,dim)
  for(const y of [T,B])line(R+7,y,R+43,y,dim)
  dimension(L,B+33,R-L,fmt(m.width)+' m',false);dimension(R+35,B,B-T,fmt(m.depth)+' m',true)
  if(print){
   text('场地平面图',36,45,white,29,650,'left')
   text('筑景   /   测绘草图',207,46,soft,18,500,'left')
   const stats='外框 '+fmt(m.width)+' × '+fmt(m.depth)+' m     净高 '+fmt(m.height)+' m     围合面积 '+fmt(Math.abs(area(m.boundary)))+' m²'
   text(stats,W-37,46,white,19,600,'right')
   line(36,87,W-36,87,'#bdd2ee40')
   line(37,B+67,W-37,B+67,'#bdd2ee45')
   const labels=keys.filter(k=>m.features.some(v=>v.kind===k))
   labels.forEach((k,i)=>{
    const x=40+i*143
    box(x,B+85,12,12,groups[k][2],3)
    text(groups[k][1]+' '+groups[k][0]+' × '+m.features.filter(f=>f.kind===k).length,x+20,B+91,white,16,500,'left')
   })
   const scaleHint=opts.denom?'标称比例 1∶'+opts.denom+'　·　':''
   text(scaleHint+'单位 m　·　原点位于左上角　·　搭建前请现场复尺。',38,B+135,soft,16,500,'left')
   const measure=[.5,1,2,3,5,10,20].filter(x=>x*K<=210).pop()||1
   const len=measure*K,sx=W-42-len
   for(let j=0;j<4;j++)box(sx+j*len/4,B+115,len/4,8,j%2?'#456082':soft,0,soft)
   text('0',sx,B+99);text(measure+' m',W-42,B+99,soft,16,500,'right')
  }
 }
 poly();c.strokeStyle='#80b8ff45';c.lineWidth=9;c.stroke()
 poly();c.strokeStyle=opts.problem?'#ff998c':'#a8d8ff';c.lineWidth=layout?6:3;c.stroke()
 const tagsPos=[],picked=opts.selected||{}
 function overlaps(a,b){
  return a[0]<b[0]+b[2]+4&&a[1]<b[1]+b[3]+4&&a[0]+a[2]+4>b[0]&&a[1]+a[3]+4>b[1]
 }
 if(opts.labels!==false||picked.type==='vertex'){
  for(let i=0;i<boundary.length;i++){
   const a=boundary[i],b=boundary[(i+1)%boundary.length],dist=len(a,b)
   if(dist<87)continue
   const dx=(b[0]-a[0])/dist,dy=(b[1]-a[1])/dist
   const x=(a[0]+b[0])/2-dy*20,y=(a[1]+b[1])/2+dx*20
   const tag=[x-34,y-12,68,24]
   if(x<L||x>R||y<T||y>B||tagsPos.some(t=>overlaps(t,tag))||extents.some(t=>overlaps(t,tag)))continue
   const val=fmt(dist/K)+' m'
   tagsPos.push(tag)
   c.save();c.translate(x,y)
   const angle=Math.atan2(dy,dx)
   c.rotate(dx<0?angle+Math.PI:angle)
   font(15,600);const width=c.measureText(val).width+12
   box(-width/2,-11,width,22,'#0c1d31d9',5)
   text(val,0,0,'#b8d8f8',15,600)
   c.restore()
  }
 }
 const hitTags=[]
 const order=m.features.map((f,i)=>i).sort((i,j)=>m.features[j].w*m.features[j].d-m.features[i].w*m.features[i].d)
 for(const i of order){
  const f=m.features[i],kind=f.kind
  if(layout&&!['door','window'].includes(kind))continue
  const sel=picked.type==='feature'&&picked.i===i
  const [x,y,w,h]=extents[i],tone=groups[kind]?.[2]||white,cx=x+w/2,cy=y+h/2
  if(!(w>0&&h>0))continue
  c.save();c.beginPath();c.rect(x,y,w,h);c.clip()
  box(x,y,w,h,tone+({door:'4d',wall:'c2',column:'9b',zone:'20',fixed:'44',window:'77'}[kind]||'50'))
  if(kind==='wall'||kind==='fixed'||kind==='zone')hatch(x,y,w,h,kind==='wall'?'#213954b5':tone+'7c',kind==='wall'?8:14)
  if(kind==='column'){
   line(x,y,x+w,y+h,'#533f25',1.7);line(x+w,y,x,y+h,'#533f25',1.7)
  }
  if(kind==='window'){
   for(const n of [.24,.76]){
    if(w>=h)line(x,y+h*n,x+w,y+h*n,tone,1.75)
    else line(x+w*n,y,x+w*n,y+h,tone,1.75)
   }
  }
  if(kind==='door'){
   // Draw the clear opening, without inferring hinge details from the photo.
   const v=nearest(m.boundary,[f.x+f.w/2,f.y+f.d/2])
   const m1=boundary[v.index],m2=boundary[(v.index+1)%boundary.length]
   const theta=Math.atan2(m2[1]-m1[1],m2[0]-m1[0])
   c.translate(cx,cy);c.rotate(theta)
   const r=Math.max(3,Math.min(w,h)*.38)
   line(0,-r,0,r,tone,2.6)
   line(0,r,-r*.46,r*.49,tone,2.6);line(0,r,r*.46,r*.49,tone,2.6)
  }
  c.restore()
  if(kind==='zone')c.setLineDash([8,5])
  box(x,y,w,h,null,0,tone,sel?3:2)
  c.setLineDash([])
  if(sel){
   box(x-4,y-4,w+8,h+8,null,4,'#fff',1.5)
   for(const a of [x,x+w])for(const b of [y,y+h])box(a-4,b-4,8,8,'#fff',2,ice)
   line(x,y,L,y,'#c0ebff91',1.2,[4,4]);line(x,y,x,T,'#c0ebff91',1.2,[4,4])
  }
  if(opts.labels===false&&!sel)continue
  const name=String(f.name||groups[kind]?.[0]||'').trim()
  const caption=layout?(kind==='window'?'窗':name||'入口'):codes[i]+'  '+(name.length>9?name.slice(0,8)+'…':name)
  const fontSize=layout?17:16
  font(fontSize,600)
  let tag=null,display=caption
  for(const value of [caption,codes[i]]){
   const lw=Math.ceil(c.measureText(value).width+16),lh=27
   const centers=[[cx,y+h+25],[cx,y-25],[x+w+lw/2+14,cy],[x-lw/2-14,cy],[x+lw/2+4,y+h+25],[x+w-lw/2-4,y-25],[x+lw/2+4,y-25],[x+w-lw/2-4,y+h+25]]
   if(w>lw+10&&h>lh+9&&kind!=='door')centers.unshift([cx,cy])
   for(const [a,b] of centers){
    const t=[a-lw/2,b-lh/2,lw,lh]
    if(t[0]<L+4||t[0]+lw>R-4||t[1]<T+4||t[1]+lh>B-4)continue
    if(tagsPos.some(q=>overlaps(t,q)))continue
    if(extents.some((q,j)=>j!==i&&overlaps(t,q)))continue
    tag=t;display=value;break
   }
   if(tag)break
  }
  if(!tag){display=codes[i];tag=[clamp(cx-24,L,R-48),clamp(cy-13,T,B-26),48,26]}
  const [a,b,tw,th]=tag,lx=a+tw/2,ly=b+th/2
  line(clamp(lx,x,x+w),clamp(ly,y,y+h),lx,ly,tone,1.4)
  box(a,b,tw,th,'#0c182bf2',6,sel?'#fff':tone+'9c',sel?2:1)
  text(display,lx,ly,tone,fontSize,600)
  tagsPos.push(tag);hitTags.push({rect:tag,i})
 }
 if(edit){
  for(let i=0;i<boundary.length;i++){
   const [x,y]=boundary[i],sel=picked.type==='vertex'&&picked.i===i
   if(sel){
    line(x,y,L,y,ice,1,[5,4]);line(x,y,x,T,ice,1,[5,4])
    circle(x,y,15,'#b7dcff50');circle(x,y,8,'#ffffff','#448fc8',2.3)
    const tx=clamp(x+29,L+17,R-17),ty=y+25>B?y-22:y+22
    box(tx-21,ty-12,42,24,'#bcdcff',6)
    text(boundCode(i),tx,ty,'#182c47',15,700)
   }else circle(x,y,opts.tool==='vertex'?6.5:4,'#152b4c',ice,2.1)
  }
  const a=opts.measure?.[0],b=opts.measure?.[1]
  if(a){
   const [x,y]=map(a)
   if(b){
    const [u,v]=map(b),val=fmt(len(a,b))+' m'
    line(x,y,u,v,'#ffda8d',2.7,[8,5]);circle(u,v,6,'#ffda8d','#111b2d',2)
    const lx=(x+u)/2,ly=(v+y)/2-20
    box(lx-54,ly-15,108,30,'#372e23',8,'#ffda8d')
    text(val,lx,ly,'#ffda8d',17,650)
   }
   circle(x,y,6,'#ffda8d','#111b2d',2)
  }
 }
 return {extents,hitTags,boundary}
}
// Embed a nominal print scale in the PNG. Printed sheets still carry a visual ruler
// because viewers may ignore pHYs or print using “fit to page”.
async function scaledPNG(canvas,model,denominator){
 const raw=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
 if(!raw)throw Error('图纸过大，请缩小导出尺寸。')
 if(!denominator)return raw
 const {W,K}=drawing(model,'print')
 const ppm=Math.round(canvas.width*K*denominator/W)
 const chunk=new Uint8Array(21),view=new DataView(chunk.buffer)
 view.setUint32(0,9);chunk.set([112,72,89,115],4)
 view.setUint32(8,ppm);view.setUint32(12,ppm);chunk[16]=1
 let crc=0xffffffff
 for(const v of chunk.slice(4,17)){
  crc^=v
  for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)
 }
 view.setUint32(17,(crc^0xffffffff)>>>0)
 const bytes=new Uint8Array(await raw.arrayBuffer())
 const data=new DataView(bytes.buffer)
 const out=[bytes.slice(0,33),chunk]
 for(let from=33;from+12<=bytes.length;){
  const next=from+data.getUint32(from)+12
  if(next>bytes.length)throw Error('PNG 编码错误，请再次导出。')
  if(data.getUint32(from+4)!==0x70485973)out.push(bytes.subarray(from,next))
  from=next
 }
 return new Blob(out,{type:'image/png'})
}
async function draw(model,width=2000,layout=false,denom=0){
 const c=document.createElement('canvas')
 const issues=validate(model)
 if(issues.length)throw Error(issues[0])
 paint(c,model,layout?'layout':'print',width,{denom})
 return c
}
// DXF R2007, UTF-8 without BOM. Model space is always millimetres at 1:1.
// Keep the incoming survey immutable. The conversion inverts Y about the site's lower edge.
function dxf(model){
 const invalid=validate(model)
 if(invalid.length)throw Error(invalid[0])
 const layers={
  '0':[7,18],BOUNDARY:[7,50],WALL:[8,35],DOOR:[3,30],WINDOW:[4,25],COLUMN:[2,35],FIXED:[6,30],ZONE:[1,25],
  SYMBOLS:[8,13],LABELS:[7,18],DIMENSIONS:[4,18],NOTES:[7,18],SCHEDULE:[9,13]
 }
 const body=[],append=(...v)=>body.push(...v)
 const mm=v=>Math.round(v*1000000)/1000
 const clean=s=>Array.from(String(s??'').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g,' ')
  .replace(/%/g,'％').replace(/\\/g,'＼').trim()).slice(0,48).join('')
 const W=mm(model.width),D=mm(model.depth),t=clamp(Math.round(Math.min(W,D)/88),75,480)
 const rows=Math.max(5,Math.floor((D-4*t)/(2.45*t))-1)
 const groupsCount=Math.ceil(model.features.length/rows)
 const sheetW=49*t,colStride=sheetW+3*t
 const minX=-3*t,minY=-10*t,maxX=W+10*t+groupsCount*colStride,maxY=D+10*t
 const vHeight=Math.max(maxY-minY,(maxX-minX)/1.55)*1.04
 let id=256
 const next=()=> (++id).toString(16).toUpperCase()
 const table=(type,owner,n)=>append(0,'TABLE',2,type,5,owner,330,'0',100,'AcDbSymbolTable',70,n)
 const record=(type,owner,subtype,key=next())=>append(0,type,5,key,330,owner,100,'AcDbSymbolTableRecord',100,subtype)
 const entity=(type,layer,subtype)=>append(0,type,5,next(),330,'1F',100,'AcDbEntity',8,layer,100,subtype)
 const line=(layer,x0,y0,x1,y1)=>{
  entity('LINE',layer,'AcDbLine');append(10,x0,20,y0,30,0,11,x1,21,y1,31,0)
 }
 const polygon=(layer,points)=>{
  entity('LWPOLYLINE',layer,'AcDbPolyline')
  append(90,points.length,70,1)
  for(const [x,y] of points)append(10,x,20,y)
 }
 function label(layer,x,y,s,height=t,angle=0){
  entity('TEXT',layer,'AcDbText')
  append(10,x,20,y,30,0,40,height,1,clean(s),50,angle,7,'ZH-CN',100,'AcDbText')
 }
 append(0,'SECTION',2,'HEADER',
  9,'$ACADVER',1,'AC1021',9,'$DWGCODEPAGE',3,'ANSI_936',
  9,'$INSBASE',10,0,20,0,30,0,9,'$EXTMIN',10,minX,20,minY,30,0,
  9,'$EXTMAX',10,maxX,20,maxY,30,0,9,'$LIMMIN',10,minX,20,minY,9,'$LIMMAX',10,maxX,20,maxY,
  9,'$INSUNITS',70,4,9,'$MEASUREMENT',70,1,9,'$LUNITS',70,2,9,'$LUPREC',70,3,
  9,'$CLAYER',8,'0',9,'$TEXTSTYLE',7,'ZH-CN',9,'$TEXTSIZE',40,t,9,'$TILEMODE',70,1,
  9,'$HANDSEED',5,'FFFFFF',0,'ENDSEC')
 append(0,'SECTION',2,'CLASSES',0,'ENDSEC',0,'SECTION',2,'TABLES')
 table('VPORT','8',1)
 record('VPORT','8','AcDbViewportTableRecord')
 append(2,'*Active',70,0,10,0,20,0,11,1,21,1,12,(minX+maxX)/2,22,(minY+maxY)/2,
  13,0,23,0,14,10,24,10,15,10,25,10,16,0,26,0,36,1,17,0,27,0,37,0,
  40,vHeight,41,1.55,42,50,43,0,44,0,50,0,51,0,71,0,72,1000,73,1,74,3,75,0,76,0,77,0,78,0,0,'ENDTAB')
 table('LTYPE','2',4)
 for(const style of ['ByBlock','ByLayer','Continuous','DASHED']){
  record('LTYPE','2','AcDbLinetypeTableRecord')
  const dashed=style==='DASHED'
  append(2,style,70,0,3,dashed?'Dashed':'',72,65,73,dashed?2:0,40,dashed?t*2:0)
  if(dashed)append(49,t*1.4,74,0,49,-t*.6,74,0)
 }
 append(0,'ENDTAB')
 table('LAYER','3',Object.keys(layers).length)
 for(const [name,[aci,weight]] of Object.entries(layers)){
  record('LAYER','3','AcDbLayerTableRecord')
  append(2,name,70,0,62,aci,6,name==='ZONE'?'DASHED':'Continuous',370,weight)
 }
 append(0,'ENDTAB')
 table('STYLE','4',2)
 for(const style of ['Standard','ZH-CN']){
  record('STYLE','4','AcDbTextStyleTableRecord')
  append(2,style,70,0,40,0,41,1,50,0,71,0,42,t,3,style==='Standard'?'txt.shx':'simhei.ttf',4,'')
 }
 append(0,'ENDTAB')
 table('APPID','9',1);record('APPID','9','AcDbRegAppTableRecord')
 append(2,'ACAD',70,0,0,'ENDTAB')
 const blocks=[['1F','*Model_Space'],['20','*Paper_Space']]
 table('BLOCK_RECORD','A',blocks.length)
 for(const [owner,name] of blocks){
  record('BLOCK_RECORD','A','AcDbBlockTableRecord',owner)
  append(2,name,70,4,280,1,281,0)
 }
 append(0,'ENDTAB',0,'ENDSEC',0,'SECTION',2,'BLOCKS')
 for(const [owner,name] of blocks){
  append(0,'BLOCK',5,next(),330,owner,100,'AcDbEntity',8,'0',100,'AcDbBlockBegin',2,name,70,0,10,0,20,0,30,0,3,name,1,'')
  append(0,'ENDBLK',5,next(),330,owner,100,'AcDbEntity',8,'0',100,'AcDbBlockEnd')
 }
 append(0,'ENDSEC',0,'SECTION',2,'ENTITIES')
 polygon('BOUNDARY',model.boundary.map(([x,y])=>[mm(x),mm(model.depth-y)]))
 const codes=tags(model)
 model.features.forEach((f,i)=>{
  const x=mm(f.x),y=mm(model.depth-f.y-f.d),x2=mm(f.x+f.w),y2=mm(model.depth-f.y)
  const cx=(x+x2)/2,cy=(y+y2)/2,w=x2-x,h=y2-y
  const layer=f.kind.toUpperCase()
  polygon(layer,[[x,y],[x2,y],[x2,y2],[x,y2]])
  if(f.kind==='window'){
   for(const r of [.25,.75]){
    if(w>=h)line(layer,x,y+r*h,x2,y+r*h)
    else line(layer,x+r*w,y,x+r*w,y2)
   }
  }else if(f.kind==='column'){
   line('SYMBOLS',x,y,x2,y2);line('SYMBOLS',x,y2,x2,y)
  }else if(f.kind==='door'){
   const j=nearest(model.boundary,[f.x+f.w/2,f.y+f.d/2]).index
   const [a,b]=model.boundary[j],[c,d]=model.boundary[(j+1)%model.boundary.length]
   const r=Math.min(w,h)*.38/Math.hypot(c-a,d-b)
   const u=-(d-b)*r,v=-(c-a)*r
   line('SYMBOLS',cx-u,cy-v,cx+u,cy+v)
   for(const s of [-1,1])line('SYMBOLS',cx+u,cy+v,cx+u*.48+s*v*.44,cy+v*.48-s*u*.44)
  }
  label('LABELS',cx-t*1.05,y2+t*.34,codes[i],t*.92)
 })
 const dim=(...p)=>line('DIMENSIONS',...p)
 dim(0,-4*t,W,-4*t);dim(W+4*t,0,W+4*t,D)
 for(const x of [0,W]){dim(x,-.3*t,x,-5*t);dim(x-.42*t,-4.42*t,x+.42*t,-3.58*t)}
 for(const y of [0,D]){dim(W+.3*t,y,W+5*t,y);dim(W+3.58*t,y-.42*t,W+4.42*t,y+.42*t)}
 label('DIMENSIONS',W/2-2*t,-3.4*t,String(W),t*1.1)
 label('DIMENSIONS',W+3.4*t,D/2-2*t,String(D),t*1.1,90)
 label('NOTES',0,D+t*6.5,'筑景  /  场地测绘平面图（示意）',t*1.7)
 label('NOTES',0,D+t*3,'单位 mm    模型空间 1:1    净高 '+mm(model.height)+'    围合面积 '+fmt(Math.abs(area(model.boundary)))+' m²')
 label('NOTES',0,-7.6*t,'坐标基点在外框左下角，X 向右，Y 向上。入口表示通行预留范围，搭建前请复尺。',t*.85)
 const cols=[0,4.6,10,27,32.5,38,43.5,49]
 for(let n=0;n<groupsCount;n++){
  const offset=rows*n,features=model.features.slice(offset,offset+rows)
  const x=W+9*t+n*colStride,h=2.45*t
  label('SCHEDULE',x,D+2.2*t,'构件索引  /  左下角坐标与占地尺寸（mm）',t*1.13)
  for(const offset of cols)line('SCHEDULE',x+offset*t,D,x+offset*t,D-h*(features.length+1))
  const rowsData=[['编号','类型','名称','X','Y','宽度','进深'],...features.map((f,i)=>[
    codes[offset+i],groups[f.kind][0],clean(f.name)||groups[f.kind][0],mm(f.x),mm(model.depth-f.y-f.d),mm(f.w),mm(f.d)
  ])]
  line('SCHEDULE',x,D,x+sheetW,D)
  rowsData.forEach((data,r)=>{
   const y=D-h*(r+1)
   line('SCHEDULE',x,y,x+sheetW,y)
   data.forEach((cell,i)=>{
    const units=Array.from(String(cell)).reduce((n,ch)=>n+(ch.charCodeAt(0)>255?1.09:.68),0)
    const font=t*Math.min(.88,(cols[i+1]-cols[i]-.8)/Math.max(1,units))
    label('SCHEDULE',x+(cols[i]+.36)*t,y+h*.45-font*.4,cell,font)
   })
  })
 }
 append(0,'ENDSEC',0,'SECTION',2,'OBJECTS',0,'DICTIONARY',5,'C',330,'0',100,'AcDbDictionary',281,1,0,'ENDSEC',0,'EOF')
 return body.map(v=>typeof v==='number'?String(Math.round(v*100000)/100000):v).join('\r\n')+'\r\n'
}

const paths={
 move:'M12 3v18M3 12h18m-4-4 4 4-4 4M7 8l-4 4 4 4M8 7l4-4 4 4m-8 10 4 4 4-4',
 vertex:'M4 7v10M7 20h6M17 18l3-9M7 4l10 2M2 2h5v5H2zM17 4h5v5h-5zM2 17h5v5H2zM13 17h5v5h-5z',
 wall:'M3 5h18v14H3zM3 12h18M9 5v7m6 0v7',
 door:'M3 20h4V4a16 16 0 0 1 14 16h-4M7 20h3m3 0h1',
 window:'M3 3h18v18H3zM12 3v18M3 12h18',column:'M4 4h16v16H4zM4 4l16 16m0-16L4 20',
 fixed:'M12 3 2 8l10 5 10-5-10-5ZM2 8v8l10 5 10-5V8M12 13v8',
 zone:'M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5M9 15l6-6M5 11l6-6m2 14 6-6',
 measure:'M3 15 15 3l6 6L9 21zM6 12l3 3m0-6 2 2m1-5 3 3',
 undo:'M9 5 4 10l5 5M4 10h10c5 0 7 3 7 8',redo:'m15 5 5 5-5 5m5-5H10c-5 0-7 3-7 8',
 fit:'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v5M8 9h8v6H8z',
 plus:'M12 4v16m-8-8h16',minus:'M4 12h16',export:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
 copy:'M9 9h12v12H9zM6 15H3V3h12v3',rotate:'M4 10a8 8 0 1 1 0 5m0-11v6h6',check:'M4 13l5 5L20 6',
 remove:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',info:'M12 11v6M12 7v.1M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Z'
}
const icon=k=>'<svg width="17" height="17" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[k]+'"/></svg>'
const tools={move:'选择',vertex:'边界',...Object.fromEntries(keys.map(k=>[k,groups[k][0]])),measure:'标定'}
const btn=(op,ic,label,compact=false)=>'<button type="button" data-dft="'+op+'" aria-label="'+label+'" title="'+label+'">'+icon(ic)+(compact?'':label)+'</button>'
const initial={type:'frame',i:0}
function mount(el,m,options={}){
 if(!Array.isArray(m.boundary)||m.boundary.length<3)m.boundary=frame(m)
 if(!Array.isArray(m.features))m.features=[]
 if(area(m.boundary)<0)m.boundary=[m.boundary[0],...m.boundary.slice(1).reverse()]
 const scene=document.createElement('section')
 scene.className='zdft'
 scene.innerHTML=`<div class="zdft-main">
 <div class="zdft-work">
  <div class="zdft-head"><strong>${icon('vertex')}场地测绘</strong><span class="zdft-summary"></span>
   <div class="zdft-actions">${btn('undo','undo','撤销',true)}${btn('redo','redo','重做',true)}
    <select data-dft="ratio" title="下载 PNG 的标称打印比例" aria-label="导出比例">
     <option value="0">自适应</option><option value="100">1∶100</option><option value="200">1∶200</option><option value="500">1∶500</option>
    </select><button type="button" data-dft="export" title="导出 PNG 平面图" aria-label="导出平面图">${icon('export')} PNG</button>
    <button type="button" data-dft="dxf" title="毫米制 CAD 图纸，模型空间 1:1" aria-label="导出 CAD 图纸 DXF">${icon('export')} DXF</button></div>
  </div>
  <div class="zdft-tools" role="toolbar" aria-label="绘图工具">${Object.entries(tools).map(([k,name])=>'<button type="button" data-dft="tool:'+k+'" style="--tool:'+(groups[k]?.[2]||'#bbd4ff')+'">'+icon(k)+name+'</button>').join('')}</div>
  <div class="zdft-scroll"><canvas tabindex="0" aria-label="场地测绘图，方向键移动，删除键移除，双击边界加点"></canvas></div>
  <div class="zdft-bottom">
    <span class="zdft-zoom">${btn('out','minus','缩小',true)}<output>100%</output>${btn('in','plus','放大',true)}${btn('fit','fit','适应宽度',true)}</span>
    <label><input type="checkbox" data-dft="snap" checked>吸附</label>
    <label><input type="checkbox" data-dft="labels" checked>标注</label>
    ${m.background?'<label><input type="checkbox" data-dft="background" checked>底图<input type="range" min="0" max="100" value="30" data-dft="opacity" aria-label="底图可见度"></label>':''}
  </div>
  <div class="zdft-tip">${icon('info')}<span></span></div>
 </div>
 <aside class="zdft-side">
  <div class="zdft-head"><strong>${icon('fixed')}图层与属性</strong>${btn('frame','fit','外框尺寸')}</div>
  <select data-dft="object" aria-label="选取构件、角点或外框"></select>
  <div class="zdft-fields"></div>
  <div class="zdft-status" role="status"></div>
  <div class="zdft-list"></div>
 </aside></div>`
 el.replaceChildren(scene)
 const q=s=>scene.querySelector(s),control=k=>q('[data-dft="'+k+'"]')
 const scroll=q('.zdft-scroll'),canvas=q('canvas')
 const notify=s=>{if(options.toast)options.toast(s);else q('.zdft-tip span').textContent=s}
 let selected=initial,tool='move',zoom=1,drag=null,image=null,measure=[],hits=null,issues=[],raf=0
 const history=[],future=[]
 function snapshot(){return JSON.stringify({selected,width:m.width,depth:m.depth,height:m.height,boundary:m.boundary,features:m.features})}
 function renderImage(state=m,temporary=measure){
  const data={selected,tool,image,measure:temporary,labels:control('labels').checked,
    opacity:control('background')?.checked?Number(control('opacity').value)/100:0,
    problem:issues.some(s=>/边界|顶点|回折|相交/.test(s))}
  const width=clamp(Math.round(canvas.clientWidth*1.5),1650,3200)
  hits=paint(canvas,state,'edit',width,data)
 }
 function coords(e){
  const r=canvas.getBoundingClientRect(),g=drawing(m,'edit')
  const u=(e.clientX-r.left)*g.W/r.width,v=(e.clientY-r.top)*g.H/r.height
  return {u,v,x:(u-g.L)/g.K,y:(v-g.T)/g.K,sensitivity:g.W/r.width}
 }

 function snapped(x,y,skip=null,fine=false){
  const use=control('snap').checked&&!fine
  const choose=(v,list,max)=>{
   const grid=clamp(round(use?Math.round(v*10)/10:v),0,max)
   if(!use)return grid
   const closest=list.reduce((a,b)=>Math.abs(b-v)<Math.abs(a-v)?b:a,grid)
   return clamp(round(closest),0,max)
  }
  const xs=[0,m.width],ys=[0,m.depth]
  if(use){
   m.boundary.forEach(([a,b],i)=>{if(skip?.type!=='vertex'||i!==skip.i){xs.push(a);ys.push(b)}})
   m.features.forEach((o,i)=>{if(skip?.type!=='feature'||i!==skip.i){xs.push(o.x,o.x+o.w);ys.push(o.y,o.y+o.d)}})
  }
  return [choose(x,xs,m.width),choose(y,ys,m.depth)]
 }
 function segmentHit(x,y,sensitivity){
  const a=nearest(m.boundary,[x,y])
  return a.distance*drawing(m,'edit').K<12*sensitivity?a:null
 }
 function locate({u,v,sensitivity}){
  const halo=clamp(sensitivity*8,9,34)
  let nearestVertex,dist=Infinity
  hits.boundary.forEach((pt,i)=>{
   const d=len([u,v],pt)
   if(d<halo&&d<dist){dist=d;nearestVertex={type:'vertex',i}}
  })
  if(nearestVertex)return nearestVertex
  if(tool==='vertex')return null
  const test=([x,y,w,h],gap=0)=>u>=x-gap&&u<=x+w+gap&&v>=y-gap&&v<=y+h+gap
  const tag=hits.hitTags.find(t=>test(t.rect))
  if(tag)return {type:'feature',i:tag.i}
  const found=hits.extents.map((r,i)=>({r,i})).filter(({r})=>test(r,sensitivity*2))
   .sort((a,b)=>a.r[2]*a.r[3]-b.r[2]*b.r[3])[0]
  return found?{type:'feature',i:found.i}:null
 }
 function updateTool(){
  for(const b of scene.querySelectorAll('[data-dft^="tool:"]')){
   b.setAttribute('aria-pressed',String(b.dataset.dft==='tool:'+tool))
  }
  canvas.style.cursor=tool==='move'?'grab':'crosshair'
  const tips={
   move:'点击构件调属性，拖动移动。双击边线可加角点。坐标原点在左上角，X 向右、Y 向下。',
   vertex:'拖动蓝点调整轮廓，双击边线新增角点，也可在属性栏精确填写坐标。',
   measure:measure.length===0?'依次点击图中两个已知间距的点，按实际距离等比重标。':measure.length===1?'请点击第二个测量点。':'请在属性栏填写实际距离，应用后平面坐标和构件将等比例缩放。',
   wall:'沿水平或垂直方向拖出墙体，厚度可在属性中调整。',
   window:'沿墙拖出窗户，也可点击图面放置。窗户作为参考标记。',
   door:'在入口处拖出预留范围。矩形表示需要保持通行的区域。',
   fixed:'拖出设施占地范围，或点击放置后填写尺寸。',
   zone:'拖出需要留空的矩形，例如通道、消防设备前方或设备检修区。',
   column:'点击柱心或拖出柱子占地范围，尺寸可精确至厘米。'
  }
  q('.zdft-tip span').textContent=tips[tool]
 }
 function inputs(){
  const field=(k,label,v,type='number')=>'<label><span>'+label+'</span><input data-dft-field="'+k+'" type="'+type+'" value="'+esc(v)+'" '+(type==='number'?'step="0.01" inputmode="decimal"':'maxlength="48"')+'></label>'
  const pair=(a,b)=>'<div class="zdft-pair">'+a+b+'</div>'
  const desc=s=>'<p class="zdft-hint">'+esc(s)+'</p>'
  const {i,type}=selected
  let body=''
  if(tool==='measure'){
   body=desc(measure.length<2?'点击两个已知距离的点，或按住拖出一段测量线。':'线段在现有图上的长度为 '+fmt(len(...measure))+' m。按实际距离等比缩放平面，净高保持不变。')
   if(measure.length===2)body+=field('distance','实际距离 (m)',fmt(len(...measure)))+btn('rescale','measure','应用实测距离')
   body+=pair(btn('restart','rotate','重选两点'),btn('frame','fit','修改外框'))
  }else if(type==='frame'){
   body=pair(field('width','外框宽度 (m)',m.width),field('depth','外框进深 (m)',m.depth))+field('height','场地净高 (m)',m.height)
   body+=btn('resize','check','应用外框尺寸')+desc('调整外框会按宽、深分别缩放边界和所有构件。底图按外框尺寸铺满。')
   body+=pair(btn('calibrate','measure','两点标定'),btn('vertices','vertex','编辑边界'))
   body+='<div class="zdft-linkrow">'+btn('reset','rotate','重置矩形边界')+'</div>'
  }else if(type==='vertex'){
   const v=m.boundary[i],b=m.boundary,next=b[(i+1)%b.length]
   body=pair(field('vx','X 坐标 (m)',v[0]),field('vy','Y 坐标 (m)',v[1]))
   body+=desc(boundCode(i)+' 至 '+boundCode((i+1)%b.length)+' 边长 '+fmt(len(v,next))+' m。可在这条边上增加角点。')
   body+=pair(btn('insert','plus','增加角点'),btn('remove','remove','删除角点'))
   if(area(m.boundary)<0)body+=btn('reverse','rotate','反转顺序')
   body+=btn('reset','fit','重置矩形边界')
  }else{
   const f=m.features[i]
   const typeOptions=keys.map(k=>'<option value="'+k+'" '+(f.kind===k?'selected':'')+'>'+groups[k][0]+'</option>').join('')
   body='<label><span>类别</span><select data-dft="kind">'+typeOptions+'</select></label>'+field('name','名称',f.name||'','text')
   body+=pair(field('x','左上 X (m)',f.x),field('y','左上 Y (m)',f.y))
   body+=pair(field('w','宽度 (m)',f.w),field('d','进深 (m)',f.d))
   body+=desc('来源 · '+(f.source||'手工')+(num(f.score)&&f.source!=='手工'?'　识别置信度 '+Math.round(f.score*100)+'%':'')+
    (f.kind==='door'?'　入口按此范围留空。':f.kind==='window'?'　窗户不占用地面。':''))
   body+='<div class="zdft-trio">'+btn('copy','copy','复制')+btn('rotate','rotate','转向')+btn('remove','remove','删除')+'</div>'
  }
  q('.zdft-fields').innerHTML=body
 }
 function details(rebuild=true){
  const codes=tags(m),picker=control('object')
  const options=m.boundary.map((v,i)=>'<option value="vertex:'+i+'">'+boundCode(i)+'　'+fmt(v[0])+', '+fmt(v[1])+'</option>').join('')
  picker.innerHTML='<option value="frame:0">场地外框</option><optgroup label="构件">'+m.features.map((f,i)=>'<option value="feature:'+i+'">'+esc(codes[i]+'　'+f.name)+'</option>').join('')+'</optgroup><optgroup label="边界顶点">'+options+'</optgroup>'
  picker.value=selected.type+':'+selected.i
  if(rebuild)inputs()
  const list=q('.zdft-list'),pos=list.scrollTop
  list.innerHTML='<strong>构件清单 · '+m.features.length+'</strong>'+(m.features.map((o,i)=>
    '<button type="button" data-dft="feature:'+i+'" class="'+(selected.type==='feature'&&selected.i===i?'picked':'')+'"><b style="color:'+groups[o.kind][2]+'">'+codes[i]+'</b><span>'+esc(o.name||groups[o.kind][0])+'</span><small>'+fmt(o.w)+' × '+fmt(o.d)+'</small></button>').join('')||'<p class="zdft-hint">选择工具后，在图上点击或拖出矩形。</p>')
  list.scrollTop=pos
 }
 function status(){
  q('.zdft-summary').textContent=fmt(m.width)+' × '+fmt(m.depth)+' m　·　'+fmt(Math.abs(area(m.boundary)))+' m²'
  const node=q('.zdft-status')
  node.textContent=issues[0]||('边界已闭合　·　'+m.boundary.length+' 个顶点')
  node.classList.toggle('invalid',!!issues.length)
  control('undo').disabled=!history.length
  control('redo').disabled=!future.length
  control('export').disabled=!!issues.length
  control('dxf').disabled=!!issues.length
  if(control('remove'))control('remove').disabled=selected.type==='vertex'&&m.boundary.length===3
  control('out').disabled=zoom<=.5;control('in').disabled=zoom>=6
  q('output').textContent=Math.round(zoom*100)+'%'
 }
 function refresh(rebuild=true){
  issues=validate(m);details(rebuild);status();updateTool();renderImage()
 }
 function callback(){
  try{Promise.resolve(options.onchange?.()).catch(e=>notify(e.message))}catch(e){notify(e.message)}
 }
 function commit(fn,rebuild=true){
  const before=snapshot()
  fn()
  if(before===snapshot())return refresh(rebuild)
  history.push(before);if(history.length>64)history.shift()
  future.length=0;refresh(rebuild);callback()
 }
 function recall(from,to){
  if(!from.length)return
  to.push(snapshot())
  const snap=JSON.parse(from.pop())
  selected=snap.selected;delete snap.selected;Object.assign(m,snap)
  tool=selected.type==='vertex'?'vertex':'move';measure=[];refresh();callback()
 }
 function choose(next,center=false){
  selected=next;measure=[];tool=next.type==='vertex'?'vertex':'move'
  refresh()
  if(center&&next.type!=='frame'){
   const f=m.features[next.i],v=next.type==='vertex'?m.boundary[next.i]:[f.x+f.w/2,f.y+f.d/2]
   const g=drawing(m,'edit'),[x,y]=g.map(v)
   scroll.scrollLeft=canvas.clientWidth*x/g.W-scroll.clientWidth/2
   scroll.scrollTop=canvas.clientHeight*y/g.H-scroll.clientHeight/2
  }
 }
 function mode(name){
  measure=[];tool=name
  if(tool==='vertex'&&selected.type!=='vertex')selected={type:'vertex',i:0}
  else if(tool!=='vertex'&&tool!=='move')selected=initial
  refresh()
 }
 function insert(i,a){
  if(!a){
   const x=m.boundary[i],y=m.boundary[(i+1)%m.boundary.length]
   a=[(x[0]+y[0])/2,(x[1]+y[1])/2]
  }
  const v=a.map(round)
  if(m.boundary.some(t=>len(t,v)<.0099))return notify('新角点与已有角点重合，请换一个位置。')
  commit(()=>{m.boundary.splice(i+1,0,v);selected={type:'vertex',i:i+1};tool='vertex'})
 }
 function remove(){
  const {i,type}=selected
  if(type==='frame'||(type==='vertex'&&m.boundary.length<=3))return
  commit(()=>{
   if(type==='vertex'){m.boundary.splice(i,1);selected={type,i:Math.max(i-1,0)}}
   else{m.features.splice(i,1);selected=initial}
  })
 }
 function resize(width,depth,height){
  const errors=dimensionErrors({width,depth,height})
  if(errors.length)return notify(errors[0])
  const rx=width/m.width,ry=depth/m.depth
  commit(()=>{
   m.boundary=m.boundary.map(([x,y])=>[round(x*rx),round(y*ry)])
   for(const f of m.features){
    const right=round((f.x+f.w)*rx),bottom=round((f.y+f.d)*ry)
    f.x=round(f.x*rx);f.y=round(f.y*ry)
    f.w=Math.max(.01,round(right-f.x));f.d=Math.max(.01,round(bottom-f.y))
   }
   Object.assign(m,{width,depth,height});tool='move';selected=initial;measure=[]
  })
  notify('已更新外框与全部平面坐标')
 }
 function changeScale(factor,rx=.5,ry=.5){
  const prev=zoom,newZoom=clamp(factor,.5,6),z=newZoom/prev
  const x=scroll.scrollLeft+scroll.clientWidth*rx,y=scroll.scrollTop+scroll.clientHeight*ry
  zoom=newZoom;canvas.style.width=(zoom*100)+'%'
  scroll.scrollLeft=x*z-scroll.clientWidth*rx;scroll.scrollTop=y*z-scroll.clientHeight*ry
  if(zoom===1)scroll.scrollLeft=scroll.scrollTop=0
  renderImage();status()
 }
 function toManual(f){f.source='手工';delete f.score}
 function place(f,x,y){
  f.x=round(clamp(x,0,Math.max(0,m.width-f.w)))
  f.y=round(clamp(y,0,Math.max(0,m.depth-f.d)))
  toManual(f);return f
 }
 function alter(fn,rebuild=true){
  const f=m.features[selected.i]
  if(!f||selected.type!=='feature')return
  commit(()=>{fn(f);toManual(f)},rebuild)
 }
 function value(k){return round(Number(q('[data-dft-field="'+k+'"]').value))}
 scene.addEventListener('click',async e=>{
  const b=e.target.closest('button[data-dft]')
  if(!b||drag)return
  const [op,arg]=b.dataset.dft.split(':'),i=selected.i
  switch(op){
   case 'tool':mode(arg);break
   case 'frame':choose(initial);break
   case 'feature':choose({type:'feature',i:+arg},true);break
   case 'vertices':mode('vertex');break
   case 'restart':case 'calibrate':mode('measure');break
   case 'insert':insert(i);break
   case 'reverse':commit(()=>{m.boundary.reverse();selected={type:'vertex',i:m.boundary.length-1-i}});break
   case 'reset':commit(()=>{m.boundary=frame(m);selected=initial;tool='move'});break
   case 'remove':remove();break
   case 'undo':recall(history,future);break
   case 'redo':recall(future,history);break
   case 'fit':changeScale(1);break
   case 'in':changeScale(zoom<2?zoom+.25:zoom+.5);break
   case 'out':changeScale(zoom<=2?zoom-.25:zoom-.5);break
   case 'resize':resize(value('width'),value('depth'),value('height'));break
   case 'rescale':{
    const measured=len(...measure),real=value('distance')
    if(measured<.01||!num(real)||real<=0)return notify('请检查测量线和实际距离。')
    resize(round(m.width*real/measured),round(m.depth*real/measured),m.height)
    break
   }
   case 'copy':{
    const f=copy(m.features[i])
    commit(()=>{
     f.name=String(f.name).slice(0,42)+'副本'
     const x=f.x+f.w+.2+f.w<=m.width?f.x+f.w+.2:f.x-f.w-.2
     m.features.push(place(f,x,f.y));selected={type:'feature',i:m.features.length-1}
    })
    choose(selected,true)
    break
   }
   case 'rotate':alter(f=>{
    if(f.w>m.depth||f.d>m.width)return notify('构件转向后会超出场地。')
    const x=f.x+(f.w-f.d)/2,y=f.y+(f.d-f.w)/2
    ;[f.w,f.d]=[f.d,f.w];place(f,x,y)
   });break
   case 'dxf':{
    try{
     const blob=new Blob([dxf(m)],{type:'application/dxf'})
     const a=document.createElement('a')
     a.href=URL.createObjectURL(blob);a.download='筑景-场地平面图-示意-'+m.width+'x'+m.depth+'m.dxf'
     a.click();setTimeout(()=>URL.revokeObjectURL(a.href),20000)
    }catch(e){notify(e.message)}
    break
   }
   case 'export':{
    try{
     const denom=Number(control('ratio').value)
     const snapshot={width:m.width,depth:m.depth,height:m.height,boundary:copy(m.boundary),features:copy(m.features)}
     const c=await draw(snapshot,2400,false,denom)
     const blob=await scaledPNG(c,snapshot,denom)
     const a=document.createElement('a')
     a.href=URL.createObjectURL(blob)
     a.download='筑景-场地平面图-'+snapshot.width+'x'+snapshot.depth+'m'+(denom?'-1比'+denom:'')+'.png'
     a.click();setTimeout(()=>URL.revokeObjectURL(a.href),20000)
    }catch(e){notify(e.message)}
    break
   }
  }
 })
 scene.addEventListener('input',e=>{
  if(e.target===control('opacity'))renderImage()
 })
 scene.addEventListener('change',e=>{
  const input=e.target,k=input.dataset.dftField
  if(input===control('object')){
   const [type,n]=input.value.split(':')
   choose({type,i:+n},true);return
  }
  if(input===control('kind')){alter(f=>{if(f.name===groups[f.kind][0])f.name=groups[input.value][0];f.kind=input.value});return}
  if(input===control('ratio')){
   const d=Number(input.value),g=drawing(m,'print')
   if(d)q('.zdft-tip span').textContent='PNG 按 1∶'+d+' 导出约 '+Math.round(g.W/g.K/d*1000)+' × '+Math.round(g.H/g.K/d*1000)+' mm，请按原尺寸打印并复核标尺。DXF 始终为 1∶1 毫米。'
   else updateTool()
   return
  }
  if(input.dataset.dft){
   if(input===control('background'))control('opacity').disabled=!input.checked
   renderImage();return
  }
  if(!k||['width','depth','height','distance'].includes(k))return
  if(k==='name'){
   const v=input.value.trim()
   if(!v){input.value=m.features[selected.i].name;notify('请输入构件名称。');return}
   input.value=v;alter(f=>{f.name=v},false);return
  }
  const v=value(k)
  if(!input.value||!num(v)||v<0||(['w','d'].includes(k)&&v<.01)||v>(['vx','x','w'].includes(k)?m.width:m.depth)){
   notify('数值不在外框允许的范围，请检查坐标或尺寸。');inputs();return
  }
  input.value=v
  if(k==='vx'||k==='vy')commit(()=>{m.boundary[selected.i][k==='vx'?0:1]=v},false)
  else alter(f=>{f[k]=v},false)
 })
 function newFeature(kind,start,end,isDrag){
  const [ax,ay]=start,[bx,by]=end
  let w=groups[kind][3],d=groups[kind][4],x=ax-w/2,y=ay-d/2
  if(isDrag){
   const dx=round(Math.abs(bx-ax)),dy=round(Math.abs(by-ay))
   if(kind==='wall'||kind==='window'){
    if(dx>=dy){w=Math.max(dx,.1);x=Math.min(ax,bx)}
    else{w=d;d=Math.max(dy,.1);x=ax-w/2;y=Math.min(ay,by)}
   }else{
    x=Math.min(ax,bx);y=Math.min(ay,by);w=Math.max(dx,.05);d=Math.max(dy,.05)
   }
  }else if(['door','window'].includes(kind)&&Math.min(ax,m.width-ax)<Math.min(ay,m.depth-ay)){
   ;[w,d]=[d,w];x=ax-w/2;y=ay-d/2
  }
  const n=m.features.filter(f=>f.kind===kind).length
  const name=kind==='door'&&!n?'主入口':groups[kind][0]+' '+(n+1)
  return place({kind,w,d,name},x,y)
 }
 function slide(state,dx,dy,snap=false,fine=false){
  const {type,i}=selected
  if(type==='vertex'){
   const [x,y]=m.boundary[i]
   state.boundary[i]=snap?snapped(x+dx,y+dy,selected,fine):
     [round(clamp(x+dx,0,m.width)),round(clamp(y+dy,0,m.depth))]
  }else if(type==='feature'){
   const a=m.features[i]
   const [x,y]=snap?snapped(a.x+dx,a.y+dy,selected,fine):[a.x+dx,a.y+dy]
   state.features[i]=place({...a},x,y)
  }
 }
 function ruler(points){
  if(points.length===2&&len(...points)<.01){notify('请选两个不同位置。');return}
  measure=points;inputs();updateTool();renderImage()
 }
 canvas.addEventListener('dblclick',e=>{
  if(!['move','vertex'].includes(tool))return
  const a=coords(e),near=segmentHit(a.x,a.y,a.sensitivity)
  if(!near){notify('请双击蓝色边线，或选择边界角点后点击「增加角点」。');return}
  insert(near.index,near.point)
 })
 canvas.addEventListener('pointerdown',e=>{
  if(drag||!e.isPrimary||e.button!==0)return
  const a=coords(e)
  canvas.focus({preventScroll:true})
  const start=snapped(a.x,a.y,null,e.altKey||tool==='measure')
  let action='pan'
  if(tool==='measure')action='measure'
  else if(keys.includes(tool))action='draw'
  else{
   const target=locate(a)
   if(target){choose(target);action='slide'}
  }
  drag={id:e.pointerId,a,action,start,left:scroll.scrollLeft,top:scroll.scrollTop,clientX:e.clientX,clientY:e.clientY}
  canvas.setPointerCapture(e.pointerId)
 })
 function track(e){
  if(!drag||drag.id!==e.pointerId)return
  const d=drag,dx=e.clientX-d.clientX,dy=e.clientY-d.clientY
  if(!d.moved&&Math.hypot(dx,dy)<3)return
  d.moved=true
  if(d.action==='pan'){scroll.scrollLeft=d.left-dx;scroll.scrollTop=d.top-dy;return}
  const a=coords(e),current=snapped(a.x,a.y,null,e.altKey||tool==='measure')
  if(d.action==='measure'){
   d.to=current
   renderImage(m,[d.start,current]);return
  }
  const state={...m,boundary:m.boundary.slice(),features:m.features.slice()}
  if(d.action==='draw'){
   const f=newFeature(tool,d.start,current,true)
   state.features.push(f)
   q('.zdft-tip span').textContent='X '+fmt(f.x)+'　Y '+fmt(f.y)+'　·　'+fmt(f.w)+' × '+fmt(f.d)+' m'
  }else{
   slide(state,a.x-d.a.x,a.y-d.a.y,true,e.altKey)
   const f=state.features[selected.i]
   const [x,y]=selected.type==='feature'?[f.x,f.y]:state.boundary[selected.i]
   q('.zdft-tip span').textContent='X '+x.toFixed(2)+'　Y '+y.toFixed(2)+' m'
   canvas.style.cursor='grabbing'
  }
  d.preview=state
  renderImage(state)
 }
 canvas.addEventListener('pointermove',e=>{
  if(!drag)return
  cancelAnimationFrame(raf)
  raf=requestAnimationFrame(()=>track(e))
 })
 function end(e){
  if(!drag||drag.id!==e.pointerId)return
  cancelAnimationFrame(raf)
  if(e.type==='pointerup')track(e)
  const d=drag;drag=null
  if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId)
  if(e.type!=='pointerup'){updateTool();renderImage();return}
  if(d.action==='measure'){
   if(d.to)ruler([d.start,d.to])
   else ruler(measure.length===1?[measure[0],d.start]:[d.start])
  }else if(d.action==='draw'){
   const f=d.preview?.features.at(-1)||newFeature(tool,d.start,d.start,false)
   commit(()=>{m.features.push(f);selected={type:'feature',i:m.features.length-1};tool='move'})
  }else if(d.action==='slide'&&d.preview){
   commit(()=>{m.boundary=d.preview.boundary;m.features=d.preview.features})
  }else updateTool()
 }
 for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,end)
 canvas.addEventListener('wheel',e=>{
  if(!e.ctrlKey&&!e.altKey)return
  e.preventDefault()
  const r=scroll.getBoundingClientRect()
  changeScale(zoom+(e.deltaY<0 ? .25 : -.25),(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height)
 },{passive:false})
 scene.addEventListener('keydown',e=>{
  if(e.target.dataset.dftField&&e.key==='Enter'){
   e.preventDefault()
   if(e.target.dataset.dftField==='distance')control('rescale').click()
   else if(['width','depth','height'].includes(e.target.dataset.dftField))control('resize').click()
   else e.target.blur()
   return
  }
  if(e.target!==canvas||drag)return
  if(e.ctrlKey&&['z','y'].includes(e.key.toLowerCase())){
   e.preventDefault()
   if(e.shiftKey||e.key.toLowerCase()==='y')recall(future,history)
   else recall(history,future)
  }
  if(e.key==='Escape'){e.preventDefault();mode('move')}
  if(e.key==='Delete'){e.preventDefault();remove()}
  const direction={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]
  if(direction&&selected.type!=='frame'){
   e.preventDefault()
   const step=e.shiftKey ? .01 : .1
   commit(()=>slide(m,direction[0]*step,direction[1]*step))
  }
 })
 refresh()
 if(m.background)backdrop(m.background).then(img=>{
  if(scene.parentElement&&img){image=img;renderImage()}
  else if(!img)notify('底图未能读取，可继续按尺寸绘制。')
 })
 return {refresh:()=>{selected=initial;tool='move';measure=[];refresh()},destroy:()=>{cancelAnimationFrame(raf);scene.remove()}}
}
window.ZDraft={draw,dxf,mount,validate}
})()
