/* 筑景 · 场地三维透视示意。世界坐标 (x,y,z) 对应平面图的向右、向下与垂直高度，单位米。 */
(() => {
'use strict';
const PI=Math.PI, tau=PI*2, {min,max,sin,cos,abs,floor,ceil,sqrt}=Math;
const clamp=(x,low,high)=>max(low,min(high,x));
const font='"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif';
function canvas(w,h){
  const c=document.createElement('canvas'); c.width=w; c.height=h; return c;
}
function rgb(c) {
  let n=parseInt(c.slice(1),16); return [(n>>16)&255,(n>>8)&255,n&255];
}
function mix(a,b,r){
  const q=rgb(b);
  return '#'+rgb(a).map((v,i)=>Math.round(v*(1-r)+q[i]*r).toString(16).padStart(2,'0')).join('');
}
function grad(g,colors) {
  colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));return g;
}
function glow(c,x,y,r,color,alpha=1,rY=r) {
  if(r<.15||rY<.15) return;
  c.save();c.translate(x,y);c.scale(r,rY);c.globalAlpha*=alpha;
  c.fillStyle=grad(c.createRadialGradient(0,0,0,0,0,1),[color,color+'92',color+'40',color+'11',color+'00']);
  c.fillRect(-1,-1,2,2);c.restore();
}
function type(c,t,x,y,size,limit,color='#fff',weight=600,align='center'){
  if(!t)return;
  c.font=weight+' '+size+'px '+font;c.textAlign=align;c.textBaseline='middle';c.fillStyle=color;
  const w=c.measureText(t).width;
  if(w>limit)c.font=weight+' '+size*limit/w+'px '+font;
  c.fillText(t,x,y);
}
function render(p,view='hero',width=1600,photo=null) {
  const W=clamp(Math.round(width||1600),320,4096),H=photo?photo.bitmap.height:Math.round(W*9/16);
  const out=photo?photo.bitmap:canvas(W,H),c=out.getContext('2d',{alpha:false}),U=W/1600;
  const aerial=view==='aerial',garden=p.env==='garden';
  const A=/^#[a-f0-9]{6}$/i.test(p.accent)?p.accent:'#65c2ff';
  const B=/^#[a-f0-9]{6}$/i.test(p.secondary)?p.secondary:'#6855ec';
  const hi=mix(A,'#ffffff',.66),ice=mix(A,'#ffffff',.3);
  const ink=mix(B,'#080f24',.82),dim=mix(A,'#131c38',.76);
  const w=+p.width||24,d=+p.depth||16,h=+p.height||7,k=min(w,d)/18;
  const pts=(p.points||[]).filter(a=>[a.x,a.y,a.w,a.d,a.h].every(Number.isFinite)&&a.w>0&&a.d>0&&a.h>0);
  const model=aerial&&!photo?p.survey?.model:null;
  const floorLine=model?.boundary;
  const surveyed=Array.isArray(floorLine)&&floorLine.length>=3&&floorLine.every(a=>Array.isArray(a)&&a.length===2&&a.every(Number.isFinite));
  const fixtures=surveyed&&Array.isArray(model.features)?model.features.filter(f=>f&&[f.x,f.y,f.w,f.d].every(Number.isFinite)&&f.w>0&&f.d>0):[];
  const tones={column:['立柱','#ffc580'],wall:['隔墙','#bfccdf'],door:['出入口','#62f0be'],window:['窗带','#79d7ff'],fixed:['固定设施','#c6a7ff'],zone:['预留区','#ff9aa3']};
  const st=pts.find(a=>a.kind==='stage');
  const ent=pts.find(a=>a.kind==='arch'&&a.y>d*.5);
  const yaw=aerial?-.35:0;
  const co=cos(yaw),si=sin(yaw);
  const tx=aerial?w*.5:st?st.x+st.w*.5:w*.5;
  const ty=aerial?d*.5:st?st.y+st.d*.5:d*.18;
  const tz=aerial?0:st?st.h*(garden?.30:.47):min(h*.36,2.5*k);
  const rigY=aerial?d*2:max(ty+.4*d, min(d*.88,(ent?ent.y-.25*k:d)));
  const rigZ=aerial?0:clamp(tz+(rigY-ty)*(garden?.231:.15),h*.28,h*.79);
  const pitch=aerial?.77:Math.atan2(rigZ-tz,(rigY-ty)/co);
  const cp=cos(pitch),sp=sin(pitch);
  const dist=aerial?max(w,d)*2.02:(rigY-ty)/co/cp;
  const eyeX=photo?photo.eyeX:tx+dist*cp*si,eyeY=photo?photo.eyeY:ty+dist*cp*co,eyeZ=photo?photo.eyeZ:tz+dist*sp;
  let focal=aerial?W*1.4:W*(garden?.63:.718),ox=W*.5,oy=H*(aerial?.5:garden?.425:.45);
  const near=photo?.near??max(.1,k*.38);
  function cam(x,y,z){
    if(photo)return photo.cam(x,y,z);
    x-=tx;y-=ty;z-=tz;const t=x*si+y*co;
    return [x*co-y*si,t*sp-z*cp,dist-t*cp-z*sp];
  }
  function project(q) {if(photo)return photo.project(q);return [ox+focal*q[0]/q[2],oy+focal*q[1]/q[2],focal/q[2]]}
  function P(x,y,z){return project(cam(x,y,z))}
  if(aerial) {
    const corners=[];
    for(const x of [0,w])for(const y of [0,d])corners.push(P(x,y,0));
    for(const a of pts)for(const x of [a.x,a.x+a.w])for(const y of [a.y,a.y+a.d])corners.push(P(x,y,a.h));
    if(surveyed)for(const f of fixtures){
      const rise=min(h*.73,k*({column:2.08,wall:1.32,window:.91,fixed:.82}[f.kind]||.05),+f.h>0?+f.h:Infinity);
      corners.push(P(f.x,f.y,rise),P(f.x+f.w,f.y,rise));
    }
    const xs=corners.map(v=>v[0]-ox),ys=corners.map(v=>v[1]-oy);
    const r=min(.94*W/(max(...xs)-min(...xs)),.885*H/(max(...ys)-min(...ys)));
    ox-=r*(min(...xs)+max(...xs))/2;oy-=r*(min(...ys)+max(...ys))/2;focal*=r;
  }else if(!photo&&st){
    const limit=min(.74*W*dist/st.w,.565*H*dist/st.h);
    focal=clamp(min(focal,limit),W*.43,W*1.12);
  }
  let seed=4567123;
  function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  const pick=a=>a[floor(rand()*a.length)];
  const queue=[];
  function add(x,y,z,fn,bias=0){
    const t=cam(x,y,z)[2];if(t>near)queue.push({t:t+bias,fn});
  }
  function clip(pts){
    let a=pts[pts.length-1],arr=[];
    for(let b of pts){
      if((a[2]<near)!==(b[2]<near)){
        const t=(near-a[2])/(b[2]-a[2]);arr.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,near]);
      }
      if(b[2]>=near)arr.push(b);a=b;
    }
    return arr;
  }
  function path(points) {
    if(!points.length)return;
    c.beginPath();c.moveTo(points[0][0],points[0][1]);
    for(let i=1;i<points.length;i++)c.lineTo(points[i][0],points[i][1]);
  }
  function poly(points,fill){
    const v=clip(points.map(q=>cam(...q))).map(project);
    if(v.length<3)return;
    path(v);c.closePath();
    if(Array.isArray(fill)) {
      let ys=v.map(q=>q[1]);fill=grad(c.createLinearGradient(0,min(...ys),0,max(...ys)+.001),fill)
    }
    c.fillStyle=fill;c.fill();
  }
  function edge(a,b,col,th=.018){
    let i=cam(...a),j=cam(...b);if(i[2]<near&&j[2]<near)return;
    if(i[2]<near||j[2]<near) {
      const t=(near-i[2])/(j[2]-i[2]),q=[i[0]+(j[0]-i[0])*t,i[1]+(j[1]-i[1])*t,near];
      if(i[2]<near)i=q;else j=q;
    }
    const m=project(i),n=project(j);
    if(abs(m[2]-n[2])*th>2) {
      const dx=n[0]-m[0],dy=n[1]-m[1],len=Math.hypot(dx,dy);
      if(len<.001)return;
      const i=th*.5/len,tx=dy*i,ty=-dx*i;
      path([[m[0]+m[2]*tx,m[1]+m[2]*ty],[n[0]+n[2]*tx,n[1]+n[2]*ty],[n[0]-n[2]*tx,n[1]-n[2]*ty],[m[0]-m[2]*tx,m[1]-m[2]*ty]]);
      c.fillStyle=col;c.fill();return;
    }
    path([m,n]);c.lineWidth=max(.32,(m[2]+n[2])*.5*th);c.strokeStyle=col;c.stroke();
  }
  function flat(x,y,z,a,b,col){poly([[x,y,z],[x+a,y,z],[x+a,y+b,z],[x,y+b,z]],col)}
  function face(x,y,z,a,e,col){poly([[x,y,z],[x+a,y,z],[x+a,y,z+e],[x,y,z+e]],col)}
  function side(x,y,z,b,e,col){poly([[x,y,z],[x,y+b,z],[x,y+b,z+e],[x,y,z+e]],col)}
  function box(x,y,z,a,b,e,col,top=null,sd=null) {
    const base=Array.isArray(col)?col[0]:col;
    if(eyeX<x||eyeX>x+a)side(eyeX<x?x:x+a,y,z,b,e,sd||mix(base,'#102039',.34));
    if(eyeY>y+b||eyeY<y)face(x,eyeY>y?y+b:y,z,a,e,col);
    if(eyeZ>z+e||eyeZ<z)flat(x,y,eyeZ<z?z:z+e,a,b,top||mix(base,'#ffffff',.28));
  }
  function dot(x,y,z,r,col){
    const pt=cam(x,y,z);if(pt[2]<near)return;
    const [x1,y1,s]=project(pt);
    c.beginPath();c.arc(x1,y1,max(.2,s*r),0,tau);c.fillStyle=col;c.fill();
  }
  function sun(x,y,z,r,col,opacity=.75){
    const t=cam(x,y,z);if(t[2]<near)return;
    const pt=project(t);glow(c,pt[0],pt[1],pt[2]*r,col,opacity)
  }
  // Slice vertical signage into perspective-correct bands. One source pixel overlaps its neighbour at seams.
  function panel(img,x,y,z,a,e) {
    const L=P(x,y,z+e),R=P(x+a,y,z+e),L2=P(x,y,z),R2=P(x+a,y,z);
    if([L,R].some(t=>t[2]<0)||R[0]<0||L[0]>W||L[0]>=R[0])return;
    const N=Math.ceil(clamp(abs(R[2]-L[2])*e*2+abs(R[1]-L[1])*.6,1,240));
    c.save();path([L,R,R2,L2]);c.clip();
    if(N===1)c.drawImage(img,L[0],L[1],R[0]-L[0],L2[1]-L[1]);
    else for(let i=0;i<N;i++){
      const p0=P(x+a*i/N,y,z+e),p1=P(x+a*(i+1)/N,y,z+e);
      const n=img.width/N,px=p1[0]-p0[0];
      c.drawImage(img,i*n,0,min(n*(1+.91/px),img.width-i*n),img.height,p0[0],(p0[1]+p1[1])*.5,px+.91,(p0[2]+p1[2])*e*.5);
    }
    c.restore()
  }
  const boards=new Map();
  function art(a,e,subtitle='',emblem=false) {
    const key=[a,e,subtitle,emblem].join(':');if(boards.has(key))return boards.get(key);
    const width=emblem?720:1640,height=Math.round(clamp(width*e/a,160,1800));
    const bmp=canvas(width,height),s=bmp.getContext('2d'),X=width,Y=height;
    const cold=!(p.theme==='sunset'||(garden&&!p.theme));
    s.fillStyle=grad(s.createLinearGradient(0,0,X,Y),cold?[ink,mix(B,'#081635',.38),mix(A,'#1932a1',.48),A]:[mix(B,'#782a20',.45),B,A,mix(A,'#ffe693',.48)]);
    s.fillRect(0,0,X,Y);
    function ellipse(x,y,r,c){s.fillStyle=c;s.beginPath();s.arc(x,y,r,0,tau);s.fill()}
    if(cold){
      glow(s,X*.8,Y*.28,Y*.88,A,.8);
      glow(s,X*.34,Y*.84,Y*.86,B,.6);
      for(let i=0;i<100;i++)ellipse(rand()*X,rand()*Y,rand()*1.7+.5,'#fff7');
      s.save();s.translate(X*.74,Y*.39);s.rotate(-.55);
      for(let i=0;i<6;i++){s.beginPath();s.ellipse(0,0,Y*(1.1+i*.08),Y*.48,0,0,tau);s.strokeStyle='#dfffff36';s.lineWidth=1.6;s.stroke()}
      s.restore();
      for(const layer of [1,0])for(let i=0;i<57;i++){
        const v=i/57;
        s.beginPath();s.moveTo(-.05*X,(.33+.61*v+.15*layer)*Y);
        s.bezierCurveTo(.2*X,(.5+.6*v+.6*layer)*Y,.48*X,(1.21-.33*v-.28*layer)*Y,.74*X,(.74+.22*v-.16*layer)*Y);
        s.quadraticCurveTo(.91*X,(.34+.91*v-.21*layer)*Y,1.02*X,(-.05+v*.9)*Y);
        s.lineWidth=i===1?3:1.6;
        s.strokeStyle=grad(s.createLinearGradient(0,0,X,0),[hi+'bb',ice+'5c','#eeffff1a',hi+'d5','#fff9']);s.stroke();
      }
    } else {
      glow(s,.79*X,.57*Y,.83*Y,'#ffbf62',.8);
      ellipse(.81*X,.58*Y,.36*Y,'#ffe49f');
      for(let n=0;n<4;n++) {
        s.fillStyle=['#ed975d','#d65c36','#7f463e','#214e46'][n];
        s.beginPath();s.moveTo(-10,Y+10);
        for(let j=0;j<=220;j++)s.lineTo(X*j/220,Y*(.74+.063*n+.083*sin(j*.036+n*.84)+.036*cos(j*.127+n*1.7)));
        s.lineTo(X+10,Y+10);s.fill();
      }
      for(let i=0;i<4;i++){
        s.save();s.translate(X*(.008+i*.023),Y);s.scale(Math.min(1,X/(Y*2.85)),1);s.rotate(-.27+i*.22);s.scale(.68+i*.11,.83+.15*cos(i*4.6));
        s.strokeStyle='#183f42';s.lineWidth=Y*.005;s.beginPath();s.moveTo(0,0);s.lineTo(0,-Y*.8);s.stroke();
        for(let j=0;j<11;j++){
          s.fillStyle=i%2?'#255d4d':'#193f44';s.beginPath();s.ellipse((j%2?1:-1)*Y*.05,-Y*(j*.063+.17),Y*.029,Y*.119,(j%2?1:-1)*.57,0,tau);s.fill();
        }
        s.restore()
      }
    }
    const title=subtitle||p.name;
    if(emblem){
      if(!cold){s.fillStyle='#51120242';s.fillRect(0,0,X,Y)}
      type(s,title,X/2,Y*.48,min(Y*.5,X*.13),X*.83);
    }else{
      const maxWidth=X*(cold?.81:.6),centreX=X*(cold?.5:.505);
      s.shadowBlur=Y*.028;s.shadowColor='#06052e66';s.shadowOffsetY=Y*.006;
      if(!cold){s.shadowColor='#ffefbb99';s.shadowOffsetY=1;s.shadowBlur=4}
      type(s,title,centreX,Y*.445,min(Y*.205,X*.1),maxWidth,cold?'#fff':'#68280c',700);
      if(!subtitle)type(s,p.slogan,centreX,Y*.607,min(Y*.078,X*.04),maxWidth*.95,cold?'#fffdf3':'#723317',600);
      const byline=[p.type,p.date?.replaceAll('-','  .  ')].filter(Boolean).join('     /     ');
      type(s,byline,centreX,Y*.218,min(Y*.045,X*.031),maxWidth,cold?'#ffffffee':'#702d11',600);
    }
    boards.set(key,bmp);return bmp;
  }
  function shadow(x,y,a,b,scale=1){
    let shift=garden?.31:.06;
    const dx=shift*scale,dy=.3*dx;
    poly([[x,y,0],[x+a,y,0],[x+a+dx,y+dy,0],[x+a+dx,y+b+dy,0],[x+dx,y+b+dy,0],[x,y+b,0]],garden?'#313b4632':'#00000055');
    const pos=cam(x+a/2+dx*.37,y+b*.52,0);
    if(pos[2]<near)return;
    let [sx,sy,f]=project(pos);
    glow(c,sx,sy,(a*.88+b*.2)*f,'#080715',garden?.34:.68,(b*.73+a*.16)*f*(aerial?.76:.39));
  }

  function tree(x,y,size) {
    const q=cam(x,y,size*.68);if(q[2]<near)return;
    const [xx,yy,u]=project(q),R=u*size;
    if(xx<-R||xx>W+R)return;
    const z=size*.7;
    edge([x,y,0],[x,y,z],'#574739',size*.06);
    const palette=['#254435','#416044','#658343','#87a151','#aab157','#c8c074'];
    for(let i=0;i<12;i++){
      const a=rand()*tau,r=rand()*.36,dx=cos(a)*r,dy=sin(a)*r;
      edge([x,y,z*.5],[x+dx*size,y,z+dy*size],'#574839',size*.025)
    }
    const leaves=[];
    for(let i=0;i<146;i++){
      const a=rand()*tau,r=sqrt(rand())*.395,dx=cos(a)*r,dy=sin(a)*r;
      leaves.push({dx,dy,b:(-dx-dy)*2+rand()*.5,r:.043+rand()*.104})
    }
    leaves.sort((a,b)=>a.b-b.b);
    for(const l of leaves){
      const {dx,dy,r,b}=l,X=xx+dx*R,Y=yy+dy*R;
      const tone=clamp(floor(b*1.9+1.47+rand()*1.3),0,5);
      c.fillStyle=palette[tone];
      c.beginPath();c.arc(X,Y,R*r,0,tau);c.fill();
      for(let i=0;i<7;i++){
        const a=rand()*tau;
        c.fillStyle=palette[min(tone+(i%3===0?1:0),5)];
        c.beginPath();c.arc(X+cos(a)*R*r,Y+sin(a)*R*r,R*r*(.09+.29*rand()),0,tau);c.fill()
      }
    }
  }
  function gardenGround() {
    c.fillStyle=grad(c.createLinearGradient(0,0,0,H*.5),['#86b5c5','#f3e5c3','#ffecbe']);c.fillRect(0,0,W,H);
    const horizon=oy-focal*sp/cp;
    glow(c,W*.28,horizon-H*.14,H*.5,'#ffde91',.68)
    for(let i=0;i<3;i++){
      c.beginPath();c.moveTo(-10,H);
      for(let j=0;j<=120;j++)c.lineTo(W*j/120,horizon-H*(.127-i*.036+sin(i*3+j*.123)*.032+rand()*.012));
      c.lineTo(W,H);c.fillStyle=['#b1b9a8','#94a592','#7c917b'][i];c.fill()
    }
    flat(-w*2,-d*5,0,w*5,d*8,['#98a36c','#9fba72','#64834e']);
    for(let i=0;i<1600;i++){
      const x=rand()*w*2-w*.5,y=rand()*d*2-d*.5;
      if(x>0&&x<w&&y>0&&y<d)continue;
      const t=cam(x,y,0);
      if(t[2]<near)continue;
      const [sx,sy,u]=project(t);if(sx<0||sx>W||sy<0||sy>H)continue;
      c.fillStyle=pick(['#ffd45555','#d2ee7977','#2e614333']);c.fillRect(sx,sy,u*.1,u*.026);
    }
    flat(-.30,-.30,0,w+.60,d+.6,'#ded4b4');
    flat(0,0,0,w,d,['#819d4f','#96ab55','#799441','#45642d']);
    for(let i=0;i<14;i+=2)flat(w*i/14,0,0,w/14,d,'#c2d07421');
    for(let j=0;j<6;j++){
      const a=d*j/7,dx=w*(.4+rand()*.33);
      poly([[.1,a,0],[.1,a+.35,0],[dx,a+2,0],[dx*.9,a+1.8,0]],['#1628032d','#16370700']);
    }
    for(let i=0;i<(aerial?3300:6000);i++){
      const t=cam(w*rand(),d*rand(),0);
      if(t[2]<near)continue;
      const [sx,sy,u]=project(t);if(sx<0||sx>W||sy<0||sy>H)continue;
      c.fillStyle=pick(['#f4dc8936','#d2ee7944','#1e422b35']);
      c.fillRect(sx,sy,max(.45,u*.009),max(.45,u*.024));
    }
    for(let i=-7;i<=14;i++)tree(i*w/8,-w*(.4+rand()*.15),(3.2+rand()*2.2)*k);
    for(let i=-3;i<11;i++)tree(i*w/8,-w*(.15+rand()*.14),(4.7+rand()*3.7)*k);
    for(const x of [-2*k,w+2*k])for(let i=0;i<9;i++){
      const y=d*i/9,a=(2.75+rand()*2.3)*k;
      if(!aerial||x>w)tree(x,y,a);
      else if(i%2===0)tree(x-k,y,a*.7)
    }
    if(!aerial){
      for(let j=0;j<42;j++){
        const x=-w*.5+j*w/20;
        lush(x,-k*(.85+rand()*.77),.04,k*(.57+rand()*.84),j%4===0);
      }
      glow(c,W*.09,H*.18,W*.48,'#ffdb8d',.38);
      glow(c,W*.24,H*.12,H*.38,'#ffe2a1',.58);
    }
  }
  function hallGround() {
    c.fillStyle=grad(c.createLinearGradient(0,0,0,H),['#202c46','#081022','#121f31']);c.fillRect(0,0,W,H);
    const z=aerial?0:h;
    if(!aerial){
      face(0,-.02,0,w,z,['#0d152c',dim,ink]);
      for(let i=0;i<64;i++){
        const x=i*w/64;
        face(x,0,0,w/64*.33,z,['#ffffff0d','#ffffff16','#ffffff04']);
        if(i%4===0)edge([x,0,0],[x,0,z],i%8===0?A+'91':'#fdead699',.028*k)
      }
      for(const x of [0,w]){
        side(x,0,0,d,z,['#1b2335',dim,'#11192d']);
        for(let i=0;i<17;i++){
          const y=i*d/17;
          side(x,y,0,d/17*.92,z,[i%2?'#222b3d':'#27324b','#0f1425']);
          edge([x,y,0],[x,y,z],'#040814',.07*k);
          if(i%3===0){
            edge([x,y,0],[x,y,z],hi,.021*k);
            sun(x,y,z*.32,k,ice,.15);
            edge([x,y,.27],[x,y,z*.35],A,.045*k)
          }
        }
        for(let j of [.1,.65,.94])edge([x,0,z*j],[x,d,z*j],hi+'6e',.033*k);
      }
      flat(0,0,z,w,d,['#141827','#111a31','#071020']);
      for(let i=0;i<=24;i++) {
        const x=i*w/24;
        edge([x,0,z],[x,d,z],i%3===0?'#070b14':'#182037',.17*k);
        if(i%4===0)edge([x,0,z-.11],[x,d,z-.11],A+'7e',.035*k)
      }
      for(let n=0;n<7;n++){
        const y=(n+.5)*d/7;
        edge([0,y,z-.1],[w,y,z-.1],'#00050c',.21*k);
        edge([0,y,z-.14],[w,y,z-.14],'#43526a',.024*k);
        for(let i=0;i<14;i++){
          const x=(i+.5)*w/14;
          if(i%3===0){edge([x-.28*k,y,z-.16],[x+.28*k,y,z-.16],hi,.053*k);sun(x,y,z-.16,.8*k,ice,.38)}
          else{dot(x,y,z-.16,.046*k,'#fff8ef');sun(x,y,z-.16,.44*k,'#f9e5c2',.44)}
        }
      }
    }
    flat(-.05,-.05,-.09,w+.1,d+.1,'#090d19');
    flat(0,0,0,w,d,['#243855','#394968','#14233b','#101629']);
    const tile=w/24;
    for(let i=0;i<=24;i++)edge([i*tile,0,0],[i*tile,d,0],'#0e162a88',.013);
    for(let i=0;i<=d;i+=tile)edge([0,i,0],[w,i,0],'#0e162a88',.013);
    for(let i=0;i<=12;i++)flat(i*w/12,0,0,.03,d*.79,[ice+'6b',ice+'00']);
    const pad=st?.w||w*.5;
    flat(tx-pad*.109,ty,0,pad*.218,d-ty,mix(B,'#1d2654',.49));
    for(const dir of [-1,1]) {
      for(const delta of [.095,.101])flat(tx+dir*pad*delta,ty,0,pad*.002,d-ty,ice+'bc');
    }
    for(let i=0;i<11;i++) {
      const x=i*w/10;
      if(abs(x-tx)<pad*.6)continue;
      sun(x,0,.15,2*k,A,.5);
      if(!aerial)poly([[x,0,.1],[x-k*.85,0,h*.66],[x+k*.85,0,h*.66]],[A+'00',A+'8c']);
    }
  }
  function stage(o) {
    const {x,y,w:a,d:b,h:e}=o;
    const t=min(e*.128,b*.24),m=x+a/2,tall=e-t,sy=y+b*.095;
    const X=x+a*.102,w0=a*.796;
    box(x,y,0,a,b*.8,t,['#374263','#080d19'],garden?'#ad694b':'#28344e','#19223a');
    face(x,y+b*.8,t*.62,a,t*.07,hi);
    for(let i=0;i<3;i++){
      const z=t*(3-i)/4,stepY=y+b*(.8+i/15);
      box(x+a*.27,stepY,0,a*.46,b/15,z,['#4e586a','#171f30'],garden?'#cd8959':'#596682');
      face(x+a*.27,stepY+b/15,z*.86,a*.46,t*.038,hi);
    }
    for(const dir of [0,1]){
      const ax=x+a*(dir?.897:0);
      box(ax,y,t,a*.103,b*.165,tall*.92,[dim,ink],A);
      for(let j=0;j<9;j++){
        const xx=ax+a*(j+.5)*.01145;
        const he=tall*(.56+.34*(dir?1-j/9:j/9));
        face(xx,y+b*.169,t,a*.004,he,[B,A,hi]);
        if(j%2===0)sun(xx,y+b*.17,t+he,.43*k,A,.5);
      }
    }
    box(X,y,t,w0,b*.095,tall,['#cedaff','#415065'],hi,dim);
    panel(art(w0,tall),X,sy,t,w0,tall);
    flat(X,sy,t,w0,b*.67,[A+'a5',B+'45',A+'0e']);
    edge([X,sy,t],[X+w0,sy,t],hi,.034*k);
    for(let i=0;i<11;i++)sun(X+(i+.5)*w0/11,sy,t,.8*k,A,.45);
    if(!garden){
      const rigY=y+b*.68,rigZ=min(h-.45,e+.97*k);
      if(rigZ>e*.78){
        edge([x,rigY,rigZ],[x+a,rigY,rigZ],'#060816',.11*k);
        edge([x,rigY,rigZ+.17*k],[x+a,rigY,rigZ+.17*k],'#090e17',.095*k);
        for(let i=0;i<54;i++) {
          const xx=x+a*i/54;
          edge([xx,rigY,rigZ+.17*(i%2)*k],[xx+a/54,rigY,rigZ+.17*(1-i%2)*k],'#566077',.019*k);
        }
        for(let i=0;i<12;i++){
          const xx=x+a*(i+.5)/12,z=rigZ-.22*k;
          box(xx-.094*k,rigY-.1*k,z,.188*k,.2*k,.22*k,'#0a111d');
          const lamp=i%3===0?hi:ice;
          if(i<3||i>=9) {
            const target=m+(i<3?-1:1)*a*(.28+.08*(i<3?i:11-i));
            poly([[xx,rigY,z],[target-.52*k,rigY,t],[target+.52*k,rigY,t]],[lamp+'65',lamp+'16',lamp+'00']);
          }
          sun(xx,rigY,z,k*.85,lamp,.58);dot(xx,rigY,z,.067*k,'#fff')
        }
      }
    }
    for(let i of [.035,.896]){
      const sx=x+a*i;
      box(sx,y+b*.58,t,a*.067,b*.14,e*.063,'#0a1324','#465371');
      face(sx+a*.008,y+b*.72,t+e*.014,a*.05,e*.033,'#0007')
    }
    if(e>2.2&&a>5){
      const px=x+a*.129,y0=y+b*.55;
      box(px,y0,t,.58*k,.38*k,1.08*k,[hi,A,dim],hi);
      box(px-.07*k,y0-.06*k,t+1.08*k,.72*k,.5*k,.06*k,hi);
      edge([px+.08*k,y0,t+1.1*k],[px+.16*k,y0-.08*k,t+1.36*k],'#182434',.022*k)
    }
  }

  function lush(x,y,z,r,floral=false) {
    const q=cam(x,y,z);if(q[2]<near)return;
    const [X,Y,u]=project(q),v=u*r;
    if(X<-v*2||X>W+v*2||Y<-v*2||Y>H+v*2)return;
    const colors=garden?['#1b473d','#385f30','#467539','#729743','#a1b851']:['#103c4b','#155658','#427378','#669d95','#a4cbb4'];
    for(let i=0;i<38;i++){
      const t=rand()*PI*1.2-PI*.1,L=v*(.22+.82*rand());
      const xx=X+cos(t)*L*.45,yy=Y-sin(t)*L*.46;
      c.fillStyle=pick(colors);c.beginPath();c.ellipse(xx,yy,.117*L,.55*L,PI/2-t,0,tau);c.fill();
    }
    if(floral)for(let i=0;i<23;i++){
      const xx=X+(rand()-.5)*v*1.46,yy=Y-(.22+rand()*.59)*v;
      c.fillStyle=pick(garden?['#f9b042','#fff5cc','#fbda61','#ef7c39']:['#fbf6ff','#b6cbfd',ice,hi]);
      c.beginPath();c.arc(xx,yy,(rand()*.105+.025)*v,0,tau);c.fill()
    }
  }
  function booth(o,index) {
    const {x,y,w:a,d:b,h:e}=o;
    const stripe=index%3===0?A:index%3===1?mix(A,'#c25229',.33):mix(A,'#d59633',.37);
    const wood='#a76e40',cream='#fff0cc',z=e*.736;
    box(x,y,0,a,b,e*.03,'#845232','#b48c5f');
    for(const xx of [x+.065,x+a-.13])for(const yy of [y+.065,y+b-.13])box(xx,yy,0,.066,.066,z,'#cc965c','#fff3c2',wood);
    face(x+.08,y+.16,e*.04,a-.16,e*.51,[cream,'#d9ad79']);
    box(x+.11,y+.24,e*.23,a-.22,b*.23,e*.07,'#a66835','#ffe3b9');
    for(let n=0;n<9;n++) {
      const lx=x+.19+n*(a-.44)/9;
      box(lx,y+b*.19,e*.3,a*.058,.1,e*(.038+rand()*.16),pick(['#b67138','#407565','#df9f45','#ededdf','#ec6d40']))
    }
    for(const xx of [x+.08,x+a-.08]){
      edge([xx,y+.08,z],[xx,y+b*.49,e-.04],'#dfa65e',.09);
      edge([xx,y+b*.49,e-.04],[xx,y+b-.05,z],'#ca8747',.09);
      edge([xx,y+.07,z],[xx,y+b-.03,z],'#ae6734',.065);
    }
    box(x+.08,y+b*.685,0,a-.16,b*.265,e*.29,['#caa06c','#e5be90'],cream,wood);
    for(let i=1;i<15;i++){
      const xx=x+.08+(a-.16)*i/15;
      edge([xx,y+b*.95,.08],[xx,y+b*.95,e*.29],'#88512687',.018);
    }
    box(x+.045,y+b*.66,e*.29,a-.09,b*.31,e*.035,'#ffe1ab','#ffefda',wood);
    for(let i=1;i<=4;i++){
      const xx=x+a*(.19*i-.036),yy=y+b*.83;
      box(xx,yy,e*.325,a*.14,b*.1,e*.061,wood,cream);
      const tone=pick(['#ffa237','#d55b28','#9db349','#e6cf9c']);
      for(let j=0;j<9;j++)dot(xx+a*(.015+rand()*.116),yy+.02+rand()*.1,e*(.387+rand()*.02),.06,tone)
    }
    if(a>1.1){
      lush(x+a*.84,y+b*.75,e*.325,.42,true);
      const fy=y+b*.946;
      for(let j=0;j<6;j++) lush(x+a*.045,fy,z-j*.17,.22,j%3===0)
    }
    const sideX=eyeX<x?x:x+a;
    poly([[sideX,y,z],[sideX,y+b*.49,e],[sideX,y+b,z]],mix(cream,'#99511e',.35));
    for(let n=0;n<13;n++){
      const i=eyeX<x+a/2?12-n:n;
      const xx=x+a*i/13,v=a/13;
      const color=i%2===0?stripe:cream;
      poly([[xx,y,z],[xx+v+.002,y,z],[xx+v+.002,y+b*.49,e],[xx,y+b*.49,e]],mix(color,'#31141c',.16));
      poly([[xx,y+b*.49,e],[xx+v+.002,y+b*.49,e],[xx+v+.002,y+b,z],[xx,y+b,z]],color);
      face(xx,y+b,z-.13,v+.003,.13,mix(color,'#8a3914',.15));
      dot(xx+v/2,y+b,z-.12,min(.105,v*.5),mix(color,'#8a3914',.15))
    }
    for(let i=0;i<3;i++) {
      const xx=x+a*(.15+.35*i);dot(xx,y+b*.91,z-.23,.058,'#fffad3');sun(xx,y+b*.91,z-.23,.31,'#ffcf76',.65)
    }
    box(x+.096,y+b*.78,0,a*.11,b*.16,e*.126,wood,cream);
    lush(x+.096+a*.055,y+b*.96,e*.122,.34,true)
  }
  function chair(x,y,a,e) {
    const half=a*.47,z=e*.48,pad=garden?'#d0a270':mix(dim,'#18273d',.55);
    for(const xx of [x-half*.77,x+half*.77])for(let yy of [y-half*.72,y+half*.74]){
      edge([xx,yy,0],[xx,yy,e*.5],'#1d2831',a*.074);
      edge([xx-.006,yy,0],[xx-.006,yy,e*.46],'#bcad89',a*.02);
    }
    box(x-half,y-half,z,a*.94,a*.91,e*.09,pad, garden?'#f9dda7':mix(pad,ice,.18));
    const by=y+half*.96;
    const p0=[[x-half*.92,by,z+.04],[x-half,by,e*.89],[x-half*.91,by,e*.968],[x-half*.68,by,e],[x+half*.68,by,e],[x+half*.93,by,e*.96],[x+half,by,e*.9],[x+half*.92,by,z+.04]];
    poly(p0,[garden?'#efd4a0':mix(pad,ice,.22),pad,garden?'#ac7143':'#0c1220']);
    for(let j=1;j<5;j++)edge(p0[j],p0[j+1],garden?'#ffeacb':ice+'b0',.0115*k);
  }
  function prop(o){
    const {kind,x,y,w:a,d:b,h:e}=o,ctr=x+a*.5,f=y+b,mid=y+b*.5;
    const timber=garden?'#a0764f':'#1a293a';
    if(kind==='custom'){
      // A named volume indicates the envelope without inventing details of a bespoke object.
      box(x,y,0,a,b,e,[mix(dim,timber,.4),dim],mix(ice,A,.2));
      if(e>.18&&a>.20)panel(art(a,e,o.name,true),x,f,0,a,e);
      return
    }
    if(kind==='arch'){
      const t=min(a*.15,e*.19);
      for(const dx of [0,a-t]){
        box(x+dx,y,0,t,b,e,[A,B],hi,dim);
        for(const i of [1,2])face(x+dx+t*i*.1,f,.006,t*.032,e*.77,hi);
      }
      box(x,y,e*.746,a,b,e*.254,dim,ice,dim);
      panel(art(a,e*.254,p.name,true),x,f,e*.746,a,e*.254);
      return
    }
    if(kind==='sign'||kind==='wall'){
      const plate=kind==='sign';
      box(x,y,0,a,b,e*.066,timber);
      box(x,mid-b*.18,e*.05,a,b*.36,e*.95,[A,dim],hi);
      panel(art(a,e*.945,plate?o.name:p.slogan||p.name,plate),x,mid+b*.18,e*.055,a,e*.945);
      return
    }
    if(kind==='sound'){
      const lower=min(e*.26,.45);
      box(x,y,0,a,b,lower,'#0a1021');
      const offset=lower+(e-lower)*.31;
      edge([ctr,mid,lower],[ctr,mid,offset],'#07121e',.08*k);
      box(x,y,offset,a,b,e-offset,['#25304a','#020611'],'#37445d','#101831');
      for(let i=0;i<5;i++){const z=offset+(e-offset)*i/5;face(x+.02,f,z+.012,a-.04,(e-offset)/5-.027,'#050910');face(x+.02,f,z,a-.04,.013,'#42506b')}
      return
    }
    if(kind==='plant'){
      const n=clamp(Math.round(o.qty),1,256),u=a/n;
      for(let i=0;i<n;i++){
        box(x+i*u,y,0,u*.98,b,e*.4,[garden?'#ce9c63':'#e1f1ff',timber]);
        const count=ceil(u/e*2);
        for(let j=0;j<min(count,15);j++)lush(x+i*u+u*(j+.5)/min(count,15),mid,e*.4,min(u*.72,e*.62),true);
      }
      return
    }
    if(kind==='desk'||kind==='table'){
      const cap=e*.095;
      box(x+.02*a,y,0,a*.96,b*.975,e-cap,[hi,garden?'#cb8d4d':dim]);
      box(x,y,e-cap,a,b,cap,garden?'#b47440':ice,'#fffbea');
      if(kind==='desk')panel(art(a*.96,e-cap,o.name,true),x+.02*a,y+b*.975,0,a*.96,e-cap);
      else for(let j=0;j<9;j++)dot(x+a*(j+1)/11,mid,e+.055,.075,'#fff5d1');
      return
    }
    box(x,y,0,a,b,e,['#aaa9a3','#717883'],'#c7c6b8');
  }
  // 仅在已确认勘测的鸟瞰视角启用。墙、柱按剖切高度显示，避免遮住后方布置。
  function surveyFloor() {
    const outline=floorLine.map(([x,y])=>P(x,y,0));
    c.fillStyle=grad(c.createLinearGradient(0,0,0,H),['#27334a','#172037','#0b1222']);c.fillRect(0,0,W,H);
    glow(c,W*.44,H*.57,W*.52,garden?'#536854':'#436098',.4,H*.60);
    for(let j=0;j<floorLine.length;j++){
      const [x,y]=floorLine[j],[xx,yy]=floorLine[(j+1)%floorLine.length];
      poly([[x,y,0],[xx,yy,0],[xx,yy,-.18*k],[x,y,-.18*k]],['#546888','#1b2537']);
    }
    c.save();path(outline);c.closePath();c.clip();
    if(garden)gardenGround();else hallGround();
    c.restore();
    path(outline);c.closePath();c.strokeStyle=garden?'#fff7cf':'#b5d7ff';c.lineWidth=max(1.5,2.6*U);c.stroke();
  }
  function surveyFixture(f){
    const {x,y,w:a,d:b,kind}=f,main=a>=b,midX=x+a*.5,midY=y+b*.5;
    const tone=tones[kind]?.[1]||tones.fixed[1];
    const z=.035*k;
    const corners=[[x,y,z],[x+a,y,z],[x+a,y+b,z],[x,y+b,z]];
    function rim(){
      path(corners.map(v=>P(...v)));c.closePath();c.lineWidth=max(.9,1.7*U);c.strokeStyle=tone;c.stroke()
    }
    if(kind==='door'||kind==='zone'){
      flat(x,y,z,a,b,garden?'#182437a6':'#121c2c85');
      flat(x,y,z,a,b,tone+'4a');rim();
      if(kind==='zone'){
        c.save();path(corners.map(v=>P(...v)));c.closePath();c.clip();
        for(let i=x-b;i<x+a;i+=max(k*.23,(a+b)/45))edge([i,y,z],[i+b,y+b,z],tone+'aa',.027*k);
        c.restore();
      }else{
        // 取离入口中心最近的外边界内法向量，包含凹角和斜向入口。
        let nx=0,ny=-1,least=Infinity;
        for(let i=0;i<floorLine.length;i++){
          const [u,v]=floorLine[i],[r,s]=floorLine[(i+1)%floorLine.length],vx=r-u,vy=s-v;
          const len=Math.hypot(vx,vy);if(len<1e-6)continue;
          const t=clamp(((midX-u)*vx+(midY-v)*vy)/(len*len),0,1);
          const dist=Math.hypot(u+t*vx-midX,v+t*vy-midY);
          if(dist<least){least=dist;nx=-vy/len;ny=vx/len}
        }
        const line=(dist,shift=0)=>[midX+nx*dist-ny*shift,midY+ny*dist+nx*shift,z+.01];
        const r=min(a,b)*.39;
        edge(line(-r),line(r),tone,.085*k);
        edge(line(r),line(0,-r*.82),tone,.085*k);
        edge(line(r),line(0,r*.82),tone,.085*k);
      }
      return
    }
    let hcut={column:2.08,wall:1.32,window:.91,fixed:.82}[kind]||.82;
    const rise=min(h*.73,k*hcut,+f.h>0?+f.h:Infinity);
    if(kind==='window'){
      add(midX,midY,0,()=>{
        const pt=(n,z)=>main?[x+n*a,midY,z]:[midX,y+n*b,z];
        poly([pt(0,z),pt(1,z),pt(1,rise),pt(0,rise)],[tone+'7a','#5383bb30']);
        edge(pt(0,rise),pt(1,rise),tone,.047*k);edge(pt(0,z),pt(1,z),tone,.078*k);
        const count=clamp(ceil(max(a,b)/(k*1.5)),1,55);
        for(let j=0;j<=count;j++)edge(pt(j/count,z),pt(j/count,rise),hi,.025*k)
      });
      return
    }
    add(midX,midY,0,()=>{
      box(x,y,0,a,b,rise,[mix(tone,'#2c3955',.33),mix(tone,'#142038',.62)],tone,mix(tone,'#15243f',.5));
      if(kind==='column'){
        const i=min(a,b)*.15;
        for(const side of [1,-1]){
          edge([x+i,midY+side*(b/2-i),rise],[x+a-i,midY-side*(b/2-i),rise],'#6b513d',.038*k);
        }
      }else if(kind==='fixed'){
        flat(x+a*.1,y+b*.1,rise,a*.8,b*.8,mix(tone,'#423561',.32));
      }
    });
  }
  c.lineJoin='round';c.lineCap='round';
  if(surveyed)surveyFloor();
  else if(!photo){if(garden)gardenGround();else hallGround();}
  const blocks=surveyed?(p.blocks||[]).filter(b=>!Number.isInteger(b.surveyIndex)&&!fixtures.some(f=>['x','y','w','d'].every(k=>abs(f[k]-b[k])<.001))):(p.blocks||[]);
  for(const o of [...pts,...blocks]){
    const {kind,x,y,w:a,d:b}=o,e=o.h||min(h*.39,max(1.42,b*.78));
    if(!kind&&a>0&&b>0){add(x+a/2,y+b*.5,0,()=>prop({...o,h:e}));continue}
    if(kind==='chairs'){
      const n=clamp(Math.round(o.qty),1,5000);
      const cols=max(1,min(n,floor((a+.001)/.52),max(Math.round(sqrt(n*a/b*1.55)),ceil(n/max(1,floor((b+.001)/.82)))))),rows=ceil(n/cols);
      const da=a/cols,db=b/rows;
      const width=min(.51,da*.9,db*.83);
      flat(x,y,0,a,b,garden?'#48421d4d':'#11172944');
      for(let i=0;i<n;i++){
        const row=floor(i/cols),gap=(cols-min(n-row*cols,cols))*.5;
        const xx=x+da*(i%cols+.5+gap),yy=y+db*(row+.5);
        add(xx,yy,0,()=>{shadow(xx-width*.48,yy-width*.44,width*.96,width*.8,.2);chair(xx,yy,width,min(e,width*1.85))});
      }
    }else if(kind==='booth'){
      const n=clamp(Math.round(o.qty),1,256);
      shadow(x,y,a,b,e);
      for(let i=0;i<n;i++){
        const xx=x+i*a/n;add(xx+a/n/2,y+b*.5,0,()=>booth({...o,x:xx,w:a/n},i),.002*abs(xx+a/n/2-eyeX))
      }
    }else{
      shadow(x,y,a,b,e);
      add(x+a/2,y+b*.5,0,kind==='stage'?()=>stage(o):()=>prop(o));
    }
  }
  if(surveyed)fixtures.forEach(surveyFixture);
  queue.sort((a,b)=>b.t-a.t);
  queue.forEach(q=>q.fn());
  if(photo)return out;
  if(garden&&!surveyed) {
    for(const frac of (aerial?[.42,.71]:[.3,.63])){
      if(!aerial&&frac>.75)continue;
      const y=d*frac,z=min(h*.79,5.85*k);
      for(const x of [-.2,w+.2])edge([x,y,0],[x,y,z],'#523a2c',.073*k)
      let last;
      for(let i=0;i<=44;i++){
        const cur=[-.2+(w+.4)*i/44,y,z-k*.79*sin(PI*i/44)];
        if(last)edge(last,cur,'#2d1e13bd',.015*k);
        if(i%2===1){const bottom=[cur[0],y,cur[2]-.14*k];edge(cur,bottom,'#443727',.019*k);sun(...bottom,.41*k,'#ffbb43',.91);dot(...bottom,.052*k,'#fff9cb')}
        last=cur
      }
    }
    c.fillStyle=grad(c.createLinearGradient(0,0,W,H),['#ffc56926','#ffab6804','#4725110e']);c.fillRect(0,0,W,H);
  }
  const vignette=grad(c.createRadialGradient(ox,oy,H*.16,ox,oy,W*.62),['#00000000','#09061500',garden?'#2812021c':'#08041935','#060416a5']);
  c.fillStyle=vignette;c.fillRect(0,0,W,H);
  c.save();c.scale(U,U);
  c.fillStyle='#080f1ece';c.beginPath();c.roundRect(34,33,231,62,12);c.fill();
  c.strokeStyle='#ffffff42';c.lineWidth=1;c.stroke();
  c.fillStyle=hi;c.fillRect(54,50,4,28);type(c,'效果图 · 示意',155,64,28,175,'#ffffff',600);
  const tag=aerial?'全场鸟瞰':'主视觉';
  const cap=tag+'    /    '+String(p.venue||p.name||'')+'    ·    '+w+' × '+d+' m';
  c.fillStyle=grad(c.createLinearGradient(0,751,0,900),['#03061100','#03061149','#030611ba']);c.fillRect(0,751,1600,149);
  let right=1560;
  if(surveyed){
    for(const [kind,[title,col]] of Object.entries(tones).reverse()){
      if(!fixtures.some(f=>f.kind===kind))continue;
      c.font='500 21px '+font;
      right-=c.measureText(title).width;
      type(c,title,right,853,21,110,'#f2f6ff',500,'left');
      c.fillStyle=col;c.beginPath();c.roundRect(right-25,846,14,14,3);c.fill();right-=48;
    }
  }
  type(c,cap,40,853,23,surveyed?max(345,right-75):1430,'#f6f9ff',500,'left');
  c.restore();
  return out;
}
window.ZScene={render,overlay:(p,photo)=>render(p,'photo',photo.bitmap.width,photo)};
})();

