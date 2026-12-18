const categories=['房费','外卖','饮料','其他']
const amount=n=>String(n/100)
const signed=n=>(n>0?'+':'')+amount(n)
function summary(raw,members,self,timestamp) {
  const names=new Map(members.map(s=>[s.id,s.name]))
  const entries=(raw.expenses||[]).map(e=>({
    ...e,time:timestamp(e.stamp),payerName:names.get(e.payer),authorName:names.get(e.author),
    valueText:amount(e.value),canCancel:!raw.closed && !self.spectator && (self.host || self.id===e.author) && e.cancelled===null
  }))
  const total=entries.reduce((n,e)=>e.cancelled===null?n+e.value:n,0)
  const balance=raw.tea-total
  const rows=members.filter(s=>!s.spectator || s.points || s.reimbursement || s.finalPoints).map(s=>{
    const paid=s.reimbursement||0,final=s.finalPoints??s.settledPoints
    return {id:s.id,name:s.name,game:signed(s.settledPoints),change:signed(final-paid-s.settledPoints),
      paid:signed(paid),final:signed(final),tone:final>0?'scorePositive':final<0?'scoreNegative':'scoreZero'}
  })
  return {entries,total:amount(total),balance:amount(Math.abs(balance)),short:balance<0,rows,
    payers:members.filter(s=>!s.spectator).map(s=>({id:s.id,name:s.name})),
    rule:balance>=0?'余下茶水补给输家':members.some(s=>s.points<=-92000)?'已有封顶，赢家按赢分比例承担缺口':'在桌玩家平摊，超过 920 的部分由赢家承担'}
}
const actions={
  chooseCategory(e) {
    if(!this.data.pending)this.setData({category:e.currentTarget.dataset.category})
  },
  choosePayer(e) {
    const payer=this.data.room.bill.payers[e.detail.value]
    if(payer && !this.data.pending)this.setData({payer:payer.id,payerIndex:Number(e.detail.value),payerName:payer.name})
  }
}
module.exports={categories,summary,actions}
