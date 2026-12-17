// 仅供本期赛前展示。榜单、开放状态和进桌参数始终使用服务器返回的比赛。
const startsAt = Date.UTC(2026,11,18,10)
const endsAt = Date.UTC(2026,11,20,16)
const notice = {startsAt,endsAt,total:64,preselected:true,timed:true}

function showInLobby(now) {
  return now>=Date.UTC(2026,11,13,16) && now<startsAt
}

module.exports={notice,showInLobby}
