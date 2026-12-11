Page({
  data:{guide:require('./guide'),cap:3},
  onLoad({cap}) {if ([3,4,5].includes(Number(cap))) this.setData({cap:Number(cap)})},
})
