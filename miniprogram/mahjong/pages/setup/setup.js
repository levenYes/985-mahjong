const api = require('../../room')
const {roundLimits, defaultRoundLimit, defaultMinDealerMa, maxInitialDealerMa, validMinDealerMa} = require('../../match')

Page({
  data: {roundLimits, roundLimit:defaultRoundLimit, minDealerMa:String(defaultMinDealerMa), maxInitialDealerMa, busy:false, created:false, error:''},

  onShow() {
    this.active=true
    if (this.room) this.enterTable()
  },
  onHide() { this.active=false },
  onUnload() { this.active=false },

  chooseRoundLimit(e) {
    const limit=Number(e.currentTarget.dataset.limit)
    if (!this.data.busy && !this.room && roundLimits.includes(limit)) {
      this.setData({roundLimit:limit})
    }
  },
  editMinDealerMa(e) {
    if (!this.data.busy && !this.room) this.setData({minDealerMa:e.detail.value, error:''})
  },
  cancel() {
    if (!this.data.busy) wx.navigateBack()
  },
  async confirmCreate() {
    if (this.data.busy) return
    if (this.room) return this.enterTable()
    const raw = this.data.minDealerMa
    const minDealerMa = Number(raw)
    if (!/^\d+$/.test(raw) || !validMinDealerMa(minDealerMa)) {
      this.setData({error:'请输入 0 至 '+maxInitialDealerMa+' 之间的整数'})
      return
    }
    this.setData({busy:true,error:''})
    try {
      const {room}=await api.call('mjcreate',{roundLimit:this.data.roundLimit,minDealerMa})
      this.room=room
      this.getOpenerEventChannel().emit('roomCreated',room)
      this.setData({created:true})
      if (this.active) this.enterTable()
    } catch (error) {
      this.setData({busy:false,error:error.message || '创建失败，请重试'})
    }
  },
  enterTable() {
    if (this.opening) return
    this.opening=true
    this.setData({busy:true,error:''})
    wx.redirectTo({
      url:'/mahjong/pages/table/table?id='+this.room.id,
      fail:()=>{
        this.opening=false
        this.setData({busy:false,error:'房间已创建，点下方按钮进入'})
      },
    })
  },
})
