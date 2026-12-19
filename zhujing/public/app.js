(()=>{
'use strict'
const Z=window.ZD, $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],app=$('#shell'),modal=$('#modal')
const h=v=>String(v??'').replace(/[&<>"']/g,l=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[l]))
const copy=o=>structuredClone(o),uid=()=>crypto.randomUUID(),today=()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)
const icons={
 trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
 recover:'M4 10a8 8 0 1 1 1 7M4 4v6h6M12 8v5l3 2',
 home:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',bank:'M2 19V5h8l2 2h10v12zM6 11h12',edit:'M14 5l5 5M4 21l1-6L17 3l4 4L9 19z',
 plan:'M3 3h18v18H3zM3 11h8V3m0 18v-5h6m0-5h4',scene:'M3 4h18v16H3zM3 16l6-6 5 5 3-3 4 4M15 8h1v1h-1z',quote:'M5 3h14v18H5zM9 8h6m-6 4h6m-6 4h3',
 add:'M4 12h16M12 4v16',right:'m9 6 6 6-6 6',back:'M20 12H4m7-7-7 7 7 7',check:'m4 12 5 5 11-11',close:'M5 5l14 14M19 5 5 19',
 export:'M12 3v12l6-6m-6 6L6 9M4 16v5h16v-5',up:'M12 16V3l5 5m-5-5L7 8M4 16v5h16v-5',lock:'M12 2l8 3v7q0 6-8 10-8-4-8-10V5zM9 11l2 2 4-4',
 enlarge:'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',spark:'M10 3q0 9 9 9-9 0-9 9 0-9-9-9 9 0 9-9zM19 2v6m-3-3h6',
 pin:'M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1114 0ZM15 10a3 3 0 11-6 0 3 3 0 016 0Z',copy:'M8 8h13v13H8zM4 16H3V3h13v1',price:'M3 7h7m4 0h7M3 17h11m4 0h3M10 4h4v6h-4zm4 10h4v6h-4z',calendar:'M3 5h18v16H3zM7 3v4m10-4v4M3 11h18'
}
const icon=(k,n=17)=>`<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="${icons[k]}"/></svg>`
const btn=(key,t,i='',cl='')=>`<button type="button" class="btn ${cl}" data-do="${key}">${i?icon(i):''}${t}</button>`
const tabs={home:'方案总览',plan:'点位布置',scene:'效果图',quote:'物料报价',bank:'项目库'},titles={...tabs,review:'方案复核',edit:'场地与需求',new:'新建方案',price:'价格表',trash:'回收站'}
let p,page='home',view='concept',source=[],revs={},saveTail=Promise.resolve(),hist=[],draft,dirty=false,activeView=null,timer,editing=false,saved=0
const sample=id=>['hall','garden'].includes(id)
const validProject=id=>sample(id)||source.some(item=>item.id===id)
let binItems=[]
const toastEl=$('#toast')
function toast(s){const el=toastEl;clearTimeout(timer);(modal.open?modal:document.body).append(el);el.textContent=s;el.className='visible';timer=setTimeout(()=>el.className='',3300)}
async function request(route,data,asFile=false){
 const r=await fetch('/api/'+route,data===undefined?{}:{method:'POST',headers:{'X-Zhujing':'1','Content-Type':'application/json'},body:JSON.stringify(data)})
 if(!r.ok)throw Object.assign(Error((await r.json()).error||'本机服务未响应'),{status:r.status})
 return asFile?r.blob():r.json()
}
function stateText(msg){if($('#state'))$('#state').textContent=msg}
function save(approved=false){
 if(approved!==true)delete p.approval
 const snapshot=JSON.stringify(p),seq=++saved
 stateText('保存中…')
 saveTail=saveTail.catch(()=>{}).then(async()=>{
  const current=JSON.parse(snapshot)
  const {rev}=await request('save',{p:current,rev:revs[current.id]||0})
  revs[current.id]=rev
  source=[{id:current.id,name:current.name,rev},...source.filter(o=>o.id!==current.id)]
  if(seq===saved)stateText('已保存到本机')
 })
 saveTail.catch(e=>{stateText('尚未保存');toast(e.message)})
 return saveTail
}
function changed(){
 if(!p.customScheme)Z.describe(p)
 if($('#checkline'))$('#checkline').innerHTML=checkline()
 if($('#liveTotal'))$('#liveTotal').textContent=Z.money(Z.quote(p).total)
 return save()
}
async function open(id){
 await saveTail.catch(()=>{})
 if(source.some(o=>o.id===id)){let d=await request('project/'+id);p=d.p;revs[id]=d.rev}
 else if(sample(id))p=Z.demo(id==='garden')
 else throw Error('方案已移除，请在项目库查看回收站')
 localStorage.zjLast=p.id
}
const conceptual=()=>!!p.concept&&p.visualStamp===Z.signature(p)
const options=()=>({...conceptual()?{concept:'主视觉'}:{},hero:'舞台视角',aerial:'空间鸟瞰',...p.photo?{photo:'照片叠加'}:{}})
function nav(m=false){return `<nav class="${m?'mobile':'tabs'}">${Object.entries(tabs).map(([k,v])=>`<button data-do="goto:${k}" class="${page===k||k==='quote'&&page==='price'||k==='bank'&&page==='trash'?'on':''}">${icon(k)}${v}</button>`).join('')}</nav>`}
function bar(){
 return `<header><button data-do="goto:home" class="brand"><img src="/logo.svg" alt="">筑景</button>${nav()}<div class="tools"><span class="saved">${icon('lock',16)}<span id="state">${revs[p.id]?'已保存到本机':'本机工作台'}</span></span>${btn('goto:new','新建方案','add','newproj')}</div></header>`
}
function backLevel(){
 let i=hist.length-1
 while(i>=0&&(hist[i].removed||!validProject(hist[i].id)||hist[i].page===page&&hist[i].id===p.id))i--
 return i
}
function crumb(){
 if(page==='trash')return ''
 const i=backLevel()
 return i>=0?`<button class="crumb" data-do="back">${icon('back',15)}返回${titles[hist[i].page]}</button>`:''
}
function title(t,s,actions){return `<div class="title"><div><h1>${h(t)}</h1><p>${s}</p></div><div class="row">${actions}</div></div>`}
function checkline(){
 const v=Z.validate(p)
 return v.length?`<span class="warning">需调整 ${v.length} 项　${h(v[0].message)}</span>`:`<span class="ok">${icon('check',15)} ${p.points.length} 个点位，未发现边界或重叠问题</span>`
}
function side(){
 const recent=[...new Set([p.id,...source.map(o=>o.id),'hall','garden'])].slice(0,4)
 return `<aside class="card rail"><div class="between"><h2>最近方案</h2><button class="link" data-do="goto:bank">全部 ${icon('right',14)}</button></div><div class="projectList">${recent.map(id=>{
 let name=id===p.id?p.name:(source.find(o=>o.id===id)?.name||Z.demo(id==='garden').name)
 return `<button class="project ${id===p.id?'selected':''}" data-do="open:${id}">${sample(id)?`<img src="/assets/${id}.png" alt="">`:`<i class="tile">${icon('bank',20)}</i>`}<span>${h(name)}<small>${sample(id)?id==='hall'?'室内展厅 · 示例':'户外草坪 · 示例':'本机项目'}</small></span>${icon('right',15)}</button>`
 }).join('')}</div><div class="divider"></div><div class="between"><h2>场地资料</h2>${btn('goto:edit','编辑','edit','mini')}</div><div class="miniPics">${['photo','plan'].map((k,i)=>`<button data-do="${p[k]?'inspect:'+k:'goto:edit'}">${p[k]?`<img src="${h(p[k])}" alt="">`:icon('up')}<small>${i?'平面底图':p.photo?.startsWith('/assets/')?'模拟场地':'场地照片'}</small></button>`).join('')}</div>
 ${[['活动日期',p.date||'待定'],['活动类型',p.type],['来宾人数',p.guests+' 人'],['视觉主题',Z.colors[p.theme][0]]].map(([a,b])=>`<div class="meta"><span>${a}</span><b>${h(b)}</b></div>`).join('')}
 <div class="divider"></div><h2 class="between">快捷操作${sample(p.id)?'':btn('remove:'+p.id,'移除方案','trash','mini quiet removeProject')}</h2><div class="shorts">${btn('duplicate','复制方案','copy')}${btn('goto:price','价格表','price')}${btn('export','交付文件','export')}</div></aside>`
}
function overview(){
 const q=Z.quote(p),pct=p.budget?Math.round(q.total*100/p.budget):0,valid=Z.validate(p),over=p.budget>0&&q.total>p.budget
 const parts=[0,0,0,0]
 p.points.forEach(z=>parts[z.kind==='stage'||z.kind==='sound'?0:['chairs','booth'].includes(z.kind)?1:['arch','sign','desk','wall'].includes(z.kind)?2:3]+=z.unitPrice*z.qty)
 return (p.imported||p.approval?approvalBar():'')+`<div class="workspace">${side()}<section class="primaryCol">
 ${title(p.name,`${icon('pin',15)} ${h(p.venue)}<span class="sep"></span>${p.width} × ${p.depth} m <span class="badge">${p.demo?'示例项目':'本机项目'}</span>`,btn('goto:edit','调整需求','edit')+(!p.imported&&!p.approval?btn('goto:review','方案复核','check'):'')+btn('export','导出方案','export','primary'))}
 <div class="metrics">
 <button class="card stat" data-do="goto:plan"><div class="between">场地面积 ${icon('plan')}</div><strong>${netArea(p)} <em>m²</em></strong><div class="sizegrid"></div><small>净高 ${p.height} m</small></button>
 <button class="card stat" data-do="goto:plan"><div class="between">布置点位 ${icon('pin')}</div><strong>${p.points.length} <em>处</em></strong><small class="${valid.length?'warning':'ok'}">${valid.length?'待调整 '+valid.length+' 项':'已通过空间校验'}</small><div class="bars" title="${h(['舞台与扩声','座椅与摊位','入口与接待','花艺与茶歇'].map((n,i)=>n+' '+Z.money(parts[i])).join('　'))}">${parts.map(n=>`<i style="height:${n?Math.max(3,(n/Math.max(...parts,1))*100):0}%"></i>`).join('')}</div></button>
 <button class="card stat money" data-do="goto:quote"><div>含税报价${p.budget?'<span class="usage"> · 预算占比</span>':''}</div><strong>${Z.money(q.total)}</strong><small class="${over?'warning':''}">${p.budget?(over?'超出预算 ':'预算余量 ')+Z.money(Math.abs(p.budget-q.total)):'暂未设置预算'}</small>
 <div class="dial" title="报价占预算比例" style="--pct:${Math.min(pct,100)}%;--ring:${over?'#ffb482':'#b7ceff'}"><span>${p.budget?pct+'%':'—'}</span></div></button></div>
 <div class="card preview"><div class="between"><h2>${icon('scene',19)} 布置预览</h2><div class="pills">${[['concept','效果图'],['aerial','鸟瞰'],['plan','点位图']].map(([k,n])=>`<button data-do="peek:${k}" class="${view===k?'on':''}">${n}</button>`).join('')}</div></div>
 <button class="previewArea" data-do="goto:${view==='plan'?'plan':'scene'}" id="visual"><span class="muted">正在绘制预览…</span></button>
 <div class="between caption"><span>${view==='plan'?'点位尺寸以米为单位':conceptual()&&view==='concept'?'概念效果图 · 示意，尺寸与数量以点位图为准':'按点位生成 · 示意'}</span><button class="link" data-do="goto:${view==='plan'?'plan':'scene'}">${view==='plan'?'编辑点位':'查看效果图'} ${icon('right',15)}</button></div></div>
 </section></div>
 <div class="card prose"><div class="between"><h2>${icon('spark',19)} 布置方案</h2>${btn('scheme','修改文案','edit','mini')}</div><p>${h(p.scheme)}</p></div>`
}
async function visual(v=p.view){
 const root=$('#visual'),item=p
 if(!root)return
 if(v==='photo'){root.innerHTML='';return ZPhoto.mount(root,p)}
 let result
 if(v==='concept'&&conceptual()){result=new Image();result.src=p.concept;await result.decode()}
 else if(v==='plan')result=await ZPlan.draw(p,1600)
 else result=await ZScene.render(p,v==='aerial'?'aerial':'hero',1600)
 if(root.isConnected&&item===p){root.replaceChildren(result);activeView=result}
}
function scenePage(){
 const choices=options();if(!choices[view])view=Object.keys(choices)[0]
 return title('效果图',h(p.name)+'　·　'+h(Z.colors[p.theme][0]),btn('replaceConcept','上传设计稿','up')+btn('export','导出方案','export','primary'))+
 `<section class="card preview full"><div class="between"><div class="pills">${Object.entries(choices).map(([k,n])=>`<button class="${k===view?'on':''}" data-do="scene:${k}">${n}</button>`).join('')}</div>${view==='photo'?'':btn('saveVisual','保存图片','export','mini')}</div><div id="visual" class="${view==='photo'?'':'previewArea big'}"></div><div class="between caption"><span>${view==='concept'?'主视觉为氛围示意，尺寸与数量以点位图为准。调整点位后请重新上传。':view==='photo'?'照片叠加需人工确认投影位置，不能用来测量尺寸。':'按场地尺寸及点位坐标绘制，材质与灯光为示意。'}</span>${btn('goto:plan','调整点位','plan','mini')}</div></section><input type="file" id="design" accept="image/jpeg,image/png,image/webp" hidden>`
}
function planPage(){return title('点位布置',`${h(p.name)}　·　${p.width} × ${p.depth} m　·　<span id="liveTotal">${Z.money(Z.quote(p).total)}</span>`,(p.survey?btn('goto:edit','场地资料','plan'):'')+btn('planImage','保存点位图','export')+btn('goto:scene','预览效果图','scene','primary'))+`<div id="editor"></div><div class="footbar"><div id="checkline">${checkline()}</div>${btn('goto:quote','核对物料报价','right')}</div>`}
async function loadLibrary(){
 await saveTail.catch(()=>{})
 const [list,bin]=await Promise.all([request('list'),request('trash')])
 source=list;binItems=bin
 if(!validProject(p.id)&&revs[p.id]){
  await open(source[0]?.id||'hall')
  view='concept'
 }
}
function bankPage(){
 const projects=[...new Set([...source.map(o=>o.id),'hall','garden'])]
 return title('项目库','本机方案可以复制或移至回收站。内置示例保留原版，方便随时演练。',
  btn('goto:trash','回收站'+(binItems.length?' · '+binItems.length:''),'trash')+btn('goto:new','新建方案','add','primary'))+`<div class="library">${projects.map(id=>{
 const f=source.find(s=>s.id===id),sampled=sample(id)
 return `<article class="card item"><div class="itemPic">${sampled?`<img src="/assets/${id}.png" alt="">`:icon('bank',58)}</div><h2>${h(f?.name||Z.demo(id==='garden').name)}</h2><p>${f?'上次保存 '+new Date(f.rev).toLocaleString('zh-CN'):'内置示例 · 模拟场地'}</p><div class="row">${btn('open:'+id,'进入方案','right','primary')}${btn('dup:'+id,'复制','copy')}${sampled?btn('restore:'+id,'恢复示例','','quiet'):btn('remove:'+id,'移除','trash','quiet removeProject')}</div></article>`
 }).join('')}</div>`
}
function trashPage(){
 const list=binItems.map(f=>`<article class="card binItem"><div><h2>${h(f.name)}</h2><p>移除于 ${new Date(f.rev).toLocaleString('zh-CN')}</p></div>
 <div class="row">${btn('recover:'+f.id,'恢复','recover')}${btn('erase:'+f.id,'永久删除','trash','quiet removeProject')}</div></article>`).join('')
 return title('回收站','移除的方案和场地资料保留在本机，可随时恢复到项目库。',btn('bankReturn','返回项目库','back'))+
  (list?`<div class="binList">${list}</div>`:`<div class="card binEmpty">${icon('trash',38)}<h2>回收站为空</h2><p>从项目库移除的方案会显示在这里。</p></div>`)
}
async function confirmRemoval(id,permanent=false){
 if(sample(id))return
 await saveTail.catch(()=>{})
 const f=(permanent?binItems:source).find(item=>item.id===id)
 if(!f)return toast('方案状态已变化，请重新打开项目库')
 const label=permanent?'永久删除':'移至回收站'
 const note=permanent?'该方案在本机保存的场地照片、图纸、布置与报价将一并删除，无法恢复。':'可在「项目库 → 回收站」恢复这份方案和场地资料。其他方案与已导出的文件不受影响。'
 popup(permanent?'永久删除方案？':'移除方案？',`<div class="removalInfo"><strong>${h(f.name)}</strong><p>${permanent?'移除于':'上次保存'} ${new Date(f.rev).toLocaleString('zh-CN')}</p><p>${note}</p></div>
 <div class="row removalActions">${btn('close','取消')}${btn((permanent?'purge:':'trash:')+id+':'+f.rev,label,'trash','confirmRemoval')}</div>`)
}
async function libraryChange(action,id,rev){
 if(sample(id)||editing||!rev)return
 editing=true
 const oldScroll=scrollY
 try{
  await request(action,{id,rev})
  modal.close()
  if(action==='trash'){
   source=source.filter(x=>x.id!==id)
   // Drop stale navigation targets even if the project is later restored.
   hist=hist.map(f=>f.id===id?{...f,removed:true}:f)
   if(p.id===id){
    await open(source[0]?.id||'hall')
    view='concept'
   }
   delete revs[id]
   page='bank'
   history.replaceState({level:hist.length,id:p.id,page},'',location.pathname)
  }
  await loadLibrary()
  render();window.scrollTo(0,oldScroll)
  toast({trash:'已移至回收站，可在项目库恢复',recover:'已恢复到项目库',purge:'已永久删除方案'}[action])
 }catch(e){
  if(e.status===404||e.status===409){
   modal.close();await loadLibrary()
   if(page==='home')page='bank'
   history.replaceState({level:hist.length,id:p.id,page},'',location.pathname)
   render()
  }
  toast(e.message)
 }finally{editing=false}
}
function field(name,label,value,type='text',more=''){
 return `<label class="field"><span>${label}</span><input name="${name}" type="${type}" value="${h(value)}" ${more}></label>`
}
const number=(name,label,n,min=0,max=999999,step=.01)=>field(name,label,n,'number',`min="${min}" max="${max}" step="${step}" required`)
function select(name,label,v,opts){
 return `<label class="field"><span>${label}</span><select name="${name}">${Object.entries(opts).map(([k,l])=>`<option value="${k}" ${k===v?'selected':''}>${l}</option>`).join('')}</select></label>`
}
function draftPage(){
 const isNew=page==='new'
 if(!draft)draft=isNew?{...Z.demo(),id:uid(),name:'',client:'',venue:'',date:'',slogan:'',brief:'',photo:'',plan:'',concept:'',created:today(),demo:false,pricing:copy(p.pricing),materials:copy(p.materials||[]),serviceRate:p.serviceRate,taxRate:p.taxRate,blocks:[],points:[]}:copy(p)
 const t=draft
 return title(isNew?'新建方案':'场地与需求',isNew?'确定可用场地边界与活动需求，系统将生成可编辑的布置初稿。':'更换资料或调整规模，可保留手动点位，也可重新排布。',btn('back','取消')+(!isNew?btn('keep','保存资料','check'):'')+btn('generate',isNew?'生成方案':'重新生成方案','spark','primary'))+
 (isNew?importCard():'')+`<form id="briefForm"><div class="card content"><h2>${icon('bank',20)} 项目需求</h2>
 <div class="fields">${field('name','活动名称 *',t.name,'text','required maxlength="42" placeholder="例：江城创想开幕式"')}${field('client','客户名称',t.client,'text','maxlength="40" placeholder="选填"')}
 ${select('type','活动类型',t.type,{'开幕式':'开幕式','品牌发布':'品牌发布','主题市集':'主题市集','交流沙龙':'交流沙龙'})}${field('date','活动日期',t.date,'date')}
 ${number('guests','预计人数（人）',t.guests,1,2000,1)}${number('budget','预算上限（元，0 为不限）',t.budget,0,99999999)}</div>
 <label class="field"><span>活动需求</span><textarea name="brief" rows="3" maxlength="500" placeholder="例如 12 个摊位，安排合影墙、茶歇台，无需门楼。">${h(t.brief)}</textarea></label>
 <p class="muted help">自动识别摊位数、茶歇和“无需门楼”等要求。特殊工艺请在生成后补充。</p>
 <div class="divider"></div><h2>${icon('spark',19)} 视觉方向</h2>
 ${field('slogan','活动标语',t.slogan,'text','placeholder="选填，将同步到舞台画面" maxlength="48"')}
 <div class="palettes">${Object.entries(Z.colors).map(([k,v])=>`<label><input type="radio" name="theme" value="${k}" ${t.theme===k?'checked':''}><span><i style="background:linear-gradient(130deg,${v[1]},${v[2]})"></i>${v[0]}</span></label>`).join('')}</div></div>
 <div class="card content"><h2>${icon('plan',20)} 场地资料</h2>
 <div class="fields">${field('venue','场地名称 *',t.venue,'text','required maxlength="52" placeholder="例：江岸艺境 · 滨江展厅"')}${select('env','场地环境',t.env,{hall:'室内展厅',garden:'户外草坪'})}</div>
 <div class="fields three">${number('width','宽（m）',t.width,8,100)}${number('depth','深（m）',t.depth,8,100)}${number('height','净高（m）',t.height,2.8,40)}</div>
 <p class="help muted">支持照片估算、图纸矢量化、文字提取。实测尺寸可在识别后校准。</p>
 <div id="uploads">${uploads()}</div>
 </div></form>`
}
/* Survey is a transient editor above the unsaved client brief. */
let board=null, pendingFiles=0, working=false, surveyOpen=false
function initSurvey(t){
 if(!t.intake)t.intake={photos:t.photo?[{name:'场地主照',id:uid(),src:t.photo}]:[],drawing:t.survey?'':t.plan||'',docs:[],text:'',prefer:true,explicit:!isNewProject(),needs:false}
 return t.intake
}
function sampleScan(){
 const f=$('#briefForm').elements,u=draft.intake
 if(pendingFiles)return
 if(dirty||f.name.value.trim()||u.photos.length||u.docs.length||u.drawing){if(!confirm('使用两张模拟照片和演练资料替换当前新建表单中的输入？'))return}
 Object.assign(u,{drawing:'',text:'',explicit:false,fields:[],prefer:true,needs:true,
 photos:['hall','hall-left'].map((k,i)=>({name:i?'入口左侧斜拍 · 模拟':'正面视角 · 模拟',src:'/assets/'+k+'.png',turn:0,id:uid()})),
 docs:[{name:'滨江展厅 · 演练资料.txt',text:'场地：滨江创意展厅\n实测宽度 26 米，进深 18 米，净高 7.5 米。\n来宾 80 人，预算 52000 元。\n主入口 X=11 Y=16.8 宽4 深1.2\n立柱A 左上角(3,4)，尺寸60×60cm\n立柱B 左上角(22.4,4)，尺寸60×60cm\n预留区(1,8,2,4)'}]})
 const preset=Z.demo()
 for(const k of ['client','venue','name','type','date','guests','budget','width','depth','height','brief','slogan','theme','env']){
  f[k].value=k==='name'?'滨江设计周开幕式':k==='venue'?'滨江创意展厅':preset[k]
 }
 draft.plan='';draft.blocks=[];delete draft.survey
 intakeChanged();repaintUploads();scan=null
 return analyzeSurvey()
}
function netArea(project){
 const b=project.survey?.model?.boundary
 if(!b?.length)return +(project.width*project.depth).toFixed(2)
 return +Math.abs(b.reduce((a,[x,y],i)=>{const v=b[(i+1)%b.length];return a+x*v[1]-y*v[0]},0)/2).toFixed(2)
}
function isNewProject(){return page==='new'}
function photoTag(f){
 if(f.error&&!f.manual)return '需校正'
 if(f.manual)return '已定向'
 if(f.disabled)return '不参与'
 if(!f.heat)return '待分析'
 if(!f.score)return '地面不清'
 return '地面 '+Math.round(f.ratio*100)+'%'
}
function uploads(){
 const u=initSurvey(draft),approved=draft.survey&&!u.needs
 return `<div class="intake">
 ${isNewProject()&&!u.photos.length&&!u.drawing&&!u.docs.length&&!u.text?'<div class="tryAI"><div><b>智能勘场</b><small>从多视角照片和场地资料生成可编辑底图</small></div>'+btn('sampleScan','试绘示例','spark','mini')+'</div>':''}
 <div class="between sHead"><b>现场照片 <span>${u.photos.length} / 8</span></b><div class="row">${u.photos.length?btn('pick:photo','追加照片','add','mini'):''}</div></div>
 <input type="file" accept="image/jpeg,image/png,image/webp" multiple id="file-photo" hidden>
 ${u.photos.length?`<div class="photoStrip" data-drop="photo">${u.photos.map((f,i)=>`<div class="sourceCard"><button type="button" title="${h(f.name)}" data-do="review:${i}"><img src="${h(f.src)}"><span>${i===0?'主照':i+1} · ${photoTag(f)}</span></button><button type="button" class="removeFile" data-do="rmphoto:${i}" aria-label="移除照片">${icon('close',13)}</button></div>`).join('')}</div>`:`<button type="button" data-drop="photo" data-do="pick:photo" class="sourceDrop">${icon('up',23)}<strong>点击或拖入多角度照片</strong><small>建议 2–6 张，保留重叠地面，尽量拍到场地四角</small></button>`}
 <div class="fileRows">
 <div class="fileSlot" data-drop="plan"><input type="file" id="file-plan" accept="image/jpeg,image/png,image/webp,application/pdf" hidden>
 <button type="button" data-do="pick:plan">${u.drawing?`<img src="${h(u.drawing)}">`:icon('plan',22)}<b>${u.drawing?'替换平面图':'添加平面图'}</b><small>图片或 PDF 选页</small></button>
 ${u.drawing?`<div class="fileLinks"><button type="button" data-do="crop">框选范围</button><button type="button" data-do="clear:plan">移除</button></div>`:''}</div>
 <div class="fileSlot" data-drop="doc"><input type="file" id="file-doc" accept=".txt,.csv,.docx,.pdf,.xlsx" multiple hidden>
 <button type="button" data-do="pick:doc">${icon('quote',22)}<b>场地资料${u.docs.length?' · '+u.docs.length+' 份':''}</b><small>Word / PDF / TXT / Excel / CSV</small></button></div></div>
 ${u.docs.map((f,i)=>`<div class="docLine"><button type="button" data-do="readDoc:${i}">${icon('quote',14)} ${h(f.name)} · ${f.text.length} 字</button><button type="button" data-do="rmDoc:${i}" aria-label="移除文档">${icon('close',14)}</button></div>`).join('')}
 <label class="field factText"><span>勘场记录 <small>可粘贴尺寸与构件坐标</small></span><textarea id="measureNotes" rows="2" maxlength="6000" placeholder="场地宽 26 米，进深 18 米。立柱中心(3,4)，直径 0.5 米。">${h(u.text)}</textarea></label>
 <label class="pref"><input id="preferDocs" type="checkbox" ${u.prefer?'checked':''}>优先采用资料中的宽深和净高</label>
 ${approved?`<div class="approved">${icon('check')} 已确认底图 · ${draft.survey.model.boundary.length} 个折点 · ${draft.survey.model.features.length} 个构件</div>`:''}
 <div class="launchSurvey">${approved?btn('surveyEdit','编辑底图','plan','primary')+btn('survey','重新识别','spark'):btn('survey','智能绘制平面图','spark','primary')}</div>
 <p class="help">${approved?'生成方案时将按确认边界避开柱墙与入口。':'本机分析照片和资料，可调整底图后再生成布局。'}</p></div>`
}
function intakeChanged(){
 const u=initSurvey(draft)
 u.needs=true;dirty=true;draft.photo=u.photos[0]?.src||''
}
function repaintUploads(){if($('#uploads'))$('#uploads').innerHTML=uploads()}
function limitBytes(f){if(f.size>32*1024*1024)throw Error('单份文件不得超过 32 MB')}
async function importBatch(files,k){
 if(!files?.length||!draft)return
 if(pendingFiles)throw Error('正在读取上一份资料，请稍候')
 const t=draft,u=t.intake
 if(k==='plan'){if(files.length!==1)throw Error('请选择一份平面图。多页 PDF 可以选页。');pendingFiles++;try{return await upload(files[0],k)}finally{pendingFiles--}}
 const list=k==='doc'?u.docs:u.photos,cap=k==='doc'?5:8
 if(files.length+list.length>cap)throw Error('最多添加 '+cap+(k==='doc'?' 份文档':' 张照片'))
 pendingFiles++;const errors=[]
 try{
  for(const file of files){
   try{
    if(t!==draft)return
    limitBytes(file)
    if(k==='doc'){
     toast('正在读取 '+file.name)
     const r=await fetch('/api/survey/doc',{method:'POST',body:file,headers:{'X-Zhujing':'1','X-Filename':encodeURIComponent(file.name)}})
     const data=await r.json();if(!r.ok)throw Error(data.error)
     list.push({name:file.name,text:data.text,truncated:data.truncated})
    }else{
     if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('支持 JPG、PNG、WebP 格式')
     const url=URL.createObjectURL(file)
     try{const src=await scaled(url,false,1580);list.push({src,id:uid(),name:file.name,turn:0})}finally{URL.revokeObjectURL(url)}
    }
    if(t!==draft)return
    intakeChanged();repaintUploads()
   }catch(e){errors.push(file.name+' '+e.message)}
  }
 }finally{pendingFiles--}
 if(errors.length)toast(errors.join('　'))
 else if(k==='doc')toast('资料已读取，可点击文件名复核原文')
}
function setDrawing(val){
 const u=draft.intake;u.drawing=val;draft.plan=val;intakeChanged();repaintUploads()
}
function surveyButtons(){
 return `<div class="between ssnav">${btn('surveyBack','返回场地资料','back','quiet')}${Object.values(scan.sources).includes('参考值')?'<div class="svApprove"><label><input type="checkbox" id="confirmMeasures"> 我已按现场核对或校准参考尺寸</label></div>':''}<div class="row">${btn('useDraft','采用底图','check')}${btn('useGenerate','确认并生成布局','spark','primary')}</div></div>`
}
let scan=null,scanEdited=false,exitMode='',scrollBefore=0
function pushSurvey(){
 if(surveyOpen)return
 scrollBefore=scrollY
 history.pushState({...history.state,survey:true},'',location.pathname)
 surveyOpen=true;scanEdited=false
 document.body.classList.add('surveying')
 const el=document.createElement('div');el.id='surveyRoot';app.append(el);window.scrollTo(0,0)
}
function leaveSurvey(){
 if(working)return
 
 history.back()
}
function finishSurvey(){
 const mode=exitMode;exitMode=''
 surveyOpen=false;scanEdited=false;board?.destroy();board=null
 $('#surveyRoot')?.remove()
 document.body.classList.remove('surveying')
 scrollTo(0,scrollBefore)
 repaintUploads()
 if(mode==='generate')updateForm(true)
}
function busyText(title,desc,n){
 const host=$('#surveyRoot')
 if(host)host.innerHTML=`<div class="scanning card"><img width="60" src="/logo.svg"><h2>${h(title)}</h2><p>${h(desc)}</p><div class="scanbar"><i style="width:${Math.max(4,Math.round(n*100))}%"></i></div><small>仅在本机读取 · 原始资料不会发送到外部</small></div>`
}
function measurements(){
 let f=$('#briefForm').elements
 return {width:+f.width.value,depth:+f.depth.value,height:+f.height.value}
}
async function analyzeSurvey(reopen=false){
 if(pendingFiles)return toast('请等图片和文档读取完成')
 if(working)return
 const u=draft.intake,form=$('#briefForm').elements
 if(reopen&&draft.survey&&!u.needs){
  scan=copy(draft.survey);pushSurvey();showSurvey();return
 }
 if(!u.photos.length&&!u.drawing&&!u.docs.length&&!u.text.trim()&&!u.explicit)return toast('请上传场地照片、图纸或资料，也可以先填写实测尺寸。')
 const previous=scan
 if(surveyOpen&&scanEdited&&!confirm('重新融合会替换未采用的图板修改，继续吗？'))return
 pushSurvey();working=true
 try{
  for(const [i,item] of u.photos.entries()){
   if(item.heat||item.manual)continue
   busyText('正在识别地面与遮挡',`照片 ${i+1} / ${u.photos.length}　${item.name}`,(i+.35)/(u.photos.length+1))
   try{Object.assign(item,await request('survey/photo',{src:item.src}));item.error=''}catch(e){item.error=e.message;item.quad=[]}
  }
  busyText('正在绘制米制底图','对齐地面特征、核对资料尺寸并提取图纸轮廓',.87)
  const photos=u.photos.map(({id,src,quad,turn,manual,objects,mask,score,disabled})=>({id,src,quad,turn,manual,objects,mask,score,disabled}))
  const data=await request('survey/compile',{photos,drawing:u.drawing,text:[u.text,...u.docs.map(a=>a.text)].filter(Boolean).join('\n'),...measurements(),prefer:u.prefer,explicit:u.explicit,fields:u.fields,manual:!u.photos.length&&!u.drawing})
  scan=data
  scanEdited=false
  for(let f of u.photos)if(!f.quad?.length&&!f.disabled)scan.warnings.push(f.name+' 未找到可靠地面。'+(f.error||'请手动校正四角。'))
  if(scan.model&&ZDraft.validate(scan.model).some(e=>e.includes('相交')||e.includes('回折'))){
   const m=scan.model;m.boundary=[[0,0],[m.width,0],[m.width,m.depth],[0,m.depth]]
   scan.warnings.push('轮廓不闭合，已改用矩形外框，需人工校正边界。')
  }
  showSurvey()
 }catch(e){
  scan=previous
  if(previous)showSurvey()
  else $('#surveyRoot').innerHTML=`<div class="card scanning"><h2>需要补充场地信息</h2><p>${h(e.message)}</p><div class="row">${btn('surveyBack','返回资料','back')}${u.photos.length?btn('review:0','校正主照','plan','primary'):''}</div></div>`
  if(previous)toast(e.message)
 }finally{working=false}
}
function scanStats(){
 if(!scan||!$('#svStats'))return
 const m=scan.model,b=m.boundary,A=Math.abs(b.reduce((z,[x,y],i)=>{const q=b[(i+1)%b.length];return z+x*q[1]-y*q[0]},0))/2
 const errors=ZDraft.validate(m)
 $('#svStats').innerHTML=`<b>${m.width} × ${m.depth} m</b>　${+A.toFixed(2)} ㎡　·　${b.length} 个折点　·　${m.features.length} 个构件　 <span class="${errors.length?'warning':'ok'}">${h(errors[0]||'几何校验通过')}</span>`
}
function showSurvey(){
 const root=$('#surveyRoot'),u=draft.intake,m=scan.model,matched=scan.registration.filter(o=>o.used).length
 const facts=['width','depth','height'].map((key,i)=>['宽','深','净高'][i]+' '+m[key]+' m（'+scan.sources[key]+'）').join('　')
 const warnings=scan.warnings||[]
 const unknown=u.photos.filter(f=>!f.quad?.length||scan.registration.find(a=>a.id===f.id)?.used===false)
 const status=unknown.length?'有 '+unknown.length+' 张需校正':''
 board?.destroy()
 root.innerHTML=`${surveyButtons()}
 <div class="between svTitle"><div><h1>场地平面图 <span class="badge">${h(scan.basis)}</span></h1><div id="svStats"></div></div>
 <div class="row">${u.photos.length?btn('source','照片对照','scene'):''}${btn('evidence','识别依据','quote')}</div></div>
 <div class="svReport"><div><strong>尺寸依据</strong><span>${h(facts)}</span></div><div><strong>${u.photos.length?'视角融合':'测绘资料'}</strong><span>${u.photos.length?matched+' / '+u.photos.length+' 张参与地面投影　'+status:u.docs.length+' 份文档 · '+(u.drawing?'含平面图':'文字资料')}</span></div><div><strong>${scan.basis==='照片地面投影'?'可见地面估算':'交付前复核'}</strong><span>${scan.basis==='照片地面投影'?'照片视野可能小于实际场地，请复核外框。':'复核边界、入口与构件。确认后自动避让。'}</span></div></div>
 <div id="board"></div>
 <div class="svApprove"><span>请核对尺寸和构件位置，再确认使用。</span><span>方案参考 · 搭建前仍需复尺</span></div>`
 const origin={width:m.width,depth:m.depth,height:m.height}
 board=ZDraft.mount($('#board'),m,{onchange(){scanEdited=true;scanStats()
  for(const k of ['width','depth','height'])if(m[k]!==origin[k])scan.sources[k]='人工校准'
  $('.svReport span').textContent=['width','depth','height'].map((key,i)=>['宽','深','净高'][i]+' '+m[key]+' m（'+scan.sources[key]+'）').join('　')
 },toast})
 scanStats();window.scrollTo(0,0)
}
function evidence(){
 const u=draft.intake
 popup('本次识别依据',`<div class="refs"><h3>${h(scan.basis)} · ${h(scan.model.features.length)} 个可编辑构件</h3>
 ${u.drawing?`<p>图纸外框${scan.drawingScore?'识别成功，校正旋转 '+Number(scan.rotation||0).toFixed(1)+'°':'未可靠识别'}。</p>`:''}
 <p>${u.docs.length} 份文字资料${u.text?'与现场记录':''}。${u.prefer?'尺寸优先采用资料值。':'尺寸优先采用表单值。'}</p>
 ${u.photos.map((f,i)=>{const r=scan.registration.find(a=>a.id===f.id);return `<p>${i+1}. ${h(f.name)}　${r?.registered?'自动配准 '+r.matches+' 个地面匹配点':r?.used?f.manual?'手动校正后参与融合':'参考视角':f.disabled?'仅作参考':'未用于投影，建议校正'}${f.error?' · '+h(f.error):''}</p>`}).join('')}
 ${scan.warnings.map(w=>`<p class="warning">${h(w)}</p>`).join('')}
 <p>深度图表示相对远近。投影使用可见地面，无法补全遮挡和镜头外的结构。未识别的设施请在图板补画。</p>
 <div class="row">${u.photos.length?btn('source','校正照片','scene'):''}${btn('refuse','重新融合','spark')}</div></div>`,true)
}
function sourceReview(){
 const u=draft.intake
 popup('多视角对照',`<p class="help">第一张有效照片作为地面对齐参考。特征不足的照片需要确认四角与拍摄方向。每个角点应对应同一场地范围。</p>
 <div class="svSamples">${u.photos.map((item,i)=>{
  const r=scan?.registration?.find(z=>z.id===item.id)
  return `<button class="svSample" data-do="review:${i}"><img src="${h(item.overlay||item.src)}"><b>${i+1} · ${h(item.name)}</b><span>${r?.registered?r.matches+' 处匹配':r?.used?'参与投影':item.disabled?'仅作参考':'需校正'}　校正四角 ›</span></button>`
 }).join('')}</div>${scan?.coverage?`<p class="help">照片地面投影 · 有效覆盖 ${Math.round(scan.coverage*100)}%　仅作配准检查</p><img class="mat" src="${h(scan.projection||scan.model.background)}">`:''}`,true)
}
async function correct(i){
 const u=draft.intake,f=u.photos[i]
 popup('照片 '+(i+1)+' · 透视校正',`<div class="photoTools">${i?btn('cover:'+i,'设为主照','pin','mini'):''}${btn('mute:'+i,f.disabled?'参与投影':'仅作参考','','mini')}</div><div id="align"></div>`,true)
 await ZAlign.mount($('#align'),f,async({quad,turn})=>{
  Object.assign(f,{quad,turn,disabled:false,manual:true})
  intakeChanged();modal.close();repaintUploads()
  await analyzeSurvey()
 })
}
async function useDraft(mode){
 if(working||!scan)return
 const m=scan.model,errors=ZDraft.validate(m)
 if(errors.length)return toast(errors[0])
 if($('#confirmMeasures')&&!$('#confirmMeasures').checked){$('#confirmMeasures').focus();$('#confirmMeasures').scrollIntoView({block:'center'});return toast('请校准并核对参考尺寸，再勾选确认。')}
 const data=(await ZDraft.draw(m,1800,true)).toDataURL('image/png')
 const t=draft,f=$('#briefForm').elements
 for(const k of ['width','depth','height'])f[k].value=m[k]
 if(!f.venue.value.trim()&&scan.facts?.venue)f.venue.value=scan.facts.venue.slice(0,52)
 if(isNewProject())for(const key of ['guests','budget'])if(scan.facts?.[key]&&!f[key].dataset.user&&scan.facts[key]<=+f[key].max)f[key].value=scan.facts[key]
 t.plan=data;t.photo=t.intake.photos[0]?.src||''
 t.blocks=[...t.blocks.filter(z=>!Number.isInteger(z.surveyIndex)),...m.features.map((z,i)=>({...z,surveyIndex:i})).filter(z=>z.kind!=='window')]
 t.survey=copy(scan);t.survey.confirmed=today();t.intake.needs=false;t.intake.explicit=true;t.intake.fields=['width','depth','height']
 t.concept='';dirty=true;exitMode=mode
 if(mode==='generate'&&(!f.name.value.trim()||!f.venue.value.trim())){exitMode='use';toast('底图已采用，请补全活动名称和场地名称后生成。')}
 else if(mode==='use')toast('已采用底图，请保存资料或生成方案')
 leaveSurvey()
}
async function surveyAct(key,a){
 if(working)return
 if(pendingFiles)return toast('正在读取资料，请稍候')
 const u=draft?.intake
 switch(key){
 case 'sampleScan':return sampleScan()
 case 'survey':case 'surveyEdit':scan=null;return analyzeSurvey(key==='surveyEdit')
 case 'surveyBack':return leaveSurvey()
 case 'refuse':modal.close();return analyzeSurvey()
 case 'evidence':return evidence()
 case 'source':return sourceReview()
 case 'review':return correct(+a)
 case 'readDoc':return popup('已读取 · '+u.docs[a].name,`<pre class="svText">${h(u.docs[a].text)}</pre>${u.docs[a].truncated?'<p>长文档仅读取前 45,000 字。</p>':''}`,true)
 case 'useDraft':return useDraft('use')
 case 'useGenerate':return useDraft('generate')
 case 'rmphoto':u.photos.splice(+a,1);break
 case 'rmDoc':u.docs.splice(+a,1);break
 case 'cover':u.photos.unshift(...u.photos.splice(+a,1));modal.close();break
 case 'mute':u.photos[a].disabled=!u.photos[a].disabled;modal.close();break
 default:return
 }
 intakeChanged();repaintUploads()
 if(surveyOpen)return analyzeSurvey()
}
function updateForm(rebuild){
 const form=$('#briefForm')
 if(pendingFiles)return toast('资料仍在读取中')
 if(draft.intake?.needs&&(draft.survey||draft.intake.photos.length||draft.intake.docs.length||draft.intake.drawing||draft.intake.text.trim()))return surveyAct('survey')
 if(!form.reportValidity())return
 const old=draft
 if(old.survey&&Object.entries(measurements()).some(([k,v])=>v!==old.survey.model[k]))return toast('请在编辑底图中调整实测尺寸，以同步全部构件。')
 const d=new FormData(form)
 for(let [key,val] of d)old[key]=form.elements[key]?.type==='number'?Number(val):val.trim()
 if(!old.name||!old.venue)return toast('请填写活动名称和场地')
 if(rebuild&&page!=='new'&&!confirm('按当前需求重新布置点位并更新文案？已手调的点位会被替换。'))return
 if(old.width/old.depth>4||old.depth/old.width>4)return toast('场地长宽比请控制在 4∶1 以内，可按区域拆分。')
 const [_,a,b]=Z.colors[old.theme];old.accent=a;old.secondary=b
 if(old.photo!==p.photo||old.plan!==p.plan||old.width!==p.width||old.depth!==p.depth){delete old.corners;old.concept=''}
 if(rebuild)ZPlanning.layout(old)
 else if(!old.customScheme)Z.describe(old)
 if(!old.concept||Z.signature(old)!==old.visualStamp)old.concept=''
 dirty=false;draft=null;p=old;localStorage.zjLast=p.id
 save().catch(()=>{})
 
 page=Z.validate(p).length||p.survey&&rebuild?'plan':'home';view='concept'
 if(hist.at(-1)?.id===p.id&&hist.at(-1)?.page===page){history.back();toast('已保存方案');return}
 history.replaceState({page,id:p.id,level:hist.length},'',location.pathname)
 render();toast(Z.validate(p).length?'已生成初稿，请调整标记的问题':rebuild?'已生成布置方案和报价':'已保存，原有点位已保留')
}
function quotePage(){
 const q=Z.quote(p)
 return title('物料清单与报价',h(p.name)+'　·　改名、调数量和单价后自动保存。点「编辑」调整尺寸与规格。',btn('goto:price','编辑价格表','price')+btn('get:xlsx','导出 Excel','export')+btn('goto:review','方案复核','check')+btn('export','交付文件','export','primary'))+
 `<div class="quotegrid"><div class="card items"><div class="between tableTitle matHead"><h2>${icon('quote',19)} 物料明细 <span class="badge">${q.rows.length} 项</span></h2><div class="row">${btn('goto:plan','点位布置','plan','mini')}${btn('material:new','自建物料','add','mini primary')}</div></div>
 ${ZMaterials.table(p,q)}<p id="checkline">${checkline()}</p></div>
 <aside class="card content summary"><h2>报价汇总</h2><div id="totals">${totals()}</div>
 <div class="fields">${number('serviceRate','服务费率 %',p.serviceRate,0,100)}${number('taxRate','税率 %',p.taxRate,0,100)}</div>
 <label class="field"><span>报价备注</span><textarea rows="5" id="notes" maxlength="450">${h(p.notes)}</textarea></label>
 <div class="help">服务费按物料小计计算，税费按小计与服务费之和计算，逐项四舍五入至分。金额为参考价。</div></aside></div>`
}
function totals(){
 const q=Z.quote(p)
 return `<div class="bigPrice">${Z.money(q.total)}</div><div class="help ${p.budget&&p.budget<q.total?'warning':'ok'}">${p.budget?(p.budget<q.total?'超出预算 ':'预算剩余 ')+Z.money(Math.abs(p.budget-q.total)):'尚未设预算'}</div><div class="divider"></div>${[['物料小计',q.subtotal],['搭建服务费',q.service],['税费',q.tax]].map(([s,n])=>`<div class="meta"><span>${s}</span><b>${Z.money(n)}</b></div>`).join('')}<div class="divider"></div>`
}
function pricePage(){
 return title('项目价格表','修改某项单价，同步更新当前项目中对应的物料。',btn('back','取消')+btn('applyPrice','应用调价','check','primary'))+
 `<form id="rateForm" class="card content">${ZMaterials.rateTable(p,number)}<p class="help">仅同步调整过的类别。保存的自建物料可在新建方案时复用。其他已保存的方案不变。</p></form>`
}
function updateQuote(el){
 const i=el.dataset.index,key=el.dataset.key
 if(el.id==='notes')p.notes=el.value
 else if(key){
  const item=ZMaterials.rows(p)[i]?.item
  if(!item)return
  if(!el.value.trim()||!el.validity.valid){
   el.value=item[key]
   return toast(el.type==='number'?'请核对数值范围及小数位数':'请填写完整的物料信息')
  }
  item[key]=el.type==='number'?Number(el.value):el.value.trim()
  el.value=item[key];el.title=el.value
  if(key==='unitPrice')el.classList.toggle('matMissing',item.unitPrice===0)
  $('#amt'+i).textContent=Z.money(Z.quote(p).rows[i].amount)
 }else{
  if(el.value===''||!el.validity.valid){el.value=p[el.name];return toast('请检查数字范围或小数位数')}
  p[el.name]=+el.value
 }
 $('#totals').innerHTML=totals();changed().catch(()=>{})
}
function applyPrice(){
 const el=$('#rateForm');if(!el.reportValidity())return
 ZMaterials.applyRates(p,el);dirty=false
 changed().then(()=>{toast('已更新价格表和对应物料');back()}).catch(()=>{})
}
function materialAction(op,b){
 return ZMaterials.action(p,op,Number(b.dataset.do.split(':')[2]),{popup,modal,btn,toast,changed,render})
}
function importCard(){
 return `<section class="card autoCard"><div class="autoLogo">${icon('spark',23)}</div><div><h2>从甲方需求生成方案</h2><p>选择需求 PDF，自动整理场地、物料和预算，生成初稿供你核对。文件仅在本机解析。</p><div class="demoFiles"><span>试用模拟资料</span><button class="link" data-do="briefDemo:opening">开幕式 PDF</button><button class="link" data-do="briefDemo:market">花园市集 PDF</button></div></div><div>${btn('chooseBrief','导入甲方需求','up','primary')}<input id="clientRequest" type="file" accept=".pdf,.docx,.xlsx,.txt,.csv" hidden></div></section>`
}
async function autoProject(file){
 if(editing||!file||page!=='new'||pendingFiles)return
 if(dirty&&!confirm('将根据需求文件重新建立本次草稿。放弃未提交的输入？'))return
 limitBytes(file)
 const initial=draft
 editing=true
 try{
  function progress(s){popup('正在生成策划初稿',`<div class="loader"></div><p>${h(s)}</p><p class="help">${h(file.name)} · 本机解析</p>`);modal.querySelector('.modalTitle button').hidden=true}
  progress('读取甲方需求和物料明细')
  const result=await fetch('/api/brief',{method:'POST',headers:{'X-Zhujing':'1','X-Filename':encodeURIComponent(file.name)},body:file})
  const r=await result.json()
  if(!result.ok)throw Error(r.error)
  const t={...Z.demo(),id:uid(),name:'',venue:'',client:'',brief:'',slogan:'',date:'',budget:0,photo:'',plan:'',blocks:[],points:[],demo:false,concept:'',visualStamp:'',pricing:copy(p.pricing),materials:copy(p.materials||[]),created:today(),serviceRate:p.serviceRate,taxRate:p.taxRate}
  await ZPlanning.prepare(t,r,file.name,request,progress)
  if(page!=='new'||draft!==initial)return
  const before=p
  p=t
  try{await save()}catch(e){p=before;throw e}
  draft=null;dirty=false;view='concept';page='review'
  localStorage.zjLast=p.id
  history.replaceState({page,id:p.id,level:hist.length},'',location.pathname)
  modal.close();render();window.scrollTo(0,0)
 }catch(e){modal.close();popup('未能生成初稿',`<p>${h(e.message)}</p><p class="help">请检查文件是否带有文字层，也可在下方手动填写或补充资料。</p>${btn('close','返回新建方案','back')}`)}
 finally{editing=false}
}
async function demoPDF(id){
 const r=await fetch('/assets/'+id+'.pdf')
 if(!r.ok)throw Error('缺少演示资料')
 return autoProject(new File([await r.blob()],id==='opening'?'滨江开幕式需求.pdf':'花园市集需求.pdf',{type:'application/pdf'}))
}
const isApproved=()=>Boolean(p.approval?.confirmedAt)
function approvalBar(){
 const n=isApproved()
 return `<section class="card reviewStrip"><div>${icon(n?'check':'spark',21)}<span><b>${n?'已确认，可交接施工':'待复核'}</b>${p.imported?'　'+h(p.imported.filename):'　核对点位和报价后交给筑点'}</span></div>${btn('goto:review',n?'交接筑点':'方案复核','right','mini')}</section>`
}
function reviewPage(){
 const r=p.imported,q=Z.quote(p),issues=Z.validate(p),notes=ZPlanning.checks(p)
 const confirmed=isApproved(),t=confirmed?new Date(p.approval.confirmedAt).toLocaleString('zh-CN'):''
 const source=r?[r.filename,r.pages?r.pages+' 页':'',r.planPage?'第 '+r.planPage+' 页平面图':'',r.items.length+' 条物料需求'].filter(Boolean).join(' · '):'本机方案'
 const actions=confirmed?btn('handoff','下载筑点文件','export')+btn('sendCheck','发送到筑点','right','primary'):btn('verifyPlan','保存并确认','check','primary')
 return title('方案复核',h(source),btn('goto:home','方案总览','home')+actions)+
 `<div class="audit">
 <section class="card auditPlan"><div class="between"><h2>${h(p.name)}</h2><span class="badge">${confirmed?'已确认':'策划初稿'}</span></div>
 <p class="muted">${h(p.venue)}　${p.width} × ${p.depth} m　·　${p.guests} 人　·　${h(p.date||'日期待定')}</p>
 <button class="reviewMap" data-do="goto:plan" aria-label="调整点位" id="visual"></button>
 <div class="between"><span class="${issues.length?'warning':'ok'}">${issues.length?'待调整 '+issues.length+' 项':p.points.length+' 个点位 · 空间校验通过'}</span><div class="row">${btn('goto:edit','场地与需求','edit','mini')}${btn('goto:plan','调整点位','plan','mini')}</div></div>
 </section>
 <aside class="card auditSide"><h2>${icon('quote',18)} 物料与报价 <span class="badge">${q.rows.length} 行</span></h2>
 <div class="auditAmount">${Z.money(q.total)}</div>
 <div class="help">含税合计　·　${p.budget?'预算 '+Z.money(p.budget):'未设预算上限'}</div>
 <div class="auditRows">${q.rows.map((z,i)=>`<div><span>${h(z.id)}　${h(z.name)}${p.points[i]?.proposed?'（建议）':''}</span><span>${z.qty} ${h(z.unit)}</span><b>${Z.money(z.amount)}</b></div>`).join('')}</div>
 <div class="row">${btn('goto:quote','修改或自建物料','edit','mini')}${btn('goto:scene','效果图示意','scene','mini')}</div>
 </aside></div>
 <section class="card auditInfo">
 <div class="between"><h2>${icon('check')} 交付检查</h2>${r?btn('showBrief','核对原文','quote','mini'):''}</div>
 ${issues.map(z=>'<p class="warning">'+h(z.message)+'</p>').join('')}
 ${notes.length?'<ul>'+notes.map(n=>'<li>'+h(n)+'</li>').join('')+'</ul>':''}
 <p class="muted">${confirmed?'确认于 '+h(t)+'。修改后需要重新确认。':'请核对场地尺寸、需求数量、建议配置和价格。确认后可导出施工点位文件。'}</p>
 ${confirmed?'<p>施工文件含点位名称、坐标、尺寸、数量、材质、备注和示意底图，不含单价、总价、原始需求文件或现场照片。</p>':''}
 </section>
 <section class="card prose"><div class="between"><h2>${icon('spark')} 策划与动线</h2>${btn('scheme','修改文案','edit','mini')}</div><p>${h(p.scheme)}</p></section>
 <div class="reviewEnd row">${btn('export','导出交付文件','export')}${actions}</div>`
}
function showBrief(){
 const r=p.imported
 popup('甲方需求核对',`<p class="help">${h(r.filename)}　·　提取原文供复核</p>
 <div class="evidenceLines">${r.items.map(x=>`<p><strong>${h(x.name)}</strong>　${h(x.source)}</p>`).join('')}</div>
 <details><summary>展开文档文字</summary><pre class="svText">${h(p.intake?.docs?.[0]?.text||'文档已移除')}</pre></details>`,true)
}
function verifyPlan(){
 const errors=Z.validate(p)
 if(errors.length)return delivery()
 if(!p.venue?.trim()||p.venue==='待确认场地')return popup('请补充场地名称','<p>回到场地资料填写后保存。</p>'+btn('goto:edit','补充场地','edit'))
 const q=Z.quote(p),notes=ZPlanning.checks(p)
 popup('保存并确认方案',`<h2>${h(p.name)}</h2><p>${p.points.length} 个点位 · 含税 ${Z.money(q.total)}</p>
 ${notes.length?'<div class="warning">'+notes.map(h).join('<br>')+'</div>':''}
 <p class="help">确认前请复核实测尺寸、点位、物料、单价和照片使用权限。后续改动将自动转回待复核。</p>
 <label class="pref"><input type="checkbox" id="acceptReview">我已核对上述内容，同意按当前方案交接施工。</label>
 <div class="row removalActions">${btn('close','继续修改')}${btn('approve','确认保存','check','primary')}</div>`)
}
async function approve(){
 if(!$('#acceptReview')?.checked)return toast('请先完成核对并勾选确认。')
 editing=true
 try{
  await saveTail
  p.approval={confirmedAt:new Date().toISOString()}
  await save(true);modal.close();render();window.scrollTo(0,0)
 }catch(e){delete p.approval;toast(e.message)}
 finally{editing=false}
}
async function giveToSite(send){
 if(!isApproved())return toast('请先保存并确认方案')
 editing=true
 try{
  await saveTail
  const packet=await ZPlanning.handoff(p)
  if(!send){
   download(new Blob([JSON.stringify(packet)],{type:'application/json'}),p.name+'-施工点位图.zhudian.json')
   modal.close();toast('请在筑点项目管理中导入此文件')
  }else{
   const r=await request('handoff',packet)
   popup('已在筑点创建施工项目',`<p>已导入 ${r.count} 个点位。请核对编号，补充各点位的验收参考图。</p><a class="btn primary" href="${h(r.url)}" target="_blank" rel="noopener">打开筑点项目</a>`)
  }
 }catch(e){popup('未完成交接','<p>'+h(e.message)+'</p>'+btn('handoff','下载筑点文件','export','primary'))}
 finally{editing=false}
}

function popup(title,content,wide=false){
 modal.className=wide?'wideModal':''
 modal.innerHTML=`<div class="between modalTitle"><h2>${h(title)}</h2>${btn('close','返回','back','mini')}</div><div class="inside">${content}</div>`
 if(!modal.open)modal.showModal()
}
function dataImg(url){return new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('无法读取图片，请改用 JPG 或 PNG'));img.src=url})}
function canvas(w,d){const c=document.createElement('canvas');c.width=w;c.height=d;return c}
async function scaled(src,mark=false,max=2450){
 const img=await dataImg(src),ratio=Math.min(1,max/Math.max(img.width,img.height)),c=canvas(Math.max(1,img.width*ratio),Math.max(1,img.height*ratio))
 const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height)
 if(mark){
  const size=Math.max(12,Math.min(c.width/10,c.width*.023));ctx.font='600 '+size+'px Microsoft YaHei'
  ctx.fillStyle='#060e20dd';ctx.fillRect(0,0,size*7.7,size*1.95)
  ctx.fillStyle='#fff';ctx.fillText('效果图 · 示意',size*.55,size*1.31)
 }
 return c.toDataURL('image/jpeg',.94)
}
let pdfFile
async function pdfPage(n){
 const r=await fetch('/api/pdf-page',{method:'POST',body:pdfFile,headers:{'X-Zhujing':'1','X-Page':n}})
 const d=await r.json();if(!r.ok)throw Error(d.error)
 popup('选择平面图页',`<img id="pdfpic" class="inspect" src="${d.data}"><div class="between"><div class="row">${n>1?btn('pdf:'+(n-1),'上一页'):''}${n} / ${d.total}${n<d.total?btn('pdf:'+(n+1),'下一页'):''}</div>${btn('usepdf','采用此页','check','primary')}</div>`,true)
}
async function upload(file,k){
 if(!file)return
 if(file.size>32*1024*1024)throw Error('文件不能超过 32 MB')
 if(k==='plan'&&/\.pdf$/i.test(file.name)){pdfFile=file;toast('正在本机转换 PDF…');return pdfPage(1)}
 if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('请选择常用图片或 PDF 平面图')
 const url=URL.createObjectURL(file)
 try{
  const src=await scaled(url,k==='concept')
  if(k==='concept'){p.concept=src;p.visualStamp=Z.signature(p);view='concept';await save();render();return}
  setDrawing(src)
 }finally{URL.revokeObjectURL(url)}
}
async function crop(){
 const img=await dataImg(draft.intake.drawing),r=Math.min(1,1050/img.width,620/img.height),c=canvas(img.width*r,img.height*r),x=c.getContext('2d')
 popup('框选平面图可布置范围',`<p class="help">从左上角拖至右下角，框内区域将对应填写的宽和深。建议宽深比与选区比例一致。</p><div id="crop"></div><div class="between"><span class="help" id="ratio"></span>${btn('applyCrop','应用选区','check','primary')}</div>`,true)
 $('#crop').append(c)
 let a,b,drag=false
 const pos=e=>{const q=c.getBoundingClientRect();return [Math.max(0,Math.min(c.width,(e.clientX-q.left)*c.width/q.width)),Math.max(0,Math.min(c.height,(e.clientY-q.top)*c.height/q.height))]}
 const rect=()=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.abs(b[0]-a[0]),Math.abs(b[1]-a[1])]
 const redraw=()=>{x.drawImage(img,0,0,c.width,c.height);if(!b)return;const [l,t,w,d]=rect();x.fillStyle='#0009';x.fillRect(0,0,c.width,c.height);x.drawImage(img,l/r,t/r,w/r,d/r,l,t,w,d);x.lineWidth=3;x.strokeStyle='#8dddff';x.strokeRect(l,t,w,d);$('#ratio').textContent='框选宽深比 '+(w/(d||1)).toFixed(2)+'，场地宽深比 '+($('#briefForm').elements.width.value/$('#briefForm').elements.depth.value).toFixed(2)}
 c.onpointerdown=e=>{drag=true;a=pos(e);b=null;c.setPointerCapture(e.pointerId);redraw()};c.onpointermove=e=>{if(drag){b=pos(e);redraw()}};c.onpointerup=()=>drag=false;redraw()
 $('[data-do=applyCrop]').onclick=()=>{if(!b||rect().some((n,i)=>i>1&&n<12))return toast('请先拖出有效选区')
 const [l,t,w,d]=rect().map(n=>Math.round(n/r)),result=canvas(w,d)
 result.getContext('2d').drawImage(img,l,t,w,d,0,0,w,d);setDrawing(result.toDataURL('image/jpeg',.96));modal.close()}
}
function delivery(){
 const errors=Z.validate(p),q=Z.quote(p)
 if(errors.length){popup('交付前检查',`<p>请先调整以下点位，避免将有冲突的方案发给客户。</p><div class="warning">${errors.slice(0,8).map(e=>`<p>${h(e.message)}</p>`).join('')}</div>${btn('goto:plan','前往点位布置','plan','primary')}`);return}
 popup('导出客户方案',`<div class="between"><strong>${h(p.name)}</strong><b>${Z.money(q.total)}</b></div>
 <p class="help">${p.points.length} 个点位 · 所有效果图均标注“示意”${p.budget&&p.budget<q.total?'。当前报价已超出预算':''}</p>
 ${[['zip','整套交付文件',p.survey?'PDF、CAD 底图、平面图、点位图、效果图与 Excel':'PDF、点位图、效果图与 Excel'],['pdf','客户提案 PDF','含需求、布置说明、点位图、效果图、清单及报价'],['xlsx','物料清单与报价 Excel','含价格表、坐标及可重算公式']].map(([k,t,s])=>`<button class="option" data-do="get:${k}">${icon(k==='xlsx'?'quote':'export',21)}<span>${t}<small>${s}</small></span>${icon('right')}</button>`).join('')}
 <div class="row">${btn('goto:review','方案复核','check')}${isApproved()?btn('handoff','下载筑点文件','export'):''}</div>
 <p class="help">导出前请核对场地尺寸、数量、材质和报价。${p.survey?'包含已确认的测绘图；原始勘场资料不随单交付。':'PDF 会包含场地参考图，请确认可向客户展示。'}</p>`)
}
function download(file,name){
 const a=document.createElement('a');a.download=name.replace(/[\\\\/:*?"<>|]/g,'-');a.href=typeof file==='string'?file:URL.createObjectURL(file)
 document.body.append(a);a.click();a.remove();if(typeof file!=='string')setTimeout(()=>URL.revokeObjectURL(a.href),18000)
}
async function exportItem(k){
 if(Z.validate(p).length)return delivery()
 if(editing)return
 editing=true
 try{
  popup('正在生成交付文件','<p class="help">正在核对坐标和报价，请稍候…</p><div class="loader"></div>');await new Promise(r=>setTimeout(r,60))
  const item=copy(p),images={}
  if(k!=='xlsx'){
   images.plan=(await ZPlan.draw(item,2250)).toDataURL()
   for(const v of ['hero','aerial'])images[v]=(await ZScene.render(item,v,1920)).toDataURL('image/jpeg',.95)
   if(conceptual())images.concept=await scaled(item.concept)
   if(item.photo&&item.corners)images.photoView=(await ZPhoto.draw(item,1700)).toDataURL('image/jpeg',.94)
  }
  if(item.survey?.model){
   if(k!=='xlsx')images.survey=(await ZDraft.draw(item.survey.model,2350,false)).toDataURL()
   if(k==='zip'&&ZDraft.dxf)images.dxf=ZDraft.dxf(item.survey.model)
   item.survey={confirmed:item.survey.confirmed,model:{...item.survey.model,background:''}}
   item.photo='';item.plan=''
  }
  if(k==='zip'&&isApproved())images.handoff=await ZPlanning.handoff(item)
  delete item.imported;delete item.intake;delete item.concept;delete item.visualStamp
  const file=await request('export/'+k,{p:item,q:Z.quote(item),images},true)
  const names={zip:'交付文件.zip',pdf:'活动布置方案.pdf',xlsx:'物料清单与报价.xlsx'}
  download(file,item.name+'-'+names[k]);modal.close();toast('文件已生成，请查看浏览器下载记录')
 }finally{editing=false;if(modal.querySelector('.loader'))modal.close()}
}
function render(){
 activeView=null
 try{
 app.innerHTML=bar()+`<main>${crumb()}${({home:overview,review:reviewPage,new:draftPage,edit:draftPage,bank:bankPage,trash:trashPage,quote:quotePage,price:pricePage,plan:planPage,scene:scenePage})[page]()}</main><footer>${icon('lock',15)} 资料保存在本机　·　效果图仅作示意　·　搭建前请现场复尺</footer>`+nav(true)
 if(page==='review')visual('plan').catch(e=>toast(e.message))
 if(page==='plan')ZPlan.mount($('#editor'),p)
 if(page==='home'||page==='scene')visual(view).catch(e=>toast(e.message))
 }catch(e){console.error(e);toast(e.message)}
}
const canLeave=()=>pendingFiles?(toast('正在读取资料，请稍候'),false):!dirty||confirm('还有未应用的修改，确定放弃并返回吗？')
function frame(){return {id:p.id,page,view,scroll:window.scrollY}}
async function go(to,id=p.id,extras={}){
 if(editing||!canLeave())return
 if(to==='bank'||to==='trash'){
  await loadLibrary()
  id=p.id
  if(page===to){render();return}
 }
 if(page===to&&id===p.id&&!extras.force)return
 hist.push(frame());dirty=false;draft=null
 if(extras.project){p=extras.project;await save();localStorage.zjLast=p.id}
 else if(id!==p.id||page==='bank'&&source.find(s=>s.id===id)?.rev!==revs[id])await open(id)
 page=to;view=extras.view||'concept'
 history.pushState({level:hist.length,page,id:p.id},'',location.pathname)
 render();window.scrollTo(0,0)
}
function back(){if(modal.open){modal.close();return}const i=backLevel();if(i>=0)history.go(i-hist.length);else go('home')}
let ignorePop=false
window.addEventListener('popstate',async e=>{
 if(ignorePop){ignorePop=false;return}
 if(surveyOpen){
  if(modal.open||working||(!exitMode&&scanEdited&&!confirm('放弃本轮底图修改，返回场地资料？'))){modal.close();ignorePop=true;history.forward();return}
  return finishSurvey()
 }
 if(e.state?.survey){if(draft&&scan){surveyOpen=true;document.body.classList.add('surveying');const root=document.createElement('div');root.id='surveyRoot';app.append(root);showSurvey()}else history.back();return}
 if(editing||modal.open||!canLeave()){if(!editing)modal.close();ignorePop=true;history.forward();return}
 const level=e.state?.level??0
 const target=hist[level]||e.state
 if(!target)return
 if(level<hist.length)hist=hist.slice(0,level)
 else hist.push(frame())
 if(target.page==='bank'||target.page==='trash'||target.id!==p.id)await loadLibrary()
 if(target.removed||!validProject(target.id)){
  page='bank';draft=null;dirty=false
  history.replaceState({page,id:p.id,level:hist.length},'',location.pathname)
  render();return
 }
 if(target.id!==p.id)await open(target.id)
 page=target.page;draft=null;dirty=false;view=target.view||'concept';render();window.scrollTo(0,target.scroll||0)
})
async function action(e){
 const b=e.target.closest('[data-do]');if(!b||editing)return
 const [key,a,version]=b.dataset.do.split(':')
 switch(key){
 case 'goto':modal.close();if(a==='bank'&&page==='trash')return back();return go(a,p.id,{view:a==='scene'?view:'concept'})
 case 'bankReturn':return hist.at(-1)?.page==='bank'?back():go('bank')
 case 'chooseBrief':return $('#clientRequest').click()
 case 'briefDemo':return demoPDF(a)
 case 'showBrief':return showBrief()
 case 'verifyPlan':return verifyPlan()
 case 'approve':return approve()
 case 'handoff':return giveToSite(false)
 case 'sendCheck':return popup('交给筑点施工',`<p>将在本机筑点新建「${h(p.name)}」，导入 ${p.points.length} 个点位。再次发送会另建项目。请先核实点位名称、材质及备注可向施工团队公开。</p><div class="row removalActions">${btn('close','取消')}${btn('sendNow','确认发送','right','primary')}</div>`)
 case 'sendNow':return giveToSite(true)
 case 'material':return materialAction(a,b)
 case 'remove':return confirmRemoval(a)
 case 'erase':return confirmRemoval(a,true)
 case 'trash':case 'purge':return libraryChange(key,a,Number(version))
 case 'recover':return libraryChange(key,a,binItems.find(f=>f.id===a)?.rev)
 case 'back':return back()
 case 'close':return modal.close()
 case 'open':return go('home',a)
 case 'duplicate':case 'dup':{
   const t=a&&a!==p.id?source.find(o=>o.id===a)?(await request('project/'+a)).p:Z.demo(a==='garden'):copy(p)
   t.id=uid();t.demo=false;t.name=t.name.slice(0,36)+' · 副本';t.created=today();t.concept=''
   await go('home',t.id,{project:t});return toast('已复制，可编辑场地与需求')
 }
 case 'restore':if(confirm('恢复此示例的原始方案？已修改的内容将被替换，其他项目和副本不受影响。'))return go('home',a,{project:Z.demo(a==='garden'),force:true});break
 case 'scheme':popup('编辑布置方案',`<textarea id="schemeText" rows="12" maxlength="2000">${h(p.scheme)}</textarea><p class="help">手动保存后文案不再自动跟随点位调整，可按当前点位重新生成。</p><div class="between">${btn('autoScheme','按点位生成','spark')}${btn('saveScheme','保存文案','check','primary')}</div>`,true);break
 case 'autoScheme':{const c=copy(p);Z.describe(c);$('#schemeText').value=c.scheme;break}
 case 'saveScheme':if(!$('#schemeText').value.trim())return toast('请填写布置说明');p.scheme=$('#schemeText').value.trim();p.customScheme=true;await save();modal.close();render();break
 case 'peek':case 'scene':view=a;render();break
 case 'export':delivery();break
 case 'get':return exportItem(a)
 case 'replaceConcept':return $('#design').click()
 case 'planImage':if(Z.validate(p).length)return delivery();return download((await ZPlan.draw(p,2300)).toDataURL(),p.name+'-点位图.png')
 case 'saveVisual':if(activeView){const url=activeView.tagName==='IMG'?await scaled(activeView.src):activeView.toDataURL('image/jpeg',.95);download(url,p.name+'-'+options()[view]+'-效果图-示意.jpg')}break
 case 'inspect':return popup(a==='photo'?'场地参考图':'平面底图',`<img class="inspect" src="${h(p[a])}" alt="">`,true)
 case 'pick':if(pendingFiles)return toast('请等上一份资料读取完成');return $('#file-'+a).click()
 case 'clear':setDrawing('');break
 case 'crop':return crop()
 case 'pdf':return pdfPage(+a)
 case 'usepdf':setDrawing($('#pdfpic').src);modal.close();pdfFile=null;break
 case 'generate':case 'keep':return updateForm(key==='generate')
 case 'applyPrice':return applyPrice()
 default:return surveyAct(key,a)
 }
}
function fail(e){console.error(e);toast(e.message)}
document.addEventListener('click',e=>action(e).catch(fail))
document.addEventListener('input',e=>{
 const t=e.target
 if(t.closest('#briefForm,#rateForm'))dirty=true
 if(!t.closest('#briefForm'))return
 t.dataset.user='yes'
 if(t.id==='measureNotes'){draft.intake.text=t.value;intakeChanged();if($('.approved')){$('.approved').textContent='勘场记录已变动，请重新识别'}}
 if(t.id==='preferDocs'){draft.intake.prefer=t.checked;intakeChanged();repaintUploads()}
 if(['width','depth','height'].includes(t.name)){draft.intake.explicit=true;if(page==='new'&&!draft.survey){draft.intake.fields=[...new Set([...(draft.intake.fields||[]),t.name])]}if(draft.survey){draft.intake.needs=true;draft.intake.prefer=false;if($('#preferDocs'))$('#preferDocs').checked=false;if($('.approved'))$('.approved').textContent='尺寸已变动，请重新识别，或在编辑底图中调整外框。'}}
})
document.addEventListener('change',e=>{
 const t=e.target
 if(t.type==='file'&&t.id==='clientRequest'){autoProject(t.files[0]).catch(fail);t.value='';return}
 if(t.type==='file'&&t.id==='design')upload(t.files[0],'concept').catch(fail)
 if(t.type==='file'&&['file-photo','file-plan','file-doc'].includes(t.id)){importBatch([...t.files],t.id.slice(5)).catch(fail);t.value=''}
 if(t.closest('.quotegrid')&&t.matches('input,textarea'))updateQuote(t)
})
document.addEventListener('submit',e=>{if(e.target.matches('#briefForm,#rateForm'))e.preventDefault()})
document.addEventListener('dragover',e=>{if(e.target.closest('[data-drop]'))e.preventDefault()})
document.addEventListener('drop',e=>{const b=e.target.closest('[data-drop]');if(!b)return;e.preventDefault();importBatch([...e.dataTransfer.files],b.dataset.drop).catch(fail)})
modal.oncancel=e=>{if(editing)e.preventDefault()}
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}})
Object.assign(Z,{save,changed,render,toast,project:()=>p})
;(async()=>{
 source=await request('list')
 const last=localStorage.zjLast
 await open(last&&(sample(last)||source.some(f=>f.id===last))?last:'hall')
 history.replaceState({level:0,page,id:p.id},'',location.pathname);render()
})().catch(e=>{app.textContent='无法连接筑景，请重新启动本机服务。'+e.message})
})()
