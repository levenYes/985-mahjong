// Room errors from the current service. A gateway 403/404 or a denied action
// says nothing about membership and must never dismiss a live table.
function roomGone(e) {
  return (e.status===403 && ['你已不在这个麻将房间','请先加入房间'].includes(e.message)) ||
    (e.status===404 && ['房间已结束','房间已结束或不存在'].includes(e.message))
}
function uncertain(e) {
  return !!e.connection || e.status===408 || e.status>=500
}
async function resolveExit(api,id,error,canRematch) {
  if (!roomGone(error) && !uncertain(error)) return {}
  // A lost seat in the old room can mean everyone confirmed. Only mjstate
  // scoped to that room can distinguish its successor from an unrelated seat.
  if (canRematch) {
    try {
      const {room}=await api.call('mjstate',{id})
      if (!room?.id) return {unknown:true}
      return room.id===id ? {stayed:true} : {next:room}
    } catch (e) {
      return roomGone(e) ? {left:true} : {unknown:true}
    }
  }
  if (roomGone(error)) return {left:true}
  try {
    const {room}=await api.call('mjcurrent')
    return {left:room===null || !!room?.id && room.id!==id}
  } catch (_) { return {} }
}
// A delayed write reply can arrive after the live feed has already shown
// the result. Only a matching snapshot settles the player's intent.
function alreadyApplied(action,room,before,body) {
  const g=room?.game, round=before?.round
  switch (action) {
    case 'mjturn':
    case 'mjrespond': {
      if (!g || g.round!==round) return false
      const tile=body.tile || before.pending?.tile || before.drawn
      if (body.kind==='win')
        return g.results.some(w=>w.seat===0 && w.tile===tile && w.source===(before.pending?.source ?? null))
      if (!['pon','openKan','concealedKan','addedKan'].includes(body.kind)) return false
      const matches=m=>m.kind===body.kind && m.tile===tile
      return g.players[0].melds.some(matches) && !before.players[0].melds.some(matches)
    }
    case 'mjready': return room?.selfReady || !!g
    case 'mjstart': return !!g
    case 'mjnext': return g?.round>round || g?.round===round && room.selfNextReady
    case 'mjrematch': return room?.rematch?.mine
    case 'mjexchange': return g?.round===round && (g.submitted || g.phase!=='exchange')
    case 'mjdingque': return g?.round===round && g.players[0].missing===body.suit
    default: return false
  }
}
const staleAction={
  mjstart:'座位有变化，请重新确认开局',
  mjrematch:'有牌友离桌，无法原班续桌',
  mjrespond:'响应时间已过，请看最新牌面',
  mjturn:'牌面有变化，请看最新牌面',
  mjdrawvote:'本次流局申请已结束',
  mjdrawrequest:'流局申请有变化，请重新确认',
}
module.exports={roomGone,uncertain,resolveExit,alreadyApplied,staleAction}
