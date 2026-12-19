// Pass public totals only. Never put names, account keys or hands in a URL.
function open(wx,detail,seats,finish,batch) {
  wx.navigateTo({url:'/settlement/index',
    success:r=>r.eventChannel.emit('scores',{detail,seats,...(batch?{batch}:{})}),
    fail:()=>wx.showToast({title:'未能打开结算，请重试',icon:'none'}),complete:finish})
}
function roles(participants) {
  if (participants?.length!==4 || participants.some(p=>typeof p.key!=='string' || !p.key || p.key.startsWith('seat:'))) return null
  return participants.map(p=>p.key.startsWith('bot:'))
}
function tableDetail(data) {
  const mode=data.peak?'巅峰单排':data.weekend?.king?'王者锦标赛':data.weekend?'周末挑战赛':data.practiceRoom?'练习桌':
    data.number?'房号 '+data.number:'好友桌'
  return [mode,data.blood?'血战到底':'','共 '+data.round+' 局'].filter(Boolean).join('  ·  ')
}
module.exports={open,roles,tableDetail}
