const receipts=require('./fair/receipts')
const {uncertain}=require('../room-state')
const {sha256}=require('./fair/sha256')

// Only recover a lost reply when the current membership fits the request.
// Room numbers are reused. Check the generation shown in the lobby as well.
function matchesEntry(action,data,room) {
  if (!room?.id) return false
  if (action==='mjjoin') {
    if (room.number!==data.number) return false
    if (!data.tableKey) return true
    const bytes=Uint8Array.from(room.id,c=>c.charCodeAt(0))
    return Array.from(sha256(bytes).slice(0,8),b=>b.toString(16).padStart(2,'0')).join('')===data.tableKey
  }
  if ((room.variant || '985')!==(data.variant || '985') || room.roundLimit!==data.roundLimit) return false
  if (action==='mjsolo') return room.practice && !!data.wallShare && room.game?.wallProof?.header?.ticket===data.wallShare.ticket
  return room.host && !room.practice && !room.started &&
    (room.variant==='sichuan' ? room.cap===data.cap : data.minDealerMa==null || room.minDealerMa===data.minDealerMa)
}
const prepares=['mjsolo','mjready','mjnext','mjrematch']
async function call(action,data={},prefetch) {
  const request=(a,b)=>getApp().account.call(a,b)
  let offer
  if (prepares.includes(action) && !(action==='mjnext' && prefetch?.contest)) {
    offer=await receipts.contribution(request,action,data,prefetch)
    if (offer) data={...data,wallShare:{ticket:offer.ticket,share:offer.share}}
  }
  if (action==='mjjoin') data={...data,supportsSichuan:true,supportsHighCaps:true}
  if (action==='mjjoin' || data.variant==='sichuan') data={...data,bloodVersion:2}
  let result
  try { result=await request(action,{...data,deferKongs:true}) }
  catch (error) {
    if (!['mjjoin','mjcreate','mjsolo'].includes(action) || !uncertain(error)) throw error
    const state=await request('mjcurrent',{deferKongs:true}).catch(()=>null)
    if (!matchesEntry(action,data,state?.room)) throw error
    result=state
  }
  const first=result.room || result.frames?.[0]
  if (first?.variant==='sichuan' || first?.game?.variant==='sichuan') await require('./sichuan').load()
  if (action==='mjdissolve' || action==='mjleave') {
    try {receipts.abandon(data.id)} catch (_) {}
  }
  if (offer && result.room && (action==='mjsolo' || result.room.id!==data.id)) {
    receipts.associate(result.room,offer.ticket)
  }
  return result
}
module.exports={call}
