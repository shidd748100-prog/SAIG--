
'use strict'
const isConfig=()=>['projects','base','plan','ready'].includes(page)
const planUrl=(item=meta,id=project)=>item.layout==='stock'?'/map.svg':item.layout==='image'?`/api/plan?project=${id}&v=${item.mapKey||item.revision}`:''
const sendData=(action,data={},params={})=>api(action,params,JSON.stringify(data),{'Content-Type':'application/json'})
const titles={...tabs,base:'场地资料',plan:'点位标注',ready:'验收要求',choose:'选择点位',map:'场地大图',detail:'点位详情',account:'个人设置',review:'人工复核',edit:'编辑点位',lightbox:'查看图片',connect:'手机接入'}
let projectsList=[],trail=[],cursor=-1,moving=false,restoring=false,bypass=false,pendingBack,editor,board,undoLock=false
const sessionKey=Math.random().toString(36).slice(2)
const current=()=>trail[cursor]
const historyToken=()=>({zd:sessionKey,i:cursor})
const currentFilters=()=>({active,area,search,queue,zoom})
function applyFilters(t){({active,area,search,queue,zoom}=t)}
function frameName(f){return f?.creating?'新建项目':titles[f?.view||f?.page]||'上一层'}
function saveFrame(){
 const f=current()
 if(!f||restoring)return
 const scope=view?dlg:app
 Object.assign(f,{filters:currentFilters(),scroll:view?dlg.scrollTop:window.scrollY,inner:scope.querySelector('.results,.scrollrows')?.scrollTop||0,mx:scope.querySelector('.canvas')?.scrollLeft||0,my:scope.querySelector('.canvas')?.scrollTop||0})
 if(view==='review')f.note=$('#note')?.value
 if(view==='lightbox')f.picture=dlg.querySelector('img')?.src
 if(view==='account')f.name=$('#name')?.value
 if(view==='connect')f.tab=lanTab
 if(!view&&page==='base'&&$('#baseForm'))f.inputs=baseValues()
}
function pushFrame(extra={}){
 trail.length=++cursor
 trail.push({project,page,view,filters:currentFilters(),...extra})
 if(cursor===0)history.replaceState(historyToken(),'',location.pathname)
 else history.pushState(historyToken(),'',location.pathname)
}
function initTrail(){
 history.scrollRestoration='manual'
 pushFrame()
}
function dismissAll(){
 editor?.destroy();editor=null
 dlg.close();view='';document.body.classList.remove('locked')
}
function dirty(){
 return view==='edit'?editor?.dirty():!view&&page==='base'&&current()?.dirty
}
function canLeave(){
 return !dirty()||confirm('有尚未保存的修改，确定放弃并返回吗？')
}
function close(){
 if(!busy&&!moving)backToParent()
}
function backToParent(force=false){
 if(cursor<1||moving||(!force&&(busy||!canLeave())))return Promise.resolve()
 moving=true;bypass=true
 return new Promise(resolve=>{pendingBack=resolve;history.back()})
}
function modal(name,content,cls=''){
 if(!restoring&&view!==name){
   if(!['choose','map'].includes(name))saveFrame()
   view=name
   pushFrame({id:selected?.id})
 }
 view=name
 dlg.className=cls;dlg.innerHTML=content
 if(!dlg.open){document.body.classList.add('locked');dlg.showModal()}
 dlg.scrollTop=0
}
function head(title,sub=''){
 return `<div class="dialog-head"><div><h2>${title}</h2>${sub?`<p>${sub}</p>`:''}</div>${btn('close','返回','back','up-modal','aria-label="返回上一层" title="返回上一层"')}</div>`
}
function posRestore(f){
 const scope=view?dlg:app,rows=scope.querySelector('.results,.scrollrows'),can=scope.querySelector('.canvas')
 if(rows)rows.scrollTop=f.inner||0
 if(can){can.scrollTop=f.my||0;can.scrollLeft=f.mx||0}
 if(view)dlg.scrollTop=f.scroll||0
 else window.scrollTo(0,f.scroll||0)
}
async function switchData(id){
 const prev=project
 if(id!==prev){
  project=id
  if(preview)URL.revokeObjectURL(preview)
  preview='';previewId=''
 }
 try{await sync(true)}catch(e){project=prev;throw e}
 if(admin())localStorage.zdProject=project
}
async function renderPage(f,refresh){
 dismissAll()
 page=f.page;applyFilters(f.filters)
 if(f.project!==project||refresh){await switchData(f.project)}
 if(page==='projects')projectsList=(await api('projects')).projects
 if(page==='base'&&!f.dirty&&!f.creating){f.baseRev=meta.revision;delete f.inputs}
 draw()
 posRestore(f)
}
async function restore(f){
 const prev=trail.slice(0,cursor+1).findLast(x=>!x.view)
 if(!f.view)return renderPage(f,true)
 if(page!==f.page||project!==f.project||!app.querySelector('main'))await renderPage(prev,true)
 else if(!view&&page!=='plan')posRestore(prev)
 if(view==='edit')editor?.destroy()
 editor=null
 view=f.view;applyFilters(f.filters)
 if(f.id)selected=points.find(p=>p.id===f.id)
 switch(view){
 case 'detail':if(selected)detail(f.id);else return backToMissing(prev);break
 case 'review':if(!selected?.time)return backToMissing(prev);review();$('#note').value=f.note||'';break
 case 'choose':modal('choose',head('选择打卡点位','点选对应设施，拍照后自动比对')+listPage(true),'picker');break
 case 'map':modal('map',mapPanel(true),'bigmap');break
 case 'lightbox':modal('lightbox',head('查看图片')+`<button class="large" data-act="backDetail"><img alt="放大查看" src="${h(f.picture)}"></button>`,'lightbox');break
 case 'account':account();if($('#name')&&f.name!==undefined)$('#name').value=f.name;break
 case 'connect':lanData=await api('lan');lanTab=f.tab||'worker';lanPanel();break
 case 'edit':if(f.saved)return backToMissing(prev);editPoint(f.editId,f.xy);break
 }
 posRestore(f)
}
async function backToMissing(prev){
 cursor=trail.indexOf(prev)
 history.replaceState(historyToken(),'',location.pathname)
 return renderPage(prev,true)
}
window.addEventListener('popstate',async e=>{
 const target=e.state
 if(undoLock){undoLock=false;return}
 if(target?.zd===sessionKey&&target.i>cursor&&trail[target.i]?.saved){undoLock=true;history.go(cursor-target.i);return}
 if(target?.zd!==sessionKey||!trail[target.i])return
 if(!bypass&&(busy||!canLeave())){undoLock=true;history.go(cursor-target.i);return}
 bypass=false;moving=true
 try{
   saveFrame()
   if(dirty()&&page==='base'&&!view){delete current().draft;delete current().pdf;delete current().inputs;current().dirty=false}
   cursor=target.i;restoring=true
   await restore(current())
 }catch(e){toast(e.message);dismissAll();await recoverProjects()}
 finally{moving=false;restoring=false;pendingBack?.();pendingBack=null}
})
window.addEventListener('beforeunload',e=>{if(dirty()){e.preventDefault();e.returnValue=''}})
async function recoverProjects(){
 if(leavingSession)return
 projectsList=(await api('projects')).projects
 if(!projectsList.some(p=>p.id===project))project=projectsList[0].id
 page='projects';await switchData(project)
 trail[cursor]={page,view:'',project,filters:currentFilters()};draw()
}
async function go(to,s='all',a='all',extra={}){
 if(moving||!canLeave())return
 if(!view&&to===page&&s==='all'&&a==='all'&&!extra.creating&&!extra.project&&to!=='list')return
 saveFrame()
 moving=true
 try{
  if(dirty()&&page==='base'&&!view){delete current().draft;delete current().inputs;current().dirty=false}
  dismissAll()
  page=to;active=s;area=a;search='';zoom=1;queue='pending'
  pushFrame(extra)
  await renderPage(current(),true)
 }catch(e){toast(e.message);await recoverProjects()}
 finally{moving=false}
}
async function openProject(id,to){await go(to,'all','all',{project:id})}
function draw(){
 if(leavingSession||!current()||restoring&&view)return
 if(page==='plan'&&$('#planHost')&&$('#planHost').dataset.project===project){
   mountBoard();return
 }
 board?.destroy();board=null
 const f=trail.slice(0,cursor+1).findLast(x=>!x.view)
 const old=currentFilters()
 if(view&&f)applyFilters(f.filters)
 const top=$('.scrollrows')?.scrollTop||0,mx=app.querySelector('.canvas')?.scrollLeft||0,my=app.querySelector('.canvas')?.scrollTop||0
 let body=''
 if(page==='projects')body=projectsPanel()
 else if(['base','plan','ready'].includes(page))body=setupHeader()+({base:basePanel,plan:planPanel,ready:readyPanel})[page]()
 else {
   const content=page==='chart'?report():points.length?(page==='home'?mapPanel():listPage()):`<section class="card empty empty-project">${icon('pin',36)}<h2>还没有施工点位</h2><p>${admin()?'在场地俯视图上标注设施，或导入图上已有的色标。':'请等待负责人配置场地。'}</p>${admin()?btn('plan','开始标注','plus','primary'):''}</section>`
   body=page==='home'&&points.length?`<div class="overview"><div class="main-panel">${hero()}${summary()}${content}</div>${sidePanel()}</div>`:`${hero()}${page!=='list'?summary():''}${content}`
 }
 const baseIndex=f?trail.indexOf(f):0
 const prev=baseIndex>0?`<button class="up" data-act="up">${icon('back',16)}返回${frameName(trail[baseIndex-1])}</button>`:''
 app.innerHTML=header()+`<main class="wrap ${page}">${prev}${body}
 <footer>${icon('shield',15)}照片仅供项目内部使用<span></span>${page==='projects'?'各项目独立保存':project==='demo'?'演示项目含模拟记录':hosted?'现场记录保存在项目服务器':'现场记录仅存于本机'}${admin()&&page!=='projects'?`<button data-act="settings">项目管理</button>`:''}${versionLabel()}</footer></main>`+(reader()?'':navigation(true))
 if(app.querySelector('.scrollrows'))app.querySelector('.scrollrows').scrollTop=top
 const canvas=app.querySelector('.canvas')
 if(canvas){canvas.scrollLeft=mx;canvas.scrollTop=my}
 if(view)applyFilters(old)
 if(page==='plan')mountBoard()
 if(page==='base')bindBase()
 if(page==='ready')$('#bulkRef').onchange=bulkUpload
}
function projectsPanel(){
 return `<div class="hero"><div><h1>项目管理</h1><p class="sub">每个项目单独保存场地图、点位、验收要求和打卡记录。</p></div>${btn('createProject','新建项目','plus','primary')}</div>
 <div class="project-grid">${projectsList.map(p=>{
 const src=planUrl(p,p.id)
 return `<article class="card project-card"><div class="pc-visual ${src?'':'blank-map'}">${src?`<img src="${src}" alt="">`:icon('map',42)}<span class="pc-badge">${p.id==='demo'?'演示项目':'现场项目'}</span></div>
 <div class="pc-info"><h2>${h(p.name)}${p.id===project?'<small>当前</small>':''}</h2><p>${icon('pin',15)}${h(p.location||'未填写场地')}</p>
 <p>${icon('queue',15)}${p.total} 个点位${p.manager?'　负责人 '+h(p.manager):''}</p>
 <div class="pc-actions">${btn('manage:'+p.id,'配置场地','map')}${btn('switch:'+p.id,'进入项目','right','primary')}</div>
 ${p.id==='demo'?'<button class="minor" data-act="reset">恢复演示初始设置</button>':p.id==='live'?'<span class="minor">预置现场项目，可修改全部点位</span>':`<button class="minor" data-act="projectDelete:${p.id}">删除此项目</button>`}</div></article>`
 }).join('')}</div>`
}
async function resetDemo(){
 if(!confirm('恢复初始演示场地、20 个点位和模拟图片？该演示项目的自定义设置和记录将被清除。其他项目不受影响。'))return
 await api('reset',{project:'demo'},'')
 if(project==='demo')await sync(true)
 projectsList=(await api('projects')).projects;draw();toast('演示项目已恢复')
}
async function deleteProject(id){
 const p=projectsList.find(x=>x.id===id)
 if(!p||prompt(`将永久删除“${p.name}”的全部场地图、点位和照片。输入完整项目名确认删除。`)!==p.name)return
 await sendData('delete-project',{name:p.name},{project:id,rev:p.revision})
 await recoverProjects();toast('该项目已删除')
}
const stages=['base','plan','ready']
function setupHeader(){
 const k=stages.indexOf(page)
 return `<div class="hero builder-head"><div><h1>${current().creating?'新建项目':h(meta.name)}</h1>
 <p class="sub">${['填写项目资料，上传场地俯视图。','点击场地图新增点位，拖动编号调整位置。','逐项核对效果图和验收提示，确认后进入现场总览。'][k]}</p></div>
 <div class="steps">${stages.map((s,i)=>`<button data-act="markStep:${s}" class="${i===k?'now':i<k?'past':''}" ${current().creating&&i>0?'disabled':''}><b>${i+1}</b>${titles[s]}</button>`).join('')}</div></div>`
}
async function stepJump(to){
 if(page===to)return
 if(page==='base')return saveBase(to)
 const previous=trail[cursor-1]
 if(previous?.page===to&&previous.project===project)return backToParent()
 return go(to)
}
function baseValues(){
 return Object.fromEntries(new FormData($('#baseForm')))
}
function basePanel(){
 const f=current(),data=f.inputs||(f.creating?{}:meta)
 f.baseRev=f.baseRev||meta.revision
 const field=(key,title,ph,max,required=false)=>`<label class="field"><strong>${title}${required?' <em>*</em>':''}</strong><input name="${key}" value="${h(data[key])}" maxlength="${max}" ${required?'required':''} placeholder="${ph}"></label>`
 return `<div class="base-grid"><section class="card site-card"><div class="section-head"><h2>${icon('map',21)}场地俯视图</h2><span>${hosted?'保存在项目服务器':'仅保存在本机'}</span></div>
 <input type="file" id="siteFile" accept="image/jpeg,image/png,image/webp,.pdf" hidden>
 <div id="sitePreview"></div>
 <p class="form-note">支持 JPG、PNG、WebP 和 PDF 选页，文件不超过 32 MB。上传带圆形色标的图纸可批量提取点位，也可使用空白网格手动标注。</p>
 </section>
 <form id="baseForm" class="card base-info"><div class="section-head"><h2>${icon('queue',20)}项目资料</h2></div><div class="base-fields">
 ${field('name','项目名称','输入活动或施工项目名称',48,true)}
 ${field('location','场地位置','场馆、楼层或地址',64)}
 ${field('manager','项目负责人','负责人姓名或团队',24)}
 <label class="field"><strong>统一验收提示</strong><textarea name="tip" maxlength="300" placeholder="所有点位都会显示，例如拍全正面和固定底座，避开无关人员。">${h(data.tip)}</textarea></label>
 </div></form></div>
 <div class="stage-end"><span>${!f.creating&&points.length?`当前 ${points.length} 个点位。更换底图后会按原比例保留点位和打卡记录。`:'可先保存项目，稍后补充场地图。'}</span><div>${btn('saveBase:stay','保存资料')}${btn('saveBase:plan','保存并标注点位','right','primary')}</div></div>`
}
function previewPlan(){
 const f=current(),src=f.draft!==undefined?f.draft:f.creating?'':planUrl()
 $('#sitePreview').innerHTML=`<button class="dropzone ${src?'filled':''}" data-act="loadPlan">${src?`<img src="${src}" alt="场地底图预览">`:`${icon('image',38)}<strong>上传场地俯视图</strong><span>点此选文件，或把图纸拖到这里</span>`}</button>
 <div class="site-controls">${f.pdf?`<div class="pdf-nav">${tool('pdfPrev','back','上一页')}<span>第 ${f.sheet} / ${f.total} 页</span>${tool('pdfNext','right','下一页')}</div>`:'<span></span>'}
 ${src?`<div>${btn('clearPlan','移除')}${btn('loadPlan','更换底图','image')}</div>`:''}</div>`
 const drop=$('.dropzone')
 drop.ondragover=e=>{e.preventDefault();drop.classList.add('hover')}
 drop.ondragleave=()=>drop.classList.remove('hover')
 drop.ondrop=e=>{e.preventDefault();drop.classList.remove('hover');loadPlan(e.dataTransfer.files[0])}
}
function bindBase(){
 previewPlan()
 $('#siteFile').onchange=e=>{const file=e.target.files[0];e.target.value='';loadPlan(file)}
 $('#baseForm').oninput=()=>{current().dirty=true}
 $('#baseForm').onsubmit=e=>{e.preventDefault();saveBase('plan')}
}
async function readImage(file,max=1800){
 if(!file||file.size>32*1024*1024)throw Error('请选择不超过 32 MB 的图片')
 let img
 try{
   img=await createImageBitmap(file,{imageOrientation:'from-image'})
 }catch{
   img=new Image()
   const url=URL.createObjectURL(file)
   try{img.src=url;await img.decode()}catch{throw Error('图片无法读取，请改用 JPG、PNG 或 WebP 格式')}finally{URL.revokeObjectURL(url)}
 }
 const c=document.createElement('canvas'),s=Math.min(1,max/Math.max(img.width,img.height))
 c.width=Math.max(1,Math.round(img.width*s));c.height=Math.max(1,Math.round(img.height*s))
 const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);img.close?.()
 return c.toDataURL('image/jpeg',.94)
}
async function loadPlan(file,sheet=1){
 if(!file||busy)return
 const f=current()
 busy=true
 $('#sitePreview').classList.add('working')
 try{
   if(file.size>32*1024*1024)throw Error('请选择不超过 32 MB 的文件')
   if(file.type==='application/pdf'||/\.pdf$/i.test(file.name)){
     const data=await api('pdf',{page:sheet},file)
     Object.assign(f,{pdf:file,draft:data.image,total:data.total,sheet})
   }else Object.assign(f,{pdf:null,draft:await readImage(file,3000)})
   f.dirty=true;previewPlan()
 }catch(e){toast(e.message)}
 finally{busy=false;$('#sitePreview')?.classList.remove('working')}
}
function pdfStep(delta){
 const f=current()
 if(f.sheet+delta>=1&&f.sheet+delta<=f.total)return loadPlan(f.pdf,f.sheet+delta)
}
function clearPlan(){
 const f=current();Object.assign(f,{draft:null,dirty:true,pdf:null});previewPlan()
}
async function saveBase(next){
 const form=$('#baseForm')
 if(!form.reportValidity()||busy)return
 const f=current(),data=baseValues()
 if(!data.name.trim()){form.elements.name.focus();return toast('请填写项目名称')}
 if(f.draft!==undefined)data.plan=f.draft
 if(!f.creating&&f.draft!==undefined&&points.length&&!confirm('底图更换后，现有点位按原比例保留。请在下一步检查它们的位置。继续吗？'))return
 busy=true
 try{
   if(f.creating||f.dirty){
     const result=await sendData(f.creating?'new-project':'project',data,{rev:f.baseRev})
     project=f.project=result.project
     f.creating=false;f.dirty=false
     delete f.inputs;delete f.draft;delete f.pdf
     await switchData(project)
     f.baseRev=meta.revision
     draw()
   }
   if(next==='stay')toast('项目资料已保存')
 }catch(e){toast(e.message);return}
 finally{busy=false}
 if(next!=='stay')await go(next)
}

