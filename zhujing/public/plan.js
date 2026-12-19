/* 筑景 · 坐标与点位占地均为米，视图缩放不会重写项目数据。 */
(() => {
  'use strict'
  const COLORS = {
    stage:'#96baff', chairs:'#67ddec', booth:'#ffc278', desk:'#c6a4ff',
    wall:'#f7a9d8', arch:'#9ae1ff', sign:'#ffdc82', plant:'#77e4b1',
    sound:'#9eabcc', table:'#f5b78a', custom:'#b8ccb0', block:'#ff9993'
  }
  const NAMES = { stage:'主舞台', chairs:'观众席', booth:'展位', desk:'签到台', wall:'合影墙', arch:'入口门楼', sign:'导视牌', plant:'花艺', sound:'音箱', table:'茶歇台', custom:'自定义物料' }
  const clamp=(v,min,max)=>Math.min(max,Math.max(min,v))
  const round=n=>Math.round(n*100)/100
  const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
  const rect=(x,y,w,h)=>({x,y,w,h})
  const hit=(r,x,y)=>x>=r.x&&y>=r.y&&x<=r.x+r.w&&y<=r.y+r.h
  const overlap=(a,b,gap=0)=>a.x+a.w+gap>b.x&&b.x+b.w+gap>a.x&&a.y+a.h+gap>b.y&&b.y+b.h+gap>a.y
  const at=(p,i)=>i>=0?p.points[i]:p.blocks[-1-i]
  const color=k=>COLORS[k]||'#abc4fb'
  const locked=(p,b)=>!!p.survey?.model&&Number.isInteger(b?.surveyIndex)&&b.surveyIndex>=0
  const surveyed=(p,b)=>locked(p,b)?p.survey.model.features?.[b.surveyIndex]:null
  const surveyInk={door:'#76e4cb',column:'#ffc282',wall:'#b5cce8',fixed:'#cbb2ff',zone:'#ffa6a4'}
  const surveyBadge={door:'门',column:'柱',wall:'墙',fixed:'固',zone:'留'}
  const lockTip='已确认的底图构件，请返回“场地与需求”，点击“编辑底图”修改。'
  function layout(p){
    const W=1200, left=79, top=68, bodyW=W-left*2, k=bodyW/p.width
    const bodyH=p.depth*k, right=left+bodyW, bottom=top+bodyH
    return {W,H:Math.ceil(bottom+68),left,top,k,right,bottom,bodyW,bodyH}
  }
  function canvasWidth(p,requested){
    // Preserve a common metre scale for narrow halls while respecting the PDF image budget.
    const {W,H}=layout(p),ratio=H/W
    return Math.max(1,Math.floor(Math.min(requested,5000,8192/ratio,Math.sqrt(18000000/ratio))))
  }
  async function loadImage(url){
    if(!url||!(/^(data:image\/(png|jpg|jpeg|webp);base64,|\/assets\/|blob:)/i.test(url)))return null
    const img=new Image()
    img.src=url
    try{await img.decode();return img}catch{throw new Error('无法读取平面底图，请重新上传后再试')}
  }
  function paint(canvas,p,bg,opts={}){
    const {W,H,left,top,k,right,bottom,bodyW,bodyH}=layout(p)
    const sx=canvas.width/W
    const ch=Math.round(H*sx)
    if(canvas.height!==ch)canvas.height=ch
    const c=canvas.getContext('2d')
    c.setTransform(sx,0,0,sx,0,0)
    c.lineJoin='round';c.lineCap='round'
    function line(x,y,a,b,ink,w=1,dash=[]){
      c.beginPath();c.setLineDash(dash);c.moveTo(x,y);c.lineTo(a,b)
      c.lineWidth=w;c.strokeStyle=ink;c.stroke();if(dash.length)c.setLineDash([])
    }
    function box(x,y,w,h,fill,r=0,stroke='',sw=1){
      c.beginPath();c.roundRect(x,y,w,h,Math.max(0,Math.min(r,w/2,h/2)))
      if(fill){c.fillStyle=fill;c.fill()}
      if(stroke){c.strokeStyle=stroke;c.lineWidth=sw;c.stroke()}
    }
    function circle(x,y,r,fill,stroke='',sw=1){
      c.beginPath();c.arc(x,y,r,0,Math.PI*2)
      if(fill){c.fillStyle=fill;c.fill()}
      if(stroke){c.strokeStyle=stroke;c.lineWidth=sw;c.stroke()}
    }
    function font(size=16,bold=500){
      c.font=bold+' '+size+'px "Segoe UI","Microsoft YaHei","PingFang SC",sans-serif'
    }
    function label(v,x,y,ink='#c5d8f5',size=16,bold=500,align='center'){
      font(size,bold);c.textAlign=align;c.textBaseline='middle';c.fillStyle=ink;c.fillText(v,x,y)
    }
    function gradient(x,y,a,b,col1,col2){
      const g=c.createLinearGradient(x,y,a,b)
      g.addColorStop(0,col1);g.addColorStop(1,col2);return g
    }
    function slashes(x,y,w,h,fill,step=12){
      c.save();c.beginPath();c.rect(x,y,w,h);c.clip()
      for(let offset=-h;offset<w;offset+=step)line(x+offset,y+h,x+offset+h,y,fill,1.3)
      c.restore()
    }
    const field=rect(left,top,bodyW,bodyH)
    box(0,0,W,H,gradient(0,0,W,H,'#101c32','#0b1324'))
    box(left,top,bodyW,bodyH,gradient(left,top,right,bottom,p.env==='garden'?'#132e38':'#182e49','#101e35'))
    if(bg&&opts.opacity!==0){
      c.save();c.globalAlpha=opts.opacity??.34
      if(/^\/assets\/(hall|garden)-plan\.png$/.test(p.plan)){
        // Keep the sample's dark blueprint readable without a second pale paper layer.
        c.globalCompositeOperation='screen';c.filter='grayscale(1) invert(1)'
      }
      c.drawImage(bg,left,top,bodyW,bodyH);c.restore()
    }
    const smallGrid=k>=24?1:k>=10?2:k>=4?5:10
    const majorGrid=smallGrid*5
    for(const horizontal of [true,false]){
      const n=horizontal?p.width:p.depth
      for(let v=0;v<=n;v+=smallGrid){
        const u=v*k,major=v%majorGrid===0
        if(horizontal){
          line(left+u,top,left+u,bottom,major?'#9fbeec3c':'#a3c7ff1a',major?1.35:.92)
          line(left+u,top,left+u,top-(major?9:5),'#a1b6ceab',1.2)
          if(major)label(v,left+u,top-20,'#aec4df',15)
        }else{
          line(left,top+u,right,top+u,major?'#9fbeec3c':'#a3c7ff1a',major?1.35:.92)
          line(left-(major?9:5),top+u,left,top+u,'#a1b6ceab',1.2)
          if(major)label(v,left-23,top+u,'#aec4df',15)
        }
      }
    }
    for(let x=majorGrid;x<p.width;x+=majorGrid)for(let y=majorGrid;y<p.depth;y+=majorGrid){
      const xx=left+x*k,yy=top+y*k
      line(xx-4,yy,xx+4,yy,'#b8d2ff70',1.4);line(xx,yy-4,xx,yy+4,'#b8d2ff70',1.4)
    }
    // Dimension lines use the same transform as every footprint.
    function dim(x,y,len,value,vertical=false){
      c.save();c.translate(x,y);if(vertical)c.rotate(-Math.PI/2)
      const caption=round(value)+' m'
      font(18,600);const gap=c.measureText(caption).width/2+13
      if(len>gap*2+10){
        line(0,0,len/2-gap,0,'#a6bee0b5',1.3);line(len/2+gap,0,len,0,'#a6bee0b5',1.3)
        for(const i of [0,len]){line(i,-8,i,8,'#b5cff7',1.4);line(i-4,4,i+4,-4,'#b5cff7',1.6)}
      }
      label(caption,len/2,-1,'#e2eeff',18,600);c.restore()
    }
    dim(left,18,bodyW,p.width);dim(19,bottom,bodyH,p.depth,true)
    const opening=clamp(2.4*k,38,160),cx=(left+right)/2
    const shape=p.survey?.model?.boundary
    if(Array.isArray(shape)&&shape.length>=3){
      const trace=()=>{
        shape.forEach(([x,y],i)=>i?c.lineTo(left+x*k,top+y*k):c.moveTo(left+x*k,top+y*k))
        c.closePath()
      }
      c.save()
      c.beginPath();c.rect(left,top,bodyW,bodyH);trace();c.clip('evenodd')
      box(left,top,bodyW,bodyH,'#0b1120e8')
      slashes(left,top,bodyW,bodyH,'#d09cac47',17)
      c.restore()
      c.beginPath();trace();c.strokeStyle='#85c6ff50';c.lineWidth=8;c.stroke()
      c.strokeStyle='#a6d5ff';c.lineWidth=2.6;c.stroke()
      for(const [x,y] of shape)box(left+x*k-3,top+y*k-3,6,6,'#e1f4ff',1)
      const measured=Math.abs(shape.reduce((sum,[x,y],i)=>{
        const [a,b]=shape[(i+1)%shape.length]
        return sum+x*b-y*a
      },0)/2)
      if(measured<round(p.width*p.depth)-.001){
        box(cx-112,bottom+22,30,20,'#0b1120',3,'#b8bbd4')
        slashes(cx-112,bottom+22,30,20,'#d09cac99',7)
        label('边界外不可用　·　围合 '+round(measured)+' m²',cx-71,bottom+33,'#cdd9ef',15,550,'left')
      }else label('已确认场地轮廓',cx,bottom+33,'#bdeaff',16,600)
    }else{
      line(left,top,right,top,'#a7c6ef',2)
      line(left,top,left,bottom,'#a7c6ef',2);line(right,top,right,bottom,'#a7c6ef',2)
      line(left,bottom,cx-opening/2,bottom,'#a7c6ef',2)
      line(cx+opening/2,bottom,right,bottom,'#a7c6ef',2)
      line(cx-opening/2,bottom,cx+opening/2,bottom,'#81d6f9bd',2,[4,5])
      for(const x of [left,right])for(const y of [top,bottom])box(x-4,y-4,8,8,'#d9eaff',2)
      line(cx,bottom+19,cx,bottom+4,'#b9e6ff',2.5)
      line(cx-7,bottom+11,cx,bottom+4,'#b9e6ff',2.5);line(cx+7,bottom+11,cx,bottom+4,'#b9e6ff',2.5)
      label('主入口',cx,bottom+42,'#bdeaff',18,600)
    }
    label('原点在左上 · 单位 m',left,bottom+35,'#a8bdd8',16,500,'left')
    let ruler=5
    for(const v of [.5,1,2,3,5,10,20,50])if(v*k<=178)ruler=v
    if(ruler*k>209)ruler=p.width/10
    const rx=right-ruler*k
    for(let i=0;i<4;i++)box(rx+ruler*k*i/4,bottom+37,ruler*k/4,6,i%2===0?'#bfd9ff':'#485f83',0,'#b9d5f0',.8)
    label('0',rx,bottom+23,'#b7cfe8',14)
    label(round(ruler)+' m',right,bottom+23,'#b7cfe8',14,500,'right')

    const issues=window.ZD?.validate?.(p)||[]
    const invalid=new Set(issues.flatMap(v=>v.ids||[]).map(String))
    const objects=[...p.points.map((pt,i)=>({pt,i})),...(p.blocks||[]).map((pt,i)=>({pt,i:-1-i}))]
    const footprints=objects.map(({pt,i})=>({...rect(left+pt.x*k,top+pt.y*k,pt.w*k,pt.d*k),pt,i}))
    if(shape)footprints.sort((a,b)=>Number(locked(p,b.pt))-Number(locked(p,a.pt)))
    function renderObject(obj){
      const {pt,i,x,y,w,h}=obj,kind=i<0?'block':pt.kind
      if(!(w>0&&h>0))return
      const selected=opts.selected===i, bad=invalid.has(String(pt.id))&&i>=0
      const fixed=i<0?surveyed(p,pt):null
      const ink=bad?'#ff8a83':surveyInk[fixed?.kind]||color(kind), bx=x+w/2,by=y+h/2, r=Math.min(w,h),qty=clamp(Math.round(pt.qty||1),1,5000)
      box(x,y,w,h,gradient(x,y,x+w,y+h,ink+'50',ink+'17'),Math.min(5,r*.1),ink,selected?2.4:1.7)
      c.save();c.beginPath();c.rect(x,y,w,h);c.clip()
      if(bad||kind==='block'&&fixed?.kind!=='door')slashes(x,y,w,h,ink+'79')
      if(fixed?.kind==='door'){
        box(x,y,w,h,ink+'24')
        for(const t of [.1,.9])box(x+t*w-1,y,2,h,ink+'c3')
      }
      if(kind==='stage'){
        box(x+3,y+3,w-6,h-6,gradient(x,y,x+w,y+h,'#4873c9','#393e8c'),4)
        slashes(x,y,w,h,'#9ebaff23',14)
        const s=clamp(r*.05,1,8)
        box(x+w*.1,y+s,w*.8,s*1.35,'#98e5ff',2)
        box(x+w*.15,y+s*2.35,w*.7,s*.65,'#b9c1ff7d')
        for(let j=0;j<4;j++)line(x+w*.4,y+h-4-j*3,x+w*.6,y+h-4-j*3,'#a9caffaa',1.3)
        for(const a of [.055,.945]){
          circle(x+w*a,y+r*.15,r*.048,'#d1e6ff')
          for(let j=0;j<4;j++)circle(x+w*a,y+r*(.36+.13*j),r*.023,'#90caf8')
        }
        for(let j=0;j<9;j++)circle(x+w*(.08+.105*j),y+h-5,1.75,'#e6f1ff9c')
      }else if(kind==='chairs'){
        const count=qty,cols=Math.max(1,Math.min(count,Math.floor((pt.w+.001)/.52),Math.max(Math.round(Math.sqrt(count*w/h*1.55)),Math.ceil(count/Math.max(1,Math.floor((pt.d+.001)/.82)))))),rows=Math.ceil(count/cols)
        const dx=w/cols,dy=h/rows,sw=Math.min(dx*.74,dy*.8),sh=Math.min(sw*.84,dy*.68)
        for(let j=0;j<count;j++){
          const a=Math.floor(j/cols),b=j%cols
          const seatX=x+(b+.5+(a===rows-1?(cols-(count-a*cols))/2:0))*dx
          const seatY=y+(a+.5)*dy
          box(seatX-sw/2,seatY-sh/2,sw,sh,gradient(seatX,seatY-sh/2,seatX,seatY+sh/2,ink+'a5',ink+'39'),sw*.18,ink+'b0',.8)
          box(seatX-sw*.47,seatY+sh*.28,sw*.94,sh*.22,ink,sh*.16)
        }
      }else if(kind==='booth'){
        const n=Math.min(qty,250),tw=w/n
        for(let j=0;j<n;j++){
          const a=x+j*tw
          for(let l=0;l<8;l++)box(a+l*tw/8,y,tw/8,h*.65,l%2===0?ink+'7a':ink+'30')
          box(a+tw*.10,y+h*.71,tw*.8,h*.19,ink+'bd',2)
          line(a,y,a,y+h,ink,1.6);line(a,y+h*.65,a+tw,y+h*.65,ink,1)
        }
      }else if(kind==='plant'){
        const n=Math.min(250,qty)
        for(let j=0;j<n;j++){
          const u=x+(j+.5)*w/n,s=Math.min(w/n,h)
          circle(u,by,s*.41,'#21564e',ink,1)
          for(let l=0;l<6;l++){
            const ang=l*Math.PI/3
            circle(u+Math.cos(ang)*s*.205,by+Math.sin(ang)*s*.205,s*.122,l%2===0?ink+'c3':'#44ad92')
          }
          circle(u,by,s*.102,'#e4fec6')
        }
      }else if(kind==='arch'){
        const aw=Math.min(w*.2,h*.85)
        for(const a of [x,x+w-aw])box(a,y,aw,h,ink+'c7',2,ink,1.4)
        for(let j=-1;j<2;j++){
          const m=bx+j*w*.12
          line(m-r*.12,by+r*.1,m,by-r*.1,ink,1.6);line(m+r*.12,by+r*.1,m,by-r*.1,ink,1.6)
        }
      }else if(kind==='wall'){
        box(x,y,w,h*.36,ink+'c0',2)
        for(let j=0;j<4;j++)box(x+w*(.06+.24*j),y+h*.36,w*.12,h*.64,ink+'6b',1)
      }else if(kind==='desk'||kind==='table'){
        box(x+3,y+3,w-6,h-6,ink+'60',3,ink,1)
        for(let j=0;j<3;j++)circle(x+w*(.2+.3*j),by,r*.18,ink+'a7',ink,1)
      }else if(kind==='sound'){
        circle(bx,by,r*.37,'#162338',ink)
        circle(bx,by,r*.17,ink+'8c',ink)
      }else if(kind==='sign'){
        box(x+w*.08,y+h*.38,w*.84,h*.24,ink,1)
      }
      c.restore()
      if(bad)box(x,y,w,h,'#fb4d5045',3,'#ff757c',3.8)
      if(selected){
        box(x-4,y-4,w+8,h+8,'',7,'#ffffffc7',2)
        for(const xx of [x,x+w])for(const yy of [y,y+h])box(xx-4,yy-4,8,8,'#fff',1.8,'#4774a6')
      }
    }
    c.save();c.beginPath();c.rect(left-9,top-9,bodyW+18,bodyH+18);c.clip()
    for(const obj of footprints)renderObject(obj)
    c.restore()
    const labels=[]
    // Keep compact annotation tags clear of other footprints when space permits.
    const ordered=[...footprints].sort((a,b)=>b.w*b.h-a.w*a.h)
    for(const obj of ordered){
      const {pt,i,x,y,w,h}=obj,midX=x+w/2,midY=y+h/2
      const kind=i<0?'block':pt.kind
      const issue=i>=0&&invalid.has(String(pt.id))
      const fixed=i<0?surveyed(p,pt):null
      const ink=issue?'#ff9c91':surveyInk[fixed?.kind]||color(kind)
      const selected=i===opts.selected
      const id=i<0?(surveyBadge[fixed?.kind]||'×'):String(pt.id)
      font(17,700)
      const badge=Math.max(32,Math.ceil(c.measureText(id).width+13))
      const displayName=String(pt.name||'未命名')+(['chairs','booth'].includes(kind)?(' · '+pt.qty+pt.unit):'')
      const name=displayName.length>12?displayName.slice(0,11)+'…':displayName
      font(17,600)
      const wanted=badge+Math.ceil(c.measureText(name).width)+14
      const tall=w>wanted+12&&h>=83
      let tag,nameVisible=false,inside=false
      if(opts.labels!==false&&w>=wanted+9&&h>=40&&kind!=='chairs'&&fixed?.kind!=='door'){
        nameVisible=inside=true
        tag=rect(midX-wanted/2,midY-(tall?26:15),wanted,tall?52:30)
      }else{
        function external(width){
          const gap=11,th=kind==='chairs'&&width>badge&&h>=83?52:30
          const checks=[
            [midX-width/2,y+h+gap],[midX-width/2,y-gap-th],
            [x+w+gap,midY-th/2],[x-gap-width,midY-th/2],
            [x+w-width,y+h+gap],[x,y+h+gap],
            [x+w-width,y-gap-th],[x,y-gap-th]
          ]
          for(const [leftX,topY] of checks){
            const a=rect(leftX,topY,width,th)
            if(!hit(field,leftX-4,topY-4)||!hit(field,leftX+width+4,topY+th+4))continue
            if(labels.some(b=>overlap(a,b,4)))continue
            if(footprints.some(b=>overlap(a,b,3)))continue
            return a
          }
        }
        if(opts.labels!==false){tag=external(wanted);nameVisible=!!tag}
        if(!tag&&opts.labels!==false&&w>=wanted+8&&h>=40){
          nameVisible=inside=true
          tag=rect(midX-wanted/2,midY-(tall?26:15),wanted,tall?52:30)
        }
        if(!tag&&w>badge+8&&h>41){tag=rect(midX-badge/2,midY-14,badge,28);inside=true}
        if(!tag)tag=external(badge)
        if(!tag){tag=rect(clamp(midX-badge/2,left,right-badge),clamp(midY-14,top,bottom-28),badge,28);inside=true}
      }
      if(!inside){
        const tx=clamp(midX,tag.x,tag.x+tag.w),ty=clamp(midY,tag.y,tag.y+tag.h)
        const ax=clamp(tx,x,x+w),ay=clamp(ty,y,y+h)
        line(ax,ay,tx,ty,ink,1.25);circle(ax,ay,2.5,ink)
      }
      labels.push({...tag,i})
      const a=tag.x,b=tag.y
      const lineInk=selected?'#fff':ink+'8f'
      c.save();c.shadowColor='#040a18a6';c.shadowBlur=5*sx;c.shadowOffsetY=1.5*sx
      box(a,b,tag.w,tag.h,'#0e192cf7',7,lineInk,selected?2:1);c.restore()
      box(a+2.5,b+3,badge-5,tag.h>30?24:tag.h-6,ink,4)
      label(id,a+badge/2,b+15,'#101926',16,700)
      if(nameVisible){
        label(name,a+badge+4,b+15,'#f1f6ff',17,600,'left')
        if(tag.h>30){
          const spec=round(pt.w)+' × '+round(pt.d)+' m'
          font(15,500);const size=c.measureText(spec).width>tag.w-6?13:15
          label(spec,a+tag.w/2,b+39,ink,size)
        }
      }
    }
    return {labels,footprints,issues}
  }

  async function draw(p,width=1800){
    const canvas=document.createElement('canvas')
    canvas.width=canvasWidth(p,Math.round(width))
    const bg=await loadImage(p.plan)
    paint(canvas,p,bg)
    return canvas
  }
  const paths={
    undo:'M9 5 4 10l5 5M4 10h10c5 0 7 3 7 8',redo:'m15 5 5 5-5 5m5-5H10c-5 0-7 3-7 8',
    fit:'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M8 9h8v6H8z',
    plus:'M12 4v16m-8-8h16',minus:'M4 12h16',block:'M3 3h18v18H3zM3 3l18 18',
    move:'M3 12h18M12 3v18M8 7l4-4 4 4m-8 10 4 4 4-4M7 8l-4 4 4 4m10-8 4 4-4 4',
    delete:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
    copy:'M9 9h12v12H9zM6 15H3V3h12v3',ok:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8 12l3 3 5-6',
    alert:'M12 3 2 21h20ZM12 9v5m0 3v.1',ruler:'M3 4h18v16H3zM8 4v6m4-6v3m4-3v6',
    layers:'M12 3 2 8l10 5 10-5-10-5Zm-9 9 9 5 9-5M3 16l9 5 9-5'
  }
  const icon=k=>'<svg aria-hidden="true" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="'+paths[k]+'"/></svg>'
  const button=(op,ico,label,compact=false)=>'<button data-zp="'+op+'" type="button" title="'+label+'" aria-label="'+label+'">'+icon(ico)+(compact?'':label)+'</button>'
  function mount(el,p){
    const Z=window.ZD
    p.blocks ||= []
    el.innerHTML=`<section class="zp26">
      <div class="zp26-grid">
        <div class="zp26-mapcard">
          <div class="zp26-top">
            <strong>${icon('ruler')}场地平面图</strong>
            <span class="zp26-dims">${round(p.width)} × ${round(p.depth)} m</span>
            <div class="zp26-actions">${button('undo','undo','撤销',true)}${button('redo','redo','重做',true)}
            ${button('block','block','框选禁放区')}${button('add','plus','新增点位')}</div>
          </div>
          <div class="zp26-kinds" hidden>${Object.entries(NAMES).map(([key,label])=>'<button data-zp="kind:'+key+'" type="button"><i style="--tone:'+color(key)+'"></i>'+label+'</button>').join('')}</div>
          <div class="zp26-scroll"><canvas aria-label="点位图。选中点位后，可按方向键移动。" tabindex="0"></canvas></div>
          <div class="zp26-tools">
            <span class="zp26-zoom">${button('minus','minus','缩小',true)}<output>100%</output>${button('plus','plus','放大',true)}${button('fit','fit','适应宽度',true)}</span>
            <label><input data-zp="labels" type="checkbox" checked>名称</label>
            ${p.plan?'<label>底图<input aria-label="底图可见度" data-zp="opacity" type="range" min="0" max="100" value="34"></label>':''}
            <label><input data-zp="snap" type="checkbox" checked>吸附 0.1 m</label>
          </div>
          <div class="zp26-guide">${icon('move')}<span></span></div>
        </div>
        <aside class="zp26-side">
          <div class="zp26-top"><strong>${icon('layers')}点位属性</strong><span class="zp26-count"></span></div>
          <select aria-label="选择点位或禁放区" data-zp="select"></select>
          <div class="zp26-fields"></div>
          <div class="zp26-check" role="status"></div>
        </aside>
      </div>
    </section>`
    const root=el.querySelector('.zp26'),q=s=>root.querySelector(s),control=name=>q('[data-zp="'+name+'"]')
    const canvas=q('canvas'),scroll=q('.zp26-scroll')
    let selected=p.points.length?0:p.blocks.length?-1:null
    let bg=null,blockMode=false,drag=null,hits,scale=1,opacity=.34,labels=true,failed=false
    const history=[],future=[]
    const snapshot=()=>JSON.stringify({selected,points:p.points,blocks:p.blocks})
    canvas.width=canvasWidth(p,1800)
    const object=()=>selected===null?null:at(p,selected)
    const msg=text=>Z.toast?.(text)
    const isLocked=()=>selected<0&&locked(p,object())
    function drawBoard(state=p){
      hits=paint(canvas,state,bg,{selected,opacity,labels})
    }
    function guide(){
      q('.zp26-guide span').textContent=blockMode
        ?'在图上按住并拖出矩形，标记柱子或不可占用区域。再次点击可退出。'
        :isLocked()?lockTip:failed?'底图读取失败。请在场地资料中重新上传。'
        :'拖动点位调整位置。左上角为原点，X 向右，Y 向下。'+(p.plan?'底图按场地宽深铺满，请核对边界。':'')
      control('block').setAttribute('aria-pressed',String(blockMode))
      canvas.classList.toggle('zp26-drawing',blockMode)
    }
    function checks(){
      const issues=hits.issues
      control('undo').disabled=!history.length
      control('redo').disabled=!future.length
      q('.zp26-check').innerHTML=issues.length
        ?'<strong>'+icon('alert')+'请核对 '+issues.length+' 处问题</strong><div class="zp26-errors">'+issues.map((v,i)=>'<button type="button" data-zp="issue:'+i+'">'+escape(v.message)+'</button>').join('')+'</div>'
        :'<strong>'+icon('ok')+'尺寸与占地校验通过</strong>'
      q('.zp26-check').classList.toggle('zp26-invalid',!!issues.length)
    }
    function selector(){
      const ids=p.points.map((v,i)=>[i,v.id+' · '+v.name])
      p.blocks.forEach((v,i)=>ids.push([-1-i,(locked(p,v)?'底图 · ':'禁放 '+(i+1)+' · ')+v.name]))
      q('.zp26-count').textContent=p.points.length+' 个点位'+(p.blocks.length?' · '+p.blocks.length+' 处禁放':'')
      const picker=control('select')
      picker.innerHTML=ids.map(([i,v])=>'<option value="'+i+'">'+escape(v)+'</option>').join('')||'<option>尚未设置点位</option>'
      picker.value=selected??'';picker.disabled=!ids.length
    }
    function priceBox(){
      const pt=object()
      const total=q('.zp26-total')
      if(total&&pt){
        const item=Z.quote?.(p)?.rows?.find(r=>r.id===pt.id)
        const amount=(item?.amount??pt.qty*pt.unitPrice)+(pt.extras||[]).reduce((sum,e)=>sum+e.qty*e.unitPrice,0)
        total.innerHTML='<span>点位小计'+(pt.extras?.length?' · 含附属':'')+'</span><strong>'+escape(Z.money(amount))+'</strong>'
      }
    }
    function fields(){
      const pt=object(),block=selected<0
      selector()
      if(!pt){
        q('.zp26-fields').innerHTML='<p class="zp26-sub">点击「新增点位」选择物料，或在场地图框选禁放区。</p>'
        return
      }
      if(isLocked()){
        q('.zp26-fields').innerHTML='<p class="zp26-sub">'+escape(pt.name)+'<br>X '+round(pt.x)+' m　Y '+round(pt.y)+' m<br>占地 '+round(pt.w)+' × '+round(pt.d)+' m</p><p class="zp26-sub">'+lockTip+'</p>'
        return
      }
      const input=(field,label,type='number')=>{
        const min=['x','y','unitPrice'].includes(field)?0:field==='qty'?1:.01
        const attrs=type==='text'?'maxlength="'+(field==='material'?110:field==='unit'?6:42)+'"':'step="'+(field==='qty'?1:.01)+'" min="'+min+'" inputmode="'+(field==='qty'?'numeric':'decimal')+'"'
        return '<label><span>'+label+'</span><input type="'+type+'" '+attrs+' value="'+escape(pt[field])+'" data-zpfield="'+field+'"></label>'
      }
      q('.zp26-fields').innerHTML=`
        ${input('name',block?'禁放区名称':'点位名称','text')}
        <div class="zp26-line">${input('x','X 坐标 (m)')}${input('y','Y 坐标 (m)')}</div>
        <div class="zp26-line">${input('w','占地宽度 (m)')}${input('d','占地进深 (m)')}</div>
        ${block?'<p class="zp26-sub">禁放区只参与位置校验，不计入报价。</p>':`
          <div class="zp26-line">${input('h','总高度 (m)')}${input('qty','数量 ('+escape(pt.unit)+')')}</div>
          ${input('material','材质','text')}
          <div class="zp26-line">${input('unit','计价单位','text')}${input('unitPrice','单价 (元)')}</div>
          <div class="zp26-total"></div>`}
        <div class="zp26-line zp26-edit">${button('copy','copy','复制')}${button('remove','delete','移除')}</div>`
      priceBox()
    }
    function refresh(){
      drawBoard();fields();checks();guide()
    }
    function saved(rebuild=true){
      Z.changed(p)
      drawBoard()
      if(rebuild)fields();else{selector();priceBox()}
      checks();guide()
    }
    function change(fn,rebuild=true){
      const before=snapshot()
      fn()
      if(snapshot()===before)return
      history.push(before);if(history.length>50)history.shift()
      future.length=0
      saved(rebuild)
    }
    function step(from,to){
      if(!from.length)return
      to.push(snapshot())
      const data=JSON.parse(from.pop())
      p.points=data.points;p.blocks=data.blocks;selected=data.selected
      saved()
    }
    function choose(i,focus=true){
      if(!at(p,i))return
      selected=i;blockMode=false
      refresh()
      if(focus){
        const {k,left,top}=layout(p),a=object()
        const ratio=canvas.clientWidth/1200
        scroll.scrollLeft=(left+k*(a.x+a.w/2))*ratio-scroll.clientWidth/2
        scroll.scrollTop=(top+k*(a.y+a.d/2))*ratio-scroll.clientHeight/2
      }
    }
    function remove(){
      if(selected===null)return
      if(isLocked())return msg(lockTip)
      if(selected>=0&&object()?.extras?.length&&!confirm('移除此点位及其 '+object().extras.length+' 项附属物料？'))return
      change(()=>{
        if(selected<0)p.blocks.splice(-1-selected,1)
        else p.points.splice(selected,1)
        selected=p.points.length?clamp(selected,0,p.points.length-1):p.blocks.length?-1:null
      })
      msg('已移除，可点击撤销恢复')
    }
    function add(kind){
      if(!kind&&isLocked())return msg(lockTip)
      const copy=!kind
      const a=copy?structuredClone(object()):{...Z.makePoint(kind,p)}
      const block=copy&&selected<0
      if(!block&&p.points.length>=200)return msg('单个方案最多支持 200 个点位')
      if(copy)a.name=(a.name.slice(0,36)+'副本')
      // Test corners aligned with existing edges, so narrow free strips stay available.
      const occupied=[...p.points,...p.blocks].map(o=>rect(o.x,o.y,o.w,o.d))
      const xs=[.2,0],ys=[.2,0]
      for(const o of occupied){
        xs.push(o.x+o.w+.15,o.x+o.w);ys.push(o.y+o.h+.15,o.y+o.h)
      }
      if(copy){xs.unshift(a.x,a.x+a.w+.2);ys.unshift(a.y)}
      let pos=null
      outer: for(const y of new Set(ys.map(round)))for(const x of new Set(xs.map(round))){
        if(x+a.w>p.width+.001||y+a.d>p.depth+.001)continue
        if(!occupied.some(o=>overlap(o,rect(x,y,a.w,a.d),-.0001))){pos={x,y};break outer}
      }
      if(!block&&p.survey?.model&&Z.surveyPosition)pos=Z.surveyPosition(p,{...a,x:copy?a.x:.2,y:copy?a.y:.2})
      Object.assign(a,pos||{x:Math.max(0,round((p.width-a.w)/2)),y:Math.max(0,round((p.depth-a.d)/2))})
      change(()=>{
        if(block){p.blocks.push(a);selected=-p.blocks.length}
        else{
          const highest=Math.max(0,...p.points.map(v=>parseInt(v.id,10)||0))
          let n=highest+1
          while(p.points.some(v=>v.id===String(n).padStart(2,'0')))n++
          a.id=String(n).padStart(2,'0')
          p.points.push(a);selected=p.points.length-1
        }
      })
      choose(selected)
      if(!pos)msg('没有找到合适的空位，请调整尺寸或位置')
    }
    function zoom(next){
      const fx=(scroll.scrollLeft+scroll.clientWidth/2)/canvas.clientWidth
      const fy=(scroll.scrollTop+scroll.clientHeight/2)/canvas.clientHeight
      scale=clamp(next,1,3)
      canvas.style.width=scale*100+'%'
      const width=canvasWidth(p,Math.round(Math.min(3600,Math.max(1800,canvas.clientWidth*1.6))))
      if(canvas.width!==width){canvas.width=width;drawBoard()}
      scroll.scrollLeft=fx*canvas.clientWidth-scroll.clientWidth/2
      scroll.scrollTop=fy*canvas.clientHeight-scroll.clientHeight/2
      if(scale===1)scroll.scrollLeft=scroll.scrollTop=0
      q('output').textContent=Math.round(scale*100)+'%'
      control('minus').disabled=scale<=1;control('plus').disabled=scale>=3
    }
    root.addEventListener('click',e=>{
      const target=e.target.closest('button[data-zp]')
      if(!target)return
      const [op,arg]=target.dataset.zp.split(':')
      if(op!=='add')q('.zp26-kinds').hidden=true
      if(op!=='block')blockMode=false
      switch(op){
        case 'block':blockMode=!blockMode;break
        case 'add':q('.zp26-kinds').hidden=!q('.zp26-kinds').hidden;break
        case 'kind':add(arg);break
        case 'copy':add();break
        case 'remove':remove();break
        case 'undo':step(history,future);break
        case 'redo':step(future,history);break
        case 'plus':zoom(scale+.25);break
        case 'minus':zoom(scale-.25);break
        case 'fit':zoom(1);break
        case 'issue':{
          const id=hits.issues[+arg]?.ids?.[0]
          const i=p.points.findIndex(v=>v.id===id)
          if(i>=0)choose(i)
          else if(/^B\d+$/.test(id))choose(-Number(id.slice(1)))
          break
        }
      }
      control('add').setAttribute('aria-expanded',String(!q('.zp26-kinds').hidden))
      guide()
    })
    root.addEventListener('input',e=>{
      if(e.target===control('opacity')){
        opacity=Number(e.target.value)/100
        drawBoard()
      }
    })
    root.addEventListener('keydown',e=>{
      if(e.target.dataset.zpfield&&e.key==='Enter'){e.preventDefault();e.target.blur()}
      if(e.key==='Escape'&&(blockMode||!q('.zp26-kinds').hidden)){
        e.stopPropagation();blockMode=false;q('.zp26-kinds').hidden=true;guide()
      }
    })
    root.addEventListener('change',e=>{
      const input=e.target
      if(input===control('select')){choose(Number(input.value));return}
      if(input===control('labels')){labels=input.checked;drawBoard();return}
      const key=input.dataset.zpfield,pt=object()
      if(!key||!pt||isLocked())return
      let value=input.value.trim()
      if(input.type==='number'){
        const max=key==='qty'?5000:key==='unitPrice'?999999:Math.max(p.width,p.depth,p.height)
        if(value===''||!Number.isFinite(+value)||Number(value)<Number(input.min)||Number(value)>max||(key==='qty'&&!Number.isInteger(+value))){
          msg('请填写 '+input.min+' 至 '+max+' 范围内的'+(key==='qty'?'整数':'数值'))
          input.value=pt[key];return
        }
        value=round(Number(value))
      }else if(value===''){
        msg('请输入'+(key==='name'?'名称':key==='unit'?'单位':'材质'));input.value=pt[key];return
      }
      input.value=value
      change(()=>{pt[key]=value},key==='unit')
    })
    function xy(e){
      const r=canvas.getBoundingClientRect(),m=layout(p)
      const px=(e.clientX-r.left)*m.W/r.width,py=(e.clientY-r.top)*m.H/r.height
      return {px,py,x:(px-m.left)/m.k,y:(py-m.top)/m.k}
    }
    function locate(e){
      const {px,py}=xy(e)
      return [...hits.labels].reverse().find(a=>hit(a,px,py))?.i??[...hits.footprints].reverse().find(a=>hit(a,px,py))?.i
    }
    function shift(pt,x,y){
      return {...pt,x:round(clamp(x,0,Math.max(0,p.width-pt.w))),y:round(clamp(y,0,Math.max(0,p.depth-pt.d)))}
    }
    function snap(n){return control('snap').checked?Math.round(n*10)/10:round(n)}
    canvas.addEventListener('pointerdown',e=>{
      if(e.button!==0||!e.isPrimary||drag)return
      const a=xy(e),i=locate(e)
      canvas.focus({preventScroll:true})
      if(blockMode&&(a.x<0||a.x>p.width||a.y<0||a.y>p.depth))return
      const start={id:e.pointerId,a,left:scroll.scrollLeft,top:scroll.scrollTop,clientX:e.clientX,clientY:e.clientY}
      if(blockMode)drag={...start,mode:'block'}
      else if(i!==undefined){
        choose(i,false)
        if(isLocked())return msg(lockTip)
        drag={...start,mode:'move',pt:{...object()}}
      }
      else drag={...start,mode:'pan'}
      canvas.setPointerCapture(e.pointerId)
    })
    canvas.addEventListener('pointermove',e=>{
      if(!drag){
        canvas.style.cursor=blockMode?'crosshair':locate(e)!==undefined?'grab':'move';return
      }
      if(drag.id!==e.pointerId)return
      const x=e.clientX-drag.clientX,y=e.clientY-drag.clientY
      if(!drag.tmp&&Math.hypot(x,y)<3)return
      if(drag.mode==='pan'){
        scroll.scrollLeft=drag.left-x;scroll.scrollTop=drag.top-y;return
      }
      const a=drag.a,b=xy(e),v={...p,points:p.points.slice(),blocks:p.blocks.slice()}
      if(drag.mode==='block'){
        const x0=clamp(snap(a.x),0,p.width),y0=clamp(snap(a.y),0,p.depth)
        const x1=clamp(snap(b.x),0,p.width),y1=clamp(snap(b.y),0,p.depth)
        drag.tmp={x:Math.min(x0,x1),y:Math.min(y0,y1),w:round(Math.abs(x1-x0)),d:round(Math.abs(y1-y0)),name:'禁放区 '+(p.blocks.length+1)}
        v.blocks.push(drag.tmp)
      }else{
        canvas.style.cursor='grabbing'
        drag.tmp=shift(drag.pt,snap(drag.pt.x+b.x-a.x),snap(drag.pt.y+b.y-a.y))
        if(selected<0)v.blocks[-selected-1]=drag.tmp;else v.points[selected]=drag.tmp
      }
      if(drag.tmp.w&&drag.tmp.d)drawBoard(v)
      const t=drag.tmp
      q('.zp26-guide span').textContent='X '+t.x.toFixed(2)+'　 Y '+t.y.toFixed(2)+'　 ·　'+t.w+' × '+t.d+' m'
    })
    function finish(e){
      if(!drag||drag.id!==e.pointerId)return
      const d=drag;drag=null
      canvas.style.cursor=''
      if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId)
      if(e.type==='pointerup'&&d.tmp){
        if(d.mode==='block'){
          if(d.tmp.w>=.05&&d.tmp.d>=.05){
            blockMode=false
            change(()=>{p.blocks.push(d.tmp);selected=-p.blocks.length})
          }else msg('请拖出一个完整矩形')
        }else change(()=>Object.assign(object(),d.tmp))
      }
      drawBoard();guide()
    }
    for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,finish)
    canvas.addEventListener('keydown',e=>{
      if(drag)return
      if(e.ctrlKey&&e.key.toLowerCase()==='z'){
        e.preventDefault();if(e.shiftKey)step(future,history);else step(history,future)
        return
      }
      const stepXY={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]
      if(!stepXY||!object())return
      if(isLocked()){e.preventDefault();return msg(lockTip)}
      e.preventDefault();const m=e.shiftKey ? .01 : .1,a=object()
      change(()=>Object.assign(a,shift(a,a.x+stepXY[0]*m,a.y+stepXY[1]*m)))
    })
    refresh();zoom(1)
    if(p.plan)loadImage(p.plan).then(img=>{
      if(root.parentElement){bg=img;drawBoard()}
    }).catch(()=>{failed=true;guide()})
  }
  window.ZPlan={draw,mount}
})()
