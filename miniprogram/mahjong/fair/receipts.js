const {fingerprint,stateDigest,verify}=require('./verify')
const {format,hash}=require('./protocol')
const merkle=require('./wall-tree')
const storage='985-wall-receipts-v1'
const pendingKey=storage+'-offers'
const hex=value=>Array.from(new Uint8Array(value),b=>b.toString(16).padStart(2,'0')).join('')
function read(key) { return wx.getStorageSync(key)||[] }
function put(key,rows) { wx.setStorageSync(key,rows.slice(0,48)) }
function expectedScope(action,data) {
  if (action==='mjsolo') return 'solo'
  if (action==='mjrematch') return data.id+'/rematch'
  return data.id+'/'+(action==='mjnext'?data.round+1:1)
}
async function contribution(call,action,data) {
  const offer=await call('mjwalloffer',{for:action,id:data.id})
  if (offer.existing) return null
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
  const item={...offer,scope,share}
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
  if (!item) {
    const pending=read(pendingKey)
    const offer=pending.find(p=>p.target===key || p.scope===key) || pending.find(p=>p.ticket===h?.ticket)
    if (!offer && !h) return
    item={key,seat,number:room.number,round:g.round,opened:g.phase==='exchange' && g.wallProof?.index===0,
      lock:h && fingerprint(h),observed:{},high:0,status:'pending'}
    if (offer && (!h || offer.ticket!==h.ticket || offer.commit!==h.commit || h.shares?.[seat]!==offer.share)) item.conflict=true
  }
  if (!h || h.id!==room.id || h.round!==g.round || h.format!==format || g.viewSeat!==seat ||
      fingerprint(h)!==item.lock) item.conflict=true
  else {
    const pos=merkle.position(g)
    if (!pos && g.phase==='turn' && g.actor===0 &&
        !(g.dealer===0 && g.event.text==='换牌完成') &&
        !(g.drawn==null && g.event.seat===0 && g.event.voice==='pon')) item.conflict=true
    if (pos && (!merkle.check(h.wallHash,pos.start,pos.tiles,g.wallWitness,pos.deal) ||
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
    if (!item.opened || !g.wallProof.secret) {item.status='incomplete';item.message='缺少开局凭证或终局公开数据'}
    else {
      try {item.count=verify(item,g);item.status='verified'}
      catch(e) {item.status='failed';item.conflict=true;item.message=e.message}
    }
  }
  put(storage,[item,...rows.filter(r=>!(r.key===key && r.seat===seat))])
  return item
}
function abandon(id) {
  const rows=read(storage)
  for (const r of rows) if (r.key.startsWith(id+'/') && r.status==='pending') {
    r.status='incomplete';r.message='房间已结束，未取得终局公开数据'
  }
  put(storage,rows)
}
function report(record) {
  if (!record) return {title:'未完成验证',message:'本机没有保存这局的开局凭证。'}
  const titles={pending:'等待终局公开',verified:'本机验牌通过',failed:'验牌异常',incomplete:'未完成验证'}
  const message=record.status==='verified'?'已重算牌墙与行牌，并核对本机收到的 '+record.count+' 个牌面状态。':
    record.message || (record.opened?'开局牌序已锁定，结算后由本机核对。':'本机中途接入，缺少开局凭证。')
  return {title:titles[record.status],message,lock:record.lock}
}
function show(record) {
  const r=report(record)
  wx.showModal({title:r.title,content:r.message+(r.lock?'\n牌局校验码 '+r.lock.slice(0,20):''),
    showCancel:!!r.lock,cancelText:'关闭',confirmText:r.lock?'复制凭证':'确定',
    success:result=>{if (result.confirm && r.lock) wx.setClipboardData({data:JSON.stringify({game:record.key,commitment:r.lock})})}})
}
function lookup(id,round,seat) {return read(storage).find(r=>r.key===id+'/'+round && r.seat===seat)}
function recent() {
  const rows=read(storage)
  if (!rows.length) return show(null)
  const latest=rows.slice(0,6)
  wx.showActionSheet({itemList:latest.map(r=>'房间 '+r.number+' · 第'+r.round+'局 · '+report(r).title),
    success:r=>show(latest[r.tapIndex])})
}
module.exports={contribution,associate,observe,abandon,show,report,lookup,recent,expectedScope}
