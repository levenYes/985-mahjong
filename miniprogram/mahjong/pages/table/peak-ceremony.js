const titles={up:'段位晋升',down:'段位下降',place:'首次定段'}

const tierNames=['青铜','白银','黄金','铂金','钻石','王者']

// Offsets from the first rendered frame: rank-launch lifts at 34% of 1.45s,
// and rank-crack lights up between 45% and 64% of .7s.
const cueDelay={up:493,down:350}

function stopSound(page) {
  clearTimeout(page.rankCueTimer)
  const audio=page.rankAudio
  page.rankAudio=null
  if (audio) audio.destroy()
}

function prepareSound(page,kind) {
  stopSound(page)
  if (!(kind in cueDelay) || !page.data.sound || !page.data.effectsVolume || !wx.createInnerAudioContext) return
  const audio=wx.createInnerAudioContext({useWebAudioImplement:true})
  page.rankAudio=audio
  const finish=()=>{if (page.rankAudio===audio) stopSound(page)}
  audio.onEnded(finish)
  audio.onError(finish)
  audio.volume=page.data.effectsVolume/100
  audio.src='/assets/rank-'+kind+'.mp3'
  return audio
}

function present(page) {
  const peak=page.data.peak, result=peak?.result
  if (!page.active || page.g?.phase!=='ended' || !result?.change || page.data.winStage ||
      (page.data.sheet && page.data.sheet!=='result')) return
  const key=peak.season+'/'+page.id+'/'+result.number
  if (page.rankSeen===key) return
  page.rankSeen=key
  try {
    if (wx.getStorageSync('985-peak-rank-seen')===key) return
    wx.setStorageSync('985-peak-rank-seen',key)
  } catch (_) {}
  const {kind,from}=result.change
  const audio=prepareSound(page,kind)
  page.setData({rankCeremony:{kind,title:titles[kind],from,previousLevel:tierNames.indexOf(from),tier:result.tier,level:result.level,
    previous:result.previous,rating:result.rating,delta:result.delta}},()=>{
    if (!audio || page.rankAudio!==audio) return
    page.rankCueTimer=setTimeout(()=>{
      if (page.active && page.data.sound && page.data.effectsVolume && page.rankAudio===audio) audio.play()
    },cueDelay[kind])
  })
  clearTimeout(page.rankTimer)
  page.rankTimer=setTimeout(()=>dismiss(page),3600)
}
function dismiss(page) {
  stopSound(page)
  clearTimeout(page.rankTimer)
  if (page.data.rankCeremony) page.setData({rankCeremony:null})
}
module.exports={present,dismiss,stopSound}
