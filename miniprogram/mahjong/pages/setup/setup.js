const {usage}=require('../../../usage')
const api = require('../../room')
const {roundLimits, defaultRoundLimit, defaultMinDealerMa, maxInitialDealerMa, validMinDealerMa, bloodCaps} = require('../../match')

const settingsKey='985-friend-room-settings'
function readSettings() {
  try { return wx.getStorageSync(settingsKey) || {} } catch (_) { return {} }
}
function savedRounds(settings,variant) {
  const limit=settings?.[variant]?.roundLimit
  return roundLimits.includes(limit) ? limit : defaultRoundLimit
}

Page({
  data: {blood:false, caps:bloodCaps, cap:bloodCaps[0], roundLimits, roundLimit:defaultRoundLimit, minDealerMa:defaultMinDealerMa, maColumns:[{unit:" 码", values:Array.from({length:maxInitialDealerMa+1}, (_, i)=>i)}],
    wheelOpen:false, wheelValue:[defaultMinDealerMa], wheelMoving:false, busy:false, created:false, error:''},

  onLoad() {
    usage.feature('friends')
    const settings=readSettings()
    const blood=settings.variant==='sichuan'
    const cap=settings.sichuan?.cap, ma=settings['985']?.minDealerMa
    this.roundsByVariant={'985':savedRounds(settings,'985'),sichuan:savedRounds(settings,'sichuan')}
    this.setData({blood,roundLimit:this.roundsByVariant[blood?'sichuan':'985'],
      cap:bloodCaps.includes(cap)?cap:bloodCaps[0], minDealerMa:validMinDealerMa(ma)?ma:defaultMinDealerMa})
  },
  onShow() {
    this.active=true
    if (this.room) this.enterTable()
  },
  onHide() { this.active=false },
  onUnload() { this.active=false },

  chooseVariant(e) {
    if (this.data.busy || this.room) return
    const variant=e.currentTarget.dataset.variant
    this.roundsByVariant ??= {}
    this.roundsByVariant[this.data.blood?'sichuan':'985']=this.data.roundLimit
    this.setData({blood:variant==='sichuan',roundLimit:this.roundsByVariant[variant] ?? defaultRoundLimit,error:''})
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
      const variant=this.data.blood?'sichuan':'985'
      if (!room.started && room.roundLimit===this.data.roundLimit && (room.variant || '985')===variant &&
          (this.data.blood ? room.cap===this.data.cap : room.minDealerMa===minDealerMa)) {
        const options=this.data.blood ? {cap:room.cap} : {minDealerMa}
        try {
          wx.setStorageSync(settingsKey,{...readSettings(),variant,[variant]:{roundLimit:room.roundLimit,...options}})
        } catch (_) {}
      }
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
