
'use strict'
const $=q=>document.querySelector(q)
const h=t=>String(t??'').replace(/[<>&"']/g,m=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'})[m])
const icons={
 signout:'M10 4H4v16h6m5-13 5 5-5 5m5-5H9',
 home:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 list:'M4 5h2m4 0h10M4 12h2m4 0h10M4 19h2m4 0h10',
 chart:'M4 20V10h4v10zm6 0V4h4v16zm6 0v-7h4v7z',
 map:'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
 pin:'M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1114 0ZM15 10a3 3 0 11-6 0 3 3 0 016 0Z',
 download:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
 phone:'M7 2h10a2 2 0 012 2v16a2 2 0 01-2 2H7a2 2 0 01-2-2V4a2 2 0 012-2Zm4 17h2M10 5h4',
 shield:'m12 2 8 3v6c0 5-3.5 8.5-8 11-4.5-2.5-8-6-8-11V5zm-4 9 3 3 5-5',
 down:'m6 9 6 6 6-6',right:'m9 6 6 6-6 6', back:'M20 12H4m7-7-7 7 7 7',plus:'M5 12h14M12 5v14',minus:'M5 12h14',
 close:'M6 6l12 12M6 18 18 6',expand:'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
 camera:'M4 7h3l2-3h6l2 3h3a2 2 0 012 2v9a2 2 0 01-2 2H4a2 2 0 01-2-2V9a2 2 0 012-2ZM16 13a4 4 0 11-8 0 4 4 0 018 0Z',
 image:'M4 3h16a1 1 0 011 1v16a1 1 0 01-1 1H4a1 1 0 01-1-1V4a1 1 0 011-1ZM4 17l5-5 4 4 3-3 5 5M16 8a1 1 0 11-2 0 1 1 0 012 0Z',
 done:'M22 12a10 10 0 11-20 0 10 10 0 0120 0Zm-14 0 3 3 5-6',
 missing:'M22 12a10 10 0 11-20 0 10 10 0 0120 0ZM12 6v6l4 2',
 mismatch:'M10.3 4.2a2 2 0 013.4 0L22 18.5a1.8 1.8 0 01-1.7 2.5H3.7A1.8 1.8 0 012 18.5ZM12 9v5m0 3v.1',
 review:'M18 10a8 8 0 11-16 0 8 8 0 0116 0ZM16 16l6 6M7 10h6m-3-3v6',
 search:'M18 10a8 8 0 11-16 0 8 8 0 0116 0ZM16 16l6 6',
 reset:'M4 4v6h6M4 10a8.5 8.5 0 118 11 8.5 8.5 0 01-8-5',
 send:'m21 3-7 18-4-8-8-4zm0 0L10 13',
 copy:'M8 8h13v13H8zM4 16H3V3h13v1',
 user:'M16 8a4 4 0 11-8 0 4 4 0 018 0ZM5 21v-2a7 5 0 0114 0v2',
 info:'M22 12a10 10 0 11-20 0 10 10 0 0120 0ZM12 11v5m0-9v.1',
 check:'m5 12 5 5L20 7',print:'M6 8V3h12v5M6 17H3V9h18v8h-3M6 14h12v7H6z',
 projects:'M3 6h7l2 2h9v12H3ZM3 6V4h7l2 2',
 queue:'M8 4H4v17h16V4h-4M8 3h8v4H8zM8 12h8m-8 4h5',
 scan:'M8 3H3v5m18 0V3h-5M3 16v5h5m8 0h5v-5M3 12h18',
}
const icon=(name,size=18)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name]}"/></svg>`
const btn=(act,label,ico='',cls='',extra='')=>`<button class="btn ${cls}" data-act="${act}" ${extra}>${ico?icon(ico):''}${label}</button>`
const tool=(act,ico,title)=>btn(act,'',ico,'tool',`title="${title}" aria-label="${title}"`)
const label={done:'已完成',missing:'缺项',mismatch:'效果图不符',review:'待复核'}
const tabs={home:'现场总览',list:'点位清单',chart:'进度报表',projects:'项目管理'}
const kinds={arch:'拱门',booth:'展台',flag:'道旗',backdrop:'背景墙',sign:'导视牌'}
const colors={teal:'松石绿',blue:'海蓝',red:'莓红',yellow:'明黄',orange:'橙色'}
const app=$('#app'),dlg=$('#dialog'),notice=$('#notice')
const statuses=Object.keys(label)
const modeName=()=>project==='demo'?'演示项目':'现场项目'
let meta={},project=/^(demo|live|p[a-f0-9]+)$/.test(localStorage.zdProject)?localStorage.zdProject:'demo', role='',page='home',points=[],stamp='',sharing=false
let selected,active='all',area='all',search='',queue='pending',zoom=1,view='',preview='',previewId='',syncId=0,busy=false,noticeId,lanTab='worker',lanData
const admin=()=>role==='admin',canEdit=()=>admin()||role==='manager',reader=()=>role==='reader'
const pts=()=>points.filter(p=>(active==='all'||p.status===active)&&(area==='all'||p.area===area)&&`${p.id}${p.name}${p.landmark}${p.area}${kinds[p.kind]}`.includes(search.trim()))
const count=(s,arr=points)=>arr.filter(p=>p.status===s).length
const percent=()=>points.length?Math.round(count('done')/points.length*100):0
const areas=()=>points.filter((p,i)=>points.findIndex(q=>q.area===p.area)===i)
const tag=s=>`<span class="tag ${s}"><i></i>${label[s]}</span>`
const img=(p,kind='ref')=>`/api/image?project=${project}&id=${p.id}&kind=${kind}&v=${p.revision}`
const thumb=p=>!p.hasRef?`<span class="thumb no-photo">${icon("image",20)}</span>`:`<img class="thumb" alt="" src="${img(p)}" loading="lazy">`

