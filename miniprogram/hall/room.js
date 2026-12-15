// Lobby reads only display room summaries. All mutations go through the complete
// room client, including the original wall commitment and Sichuan rules.
let loading
function roomClient() {
  if (!require.async) return Promise.reject(Error('请升级微信后再进入牌桌'))
  if (!loading) {
    loading=require.async('../mahjong/room.js').catch(()=>{
      loading=null
      throw Error('牌桌加载失败，请重试')
    })
  }
  return loading
}

function prepare() {
  roomClient().catch(()=>{})
  try {
    if (require.async && wx.getStorageSync('practice-sound')!==false && wx.getStorageSync('practice-effects-volume')!==0)
      require.async('../table-audio/ready.js').catch(()=>{})
  } catch (_) { /* The table can still load the voices when it opens. */ }
}

async function call(action,data,stillHere) {
  if (action==='mjcurrent' || action==='mjstate')
    return getApp().account.call(action,{...data,deferKongs:true})
  const api=await roomClient()
  if (stillHere && !stillHere()) return
  return api.call(action,data)
}

module.exports={call,prepare}
