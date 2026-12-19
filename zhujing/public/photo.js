/* 筑景 · 正面照片四角标定，斜拍场地由单应矩阵投影。图片只在本机浏览器内解码。 */
(() => {
'use strict';
const {abs,round,max,min,hypot}=Math,clamp=(v,a,b)=>max(a,min(b,v));
const copy=q=>q.map(x=>[...x]);
function imageKey(p) {
  const s=String(p.photo||'');
  let v=5381;
  for(let i=0;i<s.length;i+=max(1,Math.floor(s.length/512)))v=Math.imul(v,33)^s.charCodeAt(i);
  return (v>>>0).toString(36)+'-'+s.length;
}
function presets(p){
  if(p.photo==='/assets/hall.png')return [[.323,.612],[.697,.612],[.963,.937],[.037,.937]];
  if(p.photo==='/assets/garden.png')return [[.259,.516],[.741,.516],[.972,.9],[.028,.9]];
  return [[.25,.48],[.75,.48],[.95,.92],[.05,.92]];
}
function valid(q) {
  if(!Array.isArray(q)||q.length!==4||!q.every(a=>Array.isArray(a)&&a.length===2&&a.every(n=>Number.isFinite(n)&&n>=0&&n<=1)))return false;
  if(q[1][0]-q[0][0]<.065||q[2][0]-q[3][0]<.065||q[2][1]-q[1][1]<.035||q[3][1]-q[0][1]<.035)return false;
  for(let i=0;i<4;i++){
    const [a,b]=q[i],[x,y]=q[(i+1)%4],[u,v]=q[(i+2)%4];
    if((x-a)*(v-y)-(y-b)*(u-x)<.005)return false;
  }
  return true;
}
function calibration(p) {
  if(p.corners?.key===imageKey(p)&&valid(p.corners.quad))return {quad:copy(p.corners.quad),rise:clamp(+p.corners.rise||1,.35,1.8)};
  return {quad:presets(p),rise:1};
}
async function load(p){
  const src=String(p.photo||'');
  if(!/^data:image\/(?:jpeg|png|webp);base64,/i.test(src)&&!/^\/assets\/[a-z0-9_.-]+$/i.test(src))throw Error('请先上传 JPG、PNG 或 WebP 场地照片。');
  const img=new Image();
  img.src=src;
  try{await img.decode()}catch{throw Error('场地照片无法读取，请更换照片后重试。')}
  return img;
}
function projection(p,bitmap,settings) {
  const W=bitmap.width,H=bitmap.height,w=p.width,d=p.depth;
  const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=settings.quad.map(([u,v])=>[u*W,v*H]);
  // 从世界平面单位矩形的四对对应点直接求解单应矩阵。分母归一到左后角为 1。
  const a=x1-x2,b=x3-x2,m=y1-y2,n=y3-y2,det=a*n-b*m;
  const s=x0-x1+x2-x3,t=y0-y1+y2-y3;
  const g=(s*n-b*t)/det,f=(a*t-s*m)/det;
  const X=(x1*(1+g)-x0)/w,Y=(y1*(1+g)-y0)/w;
  const L=(x3*(1+f)-x0)/d,M=(y3*(1+f)-y0)/d;
  const cx=W*.5,cy=H*.5;
  const horizontal=hypot(X-cx*g/w,Y-cy*g/w);
  const depth=hypot(L-cx*f/d,M-cy*f/d);
  const slope=clamp(depth/horizontal,.12,.905);
  const rise=horizontal*max(.44,Math.sqrt(1-slope*slope))*settings.rise;
  const roll=clamp((Y-cy*g/w)/(abs(X-cx*g/w)+.001),-.32,.32);
  const forward=.5*(w/hypot(x1-x0,y1-y0)+w/hypot(x2-x3,y2-y3))*W*.81;
  return {bitmap,near:1e-5,
    eyeX:clamp((cx-x0)/max(.001,X-cx*g/w),-.95*w,1.95*w),
    eyeY:d+forward,eyeZ:max(1.6,forward*slope),
    cam(x,y,z){return [X*x+L*y+x0+rise*z*roll,Y*x+M*y+y0-rise*z,1+g*x/w+f*y/d]},
    project(t){return [t[0]/t[2],t[1]/t[2],horizontal/t[2]]}
  };
}
function paint(p,src,width,settings) {
  const bitmap=document.createElement('canvas');
  const ratio=src.naturalHeight/src.naturalWidth;
  const W=bitmap.width=round(clamp(+width||1600,320,min(4096,4800/ratio)));
  const H=bitmap.height=max(1,round(W*ratio));
  const c=bitmap.getContext('2d',{alpha:false});
  c.drawImage(src,0,0,W,H);
  ZScene.overlay(p,projection(p,bitmap,settings));
  // 导出时不依赖编辑器、外层浮标或页面水印。
  const u=min(W/1250,H/560);
  c.save();c.scale(u,u);
  c.fillStyle='#071225df';c.beginPath();c.roundRect(22,22,347,61,10);c.fill();
  c.strokeStyle='#ddebff66';c.lineWidth=1.2;c.stroke();
  c.font='600 25px "Microsoft YaHei", sans-serif';c.textBaseline='middle';c.fillStyle='#fff';
  c.fillText('效果图 · 示意  /  照片叠加',44,53);
  c.restore();return bitmap;
}
async function draw(p,width=1600){
  const img=await load(p);return paint(p,img,width,calibration(p))
}
async function mount(el,p) {
  const key=imageKey(p),settings=calibration(p);
  let active=0,drag=null,frame=0,source=null,shown=true;
  const names=['左后角','右后角','右前角','左前角'];
  el.innerHTML='<section class="zphoto"><div class="zph-top"><div><h3>照片叠加</h3><p>用面向舞台的正面或高位照片。依次拖动四角，对齐照片中场地地面的四个边角。看不到边角时可用已知边界推定。</p></div><button type="button" data-photo-op="save" class="btn primary" disabled>导出示意图</button></div>'+
    '<div class="zph-row"><div class="zph-left"><div class="zph-stage"><div class="zph-pic"></div><svg class="zph-trace" viewBox="0 0 1 1" preserveAspectRatio="none"><polygon vector-effect="non-scaling-stroke"></polygon></svg>'+
    names.map((v,i)=>'<button type="button" class="zph-point" data-zph="'+i+'" title="'+v+'" aria-label="'+v+'，可使用方向键微调">'+(i+1)+'</button>').join('')+
    '</div></div><aside><h4>标定地面四角</h4><div class="zph-grid">'+[0,1,3,2].map(i=>'<button type="button" data-zpt="'+i+'">'+(i+1)+'　'+names[i]+'</button>').join('')+
    '</div><p class="zph-state" role="status">正在载入场地照片…</p><label>立面高度修正 <output></output><input type="range" min="35" max="180" step="1"></label>'+
    '<div class="zph-controls"><button type="button" class="btn" data-photo-op="compare">查看原照</button><button type="button" class="btn" data-photo-op="reset">重置标定</button></div>'+
    '<p>以平面图上边为后方、下边为入口。选中角点再点击照片也可定位。标定随项目保存。</p><p>仅用于预览。单张照片无法确定真实高度与遮挡关系，修正不影响尺寸、用量和报价。</p></aside></div></section>';
  const root=el.querySelector('.zphoto'),q=s=>root.querySelector(s),stage=q('.zph-stage'),status=q('.zph-state'),slider=q('input'),pic=q('.zph-pic');
  const compare=q('[data-photo-op=compare]'),save=q('[data-photo-op=save]');
  const handles=[...root.querySelectorAll('[data-zph]')];
  function update(){
    const coords=settings.quad;
    q('polygon').setAttribute('points',coords.map(v=>v.join(',')).join(' '));
    slider.value=round(settings.rise*100);q('output').textContent=slider.value+'%';
    handles.forEach((b,i)=>{
      b.style.left=coords[i][0]*100+'%';b.style.top=coords[i][1]*100+'%';
      b.classList.toggle('on',active===i);q('[data-zpt="'+i+'"]').classList.toggle('on',active===i)
    });
    status.textContent='当前选中 '+(active+1)+' · '+names[active]
  }
  function preview(){
    if(!source||!root.isConnected)return;
    if(!shown){pic.replaceChildren(source);return}
    try{pic.replaceChildren(paint(p,source,Math.max(680,min(1300,stage.clientWidth*1.25)),settings))}
    catch(err){status.textContent='暂时无法渲染，请检查点位设置。';pic.replaceChildren(source)}
  }
  function saveChange(){
    p.corners={key,quad:copy(settings.quad),rise:settings.rise};ZD.changed(p);
    update();preview()
  }
  function place(i,u,v){
    const quad=copy(settings.quad);quad[i]=[u,v].map(n=>clamp(round(n*10000)/10000,.001,.999));
    if(!valid(quad)){status.textContent='角点过近或出现交叉，请重新定位。';return false}
    settings.quad=quad;update();return true
  }
  function move(ev){
    const r=stage.getBoundingClientRect();
    return place(active,(ev.clientX-r.left)/r.width,(ev.clientY-r.top)/r.height)
  }
  update();
  try{source=await load(p)}catch(e){status.textContent=e.message;return}
  if(!root.isConnected)return;
  stage.style.aspectRatio=source.naturalWidth+'/'+source.naturalHeight;
  stage.style.maxWidth='max(230px,'+Math.round(640*source.naturalWidth/source.naturalHeight)+'px)';
  save.disabled=false;preview();
  stage.onpointerdown=ev=>{
    if(drag||ev.button!==0)return;
    const target=ev.target.closest('[data-zph]');
    if(!target){
      if(move(ev)){active=(active+1)%4;saveChange()}
      return;
    }
    active=+target.dataset.zph;drag={id:ev.pointerId,initial:copy(settings.quad)};
    target.focus({preventScroll:true});stage.setPointerCapture(ev.pointerId);update()
  };
  stage.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    move(e)
  };
  stage.onpointerup=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const before=drag.initial;drag=null;
    if(JSON.stringify(before)!==JSON.stringify(settings.quad))saveChange()
  };
  stage.onpointercancel=stage.onlostpointercapture=e=>{
    if(drag&&drag.id===e.pointerId){settings.quad=drag.initial;drag=null;update()}
  };
  handles.forEach((btn,i)=>{
    btn.onfocus=()=>{active=i;update()};
    btn.onkeydown=e=>{
      const delta={ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowRight:[1,0],ArrowDown:[0,1]}[e.key];
      if(!delta)return;e.preventDefault();
      const [x,y]=settings.quad[i],a=e.shiftKey?.01:.002;
      if(place(i,x+a*delta[0],y+a*delta[1]))saveChange();
    }
  });
  slider.oninput=()=>{
    settings.rise=Number(slider.value)/100;update();
    cancelAnimationFrame(frame);frame=requestAnimationFrame(preview)
  };
  slider.onchange=saveChange;
  root.querySelectorAll('[data-zpt]').forEach(b=>b.onclick=()=>{active=+b.dataset.zpt;update()});
  q('[data-photo-op=reset]').onclick=()=>{settings.quad=presets(p);settings.rise=1;active=0;saveChange()};
  compare.onclick=()=>{shown=!shown;compare.textContent=shown?'查看原照':'查看叠加';preview()};
  save.onclick=()=>{
    if(ZD.validate(p).length){ZD.toast('请先处理平面图上的点位冲突');return}
    const image=paint(p,source,Math.max(1600,Math.min(2880,source.naturalWidth)),settings);
    image.toBlob(blob=>{
      if(!blob){ZD.toast('图片生成失败');return}
      const url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download=String(p.name).replace(/[\\/:*?"<>|]/g,'-')+'-照片叠加效果图-示意.jpg';
      a.click();setTimeout(()=>URL.revokeObjectURL(url),15000)
    },'image/jpeg',.95)
  }
}
window.ZPhoto={draw,mount};
})();

