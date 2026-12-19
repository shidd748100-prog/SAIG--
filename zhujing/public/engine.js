/* 筑景 · 约束布置与按分计价，坐标为米。 */
(function(){
'use strict'
const colors={ocean:['深海蓝','#558dff','#6656ec','电光蓝与银白呼应水面波纹，主舞台以横向光带延展空间。'],sunset:['橘子日落','#ff843d','#f5be5e','以橘色和暖黄作视觉线索，搭配木色、棉布与花艺。'],jade:['林间绿','#20ae85','#89ce89','以深浅绿叠出层次，搭配叶形图案、原木及暖白灯。'],iris:['鸢尾紫','#a074fa','#e978a8','用紫色到玫红的渐变串联入口、合影区与舞台。']}
const catalog={
 stage:['主舞台',10,3.2,4,'套',21600,'钢架台体、防滑面层、LED 主屏及基础灯光'],
 chairs:['观众座椅',4.8,4.5,0.86,'把',42,'金属框软包会议椅'],
 booth:['市集摊位',3,2.6,2.8,'个',1450,'木纹框架、防泼水篷布、陈列台'],
 desk:['签到台',2.4,0.75,1,'套',1280,'木作台体、哑光覆膜画面'],
 wall:['合影背板',4,0.65,2.6,'套',2800,'铝合金框架、阻燃喷绘布'],
 arch:['入口门楼',4.5,0.9,3.2,'套',3850,'桁架、双面喷绘、底座配重'],
 sign:['导视立牌',0.8,0.48,1.8,'个',320,'铝型材、双面写真及底座'],
 plant:['主题花箱',1.2,0.65,0.85,'组',630,'组合花艺、木质花箱'],
 sound:['扩声音箱',0.8,0.85,2.2,'套',1480,'全频音箱、支架与配线'],
 custom:['自定义物料',1,.8,1,'件',0,'待核对材质'],
 table:['茶歇台',2.6,0.8,0.96,'套',890,'木纹折叠桌、布艺桌裙']
}
const rnd=n=>Math.round((n+Number.EPSILON)*100)/100
const money=n=>Number(n).toLocaleString('zh-CN',{style:'currency',currency:'CNY',minimumFractionDigits:2})
function rates(){return Object.fromEntries(Object.entries(catalog).map(([k,v])=>[k,v[5]]))}
function makePoint(kind,p){
 const [name,w,d,h,unit,base,material]=catalog[kind]
 return {kind,name,w,d,h,unit,material,qty:1,unitPrice:p.pricing?.[kind]??base,note:''}
}
function add(p,k,x,y,extra={}){
 const z={...makePoint(k,p),...extra,x:rnd(x),y:rnd(y),id:String(p.points.length+1).padStart(2,'0')}
 for(const n of ['w','d','h'])z[n]=rnd(z[n])
 p.points.push(z);return z
}
function overlaps(a,b,buffer=0){return a.x+a.w>b.x+0.00001-buffer&&a.y+a.d>b.y+0.00001-buffer&&b.x+b.w>a.x+0.00001-buffer&&b.y+b.d>a.y+0.00001-buffer}
// For a simple polygon, a rectangular footprint is contained if its centre is
// interior and no boundary segment enters its open interior. Unlike a four-corner
// test this catches a narrow notch, even one aligned with the rectangle's edges.
function containsRect(boundary,r){
 const eps=1e-7,x0=r.x+eps,x1=r.x+r.w-eps,y0=r.y+eps,y1=r.y+r.d-eps
 if(x1<=x0||y1<=y0||!Array.isArray(boundary)||boundary.length<3)return false
 const x=(x0+x1)/2,y=(y0+y1)/2
 let inside=false
 for(let i=0,j=boundary.length-1;i<boundary.length;j=i++){
  const [a,b]=boundary[j],[c,d]=boundary[i]
  if((b>y)!==(d>y)&&x<a+(c-a)*(y-b)/(d-b))inside=!inside
  if(Math.max(a,c)<=x0||Math.min(a,c)>=x1||Math.max(b,d)<=y0||Math.min(b,d)>=y1)continue
  const dx=c-a,dy=d-b
  if(Math.abs(dx)<eps||Math.abs(dy)<eps)return false
  const u=(x0-a)/dx,v=(x1-a)/dx,s=(y0-b)/dy,t=(y1-b)/dy
  if(Math.max(0,Math.min(u,v),Math.min(s,t))<Math.min(1,Math.max(u,v),Math.max(s,t)))return false
 }
 return inside
}
function archDoor(p,z,b){
 return z.kind==='arch'&&Number.isInteger(b.surveyIndex)&&p.survey?.model?.features?.[b.surveyIndex]?.kind==='door'
}
// Try coordinates adjacent to every wall/obstacle first, then sample the interior
// of sloped rooms. No proposal is accepted on the basis of sampling alone.
function surveyPosition(p,z,occupied=[...p.blocks,...p.points]){
 const model=p.survey?.model
 if(!model||!Array.isArray(model.boundary)||model.boundary.length<3)return null
 const maxX=p.width-z.w,maxY=p.depth-z.d
 if(maxX<0||maxY<0)return null
 const avoid=occupied.filter(b=>!archDoor(p,z,b))
 let x0=z.x??.2,y0=z.y??.2
 if(z.kind==='arch'){
  const doors=(model.features||[]).filter(f=>f.kind==='door')
  const main=doors.find(f=>/主入口|主门|正门/.test(f.name))||doors[0]
  if(main){
   x0=rnd(Math.min(maxX,Math.max(0,main.x+(main.w-z.w)/2)))
   y0=rnd(Math.min(maxY,Math.max(0,main.y+(main.d-z.d)/2)))
  }
 }
 const candidate={x:0,y:0,w:z.w,d:z.d}
 function fits(x,y,gap){
  if(x<0||y<0||x>maxX+.000001||y>maxY+.000001)return false
  candidate.x=x;candidate.y=y
  return !avoid.some(b=>overlaps(candidate,b,gap))&&containsRect(model.boundary,candidate)
 }
 if(fits(x0,y0,0))return {x:x0,y:y0}
 const axis=(a,max,anchor)=>Array.from(new Set(a.map(rnd))).filter(v=>v>=0&&v<=max+.00001).sort((u,v)=>Math.abs(u-anchor)-Math.abs(v-anchor))
 const sloped=model.boundary.some(([x,y],i,b)=>x!==b[(i+1)%b.length][0]&&y!==b[(i+1)%b.length][1])
 for(const gap of [.08,0]){
  const xs=[x0,gap,maxX-gap],ys=[y0,gap,maxY-gap]
  for(const b of avoid){
   xs.push(b.x+b.w+gap,b.x-z.w-gap);ys.push(b.y+b.d+gap,b.y-z.d-gap)
  }
  for(const [x,y] of model.boundary){
   xs.push(x+gap,x-z.w-gap);ys.push(y+gap,y-z.d-gap)
  }
  if(sloped)for(let i=1;i<36;i++){xs.push(maxX*i/36);ys.push(maxY*i/36)}
  const X=axis(xs,maxX,x0),Y=axis(ys,maxY,y0)
  let best=Infinity,found
  for(const y of Y){
   const dy=(y-y0)**2
   if(dy>=best)break
   for(const x of X){
    const cost=(x-x0)**2+dy
    if(cost>=best)break
    if(fits(x,y,gap)){best=cost;found={x,y};break}
   }
  }
  if(found)return found
 }
 return null
}
function validate(p){
 const errors=[],fail=(a,message,b)=>errors.push({ids:b?[a.id,b.id]:[a.id],message:a.id+' '+a.name+' · '+message})
 if(!p.points.length)errors.push({ids:[],message:'请添加至少一个点位'})
 if(p.points.length>200)errors.push({ids:[],message:'单个方案最多支持 200 个点位'})
 if(p.points.reduce((n,z)=>n+1+(z.extras?.length||0),0)>500)errors.push({ids:[],message:'合计最多支持 500 行物料'})
 const survey=p.survey?.model
 if(survey&&(!Array.isArray(survey.boundary)||survey.boundary.length<3))
  errors.push({ids:[],message:'请返回场地与需求，使用“编辑底图”确认边界'})
 const all=[...p.points,...p.blocks.map((b,i)=>({...b,id:'B'+(i+1),name:b.name||'禁布区',block:true}))]
 all.forEach((a,i)=>{
  if(!a.block){
   if(!a.name?.trim()||!a.material?.trim()||!a.unit?.trim())fail(a,'请填写名称、材质与计价单位')
   if(!Number.isInteger(a.qty)||a.qty<1||a.qty>5000||!Number.isFinite(a.unitPrice)||a.unitPrice<0||a.unitPrice>999999)fail(a,'数量或单价超出范围')
   if(!Number.isFinite(a.h)||a.h<=0||a.h>p.height)fail(a,'高度须大于 0 且不超过净高 '+p.height+' m')
   for(const e of a.extras||[]){
    if(!e.name?.trim()||!e.material?.trim()||!e.unit?.trim())fail(a,'请补全附属物料名称、材质与单位')
    if(!Number.isInteger(e.qty)||e.qty<1||e.qty>5000||!Number.isFinite(e.unitPrice)||e.unitPrice<0||e.unitPrice>999999)fail(a,'附属物料数量或单价超出范围')
   }
   if(a.kind==='chairs'&&Math.floor((a.w+.001)/.52)*Math.floor((a.d+.001)/.82)<a.qty)fail(a,'座椅区域容纳不下 '+a.qty+' 把椅子，请扩大占地或减少数量')
   if(a.kind==='booth'&&a.w/a.qty<1.45)fail(a,'单个摊位净宽不足 1.45 m')
  }
  if(![a.x,a.y,a.w,a.d].every(Number.isFinite)||a.w<=0||a.d<=0||a.x<0||a.y<0||a.x+a.w>p.width+0.00001||a.y+a.d>p.depth+0.00001)fail(a,'占地超出场地边界')
  else if(survey&&!a.block&&!containsRect(survey.boundary,a))fail(a,'占地越过已确认的场地轮廓，请移回蓝色边界内')
  for(const b of all.slice(i+1))if(!(a.block&&b.block)&&!archDoor(p,a,b)&&overlaps(a,b))fail(a,'与 '+b.id+' '+b.name+' 重叠',b)
 })
 return errors
}
function quote(p){
 const row=(z,id,spec)=>({id,name:z.name,material:z.material,qty:z.qty,unit:z.unit,unitPrice:z.unitPrice,amount:Math.round(z.unitPrice*100)*z.qty/100,spec,note:z.note||''})
 const rows=p.points.map(z=>row(z,z.id,[z.w,z.d,z.h].join(' × ')+' m'+(z.spec?' · '+z.spec:'')))
 // All main points stay in their original order. Sub-items share a physical location.
 for(const z of p.points)(z.extras||[]).forEach((e,j)=>rows.push({...row(e,z.id+'-'+(j+1),e.spec||'随点位'),parentId:z.id}))
 const sum=rows.reduce((v,r)=>v+Math.round(r.amount*100),0),serviceRate=p.serviceRate??0,taxRate=p.taxRate??0
 // Apply basis points to integer cents without multiplying two large numbers together.
 const charge=(value,percent)=>{
  const rate=Math.round(percent*100)
  return Math.floor(value/10000)*rate+Math.round(value%10000*rate/10000)
 }
 const fee=charge(sum,serviceRate),tax=charge(sum+fee,taxRate)
 return {rows,subtotal:sum/100,serviceRate,taxRate,service:fee/100,tax:tax/100,total:(sum+fee+tax)/100}
}
// Interpret common Chinese brief conventions locally. Only attach a number to a named item.
const terms={
 stage:'主舞台|舞台|主席台',seat:'观众座椅|观众席|观众座位|座椅|椅子|座位|坐席|座席|排椅|会议椅|席位',
 market:'市集摊位|摊位|展位|摊点|市集摊|展台|市集',tea:'茶歇台|茶歇区|茶歇|餐饮|饮品|咖啡|茶点',
 arch:'门楼|拱门|门头|入口门',wall:'合影|背景板|背景墙|背板|打卡墙|拍照墙',
 plant:'花艺|花箱|绿植|鲜花|花卉',desk:'签到|接待台|接待区|接待|登记台',sound:'音箱|音响|扩声',sign:'立牌|引导牌|导视|指示牌'
}
function parseBrief(text){
 const t=String(text||'').normalize('NFKC').replace(/[\n\r]/g,'。').replace(/\s+/g,' ')
  .replace(/(?:不需要|无需|不用|不要|不再|不必|取消|不)\s*(?:设置|布置|摆放|安排|提供|配备|搭建|增设|保留|配置)/g,'无需')
 const want={}
 const negative=/(?:不需要|不设置|不安排|不保留|不布置|不含|无需|不用|不设|不要|不做|取消|去掉|省去|不配|不搭|不摆|不提供|没有|无须|无(?!线|障碍|限制|人机|纸化|人值守|缝|边界|损))/
 const additions=/(?:保留|需要|增加|增设|加上|另设|安排|但要|提供|设置|配备|布置)/
 const actions=new RegExp('('+negative.source+'|'+additions.source+')')
 const matchers=Object.entries(terms).map(([key,re])=>[key,new RegExp(re)])
 // A list joined with “和、及” inherits its opening verb. A new clause resets the negation.
 for(const sentence of t.split(/[，,。；;！!?？]/)){
  let positive=true
  const phrases=sentence.split(actions)
  for(const [i,part] of phrases.entries()){
   if(!part)continue
   if(i%2===1){positive=!negative.test(part);continue}
   for(const [key,re] of matchers)if(re.test(part)){
    if(key==='market'&&want.market===false&&!/展台|展位|摊/.test(part))continue
    want[key]=positive
   }
  }
 }
 if(/全程站立|站立式|无座式/.test(t))want.seat=false
 const digits='零一二三四五六七八九'
 function number(raw){
  if(/^\d+$/.test(raw))return Number(raw)
  let n=0,digit=0
  for(const char of raw.replace(/两/g,'二')){
   if(digits.includes(char))digit=digits.indexOf(char)
   else{n+=(digit||1)*({十:10,百:100,千:1000})[char];digit=0}
  }
  return n+digit
 }
 const num='(\\d{1,4}|[一二两三四五六七八九十百千零]{1,7})'
 function count(key,unit){
  const name='(?:'+terms[key]+')'
  const before=new RegExp(num+'\\s*(?:'+unit+')?\\s*(?:独立|标准|品牌|互动|单人|双人|无障碍)?'+name)
  const after=new RegExp(name+'\\s*(?:数量|共计|共|约|设|为|需要|:|×|x)?\\s*'+num+'\\s*(?:'+unit+'|(?=$|[,。;、和及]))')
  const found=t.match(before)||t.match(after)
  if(!found||want[key]===false)return null
  const n=number(found[1])
  if(!n)want[key]=false
  return n
 }
 const stalls=count('market','个|组|处|套|顶|家|座'),teaCount=count('tea','张|台|个|处|组|套'),deskCount=count('desk','张|台|个|处|组|套')
 let seats=count('seat','把|个|张|人|位')
 const m=t.match(new RegExp(num+'\\s*(?:人座(?!谈)|个座|席|座(?=[,。;、和及 ]|$))(?!位)'))
 if(seats==null&&m&&want.seat!==false){seats=number(m[1]);want.seat=seats>0}
 if(seats&&/(?:两边|两侧|左右(?:两区|两侧)?|两区|两个区)各\s*(?:\d+|[一二两三四五六七八九十百千零]+)\s*(?:把|个|人|张)?(?:椅|座|席|观众席)/.test(t))seats*=2
 const dims='(\\d+(?:\\.\\d+)?)\\s*(?:米|m)?\\s*(?:[xX×*]|乘以?|,?\\s*(?:进深|深度|深))\\s*(\\d+(?:\\.\\d+)?)\\s*(?:米|m)?'
 const size=t.match(new RegExp('(?:主舞台|舞台|主席台)\\s*(?:尺寸|宽度|宽|为|:)?\\s*'+dims))||t.match(new RegExp(dims+'\\s*(?:的)?(?:主舞台|舞台|主席台)'))
 const stageSize=size&&+size[1]>0&&+size[2]>0?[rnd(+size[1]),rnd(+size[2])]:null
 return {want,seats,stalls,teaCount,deskCount,stageSize}
}
function readNeeds(t){
 const {want,stalls}=parseBrief(t)
 return {stalls:stalls??12,market:!!want.market,tea:!!want.tea,noArch:want.arch===false,noStage:want.stage===false,noSeat:want.seat===false,noWall:want.wall===false,noPlant:want.plant===false,noDesk:want.desk===false,noSound:want.sound===false}
}
// Slide items on the grid of adjacent rectangle edges, with no change in dimensions or quote.
function placeClear(p){
 const {width:W,depth:D}=p,used=p.blocks.slice()
 if(p.survey?.model){
  for(const z of p.points){
   const pos=surveyPosition(p,z,used)
   if(pos)Object.assign(z,pos)
   used.push(z)
  }
  return
 }
 for(const z of p.points){
  const clear=(x,y,gap)=>x>=0&&y>=0&&x+z.w<=W+.00001&&y+z.d<=D+.00001&&
   used.every(b=>!overlaps({x,y,w:z.w,d:z.d},b,gap))
  if(!clear(z.x,z.y,0)&&z.w<=W&&z.d<=D){
   for(const gap of [.08,0]){
    const xs=[z.x,gap,W-z.w-gap],ys=[z.y,gap,D-z.d-gap]
    for(const b of used){
     xs.push(b.x+b.w+gap,b.x-z.w-gap)
     ys.push(b.y+b.d+gap,b.y-z.d-gap)
    }
    let best=Infinity,move
    const xset=new Set(xs.map(rnd)),yset=new Set(ys.map(rnd))
    for(const y of yset)for(const x of xset){
     const cost=(x-z.x)**2+(y-z.y)**2
     if(cost<best&&clear(x,y,gap)){best=cost;move={x,y}}
    }
    if(move){Object.assign(z,move);break}
   }
  }
  used.push(z)
 }
}
// Stay close to the requested budget by omitting only unrequested decorative additions.
function fitBudget(p,want){
 if(!(p.budget>0)||quote(p).total<=p.budget)return
 const optional=['plant','wall','arch'].filter(key=>want[key]!==true&&p.points.some(z=>z.kind===key))
 let best=p.points,score=Infinity
 for(let mask=0;mask<(1<<optional.length);mask++){
  const removed=optional.filter((_,i)=>mask&(1<<i)),points=p.points.filter(z=>!removed.includes(z.kind))
  if(!points.length)continue
  const total=quote({...p,points}).total,delta=total-p.budget
  const rank=delta>0?1e12+delta:-delta
  if(rank<score){best=points;score=rank}
 }
 p.points=best
 p.points.forEach((z,i)=>z.id=String(i+1).padStart(2,'0'))
}
function layout(p){
 const W=p.width,D=p.depth,C=W/2
 const {want,seats,stalls,teaCount,deskCount,stageSize}=parseBrief(p.brief)
 const market=want.market??(p.type==='主题市集')
 const hasSeats=want.seat??(!market&&p.type!=='主题市集')
 const tea=want.tea??(p.type==='交流沙龙')
 const noStage=want.stage===false,noSound=want.sound===false
 p.points=[];p.blocks??=[]
 const [_,a,b]=colors[p.theme];p.accent=a;p.secondary=b
 const scale=Math.min(1,W/18,D/13),sh=Math.min(4.6,p.height-.4)
 const [stageW,stageD]=!noStage&&stageSize?stageSize:[Math.min(W*.54,market?8:12),Math.min(D*.188,market?3:3.4)]
 const sy=Math.min(.9,D*.045),bottom=D-Math.min(4,D*.244)
 if(!noStage)add(p,'stage',C-stageW/2,sy,{w:stageW,d:stageD,h:sh,name:market?'互动舞台':p.type==='交流沙龙'?'沙龙主舞台':p.type==='品牌发布'?'发布主舞台':'开幕主舞台',note:'含背景主屏和基础灯光，高度含主屏。'})
 if(!noSound)for(const i of [-1,1])add(p,'sound',C+i*(stageW/2+.85*scale)-.4*scale,sy+stageD*.48,{w:.8*scale,d:.85*scale,name:i<0?'左侧扩声':'右侧扩声'})
 const start=noStage&&noSound?D*.1:sy+stageD+D*.083
 const aisle=Math.min(W*.17,2.6),half=(W-aisle)/2,available=Math.max(.01,bottom-start)
 const normalHalf=half-W*.105,wideHalf=half-Math.min(W*.105,.33)
 const seatCount=hasSeats?seats??p.guests:0
 const minSeatRows=Math.ceil(Math.ceil(seatCount/2)/Math.max(1,Math.floor(wideHalf/.52)))
 const separator=market&&seatCount ? .8 : 0
 // Start with the two-sided venue layout. Add more rows for explicit large requests,
 // always retaining the true quantity when the available space cannot accommodate it.
 const minBoothDepth=1.24,rowGap=.64
 const maxRows=Math.max(1,Math.floor((available-minSeatRows*.82-separator+rowGap)/(minBoothDepth+rowGap)))
 const boothLimit=half-Math.min(W*.09,.35),perSide=Math.max(1,Math.floor(boothLimit/1.45))
 const total=market?(stalls??Math.min(12,2*perSide*maxRows)):0
 const needed=Math.ceil(total/(perSide*2))
 const rows=market?Math.max(1,Math.min(maxRows,Math.max(needed,total>=4?2:1))):0
 const minStallZone=rows?rows*minBoothDepth+(rows-1)*rowGap:0
 const seatingD=market?Math.max(.01,Math.min(available-separator-minStallZone,Math.max(available*.45,minSeatRows*.95))):available
 if(seatCount){
  const ideal=Math.max(1,Math.round(Math.sqrt(seatCount/2*1.6)))
  const maxRows=Math.max(1,Math.floor((seatingD+.001)/.82))
  for(const side of [-1,1]){
   const n=side<0?Math.ceil(seatCount/2):Math.floor(seatCount/2)
   if(!n)continue
   const maxW=Math.floor((normalHalf+.001)/.52)*maxRows>=n?normalHalf:wideHalf
   const cols=Math.max(1,Math.min(Math.floor((maxW+.001)/.52),Math.max(ideal,Math.ceil(n/Math.max(1,Math.floor(seatingD/.86))))))
   const seatRows=Math.ceil(n/cols),w=Math.min(cols*.64,maxW),d=Math.min(seatRows*.95,seatingD)
   add(p,'chairs',side<0?C-aisle/2-w:C+aisle/2,start+Math.max(0,(seatingD-d)*.28),{name:side<0?'左区观众席':'右区观众席',qty:n,w,d,note:'占地为本区总尺寸，按把租赁。'})
  }
 }
 if(market&&total>0){
  const boothStart=start+(seatCount?seatingD+separator:0),band=Math.max(.01,bottom-boothStart)
  const groups=Math.min(total,2*rows),regular=rows===2&&band*.25>=rowGap&&band*.34>=minBoothDepth
  const d=regular?Math.min(2.8,band*.34):Math.max(minBoothDepth,Math.min(2.8,(band-(rows-1)*rowGap)/rows))
  const pitch=regular?band*.59:rows===1?0:Math.max(d+rowGap,(band-d)/(rows-1))
  for(let i=0;i<groups;i++){
   const left=i%2===0,row=Math.floor(i/2),n=Math.floor(total/groups)+(i<total%groups?1:0)
   const base=half-W*.09,w=Math.min(base>=n*1.45?base:boothLimit,n*3)
   const zone=(left?'西区':'东区')+(rows>2?'第'+(row+1)+'排':row===0?'前排':'后排')
   add(p,'booth',left?C-aisle/2-w:C+aisle/2,boothStart+row*pitch,{w,d,qty:n,h:Math.min(p.height-.15,2.8),name:zone+'摊位',note:'尺寸为本区总占地，各摊位等宽，按个计价。'})
  }
 }
 if(want.plant!==false)for(const side of [-1,1]){
  const flowerY=noStage&&noSound ? .15 : sy+stageD+.16
  add(p,'plant',C+side*(stageW/2+.9*scale)-.6*scale,flowerY,{w:1.2*scale,d:.6*scale,name:side<0?'左侧花艺':'右侧花艺'})
 }
 const k=Math.min(1,W/17,D/13)
 if(want.arch!==false)add(p,'arch',C-2.25*k,D-1.4*k,{w:4.5*k,d:.9*k,h:Math.min(3.2,p.height-.1)})
 if(want.desk!==false){
  const n=deskCount??1,groups=Math.min(n,Math.max(2,Math.floor(D/1.3)))
  for(let i=0;i<groups;i++){
   add(p,'desk',.126*W,D-(2.55+i*1.3)*k,{w:2.4*k,d:.75*k,qty:Math.floor(n/groups)+(i<n%groups?1:0),name:n>1?'签到台 '+(i+1):'签到台'})
  }
 }
 if(want.wall!==false)add(p,'wall',W*.73,D-2.72*k,{w:Math.min(4,W*.21),d:.65*k,h:Math.min(p.height-.2,2.6)})
 if(tea){
  const n=teaCount??1,groups=Math.min(n,Math.max(2,Math.floor(D/1.3)*2))
  for(let i=0;i<groups;i++){
   const w=Math.min(2.6,W*.095),x=i%2?W*.97-w:W*.03
   add(p,'table',x,sy+.12+Math.floor(i/2)*1.3,{w,d:.8*k,qty:Math.floor(n/groups)+(i<n%groups?1:0),name:n>1?'茶歇台 '+(i+1):'茶歇台'})
  }
 }
 if(want.sign!==false)add(p,'sign',C-3.6*k,D-1.04*k,{w:.8*k,d:.48*k})
 fitBudget(p,want)
 placeClear(p)
 describe(p);return p
}
function describe(p){
 const by=k=>p.points.filter(z=>z.kind===k),count=k=>by(k).reduce((n,z)=>n+z.qty,0),where=z=>z.x+z.w/2<p.width*.34?'左侧':z.x+z.w/2>p.width*.66?'右侧':'中部'
 const stage=by('stage')[0],desk=by('desk')[0],wall=by('wall')[0],entry=by('arch')[0]
 const lines=['设计主题｜'+p.slogan+'。'+colors[p.theme][3],
 '接待动线｜'+(entry?'从'+where(entry)+' '+entry.id+' 号门楼入场，':'由场地入口入场，')+(desk?'在'+where(desk)+' '+desk.id+' 号台签到。':'现场引导分流。')+(wall?'合影区设在'+where(wall)+'，拍摄等候队列避开入口。':''),
 '核心布置｜'+(stage?'设置 '+stage.w+' × '+stage.d+' m 舞台，含屏总高 '+stage.h+' m。':'采用开放式布局。')+(count('chairs')?'设置 '+count('chairs')+' 把座椅，按区域引导入座。':'')+(count('booth')?'分 '+by('booth').length+' 个区布置 '+count('booth')+' 个摊位，按分区轮流补货。':'')+(count('table')?'茶歇独立布置，错开主要人流。':''),
 '搭建安排｜先核实现场边界、净高及禁布区，再放线定位、搭建主体、布置配套设施。完成联调和彩排后交接。'+(p.env==='garden'?'户外需另行确认天气、地面保护和配重方案。':'入场前与场馆复核用电及通行要求。')]
 const slogan=String(p.slogan||'').trim()
 const theme=stage?colors[p.theme][3]:colors[p.theme][3].replace('主舞台以','各功能区以').replace('入口、合影区与舞台','各功能区')
 lines[0]='设计主题｜'+(slogan?slogan+(/[。！？.!?]$/.test(slogan)?'':'。'):'')+theme
 if(count('desk')>1)lines[1]=lines[1].replace('在'+where(desk)+' '+desk.id+' 号台签到。','现场共设 '+count('desk')+' 张签到台，按点位分流签到。')
 if(count('table')>1)lines[2]=lines[2].replace('茶歇独立布置','布置 '+count('table')+' 张茶歇台')
 if(by('stage').length>1)lines[2]=lines[2].replace('设置 '+stage.w,'共设 '+by('stage').length+' 处舞台，首处为 '+stage.w)
 if(count('chairs')&&count('chairs')<p.guests)lines[2]+='座位少于预计人数，请确认轮流入座或另行补椅。'
 const total=quote(p).total
 if(p.budget>0&&total>p.budget)lines.push('预算核对｜当前含税报价超出目标 '+money(rnd(total-p.budget))+'，请确认增项或调整配置。')
 p.scheme=lines.join('\n');p.customScheme=false
}
function signature(p){return JSON.stringify([p.name,p.date,p.type,p.venue,p.env,p.theme,p.slogan,p.width,p.depth,p.height,p.blocks,...(p.survey?.model?[p.survey.model.boundary,p.survey.model.features]:[]),p.points.map(z=>[z.kind,z.name,z.x,z.y,z.w,z.d,z.h,z.qty,z.material])])}
function demo(garden=false){
 const p={id:garden?'garden':'hall',name:garden?'橘光花园市集':'江城创想开幕式',client:garden?'橘光生活社':'江岸创意中心',date:garden?'2026-12-26':'2026-12-19',venue:garden?'晴川花园 · 中央草坪':'江岸艺境 · 滨江展厅',env:garden?'garden':'hall',theme:garden?'sunset':'ocean',slogan:garden?'在草地上遇见冬日暖阳':'江潮涌动，灵感共生',guests:garden?120:80,type:garden?'主题市集':'开幕式',budget:garden?68000:52000,width:garden?30:26,depth:garden?22:18,height:garden?9:7.5,brief:garden?'12 个摊位，安排互动舞台、签到台、合影区和花艺，分时入场。':'设置开幕主舞台、两区座椅、入口门楼和合影墙，保留中央通道。',blocks:[],photo:'/assets/'+(garden?'garden':'hall')+'.png',plan:'/assets/'+(garden?'garden':'hall')+'-plan.png',pricing:rates(),serviceRate:8,taxRate:3,notes:'按单日活动估算，含基础搭建及撤场。尺寸为每个点位的整体占地及总高，单价按列示单位计算。实际规格、税费与供应商价格以双方签字确认为准。',created:'2026-12-18',demo:true}
 layout(p);p.concept='/assets/'+p.id+'-concept.png';p.visualStamp=signature(p);return p
}
window.ZD={layout,add,placeClear,describe,quote,signature,validate,makePoint,catalog,rates,colors,demo,money,readNeeds,surveyPosition}
})()