// Windows keeps local access. In hosted mode a short-lived session cookie selects the role.
let hosted=false,version='3.2.0',sessionChannel,leavingSession=false
const versionLabel=()=>`<span class="app-version">v${h(version)}</span>`
const personStorage=()=>hosted?sessionStorage:localStorage
const adminName=()=>hosted?'项目管理员':'本机负责人'
function leaveSession(){
 if(leavingSession)return
 leavingSession=true
 // Prevent browser history or a stale dialog from disclosing another user's project.
 ++syncId
 dismissAll()
 board?.destroy()
 if(preview)URL.revokeObjectURL(preview)
 dlg.replaceChildren()
 app.replaceChildren()
 trail=[];cursor=-1
 sessionStorage.removeItem('zdPerson')
 location.replace(location.pathname)
}
function changedSession(){
 sessionChannel?.postMessage('changed')
 leaveSession()
}
async function readDeployment(){
 const response=await fetch('/health',{cache:'no-store'})
 // Legacy LAN endpoints do not expose the health route.
 if(!response.ok)return
 const data=await response.json()
 hosted=data.hosted===true
 if(data.version)version=String(data.version).replace(/^v/,'')
 if(hosted&&'BroadcastChannel' in window){
   sessionChannel=new BroadcastChannel('zhudian-session')
   sessionChannel.onmessage=leaveSession
 }
}
function loginScreen(message=''){
 dismissAll()
 document.body.classList.add('login-mode')
 app.innerHTML=`<main class="access-panel" aria-labelledby="loginTitle">
 <div class="access-brand"><div class="logo"><img src="/logo.svg" alt="">筑点</div>${versionLabel()}</div>
 <h1 id="loginTitle">管理员登录</h1>
 <p class="access-intro">登录后管理施工点位、复核照片并邀请项目成员。</p>
 <form id="loginForm" autocomplete="off" method="post">
  <label for="loginKey">管理员密钥</label>
  <input id="loginKey" type="password" required autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="输入项目服务器的管理员密钥" aria-describedby="loginError">
  <p id="loginError" role="alert">${h(message)}</p>
  <button id="loginSubmit" class="btn primary" type="submit">登录工作台 ${icon('right',16)}</button>
 </form>
 <aside class="access-note">${icon('scan',23)}<div><strong>项目成员扫码进入</strong><p>请扫描负责人提供的二维码，或打开项目邀请链接，无需管理员密钥。</p></div></aside>
 <p class="access-privacy">${icon('shield',15)}照片保存在项目服务器，仅供项目内部使用</p>
 </main>`
 $('#loginForm').onsubmit=async e=>{
  e.preventDefault()
  const input=$('#loginKey'),button=$('#loginSubmit'),error=$('#loginError')
  if(button.disabled)return
  const secret=input.value.trim()
  input.value=''
  if(!secret){error.textContent='请输入管理员密钥。';input.focus();return}
  button.disabled=true
  error.textContent=''
  try{
    await api('login',{},secret,{'Content-Type':'text/plain;charset=UTF-8'})
    changedSession()
  }catch(err){
    error.textContent=err.code===429?'尝试次数过多，请稍后再试。':err.code===401||err.code===403?'密钥未通过验证，请核对后重试。':'暂时无法登录，请检查网络和项目服务。'
    button.disabled=false
    input.focus()
  }
 }
}
async function logout(){
 if(!hosted||leavingSession)return
 busy=true
 try{
   await api('logout',{},'')
   changedSession()
 }catch{
   if(!leavingSession)toast('退出失败，请检查网络并重试。')
 }finally{busy=false}
}

const api=async (action,params={},body,headers={})=>{
 const path='/api/'+action
 const url=['login','logout','join'].includes(action)?path:path+'?'+new URLSearchParams({project,...params})
 const r=await fetch(url,{cache:'no-store',...(body!==undefined?{method:'POST',body,headers:{'X-Zhudian':'1',...headers}}:{})})
 if(hosted&&role&&r.status===401)leaveSession()
 const json=await r.json()
 if(!r.ok) throw Object.assign(new Error(json.error||'请求失败'),{code:r.status})
 return json
}
function toast(t){clearTimeout(noticeId);(dlg.open?dlg:document.body).appendChild(notice);notice.textContent=t;notice.classList.add('on');noticeId=setTimeout(()=>notice.classList.remove('on'),2200)}