function planPanel(){
 return `<div id="planHost" data-project="${project}"></div>
 <div class="stage-end"><span id="planSummary"></span><div>${btn('markStep:base','场地资料','back')}${btn('ready','核对验收要求','right','primary')}</div></div>`
}
function mountBoard(){
 $('#planSummary').textContent=`已保存 ${points.length} 个点位，共 ${areas().length} 个区域。${points.length?'拖动编号后自动保存位置。':'点击底图开始标注。'}`
 board=window.mountPlan($('#planHost'),{src:planUrl(),points,width:meta.width,height:meta.height,
   onEdit:id=>editPoint(id),onAdd:(x,y)=>editPoint(null,{x,y}),
   onMove:(id,x,y)=>changePlan('move',id,{x,y}),
   onRemove:id=>{
     if(!admin())return toast('移除点位请联系'+adminName())
     const p=points.find(i=>i.id===id)
     if(confirm(`移除 ${id} ${p.name}？将一并清除该点位的参考图、验收提示和打卡记录，其他点位编号不变。`))changePlan('remove',id,{})
   },
   onBatch:coords=>changePlan('batch','',{coords})
 })
}
async function changePlan(action,id,payload){
 if(busy||moving)return
 busy=true
 try{
   const rev=id?points.find(p=>p.id===id).revision:meta.revision
   await sendData(action,payload,{id,rev})
   await sync(true)
   toast(action==='batch'?`已添加 ${payload.coords.length} 个点位，请补充名称和效果图`:action==='move'?'位置已保存':'点位已移除')
 }catch(e){toast(e.message);await sync(true)}
 finally{busy=false}
}
function editPoint(id,xy){
 if(!canEdit()||busy)return
 if(!id&&points.length>=300)return toast('当前项目已达到 300 个点位')
 const p=id?points.find(x=>x.id===id):{id:meta.nextId,name:'',area:points.at(-1)?.area||'默认区域',landmark:'',hint:'',status:'missing'}
 if(!p)return toast('该点位已移除，请返回清单')
 const rev=id?p.revision:meta.revision
 modal('edit',head((id?'编辑点位 ':'新增点位 ')+p.id,h(meta.name)+' · 保存后同步至师傅端')+'<div id="pointForm"></div>','edit-point')
 Object.assign(current(),{editId:id,xy})
 editor=window.mountPointForm($('#pointForm'),{
   point:{...p,refUrl:p.hasRef?img(p):'',matchUrl:p.hasMatch?img(p,'match'):'',wrongUrl:p.hasWrong?img(p,'wrong'):''},
   project,areas:areas().map(a=>a.area),onCancel:close,readImage:file=>readImage(file),
   onSave:async data=>{
    if(busy||moving)return false
    if('ref' in data&&p.status!=='missing'&&!confirm('原照片将重新比对，原人工复核结论会被替换。继续吗？'))return false
    busy=true
    try{
      await sendData(id?'edit':'add',{...data,...xy},{id:id||'',rev})
      await sync(true)
      current().saved=true
      editor.destroy();editor=null
      await backToParent(true)
      toast(id?'点位和验收要求已保存':`已添加 ${p.id} 号点位`)
    }finally{busy=false}
   }
 })
}
function readyPanel(){
 return `<section class="card checklist"><div class="section-head"><h2>${icon('queue',20)}验收清单 <span class="count">${points.length}</span></h2>
 ${btn('bulkRef','批量上传效果图','image')}<input hidden type="file" id="bulkRef" multiple accept="image/*"></div>
 <div class="check-guide"><strong>${points.filter(p=>p.hasRef).length} 个点位有效果图，${points.filter(p=>!p.hasRef).length} 个需人工复核</strong>
 <p>按编号或完整点位名匹配文件，例如 01.jpg、01-入口.png。未提供效果图时，打卡后由负责人复核。</p>${meta.tip?`<p>统一提示　${h(meta.tip)}</p>`:''}</div>
 <div class="check-list">${points.map(p=>`<button data-act="editPoint:${p.id}" class="check-item">${thumb(p)}<div><strong>${p.id}　${h(p.name)}</strong><span>${h(p.area)}${p.landmark?' · '+h(p.landmark):''}</span></div>
 <p>${h(p.hint||'未填写单独提示')}</p><span class="${p.hasRef?'done':'missing'} tag">${p.hasRef?'已配图':'待补图'}</span>${icon('right',17)}</button>`).join('')||empty('还没有点位，返回标注页添加')}</div></section>
 <div class="stage-end"><span>资料已保存在${hosted?'项目服务器':'本机'}。项目内可随时修改。</span><div>${btn('markStep:plan','点位标注','back')}${btn('begin','进入现场总览','right','primary')}</div></div>`
}
async function bulkUpload(e){
 const files=Array.from(e.target.files)
 e.target.value=''
 const pairs=[],seen=new Set(),skipped=[]
 for(const file of files){
   const base=file.name.replace(/\.[^.]*$/,'').trim()
   const match=base.match(/^0*(\d+)(?:$|[-_ .、])/)
   const list=points.filter(p=>match?+p.id===+match[1]:p.name===base)
   if(list.length!==1||seen.has(list[0]?.id)){skipped.push(file.name);continue}
   seen.add(list[0].id);pairs.push([file,list[0]])
 }
 if(!pairs.length)return alert('没有匹配点位。请按编号或完整名称命名，如 01.jpg。')
 const summary=pairs.slice(0,8).map(([file,p])=>`${file.name} → ${p.id} ${p.name}`).join('\n')
 if(!confirm(`将给 ${pairs.length} 个点位上传效果图，其中 ${pairs.filter(([_,p])=>p.hasRef).length} 个会替换已有图。已打卡照片会重新比对，原复核结论将被替换。跳过 ${skipped.length} 个未匹配或重复文件。\n${summary}${pairs.length>8?'\n…':''}\n是否继续？`))return
 busy=true
 try{
  let passed=0
  for(const [file,p] of pairs){
    $('#app .check-guide strong').textContent=`正在处理第 ${passed+skipped.length+1} 张，共 ${files.length} 张`
    try{
     const url=await readImage(file)
     const data=fetchDataBlob(url)
     await api('reference',{id:p.id,rev:p.revision},data)
     passed++
    }catch(err){skipped.push(file.name+'（'+err.message+'）')}
  }
  await sync(true)
  if(skipped.length)alert(`已保存 ${passed} 张。未处理的文件如下\n${skipped.join('\n')}`)
  else toast(`已保存 ${passed} 张效果图`)
 }finally{busy=false}
}
function fetchDataBlob(data){
 const bytes=atob(data.split(',')[1]),buffer=new Uint8Array(bytes.length)
 for(let i=0;i<bytes.length;i++)buffer[i]=bytes.charCodeAt(i)
 return new Blob([buffer],{type:'image/jpeg'})
}

