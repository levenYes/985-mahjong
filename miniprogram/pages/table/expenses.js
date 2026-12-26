const {settlementScores,settlementBase}=require('./settlement')
const categories=['房费','外卖','饮料','其他']
const amount=n=>String(n/100)
const signed=n=>(n>0?'+':'')+amount(n)
const payment=n=>n>0?'应收 '+amount(n)+' 分':n<0?'应付 '+amount(-n)+' 分':'无需收付'

// Seat order is shared by all participants, including players who now spectate.
function labels(members,reserved=[]) {
  const seats=new Map(), numbered=new Set(reserved)
  members.forEach(({name},i)=>{
    if(seats.has(name))numbered.add(name)
    else seats.set(name,[])
    seats.get(name).push(i+1)
  })
  // A literal nickname can equal another player's numbered label. Newly added
  // names also get visited, so chains like 小满 → 2·小满 → 1·2·小满 stay unique.
  for(const name of numbered){
    for(const seat of seats.get(name)||[]){
      const label=seat+'·'+name
      if(seats.has(label))numbered.add(label)
    }
  }
  return new Map(members.map((s,i)=>[s.id,numbered.has(s.name)?(i+1)+'·'+s.name:s.name]))
}
function billSeats(raw,members=raw.seats) {
  if(!raw.groups)return members
  const names=labels(members)
  return raw.groups.map(g=>({...g,name:g.ids.map(id=>names.get(id)).join('＋')}))
}
function transferPlan(members,names,myId) {
  const debtors=[],creditors=[],transfers=[]
  for(const s of members){
    const n=s.finalPoints??s.settledPoints
    if(n)(n>0?creditors:debtors).push({id:s.id,left:Math.abs(n)})
  }
  for(const list of [debtors,creditors])list.sort((a,b)=>b.left-a.left)
  let i=0
  for(const from of debtors){
    while(from.left){
      const to=creditors[i]
      const value=Math.min(from.left,to.left)
      transfers.push({fromId:from.id,toId:to.id,from:names.get(from.id),to:names.get(to.id),
        mine:from.id===myId || to.id===myId,value,amount:amount(value)})
      from.left-=value
      to.left-=value
      if(!to.left)i++
    }
  }
  // Keep the same matches and amounts across devices. Only the display order is personal.
  return transfers.sort((a,b)=>Number(b.mine)-Number(a.mine))
}
function preview(raw,payer,input){
  if(!raw || !/^\d{1,7}(\.\d{1,2})?$/.test(input) || Number(input)<=0)return null
  const value=Math.round(Number(input)*100)
  const units=billSeats(raw)
  const index=raw.seats.some(s=>s.id===payer && !s.spectator)
    ? units.findIndex(s=>s.ids?s.ids.includes(payer):s.id===payer) : -1
  const seats=units.map((s,i)=>({...s,reimbursement:(s.reimbursement||0)+(i===index?value:0)}))
  if(index<0)return {error:'请重新选择在桌垫付人'}
  const total=seats.reduce((n,s)=>n+s.reimbursement,0)
  const balance=raw.tea-total
  const used=Math.max(0,Math.min(value,balance+value))
  const names=labels(seats)
  let finals
  try{finals=settlementScores(seats,raw.tea,true)}
  catch(error){if(error instanceof RangeError)return {error:error.message};throw error}
  const active=seats.filter(s=>!s.spectator)
  let rule='剩余茶水 '+amount(balance)+' 分'
  if(balance<0){
    const even=-balance/active.length
    const count=active.length+(raw.groups?' 家':' 人')
    const shares=seats.some(s=>s.points<=-92000)?'赢家按比例承担':
      active.some(s=>s.points-even < -92000)?'平摊至 920，超出由赢家承担':
      Number.isInteger(even)?count+'各摊 '+amount(even)+' 分':count+'平摊，尾差按座次分配'
    rule='累计差额 '+amount(-balance)+' 分，'+shares
  }
  const rows=seats.map((s,i)=>{
    const prior=s.finalPoints??s.settledPoints
    return {id:s.id,name:names.get(s.id),delta:signed(finals[i]-prior),result:payment(finals[i]),changed:prior!==finals[i] || i===index}
  }).filter(r=>r.changed)
  return {finals,rule,used:amount(used),rows}
}
function summary(raw,members,self,timestamp) {
  const names=labels(members)
  const entries=(raw.expenses||[]).map(e=>({
    ...e,time:timestamp(e.stamp),payerName:names.get(e.payer),authorName:names.get(e.author),
    valueText:amount(e.value),canCancel:!raw.closed && !self.spectator && (self.host || self.id===e.author) && e.cancelled===null
  }))
  const total=entries.reduce((n,e)=>e.cancelled===null?n+e.value:n,0)
  const balance=raw.tea-total
  const units=billSeats(raw,members)
  const unitNames=labels(units)
  const mine=units.find(s=>s.ids?s.ids.includes(self?.id):s.id===self?.id)
  const personal=mine?.finalPoints??mine?.settledPoints??0
  const family=mine?.ids?.length===2
  const owner=family?'我家':'我'
  const prefix=raw.closed?owner:family?'我家预计':'预计'
  const direction=personal ? prefix+(personal>0?'应收':'应付') : (family?'我家':'')+'无需收付'
  const faces=new Map(members.map(({id,photo})=>[id,{id,photo}]))
  const used=Math.min(raw.tea,total)
  // Compare three stages: game only, using the available tea, then sharing
  // the uncovered expense. Only the server's final amount is payable.
  const {afterTea}=settlementBase(units,raw.tea,0)
  const covered=used && balance<0 ? settlementBase(units,raw.tea,used).settled : null
  const fees=new Map()
  for(const e of raw.entries){
    if(e.recipient==='tea')fees.set(e.sender,(fees.get(e.sender)||0)+e.value)
    if(e.sender==='tea')fees.set(e.recipient,(fees.get(e.recipient)||0)-e.value)
  }
  const rows=[]
  units.forEach((s,i)=>{
    if(s.spectator && !s.points && !s.reimbursement && !s.finalPoints)return
    const paid=s.reimbursement||0,final=s.finalPoints??s.settledPoints
    const teaStage=covered ? covered[i] : used ? final-paid : s.settledPoints
    const teaEffect=teaStage-s.settledPoints,share=final-paid-teaStage
    const fee=(s.ids||[s.id]).reduce((sum,id)=>sum+(fees.get(id)||0),0)
    const details=[],changes=[]
    const line=(label,n,subtotal=false)=>({label,value:signed(n),subtotal})
    details.push(line('牌局输赢',s.points+fee))
    if(fee)details.push(line(fee>0?'交茶水':'茶水退回',-fee))
    if(afterTea[i]!==s.points)details.push(line('分得茶水',afterTea[i]-s.points))
    if(s.settledPoints!==afterTea[i])details.push(line('封顶影响',s.settledPoints-afterTea[i]))
    details.push(line('战绩',s.settledPoints,true))
    if(teaEffect)changes.push(line('茶水抵报销',teaEffect))
    if(share)changes.push(line('差额分摊',share))
    if(paid)changes.push(line('垫付返还',paid))
    details.push(...changes,line('实结',final,true))
    rows.push({id:s.id,name:unitNames.get(s.id),mine:mine===s,game:signed(s.settledPoints),
      faces:(s.ids||[s.id]).map(id=>faces.get(id)),
      teaEffect:signed(teaEffect),share:signed(share),paid:signed(paid),details,changes,
      final:signed(final),tone:final>0?'scorePositive':final<0?'scoreNegative':'scoreZero'})
  })
  const transfers=raw.closed?transferPlan(units,unitNames,mine?.id):[]
  return {entries,canUndo:entries.some(e=>e.canCancel),total:amount(total),used:amount(used),balance:amount(Math.abs(balance)),short:balance<0,rows,
    compact:rows.length<=2 && !entries.length && !raw.groups,
    hasExpense:total>0,amount:amount(Math.abs(personal)),
    direction,
    myResult:mine?owner+payment(personal):'',
    transfers,hasOtherTransfers:transfers.some(t=>!t.mine),
    payers:members.filter(s=>!s.spectator).map(s=>({id:s.id,name:names.get(s.id)})),
    rule:balance>0?'':balance===0?(total?'茶水刚好抵完报销':'本场没有茶水和报销'):
      units.some(s=>s.points<=-92000)?'已有封顶，赢家按赢分比例承担缺口':
      (raw.groups?'按家平摊':'在桌玩家平摊')+'，超过 920 的部分由赢家承担'}
}
const actions={
  toggleBillRow(e){
    const id=e.currentTarget.dataset.id
    this.setData({billRowId:this.data.billRowId===id?'':id})
  },
  chooseCategory(e) {
    if(!this.data.pending)this.setData({category:e.currentTarget.dataset.category})
  },
  choosePayer(e) {
    const payer=this.data.room.bill.payers[e.detail.value]
    if(payer && !this.data.pending)this.setData({preview:preview(this.lastSnapshot,payer.id,this.data.amount),payer:payer.id,payerIndex:Number(e.detail.value),payerName:payer.name})
  }
}
module.exports={labels,billSeats,categories,summary,actions,preview}
