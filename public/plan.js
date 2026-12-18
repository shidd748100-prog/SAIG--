/* Local placement editor. Stored coordinates always span 1200 × 620. */
(() => {
'use strict'
const W=1200,H=620,MAX=300
const states=new WeakMap()
const esc=s=>String(s??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'})[c])
const cap=(v,l,h)=>Math.max(l,Math.min(h,v))
const paths={
 map:'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
 pin:'M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1114 0ZM15 10a3 3 0 11-6 0 3 3 0 016 0Z',
 scan:'M8 3H3v5m18 0V3h-5M3 16v5h5m8 0h5v-5M3 12h18',
 list:'M4 5h2m4 0h10M4 12h2m4 0h10M4 19h2m4 0h10',
 plus:'M5 12h14M12 5v14',minus:'M5 12h14',fit:'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
 focus:'M20 12a8 8 0 11-16 0 8 8 0 0116 0ZM12 2v4M12 18v4M2 12h4M18 12h4M13 12a1 1 0 11-2 0 1 1 0 012 0Z',
 trash:'M3 6h18M9 6V3h6v3M5 6l1.2 15h11.6L19 6M10 10v7m4-7v7',
 search:'M18 10a8 8 0 11-16 0 8 8 0 0116 0ZM16 16l6 6',close:'M6 6l12 12M6 18 18 6',ok:'M5 12l4 4L19 6',
 hand:'M4 12l5 5 11-11',image:'M4 3h16a1 1 0 011 1v16a1 1 0 01-1 1H4a1 1 0 01-1-1V4a1 1 0 011-1ZM4 17l5-5 4 4 3-3 5 5M16 8a1 1 0 11-2 0 1 1 0 012 0Z'
}
const icon=k=>'<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="'+paths[k]+'"/></svg>'
const btn=(op,ico,label,small=false)=>'<button type="button" class="zdp-btn'+(small?' zdp-icon':'')+'" data-zdp="'+op+'" title="'+label+'" aria-label="'+label+'">'+(ico?icon(ico):'')+(small?'':label)+'</button>'
const colors={red:['红色',0],orange:['橙色',29],yellow:['黄色',55],green:['绿色',125],cyan:['青色',175],blue:['蓝色',221],purple:['紫色',275],pink:['粉色',324]}
function localDetect(image,color,existing){
  // Cap memory use before running an 8-neighbour flood fill on the selected hue.
  const cv=document.createElement('canvas')
  const scale=Math.min(1,2000/Math.max(image.naturalWidth,image.naturalHeight))
  const w=cv.width=Math.max(1,Math.round(image.naturalWidth*scale)),h=cv.height=Math.max(1,Math.round(image.naturalHeight*scale))
  const ctx=cv.getContext('2d',{willReadFrequently:true})
  ctx.drawImage(image,0,0,w,h)
  const pix=ctx.getImageData(0,0,w,h).data
  const mask=new Uint8Array(w*h),queue=new Int32Array(w*h)
  const target=colors[color][1],tolerance={green:35,blue:25,purple:27,pink:19,red:17}[color]||16
  for(let i=0;i<mask.length;i++){
    const off=i*4,r=pix[off],g=pix[off+1],b=pix[off+2],v=Math.max(r,g,b),c=v-Math.min(r,g,b)
    if(pix[off+3]<120||v<83||c<v*.46)continue
    const hue=((v===r?(g-b)/c:v===g?2+(b-r)/c:4+(r-g)/c)*60+360)%360
    const delta=Math.abs(hue-target)
    if(Math.min(delta,360-delta)<=tolerance)mask[i]=1
  }
  const all=[]
  const minSide=Math.max(4,Math.ceil(Math.min(w,h)*.003)),maxSide=Math.max(26,Math.min(w,h)*.14)
  for(let i=0;i<mask.length;i++){
    if(!mask[i])continue
    let start=0,n=1,l=w,t=h,r=0,b=0,sx=0,sy=0
    mask[i]=0;queue[0]=i
    while(start<n){
      const j=queue[start++],x=j%w,y=(j/w)|0
      if(x<l)l=x
      if(x>r)r=x
      if(y<t)t=y
      if(y>b)b=y
      sx+=x;sy+=y
      for(let yy=Math.max(0,y-1);yy<=Math.min(h-1,y+1);yy++){
        const end=yy*w+Math.min(w-1,x+1)
        for(let k=yy*w+Math.max(0,x-1);k<=end;k++)if(mask[k]){mask[k]=0;queue[n++]=k}
      }
    }
    const a=r-l+1,d=b-t+1,short=Math.min(a,d),long=Math.max(a,d)
    if(short<minSide||long>maxSide||short/long<.67||n<12||n<a*d*.14)continue
    const mx=(l+r)/2,my=(t+b)/2
    if(Math.abs(sx/n-mx)>a*.12||Math.abs(sy/n-my)>d*.12)continue
    // Reject sparse text and irregular outlines. Preserve both solid dots and hollow rings.
    let rim=0,corners=0,bins=0
    for(let j=0;j<n;j++){
      const dx=(queue[j]%w-mx)/a,dy=(((queue[j]/w)|0)-my)/d
      const r2=dx*dx+dy*dy
      if(r2>.131){rim++;bins|=1<<Math.floor((Math.atan2(dy,dx)+Math.PI)*8/Math.PI)%16}
      if(r2>.295)corners++
    }
    let spread=0
    for(let m=bins;m;m>>>=1)spread+=m&1
    if(n<a*d*.51&&(rim<n*.72||corners>n*.11||spread<14))continue
    const x=Math.round((mx+.5)*W/w),y=Math.round((my+.5)*H/h)
    all.push({x,y,size:long})
  }
  all.sort((a,b)=>b.size-a.size)
  const found=[]
  let skipped=0,overflow=false
  for(const q of all){
    const close=p=>Math.hypot((p.x-q.x)*w/W,(p.y-q.y)*h/H)<Math.max(q.size*.78,Math.min(w,h)*.009,3)
    if(existing.some(close)||found.some(close)){skipped++;continue}
    if(found.length>=MAX-existing.length){overflow=true;break}
    found.push(q)
  }
  found.sort((a,b)=>a.y-b.y||a.x-b.x)
  return {found,skipped,overflow}
}

window.mountPlan=function mountPlan(container,options={}){
 const {src='',points=[],onEdit,onMove,onRemove,onBatch,onAdd}=options
 const old=states.get(container)
 old?.destroy()
 let iw=Number(options.width)||W,ih=Number(options.height)||H
 const reuse=old?.src===src&&old.width===iw&&old.height===ih
 const state=reuse?old:{src,width:iw,height:ih,zoom:1,cx:.5,cy:.5,search:'',area:'',scroll:0,color:'red'}
 const zones=Array.from(new Set(points.map(p=>p.area).filter(Boolean)))
 if(!zones.includes(state.area))state.area=''
 const el=document.createElement('div');el.className='zdp-editor'
 const $=selector=>el.querySelector(selector)
 const by=k=>$('[data-zdp="'+k+'"]')
 const room=MAX-points.length
 el.innerHTML=`<div class="zdp-grid">
 <section class="zdp-card zdp-left">
 <div class="zdp-heading"><strong>${icon('map')}点位标注</strong><span class="zdp-filler"></span>${onBatch&&src?btn('scan','scan','识别色标'):''}</div>
 <div class="zdp-scan" hidden>
 <div class="zdp-line"><label>色标颜色 <select class="zdp-color" aria-label="色标颜色">${Object.entries(colors).map(([k,v])=>'<option value="'+k+'">'+v[0]+'</option>').join('')}</select></label>${btn('run','scan','重新识别')}${btn('exit','close','退出识别',true)}</div>
 <div class="zdp-note zdp-message" role="status"></div>
 </div>
 <div class="zdp-stage" tabindex="0" role="group" aria-label="场地标注区，点击添加点位，拖动编号调整位置">
 <div class="zdp-board">${src?'<img alt="项目场地俯视图" draggable="false">':'<div class="zdp-gridpaper"></div>'}<div class="zdp-marks"></div><div class="zdp-candidates"></div></div>
 <div class="zdp-float" role="status" hidden></div>
 </div>
 <div class="zdp-tools"><span class="zdp-zoom">${btn('out','minus','缩小',true)}<output>100%</output>${btn('in','plus','放大',true)}${btn('fit','fit','适应窗口',true)}</span>
 <span class="zdp-note zdp-instruction"></span></div>
 <div class="zdp-batch" hidden><label><input type="checkbox" class="zdp-all"> 全选</label><span class="zdp-count"></span>${btn('apply','ok','添加所选')}</div>
 </section>
 <section class="zdp-card zdp-side">
 <div class="zdp-heading"><strong>${icon('list')}点位清单</strong><span class="zdp-total">${points.length}</span><span class="zdp-filler"></span><small>待配效果图 ${points.filter(p=>!p.hasRef).length}</small></div>
 <div class="zdp-filter"><label>${icon('search')}<input type="search" maxlength="100" placeholder="编号、名称或地标" aria-label="搜索点位"></label><select class="zdp-zone" aria-label="筛选分区"><option value="">全部区域</option>${zones.map(z=>'<option value="'+esc(z)+'">'+esc(z)+'</option>').join('')}</select></div>
 <div class="zdp-rows"></div>
 </section></div>`
 container.replaceChildren(el)
 const stage=$('.zdp-stage'),board=$('.zdp-board'),img=$('.zdp-board img'),rows=$('.zdp-rows'),marks=$('.zdp-marks')
 const search=$('.zdp-filter input'),zone=$('.zdp-zone'),scanning=$('.zdp-scan'),batch=$('.zdp-batch'),cand=$('.zdp-candidates')
 let visible=[],pointers=new Map(),action=null,pinch=null,detecting=false,found=[],timer,disposed=false,reading=false,loaded=!img,version=0
 let sx=0,sy=0,sw=0,sh=0
 search.value=state.search;zone.value=state.area;$('.zdp-color').value=state.color
 const redraw=new ResizeObserver(layout)
 const signal=new AbortController()
 function say(text){
   const message=$('.zdp-float')
   message.hidden=false;message.textContent=text
   clearTimeout(timer);timer=setTimeout(()=>message.hidden=true,2900)
 }
 function help(){
   $('.zdp-instruction').textContent=detecting?'点选或取消候选，拖动底图平移':room<=0?'已达到 300 个点位上限':'点图新增 · 拖动编号调整 · 点编号编辑'
 }
 function layout(){
   if(disposed)return
   const vw=stage.clientWidth,vh=stage.clientHeight
   if(!vw||!vh)return
   const scale=Math.min((vw-37)/iw,(vh-37)/ih)*state.zoom
   sw=iw*scale;sh=ih*scale
   const limit=(a,b,x)=>a<=b-37?.5:cap(x,(b-37)/2/a,1-(b-37)/2/a)
   state.cx=limit(sw,vw,state.cx);state.cy=limit(sh,vh,state.cy)
   sx=vw/2-sw*state.cx;sy=vh/2-sh*state.cy
   Object.assign(board.style,{width:sw+'px',height:sh+'px',left:sx+'px',top:sy+'px'})
   $('output').textContent=Math.round(state.zoom*100)+'%'
   by('out').disabled=state.zoom<=1
   by('in').disabled=state.zoom>=12
 }
 function zoom(target,x=stage.clientWidth/2,y=stage.clientHeight/2){
   if(!sw||!sh)return
   const next=cap(target,1,12),f=1-state.zoom/next
   state.cx+=f*(x-stage.clientWidth/2)/sw;state.cy+=f*(y-stage.clientHeight/2)/sh;state.zoom=next
   layout()
 }
 const pos=(m,p)=>{m.style.left=p.x/W*100+'%';m.style.top=p.y/H*100+'%'}
 const pins=points.map((p,i)=>{
   const m=document.createElement('button');m.type='button'
   m.className='zdp-marker'+(p.hasRef?'':' zdp-missing');m.dataset.zdIndex=i
   m.textContent=p.id;m.title=p.id+' '+p.name+' · '+(p.hasRef?'已配效果图':'待配效果图');m.setAttribute('aria-label',m.title)
   if(String(p.id).length>3)m.classList.add('zdp-long')
   pos(m,p);marks.append(m);return m
 })
 function focusPoint(i){
   const p=points[i]
   pins.forEach((m,j)=>m.classList.toggle('zdp-highlight',i===j))
   state.zoom=Math.max(state.zoom,2.5);state.cx=p.x/W;state.cy=p.y/H;layout()
   stage.scrollIntoView({block:'nearest',behavior:'smooth'})
 }
 function filter(){
   const q=state.search.trim().toLowerCase()
   visible=points.map((p,i)=>i).filter(i=>{
     const p=points[i],show=(!state.area||p.area===state.area)&&[p.name,p.id,p.area,p.landmark,p.hint].join(' ').toLowerCase().includes(q)
     pins[i].classList.toggle('zdp-muted',!show)
     return show
   })
   $('.zdp-total').textContent=visible.length===points.length?points.length:visible.length+' / '+points.length
   rows.innerHTML=visible.map(i=>{
     const p=points[i]
     return `<div class="zdp-row" data-zd-row="${i}"><button type="button" class="zdp-edit" data-zdp="edit">
     <span class="zdp-name"><b>${esc(p.id)}</b> ${esc(p.name)}</span>
     <span class="zdp-meta">${esc([p.area,p.landmark].filter(Boolean).join(' · '))}<span class="zdp-ref${p.hasRef?'':' zdp-pending'}">${p.hasRef?'已配效果图':'待配效果图'}</span></span>
     ${p.hint?'<small title="'+esc(p.hint)+'">'+esc(p.hint)+'</small>':''}</button>
     ${btn('focus','focus','定位 '+esc(p.id),true)}${btn('remove','trash','删除 '+esc(p.id),true)}</div>`
   }).join('')||'<div class="zdp-empty">'+icon('pin')+'<strong>'+(points.length?'未找到匹配点位':'还没有点位')+'</strong>'+(points.length?'请调整关键词或分区':'点击场地图放置第一个点位'+(src&&onBatch?'，或识别图上的色标':''))+'</div>'
 }
 search.oninput=()=>{state.search=search.value;filter()}
 zone.onchange=()=>{state.area=zone.value;filter()}
 rows.onscroll=()=>state.scroll=rows.scrollTop
 rows.onclick=e=>{
   const row=e.target.closest('[data-zd-row]'),op=e.target.closest('button')?.dataset.zdp
   if(!row||!op)return
   const i=+row.dataset.zdRow
   if(op==='focus')return focusPoint(i)
   if(detecting)return say('请先添加候选或退出识别')
   if(op==='edit')onEdit?.(points[i].id)
   if(op==='remove')onRemove?.(points[i].id)
 }
 rows.onpointerover=e=>{
   const row=e.target.closest('[data-zd-row]')
   if(row)pins[+row.dataset.zdRow].classList.add('zdp-hover')
 }
 rows.onpointerout=e=>{
   const row=e.target.closest('[data-zd-row]')
   if(row)pins[+row.dataset.zdRow].classList.remove('zdp-hover')
 }
 by('fit').onclick=()=>{state.zoom=1;state.cx=state.cy=.5;layout()}
 by('in').onclick=()=>zoom(state.zoom*1.5)
 by('out').onclick=()=>zoom(state.zoom/1.5)
 function offset(e){const r=stage.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}}
 function coords(p){return {x:Math.round(cap((p.x-sx)/sw,0,1)*W),y:Math.round(cap((p.y-sy)/sh,0,1)*H)}}
 function overlap(p,i){return points.some((q,j)=>j!==i&&Math.hypot((q.x-p.x)*iw/W,(q.y-p.y)*ih/H)<Math.min(iw,ih)*.005)}
 function addAt(point){
   if(detecting||!loaded)return
   if(room<=0)return say('最多可设置 300 个点位')
   if(point.x<sx||point.y<sy||point.x>sx+sw||point.y>sy+sh)return say('请点击场地图内的位置')
   const p=coords(point)
   if(overlap(p,-1))return say('这个位置已有点位，请稍微移开')
   onAdd?.(p.x,p.y)
 }
 stage.addEventListener('wheel',e=>{
   if(!e.ctrlKey&&!stage.contains(document.activeElement))return
   e.preventDefault();const p=offset(e);zoom(state.zoom*(e.deltaY>0?1/1.23:1.23),p.x,p.y)
 },{passive:false})
 stage.onkeydown=e=>{
   if(e.key==='+'||e.key==='='){e.preventDefault();zoom(state.zoom*1.5)}
   else if(e.key==='-'){e.preventDefault();zoom(state.zoom/1.5)}
   else if(e.key==='Enter'&&e.target===stage){e.preventDefault();addAt({x:stage.clientWidth/2,y:stage.clientHeight/2})}
   else if(e.key==='Escape'&&detecting)exitScan()
 }
 function pinchInfo(){
   const [a,b]=pointers.values()
   return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,dist:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))}
 }
 function release(){
   if(action?.pin){action.pin.classList.remove('zdp-drag');pos(action.pin,points[action.i])}
   action=null;stage.classList.remove('zdp-panning')
 }
 stage.onpointerdown=e=>{
   if(e.button!==0||pointers.size>=2)return
   const p=offset(e),pin=e.target.closest('[data-zd-index]'),item=e.target.closest('[data-zd-candidate]')
   stage.setPointerCapture(e.pointerId)
   pointers.set(e.pointerId,p)
   if(pointers.size===2){release();pinch=pinchInfo();return}
   const i=pin&&!detecting?+pin.dataset.zdIndex:-1
   action={p,cx:state.cx,cy:state.cy,pin:i<0?null:pin,i,item,moved:false}
 }
 stage.onpointermove=e=>{
   if(!pointers.has(e.pointerId))return
   const p=offset(e);pointers.set(e.pointerId,p)
   if(pinch&&pointers.size===2){
     const next=pinchInfo()
     state.cx-=(next.x-pinch.x)/sw;state.cy-=(next.y-pinch.y)/sh
     zoom(state.zoom*next.dist/pinch.dist,next.x,next.y);pinch=next;return
   }
   if(!action)return
   const dx=p.x-action.p.x,dy=p.y-action.p.y
   if(!action.moved&&Math.hypot(dx,dy)<5)return
   action.moved=true
   if(action.pin){
     const base=points[action.i],next={x:cap(Math.round(base.x+dx/sw*W),0,W),y:cap(Math.round(base.y+dy/sh*H),0,H)}
     action.next=next;action.pin.classList.add('zdp-drag');pos(action.pin,next)
   }else{
     stage.classList.add('zdp-panning')
     state.cx=action.cx-dx/sw;state.cy=action.cy-dy/sh;layout()
   }
 }
 function finish(e,cancel){
   if(!pointers.has(e.pointerId))return
   pointers.delete(e.pointerId);pinch=null
   const a=action
   if(!a||cancel){release();return}
   const p=points[a.i]
   release()
   if(a.moved){
     if(!a.next||!p||a.next.x===p.x&&a.next.y===p.y)return
     if(overlap(a.next,a.i))return say('位置太接近现有点位，请重新拖动')
     onMove?.(p.id,a.next.x,a.next.y)
   }else if(a.item)toggleCandidate(+a.item.dataset.zdCandidate)
   else if(p)onEdit?.(p.id)
   else addAt(a.p)
 }
 stage.onpointerup=e=>finish(e,false)
 stage.onpointercancel=stage.onlostpointercapture=e=>finish(e,true)
 stage.onclick=e=>{
   if(e.detail)return
   const m=e.target.closest('[data-zd-index]'),c=e.target.closest('[data-zd-candidate]')
   if(c)toggleCandidate(+c.dataset.zdCandidate)
   else if(m&&!detecting)onEdit?.(points[+m.dataset.zdIndex].id)
 }
 function counter(){
   const selected=found.filter(a=>a.selected).length
   $('.zdp-count').textContent='已选 '+selected+' / '+found.length
   $('.zdp-all').checked=selected===found.length
   $('.zdp-all').indeterminate=selected>0&&selected<found.length
   by('apply').disabled=!selected||selected>room
 }
 function toggleCandidate(i,flag){
   if(!found[i])return
   const item=found[i],m=cand.children[i]
   item.selected=flag??!item.selected
   m.setAttribute('aria-checked',String(item.selected))
   counter()
 }
 $('.zdp-all').onchange=e=>{const checked=e.target.checked;found.forEach((a,i)=>toggleCandidate(i,checked))}
 function exitScan(){
   version++;reading=false;detecting=false;found=[];scanning.hidden=batch.hidden=true
   if(by('scan'))by('scan').hidden=false
   by('run').disabled=false
   cand.replaceChildren();el.classList.remove('zdp-active');marks.inert=false;help()
 }
 async function scan(){
   if(!img||!loaded||reading||disposed)return
   const tick=++version;reading=detecting=true;scanning.hidden=false;batch.hidden=true
   by('scan').hidden=true;by('run').disabled=true;el.classList.add('zdp-active')
   marks.inert=true;found=[];cand.replaceChildren();help()
   const message=$('.zdp-message')
   message.textContent='正在本机查找色标…'
   try{
     await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
     if(disposed||tick!==version)return
     const result=localDetect(img,state.color,points)
     found=result.found
     found.forEach((q,i)=>{
       const b=document.createElement('button');b.type='button';b.className='zdp-choice';b.dataset.zdCandidate=i
       b.setAttribute('role','checkbox');b.setAttribute('aria-label','候选点 '+(i+1));b.setAttribute('aria-checked','true')
       q.selected=true;b.innerHTML=icon('ok');pos(b,q);cand.append(b)
     })
     const skipped=result.skipped?'已略过 '+result.skipped+' 个重叠色标。':''
     const cut=result.overflow?'已按 300 个点位上限截取。':''
     message.textContent=found.length?'找到 '+found.length+' 个候选点。请取消误选后再添加。'+skipped+cut
       :skipped+'未发现新的'+colors[state.color][0]+'圆点或色块。可换色重试，或退出后手动点图。'
     batch.hidden=!found.length;counter()
   }catch{
     message.textContent='此底图暂时无法在本机读取，请换用 PNG、JPG 图片或退出后手动标注。'
   }finally{if(tick===version){reading=false;by('run').disabled=false}}
 }
 if(by('scan')){by('scan').disabled=true;by('scan').onclick=scan}
 $('.zdp-color').onchange=e=>{state.color=e.target.value;if(reading){version++;reading=false}scan()}
 by('run').onclick=scan;by('exit').onclick=exitScan
 by('apply').onclick=()=>{
   const coords=found.filter(q=>q.selected).slice(0,room).map(({x,y})=>({x,y}))
   if(!coords.length)return
   exitScan();onBatch?.(coords)
 }
 if(img){
   img.onload=()=>{
     if(disposed)return
     if(!options.width||!options.height){iw=img.naturalWidth||W;ih=img.naturalHeight||H}
     loaded=true
     if(by('scan'))by('scan').disabled=room<=0
     layout()
   }
   img.onerror=()=>{if(!disposed){$('.zdp-instruction').textContent='场地图未加载，请重新上传';say('场地图加载失败')}}
   img.src=src
 }
 function destroy(){
   if(disposed)return
   disposed=true;version++;clearTimeout(timer);redraw.disconnect();signal.abort()
   if(img){img.onload=img.onerror=null}
   el.remove()
 }
 Object.assign(state,{destroy});states.set(container,state)
 redraw.observe(stage);filter();rows.scrollTop=state.scroll;layout();help()
 return {destroy}
}
})()
