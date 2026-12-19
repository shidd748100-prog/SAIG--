/* 本机策划。资料数量优先，估计尺寸和价格必须经人工复核。 */
(()=>{
'use strict'
const Z=window.ZD
const round=v=>Math.round(v*100)/100
const range=(n,a,b,d)=>Number.isFinite(+n)&&+n>=a&&+n<=b?round(+n):d
const clean=(s,l=42)=>String(s??'').trim().slice(0,l)
const dims=['width','depth','height']
function layout(p){
 const spec=p.imported,items=spec?.items||[]
 Z.layout(p)
 if(!items.length)return
 const base=p.points.slice()
 p.points=[]
 const counts={}
 for(const t of items)counts[t.kind]=(counts[t.kind]||0)+1
 const seen={}
 for(const [i,t] of items.entries()){
  const k=Object.hasOwn(Z.catalog,t.kind)?t.kind:'custom'
  const recipe=Z.makePoint(k,p),matches=base.filter(b=>b.kind===k)
  const qty=range(t.qty,1,5000,1)
  const options=counts[k]>1?[matches[seen[k]||0]].filter(Boolean):matches
  seen[k]=(seen[k]||0)+1
  const groups=Math.min(qty,Math.max(1,options.length))
  for(let j=0;j<groups;j++){
   const old=options[j],z=old?{...old}:{...recipe,x:p.width*.63,y:p.depth*.84}
   z.qty=Math.floor(qty/groups)+(j<qty%groups?1:0)
   z.name=clean(t.name||recipe.name,36)+(groups>1?' '+(j+1):'')
   z.unit=clean(t.unit,8)||recipe.unit
   z.material=clean(t.material,110)||recipe.material
   z.unitPrice=range(t.unitPrice,0,999999,recipe.unitPrice)
   z.sourceIndex=i
   z.note=clean(t.note||(['booth','chairs'].includes(k)?'整组占地，按实际数量验收。':''),200)
   if(k!=='chairs'||z.qty===1){
    z.w=range(t.w,.01,100,z.w)*(k==='booth'&&t.w?z.qty:1)
    z.d=range(t.d,.01,100,z.d)
   }
   z.h=range(t.h,.01,60,z.h)
   if(k==='stage')z.x=(p.width-z.w)/2
   if(!old&&k==='chairs'){z.w=Math.min(p.width*.85,Math.ceil(Math.sqrt(qty))*.6);z.d=Math.ceil(qty/Math.max(1,Math.floor(z.w/.52)))*.9}
   if(!old&&k==='booth'&&!t.w)z.w=3*z.qty
   if(!old&&k==='custom'&&/留言|纪念|礼品/.test(t.name)){z.x=p.width*.62;z.y=p.depth-z.d-.55}
   if(!old&&k==='desk')z.x=p.width*.12
   if(z.qty>1&&k!=='chairs'&&k!=='booth'&&t.w)z.w*=z.qty
   z.x=round(Math.max(0,Math.min(z.x,p.width-z.w)));z.y=round(Math.max(0,Math.min(z.y,p.depth-z.d)))
   Z.add(p,k,z.x,z.y,{...z,id:String(p.points.length+1).padStart(2,'0')})
  }
 }
 // A brief with a single known item and no detailed bill is actionable too.
 if(items.length===1&&!/物料清单|仅需|只需|仅限|仅布置|物料明细/.test(spec.textHint)){
  for(const z of base)if(!items.some(t=>t.kind===z.kind))Z.add(p,z.kind,z.x,z.y,{...z,proposed:true})
 }
 Z.placeClear(p);Z.describe(p)
 const tags=p.points.filter(z=>z.kind==='custom')
 if(tags.length)p.scheme+='\n互动安排｜'+tags.map(z=>z.id+' 号'+z.name+'设在'+(z.y>p.depth*.68?'入口一侧':z.y<p.depth*.34?'场地前区':'场地中区')+'，安排专人引导，避免等候人群占用主通道。').join('')
 p.scheme+='\n执行节奏｜建议开场前 90 分钟核对点位及物料，前 45 分钟完成'+(p.points.some(z=>z.kind==='sound')?'音响联调与走台':'摊位检查和动线巡查')+'，前 20 分钟开放签到。散场后按编号清点回收。'
}
async function prepare(t,r,filename,request,progress){
 const f=r.fields||{},notes=[...(r.warnings||[])],missing=[]
 const text=String(r.text||'')
 if(!text.trim())throw Error('未读到活动要求，请确认文字层或补充本机中文 OCR。')
 const fields=['name','client','date','venue','env','type','theme','slogan','brief']
 for(const k of fields)if(f[k])t[k]=clean(f[k],k==='brief'?500:k==='venue'?52:42)
 if(!Z.colors[t.theme])t.theme='ocean'
 if(!t.name)t.name=clean(filename.replace(/\.\w+$/,''))||'待命名活动'
 if(!t.venue)t.venue='待确认场地'
 if(!t.brief)t.brief=clean(text,400)
 for(const [k,lo,hi,label] of [['width',8,100,'场地宽度'],['depth',8,100,'场地进深'],['height',2.8,40,'场地净高'],['guests',1,2000,'来宾人数'],['budget',0,99999999,'预算'],['taxRate',0,100,'税率'],['serviceRate',0,100,'服务费率']]){
  const val=range(f[k],lo,hi,null)
  if(val==null){if(!['serviceRate','taxRate'].includes(k))missing.push(label);if(k==='budget')t.budget=0}
  else t[k]=val
 }
 t.guests=Math.round(t.guests)
 if(!f.venue)missing.push('场地名称')
 if(Math.max(t.width/t.depth,t.depth/t.width)>4)throw Error('场地宽深比超过 4∶1，请按区域分别导入需求。')
 const items=(r.items||[]).slice(0,150)
 if(!items.length)notes.push('未识别出明确的物料行，按活动类型与需求建议配置。')
 if(r.items?.length>150)notes.push('仅处理前 150 条物料，请按区域分项目。')
 for(const row of items){
  if(!Number.isInteger(+row.qty)||row.qty<1||row.qty>5000){notes.push(row.name+' 数量需核对，初稿按 1 项布置。');row.qty=1}
 }
 const intake=t.intake={docs:[{name:filename,text:text.slice(0,90000)}],text:'',photos:(r.photos||[]).slice(0,4).map((src,j)=>({id:crypto.randomUUID(),name:'文档照片 '+(j+1),src,turn:0})),drawing:r.drawing||'',explicit:true,fields:dims.filter(k=>f[k]),needs:false,prefer:true}
 t.photo=intake.photos[0]?.src||'';t.plan=''
 t.imported={filename,items,missing,notes,textHint:text.slice(0,800),fields:f,constraints:r.constraints||[],evidence:r.evidence||{},pages:r.pageCount,planPage:r.planPage,ocrPages:r.ocrPages}
 let m
 try{
  progress('提取场地边界与固定设施')
  const scan=await request('survey/compile',{drawing:intake.drawing,text:text.slice(0,90000),width:t.width,depth:t.depth,height:t.height,photos:[],explicit:true,fields:intake.fields,manual:true,prefer:false})
  if(ZDraft.validate(scan.model).length)throw Error('图纸轮廓需要人工修正')
  m=scan.model
  for(const k of dims)t[k]=m[k]
  t.survey=scan
  t.plan=(await ZDraft.draw(m,1800,true)).toDataURL('image/png')
  t.blocks=m.features.map((z,i)=>({...z,surveyIndex:i})).filter(z=>z.kind!=='window')
  notes.push(...scan.warnings)
 }catch(e){
  notes.push(e.message+'。已按宽深生成初稿，请回到场地资料校正。')
  t.plan=intake.drawing;t.blocks=[]
 }
 progress('安排活动动线、核对数量与报价')
 layout(t)
 return t
}
function checks(p){
 const notes=[],q=Z.quote(p),r=p.imported
 if(r){
  if(r.missing.length)notes.push('初次导入时缺少或超范围的字段：'+r.missing.join('、')+'。请核对当前值。')
  notes.push(...r.notes)
  if(r.items.some(t=>t.unitPrice==null))notes.push('未明确单价的物料采用本机价格表。')
  if(r.items.some(t=>!t.w||!t.d||!t.h))notes.push('部分物料未提供完整尺寸，已按类别或组内数量估算占地。')
  for(const [index,item] of r.items.entries()){
   const n=p.points.filter(v=>v.sourceIndex===index).reduce((a,b)=>a+b.qty,0)
   if(n!==item.qty)notes.push(item.name+' 原需求 '+item.qty+'，当前关联数量 '+n+'。')
  }
 }
 if(q.rows.some(z=>!z.unitPrice))notes.push('有单价为零的物料，请核实是否赠送或待询价。')
 if(p.budget&&q.total>p.budget)notes.push('超出预算 '+Z.money(q.total-p.budget)+'，请确认调整方案或预算。')
 return [...new Set(notes)]
}
async function handoff(p){
 if(!p.approval?.confirmedAt||Z.validate(p).length)throw Error('请先完成方案复核。')
 // Draw from project geometry alone so raw site images and client documents stay local.
 const map=await ZPlan.draw({...p,plan:''},2100)
 const c=document.createElement('canvas'),s=map.width/1200
 const k=1860/Math.max(p.width,p.depth);c.width=Math.round(k*p.width);c.height=Math.round(k*p.depth)
 const ctx=c.getContext('2d');ctx.fillStyle='#152339';ctx.fillRect(0,0,c.width,c.height)
 ctx.drawImage(map,79*s,68*s,1042*s,1042*s*p.depth/p.width,0,0,c.width,c.height)
 return {format:'zhujing.zhudian',version:1,confirmedAt:p.approval.confirmedAt,project:{name:p.name,venue:p.venue,date:p.date,width:p.width,depth:p.depth},plan:c.toDataURL('image/png'),points:p.points.map(z=>{
 const {id,name,x,y,w,d,h,qty,unit,material}=z
 const area=(y+d/2<p.depth*.33?'前区':y+d/2>p.depth*.68?'入口区':'中区')+(x+w/2<p.width*.35?' · 左侧':x+w/2>p.width*.65?' · 右侧':' · 中部')
 const parts=(z.extras||[]).map(a=>a.name+' × '+a.qty+a.unit)
 const hint=clean((parts.length?'附属物料 '+parts.join('、')+'。':'')+'请核对摆放位置、数量和材质，拍摄完整正面及周边环境。',390)
 return {id,name,x,y,w,d,h,qty,unit,material,note:clean([z.spec,z.note].filter(Boolean).join('。'),230),area,hint}
 })}
}
window.ZPlanning={layout,prepare,checks,handoff}
})()