function failed(text){
 dismissAll()
 app.innerHTML=`<div class="splash"><img src="/logo.svg" alt=""><strong>${h(text)}</strong>${btn('reload','重新连接','reset')}</div>`
}
async function sync(force=false){
 const ticket=++syncId
 const data=await api('state')
 if(ticket!==syncId||leavingSession)return
 if(hosted&&role&&role!==data.role)return leaveSession()
 let changed=force||project!==data.project||role!==data.role||sharing!==data.sharing||meta.revision!==data.meta.revision||points.length!==data.points.length||data.points.some((p,i)=>p.revision!==points[i]?.revision)
 project=data.project;stamp=data.now;role=data.role;sharing=data.sharing;meta=data.meta
 if(changed){
   points=data.points
   if(reader())page='chart'
   else if(role==='worker'&&page==='chart')page='list'
   if(!['projects','base'].includes(page))draw()
 }
 $('#offline')?.setAttribute('hidden','')
}
function navigation(mobile){
 return `<nav class="${mobile?'mobile-nav':'nav'}">${Object.entries(tabs).filter(([k])=>k==='projects'?canEdit():reader()?k==='chart':(role!=='worker'||k!=='chart')).map(([k,v])=>`<button data-act="page:${k}" class="${k===page||k==='projects'&&isConfig()?'selected':''}">${icon(k,mobile?21:17)}${k==='projects'&&!admin()?'项目配置':v}</button>`).join('')}</nav>`
}
function header(){
 return `<header><div class="wrap top"><div class="logo"><img src="/logo.svg" alt="">筑点</div>${navigation(false)}
 <div class="user-tools"><span class="private">${icon('shield',16)}项目内部</span>${admin()&&!current()?.creating?btn('connect','手机接入','phone','connect'+(sharing?' linked':'')):''}
 ${btn('account',admin()?'负责人':role==='manager'?'项目配置':reader()?'只读报表':h(personStorage().zdPerson||'现场师傅'),'user','account')}</div></div></header>
 <div id="offline" hidden>连接中断，正在重新连接项目服务…</div>`
}
function hero(){
 return `<div class="hero"><div><div class="hero-title"><h1>${h(meta.name)}${page==='chart'?'施工进度表':''}</h1>
 ${admin()?`<button class="mode ${project}" data-act="page:projects">${modeName()}${icon('down',14)}</button>`:`<span class="mode ${project}">${modeName()}</span>`}</div>
 <div class="meta">${icon('pin',15)}${h(meta.location||'未填写场地')}${meta.manager?' · '+h(meta.manager):''} <b></b>${page==='chart'?`数据截至 ${stamp.slice(5,16)}`:`${areas().length} 个区域 · ${points.length} 个点位`}</div></div>
 <div class="actions">${canEdit()&&page!=='chart'&&(page!=='home'||!points.length)?btn('configure','配置场地','map','configure'):''}${role!=='worker'?`<a class="btn export ${page==='chart'?'primary':''}" href="/api/report?project=${project}" download>${icon('download')}导出进度表</a>`:''}
 ${page==='chart'?(admin()?btn('share','分享给负责人','send'):'' )+btn('print','打印','print','print'):btn('choose','现场打卡','camera','primary camera')}</div></div>`
}
function summary(){
 if(page==='home'&&points.length)return dashboard()
 return `<section class="card summary"><div class="progress"><div><span>验收进度</span><strong>${percent()}<small>%</small></strong></div>
 <div class="track"><i style="width:${percent()}%"></i></div></div>
 <div class="numbers">${statuses.map(s=>`<button data-act="stat:${s}" class="stat ${s}"><span class="stat-icon">${icon(s,23)}</span><div><span>${label[s]}</span><strong>${count(s)}</strong></div></button>`).join('')}</div></section>`
}
function mapPanel(big=false){
 return `<section class="card map-card ${big?'enlarged':''}"><div class="section-head"><h2>${icon('map',20)}点位分布</h2>
 <div class="legend">${statuses.filter(s=>count(s)).map(s=>`<span class="${s}"><i></i>${label[s]}</span>`).join('')}</div>${tool(big?'close':'expand',big?'close':'expand',big?'关闭':'放大地图')}</div>
 <div class="mapbox"><div class="canvas ${meta.layout!=='stock'?'custom-canvas':''}"><div class="map ${meta.layout==='blank'?'blank-map':''}" style="width:${100*zoom}%;aspect-ratio:${meta.width}/${meta.height}">
 ${planUrl()?`<img src="${planUrl()}" draggable="false" alt="项目场地俯视图">`:'<div class="paper"></div>'}
 ${points.map(p=>`<button style="left:${p.x/12}%;top:${p.y/6.2}%" class="marker ${p.status}" data-act="point:${p.id}" aria-label="${p.id} ${h(p.name)} ${label[p.status]}"><b>${p.id}</b><span>${h(p.name)} · ${label[p.status]}</span></button>`).join('')}</div></div>
 <div class="zooms">${tool('plus','plus','放大')}${tool('minus','minus','缩小')}</div><div class="mapnote">${meta.layout==='stock'?'布置示意图 · 非导航':meta.layout==='blank'?'空白底图':'场地俯视图'}<span>　左右滑动查看</span></div></div>
 <div class="areas">${areas().map(a=>{
   const group=points.filter(p=>p.area===a.area),n=count('done',group)
   return `<button data-act="area:${h(encodeURIComponent(a.area))}"><div><strong>${h(a.area)}${group.every(p=>p.landmark===a.landmark)?' '+h(a.landmark):''}</strong><span>${n}/${group.length}</span></div><div class="track"><i style="width:${100*n/group.length}%"></i></div></button>`
 }).join('')}</div></section>`
}
function empty(msg){return `<div class="empty">${icon('done',29)}${msg}</div>`}
function row(p,detail=false){
 return `<button class="row" data-act="point:${p.id}">${thumb(p)}<div class="row-data"><strong><span>${p.id}</span> ${h(p.name)}</strong>
 <div>${h(p.area)}${p.landmark?' · '+h(p.landmark):''}${detail&&p.time?'　'+p.time.slice(11,16):''}</div></div>${tag(p.status)}${icon('right',16)}</button>`
}

