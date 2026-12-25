// 赛前使用预告。开赛、截止、榜单与进桌参数以服务器为准。
const hour=3600000
const notice={startsAt:Date.UTC(2026,11,18,10),endsAt:Date.UTC(2026,11,20,16),total:64,preselected:true,timed:true}
const third={...notice,total:72,startsAt:Date.UTC(2026,11,25,10),endsAt:Date.UTC(2026,11,27,10)}
const editions=[notice,third]
function showInLobby(now) {
  return editions.some(item=>now>=item.startsAt-(168-54)*hour && now<item.startsAt)
}
module.exports={notice,third,editions,showInLobby}
