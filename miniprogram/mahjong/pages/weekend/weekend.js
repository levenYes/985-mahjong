const {usage}=require('../../../usage')
const api = require('../../room')

function day(stamp) {
  const date = new Date(stamp+8*3600000)
  return (date.getUTCMonth()+1)+'月'+date.getUTCDate()+'日'
}

Page({
  data:{board:null,rules:false,busy:false,error:''},
  onShow() {
    usage.feature('weekend')
    this.visible=true
    this.refresh()
  },
  onHide() {
    this.visible=false
    this.reading=null
    clearTimeout(this.timer)
  },
  onUnload() { this.onHide() },
  async refresh() {
    clearTimeout(this.timer)
    if (!this.visible || this.reading || this.data.busy) return
    const read=this.reading={}
    try {
      const board=await api.call('mjweekend')
      if (!this.visible || read!==this.reading) return
      const mine=board.rows.find(row=>row.mine)
      const close=day(board.endsAt-1)
      const next=day(board.startsAt+7*86400000)
      this.setData({board,hasEntries:board.rows.length>0,mine:mine || null,error:'',
        period:day(board.startsAt)+' – '+close,
        schedule:board.open ? close+' 24:00 截止' : next+' 18:00 开赛'})
    } catch(e) {
      if (this.visible && read===this.reading) this.setData({error:e.message})
    } finally {
      if (read===this.reading) {
        this.reading=null
        if (this.visible && !this.data.busy) this.timer=setTimeout(()=>this.refresh(),2000)
      }
    }
  },
  toggleRules() { this.setData({rules:!this.data.rules}) },
  async enter(e) {
    const {board,busy}=this.data
    if (busy || !board?.open) return
    this.reading=null
    let changed=false
    clearTimeout(this.timer)
    this.setData({busy:true,openingSize:e.currentTarget.dataset.size || 0,error:''})
    try {
      const {room}=await api.call('mjweekendstart',{startsAt:board.startsAt,played:board.played,
        roundLimit:e.currentTarget.dataset.size})
      if (this.visible) await wx.navigateTo({url:'/mahjong/pages/table/table?id='+room.id})
    } catch(e) {
      changed=e.status===409 && /刷新榜单|本期已完赛/.test(e.message)
      if (this.visible) this.setData({error:changed?'正在更新榜单…':e.message || '暂时无法进入牌桌'})
    } finally {
      this.setData({busy:false,openingSize:0})
      if (this.visible && changed) await this.refresh()
      else if (this.visible) this.timer=setTimeout(()=>this.refresh(),2000)
    }
  },
})