function latest(){
 return points.filter(p=>p.time).sort((a,b)=>b.time.localeCompare(a.time)||b.id.localeCompare(a.id))
}
function trendCard(){
 const scores=latest().filter(p=>p.score!=null).slice(0,10).reverse()
 const avg=scores.length?Math.round(scores.reduce((sum,p)=>sum+Number(p.score),0)/scores.length)+'%':'—'
 const coords=scores.map((p,i)=>[scores.length===1?120:6+228*i/(scores.length-1),67-.61*p.score])
 let d=''
 coords.forEach(([x,y],i)=>{
  if(!i){d=`M${x},${y}`;return}
  const [xx,yy]=coords[i-1],mid=(xx+x)/2
  d+=` C${mid},${yy} ${mid},${y} ${x},${y}`
 })
 return `<section class="card measure trend"><div class="measure-label"><h3>平均相似度</h3><small>${scores.length?'最近 '+scores.length+' 个点位':'暂无比对'}</small></div>
 <strong class="number">${avg}</strong>
 ${scores.length?`<div class="spark"><svg viewBox="0 0 240 76" preserveAspectRatio="none" aria-hidden="true">
 <defs><linearGradient id="pool" x2="0" y2="1"><stop stop-color="#aacbff" stop-opacity=".39"/><stop offset="1" stop-color="#9cc3ff" stop-opacity="0"/></linearGradient></defs>
 <path d="M6,6H234M6,36H234M6,67H234" stroke="#eaf4ff18" stroke-dasharray="3 4"/>
 ${scores.length>1?`<path d="${d}L234 76H6Z" fill="url(#pool)"/><path d="${d}" fill="none" stroke="#c1d9ff" stroke-width="2" vector-effect="non-scaling-stroke"/>`:''}</svg>
 ${coords.map(([x,y],i)=>{
 const p=scores[i],t=`${p.id} ${h(p.name)} · ${p.score}%`
 return `<button data-act="point:${p.id}" style="left:${x/2.4}%;top:${100*y/76}%" aria-label="${t}" title="${t}"></button>`
 }).join('')}</div>`:`<p class="chart-empty">打卡比对后显示趋势</p>`}</section>`
}
function areaCard(){
 const groups=areas().map(a=>{
  const group=points.filter(p=>p.area===a.area)
  return {name:a.area,left:group.length-count('done',group)}
 })
 const max=Math.max(1,...groups.map(g=>g.left))
 return `<section class="card measure zones"><div class="measure-label"><h3>分区待处理</h3><small>共 ${points.length-count('done')} 个</small></div><div class="mini-bars">
 ${groups.map(({name,left})=>`<button data-act="area:${h(encodeURIComponent(name))}" class="barcol" title="${h(name)} · ${left} 个待处理" aria-label="${h(name)} · ${left} 个待处理，查看区域点位"><b>${left}</b><span class="bar-rail"><i style="height:${100*left/max}%"></i></span><small>${h(name)}</small></button>`).join('')}</div></section>`
}
function dashboard(){
 const rate=percent()
 return `<div class="overview-stats">${trendCard()}${areaCard()}<section class="card measure total">
 <div class="measure-label"><h3>验收进度</h3><small>${count('done')} / ${points.length} 个点位</small></div>
 <div class="breakdown"><div class="progress"><svg aria-hidden="true" viewBox="0 0 100 100" fill="none" stroke-width="8"><defs><linearGradient id="ring" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#9eb9fe"/><stop offset="1" stop-color="#deeaff"/></linearGradient></defs>
 <circle cx="50" cy="50" r="44" stroke="#c3cbff26"/><circle transform="rotate(-90 50 50)" cx="50" cy="50" r="44" stroke="url(#ring)" pathLength="100" stroke-dasharray="${rate} 100" stroke-linecap="${rate?'round':'butt'}"/></svg><strong>${rate}%</strong></div>
 <div class="status-list">${statuses.map(s=>`<button class="stat ${s}" data-act="stat:${s}"><i></i>${label[s]}<b>${count(s)}</b></button>`).join('')}</div></div></section></div>`
}
function queuePanel(){
 const outstanding=points.filter(p=>p.status!=='done')
 const items=queue==='pending'?outstanding:points.filter(p=>p.status===queue)
 return `<section class="queue"><div class="section-head"><h2>待处理<span class="count">${outstanding.length}</span></h2><button class="link" data-act="page:list">全部点位 ${icon('right',14)}</button></div>
 <div class="filters">${[['pending','全部'],['missing','缺项'],['mismatch','不符'],...(count('review')||queue==='review'?[['review','待复核']]:[])].map(([k,v])=>`<button data-act="queue:${k}" class="${queue===k?'on':''}">${v}</button>`).join('')}</div>
 <div class="scrollrows">${items.map(p=>`<button class="pending-row ${p.status}" data-act="point:${p.id}"><b class="index">${p.id}</b><span class="p-name">${h(p.name)}<small>${h(p.area)}${p.landmark?' · '+h(p.landmark):''}</small></span><span class="flag">${p.status==='mismatch'?'不符':label[p.status]}</span></button>`).join('')||empty('当前没有待处理的点位')}</div></section>`
}
function sidePanel(){
 const actions=[...(canEdit()?[['configure','配置场地','map']]:[['page:list','点位清单','list']]),...(admin()?[['connect','手机接入','phone']]:[['choose','拍照打卡','camera']]),...(role==='worker'?[['account','我的署名','user']]:[['page:chart','进度报表','chart']])]
 return `<aside class="card side-panel">${queuePanel()}<section class="activity"><h2>最近打卡</h2>
 ${latest().slice(0,2).map(p=>`<button class="event ${p.status}" data-act="point:${p.id}"><span>${icon(p.status,18)}</span><span class="p-name">${p.id} ${h(p.name)}<small>${h(p.person||'现场师傅')} · ${h(p.time.slice(5,16))}</small></span>${icon('right',15)}</button>`).join('')||'<p class="chart-empty">暂无打卡记录</p>'}</section>
 <section class="quick"><h2>快捷操作</h2><div>${actions.map(([a,l,i])=>btn(a,l,i)).join('')}</div></section></aside>`
}
function listPage(choose=false){
 return `<section class="card list-card"><div class="search-bar"><div class="search">${icon('search',17)}<input id="search" type="search" placeholder="搜编号、名称或地标" value="${h(search)}"></div>
 <select id="area" aria-label="区域"><option value="all">全部区域</option>${areas().map(a=>`<option value="${h(a.area)}" ${a.area===area?'selected':''}>${h(a.area)}</option>`).join('')}</select>
 <select id="active" aria-label="状态"><option value="all">全部状态</option>${statuses.map(s=>`<option value="${s}" ${s===active?'selected':''}>${label[s]} (${count(s)})</option>`).join('')}</select></div>
 <div class="results ${choose?'choose':''}">${listRows()}</div></section>`
}
function listRows(){return pts().map(p=>row(p,true)).join('')||empty('没有匹配的点位，请调整筛选条件')}
function reason(p){return p.reviewed?`人工复核${p.note?' · '+h(p.note):' · '+label[p.status]}`:h(p.reason)}
function report(){
 const summary=brief()
 return `<section class="card report"><div class="section-head"><h2>${icon('queue',20)}点位明细</h2><button class="link" data-act="copy">${icon('copy',16)}复制进度简报</button></div>
 <p class="memo">${h(summary.split('\n').slice(2).join('　'))||(points.length?'全部点位已完成。':'暂未设置点位。')}</p>
 <div class="tabwrap"><table><thead><tr>${['编号','区域','点位名称','验收状态','打卡人','打卡时间','相似度','验收说明'].map(t=>`<th>${t}</th>`).join('')}</tr></thead><tbody>
 ${points.map(p=>`<tr ${canEdit()?`data-act="point:${p.id}"`:''}><td>${p.id}</td><td>${h(p.area)}${p.landmark?' · '+h(p.landmark):''}</td><td>${h(p.name)}</td><td>${tag(p.status)}</td><td>${h(p.person||'—')}</td><td>${p.time?p.time.slice(5,16):'—'}</td><td>${p.score!=null?p.score+'%':'—'}</td><td>${reason(p)}</td></tr>`).join('')}</tbody></table></div>
 <div class="report-mobile">${points.map(p=>`<div ${canEdit()?`data-act="point:${p.id}"`:''}><strong>${p.id}　${h(p.name)}${tag(p.status)}</strong><p>${h(p.area)}${p.landmark?' · '+h(p.landmark):''}　${h(p.person||'')}　${p.time?.slice(5,16)||''}</p>${reason(p)}</div>`).join('')}</div>
 </section>`
}
function brief(){
 let text=`${meta.name} · ${modeName()}　${stamp.slice(0,16)}\n验收进度 ${percent()}%，共 ${points.length} 个点位，${statuses.map(s=>label[s]+' '+count(s)+' 个').join('，')}。`
 for(const s of ['missing','mismatch','review']){
   const ids=points.filter(p=>p.status===s).map(p=>p.id)
   if(ids.length)text+='\n'+label[s]+'点位 '+ids.join('、')+'。'
 }
 return text
}
function choose(){
 if(!points.length){toast('请先配置场地并添加点位');return}
 saveFrame()
 active='all';area='all';search=''
 modal('choose',head('选择打卡点位','点选对应设施，拍照后自动比对')+listPage(true),'picker')
}

