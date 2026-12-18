// Expiration is enforced on the server. The short-lived shortcut follows the
// server clock on each refresh, including after resuming from the background.
function corrections(raw,accounts,self,clock) {
  const available=!raw.closed && !self?.spectator
  const changes=raw.changes||[]
  const byId=new Map(changes.map(c=>[c.id,c]))
  const entry=available && raw.entries.find(e=>e.sender===self?.id && e.recipient!=='tea' && !byId.get(e.id)?.status)
  const undo=entry && clock-entry.stamp<=raw.undoMs ?
    {key:entry.id,label:'已给'+accounts.get(entry.recipient).name+' '+entry.value/100+' 分'}:null
  const log=changes.map(c=>{
    const name=accounts.get(c.sender).name
    const line=name+' → '+accounts.get(c.recipient).name+' '+c.value/100+' 分'
    const status=c.status==='cancelled'?'已撤销':c.status==='pending'?(raw.closed?'申请已失效':'申请撤销'):
      c.status==='rejected'?'撤销被拒绝':'已分把'
    return {id:c.id,label:c.credit?name+' · 已退茶水 '+c.credit/100+' 分':status+' · '+line,
      decide:available && c.status==='pending' && self?.id===c.recipient,pending:c.status==='pending' && !raw.closed}
  })
  return {undo,log}
}

const actions={
  chooseScore(e){
    const {amount}=e.currentTarget.dataset
    if(this.data.sheet==='score' && !this.data.busy && !this.data.pending && this.data.quickScores.includes(Number(amount)))
      this.setData({amount:String(amount),error:''})
  },
  editLine(e){
    const {room,busy,pending,sheet}=this.data
    if(!room || busy || pending || sheet || room.closed || room.spectator)return
    const {id,hand}=e.currentTarget.dataset
    const raw=this.lastSnapshot
    const entry=raw.entries.find(x=>x.id===id && x.handId===hand)
    const h=room.hands.find(x=>x.id===hand)
    if(!entry || !h)return
    const moves=raw.entries.filter(x=>x.handId===hand && x.recipient!=='tea' && x.sender!=='tea')
    const split=moves.includes(entry) && moves[moves.length-1]!==entry
    const undo=entry.sender===this.profile.id && entry.recipient!=='tea' && !raw.changes?.some(x=>x.id===id && x.status)
    const tea=!h.teaPaid && Date.now()+this.serverClockOffset-h.lastStamp>raw.handGapMs
    if(!split && !undo)return this.offerTea({currentTarget:{dataset:{id:hand}}})
    const name=id=>raw.seats.find(s=>s.id===id).name
    this.setData({sheet:'correction',error:'',correction:{id,hand,split,undo,tea,
      label:name(entry.sender)+' → '+name(entry.recipient)+' '+entry.value/100+' 分'}})
  },
  correctionTea(){
    const {hand}=this.data.correction
    this.closeSheet()
    this.offerTea({currentTarget:{dataset:{id:hand}}})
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
