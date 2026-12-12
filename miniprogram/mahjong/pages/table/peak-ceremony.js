const titles={up:'段位晋升',down:'段位下降',place:'首次定段'}

const tierNames=['青铜','白银','黄金','铂金','钻石','王者']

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
  page.setData({rankCeremony:{kind,title:titles[kind],from,previousLevel:tierNames.indexOf(from),tier:result.tier,level:result.level,
    previous:result.previous,rating:result.rating,delta:result.delta}})
  clearTimeout(page.rankTimer)
  page.rankTimer=setTimeout(()=>dismiss(page),3600)
}
function dismiss(page) {
  clearTimeout(page.rankTimer)
  if (page.data.rankCeremony) page.setData({rankCeremony:null})
}
module.exports={present,dismiss}