function account(){
 const help=admin()?'可管理项目和场地图、维护效果图、复核打卡并邀请项目成员。':role==='manager'?`可配置本项目的场地图、点位、效果图和验收提示。查看他人实拍、复核与移除点位请联系${adminName()}。`:reader()?'只读入口可查看、导出文字进度表，不显示照片。':`按点位打卡，可查看效果图和比对结果。现场照片仅供${adminName()}查阅。`
 modal('account',head(admin()?adminName():role==='manager'?'负责人配置入口':reader()?'负责人只读入口':'现场师傅')+`<div class="pad"><p class="help">${help}</p>
 ${reader()?'':`<label class="field">打卡署名（选填）<input id="name" maxlength="16" placeholder="${canEdit()?'现场负责人':'现场师傅'}" value="${h(personStorage().zdPerson||'')}"></label>${btn('saveName','保存署名','check','primary wide')}`}
 ${canEdit()?btn('page:projects',admin()?'项目管理':'项目配置','list','wide'):''}
 ${hosted?btn('logout','退出登录','signout','wide'):''}</div>`)
}
function showPhoto(p,src,text){
 return `<button class="photo" data-act="zoomImg"><img src="${src}" alt="${text}"><span>${text}</span>${icon('expand',15)}</button>`
}
function detail(id){
 const p=points.find(p=>p.id===id)
 if(!p||reader())return
 selected=p
 const result=p.status!=='missing',recent=previewId===p.revision&&preview
 const photo=(admin()||p.example)&&result?img(p,'photo'):recent
 modal('detail',head(`<span class="id">${p.id}</span>${h(p.name)}${tag(p.status)}`,`${h(p.area)}${p.landmark?' · '+h(p.landmark):''}　${!p.hasRef?'待补效果图':p.custom?'负责人效果图':colors[p.color]+' · '+kinds[p.kind]}`)+
 `<div class="pad detail-body">${(p.hint||meta.tip)?`<aside class="tip-box"><strong>${icon('queue',16)} 负责人验收提示</strong>${meta.tip?`<p>${h(meta.tip)}</p>`:''}${p.hint?`<p>${h(p.hint)}</p>`:''}</aside>`:''}<div class="comparison ${photo?'two':''}">${p.hasRef?showPhoto(p,img(p),'效果图'):'<div class="no-ref">'+icon('image',26)+'<strong>暂未上传效果图</strong>打卡后由负责人复核</div>'}${photo?showPhoto(p,photo,p.source==='模拟样例'?'模拟现场':'现场照片'):''}</div>
 ${result?`<div class="verdict ${p.status}"><div><strong>${icon(p.status,20)}${p.reviewed?'已人工复核':p.status==='done'?'自动比对通过':label[p.status]}</strong>${p.score!=null?`<span>相似度 <b>${p.score}%</b></span>`:''}</div>
 <p>${reason(p)}</p>${p.reviewed?`<p>自动判定为${label[p.automatic]}，${h(p.reason)}</p>`:''}
 ${p.metrics?`<div class="metrics">${[['color','色彩'],['layout','布局'],['structure','轮廓']].map(([k,v])=>`<div>${v}<b>${p.metrics[k]}%</b><div class="track"><i style="width:${p.metrics[k]}%"></i></div></div>`).join('')}</div>`:''}</div>
 <p class="record">${h(p.person||'项目成员')} · ${p.source} · ${p.time.slice(5,16)} · 第 ${p.attempts} 次打卡</p>`:`<p class="guide">${icon('scan',19)}${p.hasRef?'请对准设施正面，按效果图角度拍全主体。':'请按负责人要求，拍全设施和周边环境。'}</p>`}
 <div class="take">${btn('capture',result?'重新拍照':'拍照打卡','camera','primary')}${btn('gallery','从相册选','image')}</div>
 ${project==='demo'&&(p.hasMatch||p.hasWrong)?`<div class="samples"><span>演示样例</span>${p.hasMatch?btn('sample:match','合格示例'):''}${p.hasWrong?btn('sample:wrong','错色示例'):''}</div>`:''}
 ${canEdit()?`<div class="admin-actions">${admin()&&result?`<button data-act="review">人工复核</button>`:''}<button data-act="editPoint:${p.id}">编辑点位与效果图</button>${admin()&&result?'<button data-act="clear">清除打卡</button>':''}</div>`:''}
 <p class="privacy">${icon('shield',14)}选图后自动提交，仅供项目内部使用</p></div>`,'detail')
}
function review(){
 modal('review',head('人工复核',`${selected.id} · ${h(selected.name)}　自动判定为${label[selected.automatic||selected.status]}`)+`<div class="pad">
 <label class="field">复核说明（选填）<textarea id="note" maxlength="70" placeholder="如：已现场确认色差，安排重做">${h(selected.note||'')}</textarea></label>
 <div class="take">${btn('judge:mismatch','退回整改','mismatch')}${btn('judge:done','确认完成','done','primary')}</div>
 ${btn('judge:review','标为待复核','','wide')}</div>`)
}
async function upload(file){
 if(!file)return
 const target=file.id
 let input=file.files[0]
 file.value=''
 if(!input)return
 if(target==='reference'&&!confirm('更换该点位效果图？已有照片将重新比对，原人工结论将被替换。'))return
 await processTask(async()=>{
    try{
      const bitmap=await createImageBitmap(input,{imageOrientation:'from-image'})
      const canvas=document.createElement('canvas')
      const factor=Math.min(1,1800/Math.max(bitmap.width,bitmap.height))
      canvas.width=Math.max(1,Math.round(bitmap.width*factor));canvas.height=Math.max(1,Math.round(bitmap.height*factor))
      const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close()
      input=await new Promise(r=>canvas.toBlob(r,'image/jpeg',.92))||input
    }catch{}
    if(input.size>12582912)throw Error('照片超过 12 MB，请降低分辨率后重试')
    await save(target==='reference'?'reference':'submit',{},input)
 })
}
async function save(action,extra={},body=''){
 const id=selected.id
 await api(action,{id,rev:selected.revision,person:personStorage().zdPerson||'',...extra},body)
 await sync(true)
 if(preview) URL.revokeObjectURL(preview)
 preview=!admin()&&action==='submit'?URL.createObjectURL(body):''
 previewId=points.find(p=>p.id===id).revision
 if(action==='review')await backToParent(true)
 else detail(id)
 toast(({clear:'打卡记录已清除',reference:'效果图已更新',review:'复核结果已保存'})[action]||'打卡成功，进度已更新')
}
async function processTask(work){
 if(busy)return
 busy=true
 dlg.classList.add('busy')
 try{await work()}catch(e){
    if(e.code===409&&selected){await sync(true);if(view==='review')await backToParent(true);else if(view==='detail')detail(selected.id)}
    toast(e.message||'操作失败，请重试')
 }finally{busy=false;dlg.classList.remove('busy')}
}
async function copy(text){
 try{await navigator.clipboard.writeText(text);toast('已复制')}
 catch{
    const input=document.createElement('textarea');input.value=text;(dlg.open?dlg:document.body).appendChild(input)
    input.select();const ok=document.execCommand('copy');input.remove()
    if(ok)toast('已复制');else if(hosted&&view==='connect')toast('复制失败，请让成员直接扫码接入。');else prompt('请复制以下内容',text)
 }
}

