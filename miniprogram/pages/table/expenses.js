const {settlementScores}=require('./settlement')
const categories=['房费','外卖','饮料','其他']
const amount=n=>String(n/100)
const signed=n=>(n>0?'+':'')+amount(n)
const payment=n=>n>0?'应收 '+amount(n)+' 分':n<0?'应付 '+amount(-n)+' 分':'无需收付'

// Seat order is shared by all participants, including players who now spectate.
function labels(members) {
  const counts=new Map()
  for(const s of members)counts.set(s.name,(counts.get(s.name)||0)+1)
  return new Map(members.map((s,i)=>[s.id,counts.get(s.name)>1?(i+1)+'·'+s.name:s.name]))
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
  return transfers
}
function preview(raw,payer,input){
  if(!raw || !/^\d{1,7}(\.\d{1,2})?$/.test(input) || Number(input)<=0)return null
  const value=Math.round(Number(input)*100)
  const seats=raw.seats.map(s=>({...s,reimbursement:(s.reimbursement||0)+(s.id===payer?value:0)}))
  const index=seats.findIndex(s=>s.id===payer && !s.spectator)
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
    const shares=seats.some(s=>s.points<=-92000)?'赢家按比例承担':
      active.some(s=>s.points-even < -92000)?'平摊至 920，超出由赢家承担':
      Number.isInteger(even)?active.length+' 人各摊 '+amount(even)+' 分':active.length+' 人平摊，尾差按座次分配'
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
  const rows=members.filter(s=>!s.spectator || s.points || s.reimbursement || s.finalPoints).map(s=>{
    const paid=s.reimbursement||0,final=s.finalPoints??s.settledPoints
    return {id:s.id,name:names.get(s.id),game:signed(s.settledPoints),change:signed(final-paid-s.settledPoints),
      paid:signed(paid),final:signed(final),tone:final>0?'scorePositive':final<0?'scoreNegative':'scoreZero'}
  })
  return {entries,total:amount(total),balance:amount(Math.abs(balance)),short:balance<0,rows,
    myResult:self?'我'+payment(self.finalPoints??self.settledPoints):'',
    transfers:raw.closed?transferPlan(members,names,self?.id):[],
    payers:members.filter(s=>!s.spectator).map(s=>({id:s.id,name:names.get(s.id)})),
    rule:balance>=0?'余下茶水补给输家':members.some(s=>s.points<=-92000)?'已有封顶，赢家按赢分比例承担缺口':'在桌玩家平摊，超过 920 的部分由赢家承担'}
}
const actions={
  chooseCategory(e) {
    if(!this.data.pending)this.setData({category:e.currentTarget.dataset.category})
  },
  choosePayer(e) {
    const payer=this.data.room.bill.payers[e.detail.value]
    if(payer && !this.data.pending)this.setData({preview:preview(this.lastSnapshot,payer.id,this.data.amount),payer:payer.id,payerIndex:Number(e.detail.value),payerName:payer.name})
  }
}
module.exports={categories,summary,actions,preview}
