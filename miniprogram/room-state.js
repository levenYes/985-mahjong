// Room errors from the current service. A gateway 403/404 or a denied action
// says nothing about membership and must never dismiss a live table.
function roomGone(e) {
  return (e.status===403 && ['你已不在这个麻将房间','请先加入房间'].includes(e.message)) ||
    (e.status===404 && ['房间已结束','房间已结束或不存在'].includes(e.message))
}
function uncertain(e) {
  return !!e.connection || e.status===408 || e.status>=500
}
async function confirmedExit(api,id,e) {
  if (roomGone(e)) return true
  if (!uncertain(e)) return false
  // The write may have committed before its reply was lost. Never repeat a
  // write, or follow a rematch and accidentally leave that new room.
  try {
    const {room}=await api.call('mjcurrent')
    return room===null || !!room?.id && room.id!==id
  } catch (_) { return false }
}
module.exports={roomGone,uncertain,confirmedExit}
