function editTime(stamp) {
  if(stamp==null)return ''
  const t=new Date(stamp)
  const clock=[t.getHours(),t.getMinutes(),t.getSeconds()].map(v=>String(v).padStart(2,'0')).join(':')
  return (t.getMonth()+1)+'/'+t.getDate()+' '+clock
}

function editLog(raw,accounts,self,hands) {
  const name=id=>accounts.get(id)?.name || '牌友'
  const numberByHand=new Map(hands.map(h=>[h.id,h.number]))
  const entryById=new Map(raw.entries.map(e=>[e.id,e]))
  const edits=raw.edits||[]
  const splits=new Set(),decisions=new Set(),requests=new Map(),credits=new Map()
  for(const e of edits){
    if(e.kind==='splithand')splits.add(e.key)
    if(e.kind==='pending')requests.set(e.key,e)
    if(['cancelled','approved','rejected'].includes(e.kind))decisions.add(e.key)
    for(const change of e.effects)for(const c of change.credits)credits.set(c.key,(credits.get(c.key)||0)+c.credit)
  }
  const log=[]
  const handLabel=n=>n?'第 '+n+' 把':''
  const titles={addscore:'补记分数',supplementtea:'补交茶水',splithand:'手动分把',cancelled:'已撤销',
    approved:'同意撤销',rejected:'拒绝撤销',pending:raw.closed?'申请已失效':'申请撤销'}
  function append(e){
    if(e.kind==='pending' && decisions.has(e.key))return
    const pending=e.kind==='pending' && !raw.closed
    const actor=name(e.actor)
    const original=e.source==='addscore'?'补记':'记分'
    const origin=e.originalStamp==null?'':editTime(e.originalStamp)+' 的'+original
    const line=name(e.sender)+' → '+name(e.recipient)+'  '+e.value/100+' 分'
    const hand=handLabel(e.number)
    const kind=titles[e.kind]
    let note=''
    if(e.kind==='splithand')note=actor+' 从这笔起另分为'+(e.number?'第 '+(e.number+1)+' 把':'新的一把')
    if(e.kind==='cancelled' && e.originalStamp!=null)note=actor+' 撤销了 '+origin
    if(e.kind==='pending')note=raw.closed?'散场时未处理，原分数保留':origin
    if(e.kind==='approved' || e.kind==='rejected'){
      const request=requests.get(e.key)
      note=(request?editTime(request.stamp)+' '+name(e.sender)+' 申请，':'')+actor+(e.kind==='approved'?' 已同意':' 已拒绝，原分数保留')
    }
    const effects=e.effects.map(c=>({
      person:c.person,
      label:name(c.person)+' · 自动'+(c.after>c.before?'补扣':'退回')+'茶水 '+Math.abs(c.after-c.before)/100+' 分',
      detail:'净分 '+c.netBefore/100+' → '+c.netAfter/100+' 分  ·  茶水 '+c.before/100+' → '+c.after/100+' 分'
    }))
    log.push({id:pending?e.key:e.kind+':'+e.key,hand,kind,line,note,effects,stamp:e.stamp,time:editTime(e.stamp),
      pending,decide:pending && !self?.spectator && self?.id===e.recipient})
  }
  for(const edit of edits)append(edit)
  // Previous servers already linked supplements to their original hand.
  const recorded=new Set(edits.filter(e=>e.kind==='addscore'||e.kind==='supplementtea').map(e=>e.key))
  for(const entry of raw.entries){
    if(entry.recordedAt==null || entry.quickTea || recorded.has(entry.id))continue
    if(entry.late || entry.recipient==='tea')append({...entry,kind:entry.late?'addscore':'supplementtea',
      key:entry.id,number:numberByHand.get(entry.handId),actor:entry.sender,stamp:entry.recordedAt,effects:[]})
  }
  // Pre-upgrade changes only retained the latest status and cumulative credit.
  // Deduct recorded adjustments so an old tea payment isn't counted twice.
  for(const c of raw.changes||[]){
    const entry=entryById.get(c.id)
    const number=numberByHand.get(entry?.handId)
    const legacy={...c,key:c.id,effects:[],number}
    if(c.status && !decisions.has(c.id) && !requests.has(c.id)){
      const actor=c.status==='rejected'?c.recipient:c.sender
      append({...legacy,kind:c.status,actor})
    }
    if(c.splitBy && !splits.has(c.id)){
      append({...legacy,number:null,kind:'splithand',actor:c.splitBy,stamp:c.status?null:c.stamp})
    }
    const credit=c.credit-(credits.get(c.id)||0)
    if(!credit)continue
    const stamp=credits.has(c.id)?null:c.stamp
    const line=name(c.sender)+' · 茶水 '+c.value/100+' → '+(c.value-credit)/100+' 分'
    log.push({id:'legacy:'+c.id,hand:handLabel(number),kind:'历史汇总',stamp,time:editTime(stamp),line,
      note:'累计'+(credit>0?'退回':'补扣')+'茶水 '+Math.abs(credit)/100+' 分',effects:[]})
  }
  return log.sort((a,b)=>(b.stamp||0)-(a.stamp||0))
}

// Expiration is enforced on the server. The short-lived shortcut follows the
// server clock on each refresh, including after resuming from the background.
function corrections(raw,accounts,self,clock,hands) {
  const available=!raw.closed && !self?.spectator
  const changes=raw.changes||[]
  const byId=new Map(changes.map(c=>[c.id,c]))
  const entry=available && raw.entries.filter(e=>e.sender===self?.id && e.recipient!=='tea' && !byId.get(e.id)?.status)
    .sort((a,b)=>(b.recordedAt??b.stamp)-(a.recordedAt??a.stamp))[0]
  const undo=entry && clock-(entry.recordedAt??entry.stamp)<=raw.undoMs ?
    {key:entry.id,label:'已给'+accounts.get(entry.recipient).name+' '+entry.value/100+' 分'}:null
  return {undo,log:editLog(raw,accounts,self,hands)}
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
