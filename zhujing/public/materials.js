/* Project-local materials and attached consumables share one cost calculation. */
(()=>{
'use strict'
const Z=window.ZD
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const round=n=>Math.round(n*100)/100
function rows(p){
 const refs=p.points.map((item,i)=>({item,owner:item,index:i,sub:-1}))
 p.points.forEach((owner,i)=>(owner.extras||[]).forEach((item,j)=>refs.push({item,owner,index:i,sub:j})))
 return refs
}
const key=item=>JSON.stringify([item.name.trim(),item.unit.trim()])
const textField=(index,code,item,k,label,max)=>`<input data-index="${index}" data-key="${k}" value="${esc(item[k])}" title="${esc(item[k])}" maxlength="${max}" aria-label="${esc(code)} ${label}" required>`
function table(p,q){
 const refs=rows(p)
 const lines=q.rows.map((r,i)=>{
  const {item,owner,sub}=refs[i],extra=sub>=0
  const control=(op,name)=>`<button class="link" type="button" data-do="material:${op}:${i}" aria-label="${esc(r.id)} ${name}">${name}</button>`
  return `<tr class="${extra?'matSub':''}"><td><div class="matName"><span class="no">${esc(r.id)}</span>${textField(i,r.id,item,'name','物料名称',42)}</div>
    <div class="matActions">${control('edit','编辑')}${extra?'':control('attach','加附属')}${control('remove','移除')}</div></td>
    <td><span class="matSize" title="${esc(r.spec)}">${extra?'随点位 '+esc(owner.id):[item.w,item.d,item.h].join(' × ')+' m'}</span>
    ${item.spec?`<small class="matDetail" title="${esc(item.spec)}">${esc(item.spec)}</small>`:''}
    ${textField(i,r.id,item,'material','材质',110)}</td>
    <td><input type="number" min="1" max="5000" step="1" value="${item.qty}" data-index="${i}" data-key="qty" aria-label="${esc(r.id)} 数量" required> ${esc(item.unit)}</td>
    <td><input type="number" min="0" max="999999" step=".01" class="${item.unitPrice===0?'matMissing':''}" value="${item.unitPrice}" data-index="${i}" data-key="unitPrice" aria-label="${esc(r.id)} 单价" required></td>
    <td id="amt${i}">${Z.money(r.amount)}</td></tr>`
 })
 // Keep attached rows immediately below their point while preserving stable quote indices.
 const group=new Map()
 refs.forEach((ref,i)=>{if(ref.sub===-1)group.set(ref.owner,[lines[i]]);else group.get(ref.owner).push(lines[i])})
 return `<div class="scroll"><table class="matTable"><thead><tr>
   <th>点位 / 物料</th><th>尺寸 · 材质与规格</th><th>数量</th><th>单价（元）</th><th>小计（元）</th>
   </tr></thead><tbody>${[...group.values()].map(g=>g.join('')).join('')}</tbody></table></div>
   <div class="matFoot">「加附属」用于挂在本点位的耗材或服务，单独计价。橙框标出零单价，请核对。<span class="touchHelp">左右滑动查看单价与小计。</span></div>`
}
function customGroups(p){
 const map=new Map()
 function group(item){
  const k=key(item)
  if(!map.has(k))map.set(k,{item,list:[],saved:null})
  return map.get(k)
 }
 for(const m of p.materials||[])group(m).saved=m
 for(const r of rows(p))if(r.item.kind==='custom'||r.sub>=0)group(r.item).list.push(r.item)
 return [...map.values()]
}
function rateTable(p,number){
 const base=Object.entries(Z.catalog).filter(([k])=>k!=='custom').map(([k,v])=>
  `<div class="rate"><div><strong>${esc(v[0])}</strong><small>${esc(v[6])}</small></div>${number(k,'元 / '+v[4],p.pricing[k]??v[5],0,999999)}</div>`).join('')
 const custom=customGroups(p).map(({item,saved,list},i)=>{
  const prices=new Set(list.map(e=>e.unitPrice))
  if(saved)prices.add(saved.unitPrice)
  const value=prices.size>1?'':item.unitPrice
  return `<div class="rate"><div><strong>${esc(item.name)}</strong>
   <small>${esc(item.material)}${list.length?' · '+list.length+' 行使用':''}</small>
   ${prices.size>1?'<small class="warning">有不同单价，留空保留各行价格</small>':''}
   ${saved?`<label class="matCheck"><input type="checkbox" name="forget${i}"> 从复用列表移除</label>`:''}</div>
   <label class="field"><span>元 / ${esc(item.unit)}</span><input type="number" name="mat${i}" min="0" max="999999" step=".01" value="${value}" ${prices.size>1?'placeholder="多种单价"':'required'}></label></div>`
 }).join('')
 return `<div class="rateGrid">${base}</div>${custom?`<h2 class="matRateHeading">自建与附属物料</h2><p class="help">按名称和单位归类。移除复用条目不会删除项目里的物料。</p><div class="rateGrid">${custom}</div>`:''}`
}
function applyRates(p,form){
 const data=new FormData(form)
 for(const k of Object.keys(Z.catalog)){
  if(k==='custom'||!data.has(k))continue
  const v=+data.get(k)
  if(v!==(p.pricing[k]??Z.catalog[k][5])){
   p.pricing[k]=v
   for(const z of p.points)if(z.kind===k)z.unitPrice=v
  }
 }
 customGroups(p).forEach(({list,saved},i)=>{
  const el=form.elements.namedItem('mat'+i)
  if(el.value!==''&&(el.defaultValue===''||+el.value!==+el.defaultValue)){
   if(saved)saved.unitPrice=+el.value
   for(const item of list)item.unitPrice=+el.value
  }
  if(data.has('forget'+i))p.materials=p.materials.filter(m=>m!==saved)
 })
}
function newPoint(p,values){
 const z=Object.assign(Z.makePoint('custom',p),values)
 const n=Math.max(0,...p.points.map(o=>parseInt(o.id,10)||0))+1
 Object.assign(z,{id:String(n).padStart(2,'0'),x:.2,y:.2})
 // Existing points and no-build regions are fixed when positioning a new item.
 Z.placeClear({...p,points:[z],blocks:[...p.blocks,...p.points]})
 p.points.push(z)
 return z
}
function saveTemplate(p,values,extra){
 const data={...values,extra}
 p.materials=p.materials||[]
 const i=p.materials.findIndex(m=>key(m)===key(data))
 if(i===-1)p.materials.push(data)
 else p.materials[i]=data
}
function action(p,op,index,ui){
 const {popup,modal,btn,toast,changed,render}=ui
 const ref=rows(p)[index]
 if(!ref&&op!=='new')return
 if(op==='remove'){
  const deps=ref.sub<0?(ref.item.extras||[]).length:0
  const note=ref.sub>=0?'只移除这行附属物料，主点位继续保留。':('点位图和报价将同步移除这个点位。'+(deps?'同时移除 '+deps+' 行附属物料。':''))
  popup('确认移除物料？',`<div class="removalInfo"><strong>${esc(ref.item.name)}</strong><p>${note}</p></div><div class="row removalActions">${btn('close','取消')}<button class="btn confirmRemoval" id="matRemove">确认移除</button></div>`)
  modal.querySelector('#matRemove').onclick=()=>{
   if(ref.sub<0)p.points.splice(ref.index,1)
   else ref.owner.extras.splice(ref.sub,1)
   commit('已移除并重算报价')
  }
  return
 }
 const editing=op==='edit',existing=editing?ref.item:null
 const base=Z.makePoint('custom',p)
 let extra=editing?ref.sub>=0:op==='attach'
 const candidates=p.points.map((pt,i)=>({pt,i})).filter(o=>o.pt!==existing)
 const fixed=editing&&ref.sub<0&&(existing.kind!=='custom'||existing.extras?.length)
 const templates=p.materials||[]
 const input=(k,label,max,def='',req=false)=>`<label class="field"><span>${label}</span><input name="${k}" type="text" maxlength="${max}" value="${esc(existing?.[k]??def)}" ${req?'required':''}></label>`
 const number=(k,label,min,max,def,step='.01')=>`<label class="field"><span>${label}</span><input name="${k}" type="number" min="${min}" max="${max}" step="${step}" value="${existing?.[k]??def}" required></label>`
 popup(editing?'编辑物料 · '+esc(ref.owner.id):extra?'添加附属物料':'自建物料',`<form id="matForm">
  ${templates.length&&!editing?`<label class="field"><span>从自建价格表复用</span><select name="reuse"><option value="">新建空白条目</option>${templates.map((v,i)=>`<option value="${i}">${esc(v.name)}　${Z.money(v.unitPrice)} / ${esc(v.unit)}</option>`).join('')}</select></label>`:''}
  <div class="matMode" role="group" aria-label="布置方式"><button type="button" value="point">独立点位</button><button type="button" value="extra" ${!candidates.length||fixed?'disabled':''}>附属物料</button></div>
  <p class="help" id="matInfo"></p>
  <label class="field" id="matParent"><span>归属点位</span><select name="owner">${candidates.map(({pt,i})=>`<option value="${i}" ${ref?.index===i?'selected':''}>${esc(pt.id)} · ${esc(pt.name)}</option>`).join('')}</select></label>
  <div class="matNameRow">${input('name','物料名称 *',42,'',true)}${input('unit','计价单位 *',6,base.unit,true)}</div>
  <div class="fields three" id="matSize">${number('w','占地宽 (m)',.01,100,base.w)}${number('d','进深 (m)',.01,100,base.d)}${number('h','总高 (m)',.01,40,base.h)}</div>
  <div class="fields">${input('material','材质 / 工艺 *',110,'',true)}${input('spec','规格说明',70)}</div>
  <div class="fields three">${number('qty','数量 *',1,5000,1,1)}${number('unitPrice','单价 (元) *',0,999999,0)}<div class="field"><span>小计</span><output id="matSum"></output></div></div>
  ${input('note','制作及验收说明',200)}
  ${!existing||existing.kind==='custom'||extra?`<label class="matCheck"><input type="checkbox" name="remember" ${editing?'':'checked'}> 保存到自建价格表，更新同名同单位条目</label>`:''}
  <div class="row matSubmit">${btn('close','取消')}<button class="btn primary" type="submit">${editing?'保存修改':'添加到清单'}</button></div>
 </form>`)
 const form=modal.querySelector('#matForm')
 const field=name=>form.elements.namedItem(name)
 const setMode=asExtra=>{
  extra=Boolean(asExtra&&!fixed&&candidates.length)
  form.querySelector('#matParent').hidden=!extra
  form.querySelector('#matSize').hidden=extra
  for(const n of ['w','d','h'])field(n).disabled=extra
  form.querySelector('#matInfo').textContent=extra?'随选定点位交付，单独计价，不另占地。':(existing&&ref.sub<0?'尺寸按整体占地填写，修改后请核对点位图。':'自动安排空位。尺寸按整组占地填写，必要时在点位图中调整。')
  for(const b of form.querySelectorAll('.matMode button'))b.setAttribute('aria-pressed',String(extra===(b.value==='extra')))
 }
 for(const b of form.querySelectorAll('.matMode button'))b.onclick=()=>setMode(b.value==='extra')
 const updateSum=()=>form.querySelector('#matSum').textContent=Z.money(round(+field('unitPrice').value*+field('qty').value))
 form.oninput=updateSum
 if(field('reuse'))field('reuse').onchange=()=>{
  const t=templates[field('reuse').value]
  if(!t){form.reset();setMode(op==='attach')}
  else{
   for(const k of ['name','material','unit','qty','unitPrice','spec','note','w','d','h'])field(k).value=t[k]??base[k]??''
   setMode(op==='attach'||t.extra)
  }
  updateSum()
 }
 setMode(extra);updateSum()
 field('name').focus({preventScroll:true})
 form.onsubmit=e=>{
  e.preventDefault()
  const values={}
  for(const k of ['name','unit','material','spec','note']){
   values[k]=field(k).value.trim()
   if(field(k).required&&!values[k]){field(k).focus();return toast('请补全名称、单位和材质')}
  }
  for(const k of extra?['qty','unitPrice']:['qty','unitPrice','w','d','h'])values[k]=+field(k).value
  if(!editing&&rows(p).length>=500)return toast('物料清单最多 500 行')
  if(!extra&&(!editing||ref.sub>=0)&&p.points.length>=200)return toast('单个项目最多 200 个点位')
  const parent=extra?p.points[+field('owner').value]:null
  if(extra&&!parent)return toast('请选择归属点位')
  if(field('remember')?.checked)saveTemplate(p,values,extra)
  if(editing&&ref.sub>=0)ref.owner.extras.splice(ref.sub,1)
  if(extra){
   if(editing&&ref.sub<0)p.points.splice(ref.index,1)
   parent.extras=parent.extras||[]
   parent.extras.splice(editing&&ref.owner===parent?ref.sub:parent.extras.length,0,values)
  }else if(editing&&ref.sub<0)Object.assign(existing,values)
  else newPoint(p,values)
  commit(Z.validate(p).length?'已更新清单，请核对点位图':editing?'已保存修改并重算报价':extra?'已添加附属物料':'已添加物料并安排点位')
 }
 function commit(message){
  const offset=document.querySelector('.matTable')?.parentElement.scrollLeft||0
  modal.close()
  const pending=changed()
  render()
  const scroll=document.querySelector('.matTable')?.parentElement
  if(scroll)scroll.scrollLeft=offset
  pending.then(()=>toast(message)).catch(()=>{})
 }
}
window.ZMaterials={rows,table,rateTable,applyRates,action,newPoint}
})()

