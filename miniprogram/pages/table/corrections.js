// Expiration is enforced on the server. The short-lived shortcut follows the
// server clock on each refresh, including after resuming from the background.
function corrections(raw,accounts,self,clock) {
  const available=!raw.closed && !self?.spectator
  const changes=raw.changes||[]
  const byId=new Map(changes.map(c=>[c.id,c]))
  const entry=available && raw.entries.filter(e=>e.sender===self?.id && e.recipient!=='tea' && !byId.get(e.id)?.status)
    .sort((a,b)=>(b.recordedAt??b.stamp)-(a.recordedAt??a.stamp))[0]
  const undo=entry && clock-(entry.recordedAt??entry.stamp)<=raw.undoMs ?
    {key:entry.id,label:'已给'+accounts.get(entry.recipient).name+' '+entry.value/100+' 分'}:null
  const log=changes.filter(c=>c.status || c.splitBy || c.credit).map(c=>{
    const name=accounts.get(c.sender).name
    const line=name+' → '+accounts.get(c.recipient).name+' '+c.value/100+' 分'
    const status=c.status==='cancelled'?'已撤销':c.status==='pending'?(raw.closed?'申请已失效':'申请撤销'):
      c.status==='rejected'?'撤销被拒绝':'已分把'
    return {id:c.id,label:c.credit?name+(c.credit>0?' · 已退茶水 ':' · 已补扣茶水 ')+Math.abs(c.credit)/100+' 分':status+' · '+line,
      decide:available && c.status==='pending' && self?.id===c.recipient,pending:c.status==='pending' && !raw.closed}
  })
  return {undo,log}
}

const actions={
  handMenu(e){
    this.showHandMenu(e.currentTarget.dataset.id)
  },
  editLine(e){
    const {id,hand}=e.currentTarget.dataset
    this.showHandMenu(hand,id)
  },
  showHandMenu(hand,id){
    const {room,busy,pending,sheet}=this.data
    if(!room || busy || pending || sheet || room.closed || room.spectator)return
    const raw=this.lastSnapshot
    const entry=raw.entries.find(x=>x.id===id && x.handId===hand)
    const h=room.hands.find(x=>x.id===hand)
    if(!h || (id && !entry))return
    const menu={hand,number:h.number,extraTea:h.extraTea,label:'第 '+h.number+' 把'}
    if(!entry)return this.setData({sheet:'correction',error:'',correction:menu})
    const moves=raw.entries.filter(x=>x.handId===hand && !x.late && x.recipient!=='tea' && x.sender!=='tea')
    const split=moves.includes(entry) && moves[moves.length-1]!==entry
    const undo=entry.sender===this.profile.id && entry.recipient!=='tea' && !raw.changes?.some(x=>x.id===id && x.status)
    const name=id=>id==='tea'?'茶水':raw.seats.find(s=>s.id===id).name
    this.setData({sheet:'correction',error:'',correction:{...menu,id,split,undo,
      label:menu.label+' · '+name(entry.sender)+' → '+name(entry.recipient)+' '+entry.value/100+' 分'}})
  },
  correct(e){
    const {room,busy,pending}=this.data
    if(!room || room.closed || room.spectator || busy || pending)return
    const {id,action,decision}=e.currentTarget.dataset
    if(!['undoscore','splithand','decideundo'].includes(action))return
    return this.act(async()=>{
      const raw=await this.call(action,{code:room.code,key:id,accept:decision==='yes'})
      this.setData({sheet:''})
      this.showRoom(raw,false)
    })
  }
}
module.exports={actions,corrections}
