Page({
  data:{guide:require('./guide'),cap:5},
  onLoad({cap}) {if ([5,6,7].includes(Number(cap))) this.setData({cap:Number(cap)})},
})