function lanPanel(){
 const d=lanData,enabled=d.enabled&&d.project===project,worker=lanTab==='worker',manager=lanTab==='manager'
 const online=hosted||d.hosted
 const overview=online?'开启后可生成师傅打卡、负责人只读和配置入口。成员扫码或打开链接即可进入本项目，邀请 8 小时后自动失效。':'开启后，手机和电脑连接同一 Wi-Fi 即可扫码。可分别生成师傅打卡、负责人只读和配置入口，8 小时后自动失效。'
 const privacy=online?'图片保存在项目服务器。只把二维码或链接发给对应项目成员，关闭接入后本次邀请随即失效。':'使用 HTTP 传输，请仅在可信网络中使用。二维码和链接仅发给项目成员。若无法连接，请检查网络隔离和电脑防火墙。'
 const enable=online?btn('startLan','开启项目邀请','phone','primary wide'):d.addresses.length?`<label class="field">电脑的局域网地址<select id="ip">${d.addresses.map(ip=>`<option>${h(ip)}</option>`).join('')}</select></label>${btn('startLan','开启局域网接入','phone','primary wide')}`:'<p class="hint">未找到局域网地址。请连接 Wi-Fi 后重新打开。</p>'
 modal('connect',head('手机接入',h(meta.name)+' · '+modeName()+(online?' · 仅限项目成员':' · 仅限可信项目内网'))+`<div class="pad">
 ${enabled?`<div class="filters"><button data-act="lanTab:worker" class="${worker?'on':''}">师傅打卡</button><button data-act="lanTab:reader" class="${lanTab==='reader'?'on':''}">负责人只读</button><button data-act="lanTab:manager" class="${manager?'on':''}">负责人配置</button></div>
 <div class="qr"><img alt="项目内部接入二维码" src="${h(d[lanTab].qr)}"><strong>${online?'':'连接同一 Wi-Fi，'}扫码${worker?'打卡':manager?'配置本项目':'查看进度'}</strong>
 <p>${worker?'可提交照片及查看效果图，不能查阅他人的照片。':manager?'仅发给项目负责人。可更改场地图、验收提示和效果图，不能调取他人的实拍照片。':'可查看进度和下载表格，不含任何照片。'}</p><small>${h(d.ip)} · 有效至 ${h(d.until.slice(5,16))}</small></div>
 <div class="take">${btn('copyLink','复制内部链接','copy','primary')}${btn('endLan','关闭接入')}</div>`:
 `<p class="help">${overview}</p>
 ${d.enabled?'<p class="hint">另一项目正在共享。继续开启将使旧二维码失效。</p>'+btn('endLan','关闭原项目接入','','wide'):''}
 ${enable}`}
 <p class="hint">${privacy}</p></div>`)
}
async function action(e){
 const el=e.target.closest('[data-act]');if(!el||busy)return
 const [act,val]=el.dataset.act.split(':')
 try{
 switch(act){
 case 'page':return await go(val==='projects'&&role==='manager'?'base':val)
 case 'up':return close()
 case 'settings':return await go('projects')
 case 'configure':return await go('base')
 case 'editPoint':return editPoint(val)
 case 'createProject':return await go('base','all','all',{creating:true})
 case 'switch':return await openProject(val,'home')
 case 'manage':return await openProject(val,'base')
 case 'plan':return await go('plan')
 case 'ready':return await go('ready')
 case 'begin':return await go('home')
 case 'projectDelete':return await deleteProject(val)
 case 'reset':return await resetDemo()
 case 'saveBase':return await saveBase(val)
 case 'loadPlan':return $('#siteFile').click()
 case 'clearPlan':return clearPlan()
 case 'bulkRef':return $('#bulkRef').click()
 case 'pdfPrev':case 'pdfNext':return await pdfStep(act==='pdfPrev'?-1:1)
 case 'markStep':return await stepJump(val)
 case 'reload':return location.reload()
 case 'choose':return choose()
 case 'point':return detail(val)
 case 'close':return close()
 case 'account':return account()
 case 'logout':return logout()
 case 'saveName':personStorage().zdPerson=$('#name').value.trim();await backToParent(true);draw();return toast('署名已保存')
 case 'stat':if(reader()){document.querySelector('.report').scrollIntoView();return}return go('list',val)
 case 'area':return go('list','all',decodeURIComponent(val))
 case 'queue':queue=val;$('.queue').outerHTML=queuePanel();return
 case 'expand':saveFrame();zoom=1;return modal('map',mapPanel(true),'bigmap')
 case 'plus':case 'minus':{
   const node=el.closest('.mapbox').querySelector('.map'),parent=node.parentNode
   const start=(parent.scrollLeft+parent.clientWidth/2)/node.clientWidth
   const top=(parent.scrollTop+parent.clientHeight/2)/node.clientHeight
   zoom=Math.max(1,Math.min(3,zoom+(act==='plus'?.5:-.5)))
   node.style.width=zoom*100+'%';parent.scrollLeft=start*node.clientWidth-parent.clientWidth/2;parent.scrollTop=top*node.clientHeight-parent.clientHeight/2;return
 }
 case 'capture':case 'gallery':case 'reference':return $('#'+act).click()
 case 'sample':return await processTask(()=>save('sample',{variant:val}))
 case 'review':return review()
 case 'judge':return await processTask(()=>save('review',{status:val,note:$('#note').value}))
 case 'clear':if(confirm('清除该点位的打卡照片与复核记录？清除后将恢复为缺项。'))await processTask(()=>save('clear'));return
 case 'copy':return await copy(brief())
 case 'print':return window.print()
 case 'connect':case 'share':lanTab=act==='share'?'reader':'worker';lanData=await api('lan');return lanPanel()
 case 'lanTab':lanTab=val;return lanPanel()
 case 'startLan':case 'endLan':
   lanData=await api('lan',{enable:act==='startLan'?1:0,...(hosted?{}:{ip:$('#ip')?.value||''})},'');await sync(true);return lanPanel()
 case 'copyLink':return await copy(lanData[lanTab].url)
 case 'zoomImg':return modal('lightbox',head(el.querySelector('img').alt)+`<button class="large" data-act="backDetail"><img src="${el.querySelector('img').src}" alt="放大查看"></button>`,'lightbox')
 case 'backDetail':return close()
 }
 }catch(err){toast(err.message)}
}
document.addEventListener('click',action)
dlg.addEventListener('cancel',e=>{e.preventDefault();close()})
dlg.addEventListener('click',e=>{if(e.target===dlg){
 const b=dlg.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)close()
}})
document.addEventListener('input',e=>{
 const t=e.target
 if(t.id==='search')search=t.value
 else if(t.id==='active')active=t.value
 else if(t.id==='area')area=t.value
 else return
 t.closest('.list-card').querySelector('.results').innerHTML=listRows()
})
document.addEventListener('change',e=>{if(['gallery','capture','reference'].includes(e.target.id))upload(e.target)})
async function start(){
 let invite=location.hash.slice(1)
 if(invite)history.replaceState({},'',location.pathname)
 try{
  await readDeployment()
  if(invite){
   try{
    await api('join',{},'',{'X-Invite':invite})
   }catch(e){
    if(hosted)return loginScreen('无法加入项目，请检查网络或向负责人索取新的二维码。')
    throw e
   }finally{invite=''}
   if(hosted){
    sessionStorage.removeItem('zdPerson')
    sessionChannel?.postMessage('changed')
   }
  }
  try{await sync(true)}catch(e){if(e.code!==400||project==='demo')throw e;project=localStorage.zdProject='demo';await sync(true)}
  if(role==='worker')page='list'
  if(role==='manager')page='ready'
  initTrail()
  draw()
  setInterval(async()=>{
    if(document.hidden||busy||moving||leavingSession)return
    const editing=document.activeElement?.id==='search'||(isConfig()&&canEdit())
    try{
      // While editing, only check the session. Preserve the form and its draft.
      if(!editing)await sync()
      else if(hosted&&(await api('state')).role!==role)leaveSession()
    }catch(e){if(e.code===401&&!hosted)failed(e.message);else $('#offline')?.removeAttribute('hidden')}
  },4000)
 }catch(e){
  if(hosted&&e.code===401)return loginScreen()
  failed(e.code?e.message:'无法连接项目服务，请稍后重试。')
 }
}
window.addEventListener('DOMContentLoaded',start)
// Opening another invitation in the same tab only changes the URL fragment.
window.addEventListener('hashchange',()=>{if(location.hash)location.reload()})
window.addEventListener('pageshow',e=>{if(e.persisted&&hosted)location.reload()})

