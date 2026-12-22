const {fingerprint,stateDigest,verify}=require('./verify')
const {format,hash}=require('./protocol')
const merkle=require('./wall-tree')
const {storage,pendingKey,read,put}=require('../../wall-receipt-storage')
const hex=value=>Array.from(new Uint8Array(value),b=>b.toString(16).padStart(2,'0')).join('')
function expectedScope(action,data) {
  if (action==='mjsolo') return 'solo'
  if (action==='mjrematch') return data.id+'/rematch'
  return data.id+'/'+(action==='mjnext'?data.round+1:1)
}
async function contribution(call,action,data,prefetch) {
  const cached=action==='mjnext' && prefetch?.id===data.id && prefetch.round===data.round
    ? await prefetch.offer : null
  const offer=cached || await call('mjwalloffer',{for:action,id:data.id,...(action==='mjnext'?{round:data.round}:{})})
  if (action==='mjsolo' && offer.existing) return null
  if (!offer.ticket || !/^[a-f0-9]{64}$/.test(offer.commit)) throw Error('无法取得洗牌封条')
  const scope=expectedScope(action,data),rows=read(pendingKey)
  const old=rows.find(o=>o.ticket===offer.ticket)
  if (old && (old.commit!==offer.commit || old.scope!==scope)) throw Error('洗牌封条已变更')
  if (old) return old
  if (typeof wx.getRandomValues!=='function') throw Error('请更新微信以生成洗牌随机数')
  const buffer=await new Promise((resolve,reject)=>wx.getRandomValues({length:32,
    success:r=>resolve(r.randomValues),fail:()=>reject(Error('本机随机数生成失败，请重试'))}))
  const share=hex(buffer)
  if (share.length!==64) throw Error('本机随机数长度异常')
  const item={...offer,scope,share,retainedAt:Date.now()}
  put(pendingKey,[item,...rows])
  return item
}
function associate(room,ticket) {
  if (!room?.id || !ticket) return
  const rows=read(pendingKey),offer=rows.find(o=>o.ticket===ticket)
  if (offer) {offer.target=room.id+'/1';put(pendingKey,rows)}
}
function observe(room) {
  const g=room?.game
  if (!g) return
  const seat=room.seats.findIndex(p=>p.self),key=room.id+'/'+g.round,rows=read(storage)
  if (seat<0) return
  const h=g.wallProof?.header
  let item=rows.find(r=>r.key===key && r.seat===seat)
  let matchedOffer
  if (!item) {
    const pending=read(pendingKey)
    const offer=pending.find(p=>p.target===key || p.scope===key) || pending.find(p=>p.ticket===h?.ticket)
    matchedOffer=offer
    if (!offer && !h) return
    item={key,seat,...(room.peak?.day?{daily:true}:{}),savedAt:Date.now(),number:room.number,round:g.round,opened:g.phase==='exchange' && g.wallProof?.index===0,
      lock:h && fingerprint(h),observed:{},high:0,status:'pending'}
    if (offer && (!h || offer.ticket!==h.ticket || offer.commit!==h.commit || h.shares?.[seat]!==offer.share)) item.conflict=true
  }
  const previousStatus=item.status
  if (!h || h.id!==room.id || h.round!==g.round || h.variant!==g.variant || h.cap!==g.cap || h.format!==format || g.viewSeat!==seat ||
      (h.bloodVersion??1)!==(g.bloodVersion??1) || fingerprint(h)!==item.lock) item.conflict=true
  else {
    const pos=merkle.position(g)
    if (!pos && g.phase==='turn' && g.actor===0 &&
        !(g.dealer===0 && g.event.text==='换牌完成') &&
        !(g.drawn==null && g.event.seat===0 && g.event.voice==='pon')) item.conflict=true
    if (pos && (!merkle.check(h.wallHash,pos.start,pos.tiles,g.wallWitness,pos.deal,g.variant==='sichuan'?108:136) ||
        (!pos.deal && g.players[0].hand[g.players[0].hand.length-1]!==g.drawn) ||
        (pos.deal && pos.tiles.length!==(g.dealer===0?14:13)))) item.conflict=true
    const index=g.wallProof.index
    if (!Number.isSafeInteger(index) || index<0 || index>1024) item.conflict=true
    else {
      const digest=stateDigest(g,seat,false)
      if (item.observed[index] && item.observed[index]!==digest) item.conflict=true
      if (g.phase==='ended') {
        const reveal=hash([g.wallProof.secret,g.wallProof.moves])
        if (item.reveal && item.reveal!==reveal) item.conflict=true
        item.reveal=reveal
      }
      if (item.observed[index]===digest && !item.conflict && (g.phase!=='ended'||item.status!=='pending')) return item
      item.observed[index]=digest;item.high=Math.max(item.high,index)
    }
  }
  if (item.conflict) {item.status='failed';item.message='本机记录与服务器凭证冲突'}
  else if (g.phase==='ended') {
    if (room.peak?.day && !g.wallProof.secret) item.status='sealed'
    else if (!item.opened || !g.wallProof.secret) {item.status='incomplete';item.message='缺少开局凭证或终局公开数据'}
    else {
      try {item.count=verify(item,g);item.status='verified'}
      catch(e) {item.status='failed';item.conflict=true;item.message=e.message}
    }
  }
  if (!item.retainedAt || item.status==='pending' || previousStatus!==item.status) item.retainedAt=Date.now()
  put(storage,[item,...rows.filter(r=>!(r.key===key && r.seat===seat))])
  if (matchedOffer) put(pendingKey,read(pendingKey).filter(offer=>offer.ticket!==matchedOffer.ticket))
  return item
}
function abandon(id) {
  const rows=read(storage)
  for (const r of rows) if (r.key.startsWith(id+'/') && r.status==='pending') {
    r.status='incomplete';r.retainedAt=Date.now();r.message='房间已结束，未取得终局公开数据'
  }
  put(storage,rows)
}
function lookup(id,round,seat) {return read(storage).find(r=>r.key===id+'/'+round && r.seat===seat)}
function recent() {return read(storage)}
module.exports={contribution,associate,observe,abandon,lookup,recent,expectedScope}
