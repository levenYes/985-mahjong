const api = require('../../room')
const {roundLimits, defaultRoundLimit, defaultMinDealerMa, maxInitialDealerMa, validMinDealerMa, bloodCaps} = require('../../match')

Page({
  data: {blood:false, caps:bloodCaps, cap:bloodCaps[0], roundLimits, roundLimit:defaultRoundLimit, minDealerMa:defaultMinDealerMa, maColumns:[{unit:" 码", values:Array.from({length:maxInitialDealerMa+1}, (_, i)=>i)}],
    wheelOpen:false, wheelValue:[defaultMinDealerMa], wheelMoving:false, busy:false, created:false, error:''},

  onShow() {
    this.active=true
    if (this.room) this.enterTable()
  },
  onHide() { this.active=false },
  onUnload() { this.active=false },

  chooseVariant(e) {
    if (!this.data.busy && !this.room) this.setData({blood:e.currentTarget.dataset.variant==='sichuan',error:''})
  },
  chooseCap(e) {
    const cap=Number(e.currentTarget.dataset.cap)
    if (!this.data.busy && !this.room && this.data.caps.includes(cap)) this.setData({cap})
  },
  chooseRoundLimit(e) {
    const limit=Number(e.currentTarget.dataset.limit)
    if (!this.data.busy && !this.room && roundLimits.includes(limit)) {
      this.setData({roundLimit:limit})
    }
  },
  openMaWheel() {
    if (this.data.busy || this.room) return
    this.setData({wheelOpen:true, wheelMoving:false, wheelValue:[this.data.minDealerMa]})
  },
  changeMa(e) {
    if (this.data.wheelOpen && validMinDealerMa(e.detail.value[0])) {
      this.setData({wheelValue:e.detail.value})
    }
  },
  startMaScroll() { this.setData({wheelMoving:true}) },
  endMaScroll() { this.setData({wheelMoving:false}) },
  cancelMa() { this.setData({wheelOpen:false}) },
  confirmMa() {
    if (this.data.wheelOpen && !this.data.wheelMoving) {
      this.setData({minDealerMa:this.data.wheelValue[0], wheelOpen:false, error:''})
    }
  },
  cancel() {
    if (!this.data.busy) wx.navigateBack()
  },
  async confirmCreate() {
    if (this.data.busy) return
    if (this.room) return this.enterTable()
    if (this.data.wheelOpen) return
    const minDealerMa = this.data.minDealerMa
    this.setData({busy:true,error:''})
    try {
      const {room}=await api.call('mjcreate',{roundLimit:this.data.roundLimit,confirmBotFill:true,
        ...(this.data.blood?{variant:'sichuan',cap:this.data.cap}:{minDealerMa})})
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
