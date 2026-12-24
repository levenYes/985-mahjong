const {usage}=require('../../../usage')
const api = require('../../room')
const {notice,third,editions}=require('../../../weekend-notice')

function day(stamp) {
  const date = new Date(stamp+8*3600000)
  return (date.getUTCMonth()+1)+'月'+date.getUTCDate()+'日'
}

Page({
  data:{board:null,rules:false,busy:false,error:'',film:'',muted:true},
  onShow() {
    usage.feature('weekend')
    this.visible=true
    this.refresh()
  },
  onHide() {
    this.closeFilm()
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
      const next=board.startsAt+7*86400000
      const upcoming=!board.open && editions.find(item=>item.startsAt===next)
      const preview=!!upcoming
      const {startsAt,endsAt,total,timed,preselected}=upcoming || board
      const featured=(preview || board.open) && startsAt===notice.startsAt
      const thirdEdition=(preview || board.open) && startsAt===third.startsAt
      const deadline=((new Date(endsAt+8*3600000)).getUTCHours() || 24)+':00'
      const phase=preview?'preview':board.open?'live':'closed'
      const rules=phase===this.data.phase ? this.data.rules : preview
      this.setData({board,hasEntries:board.rows.length>0,mine:mine || null,error:'',
        phase,preview,rules,featured,thirdEdition,
        ...(!featured || !rules ? {film:''} : {}),
        details:{startsAt,total,timed,preselected,deadline,hours:(endsAt-startsAt)/3600000,period:day(startsAt)+' – '+day(endsAt-1)},
        period:day(board.startsAt)+' – '+close,
        schedule:board.open ? close+' '+deadline+' 截止' : day(next)+' 18:00 开赛'})
    } catch(e) {
      if (this.visible && read===this.reading) this.setData({error:e.message})
    } finally {
      if (read===this.reading) {
        this.reading=null
        if (this.visible && !this.data.busy) {
          // 手机时间只用于对齐一次刷新，能否开桌由服务端判定。
          const untilStart=this.data.details?.startsAt-Date.now()
          const delay=this.data.preview && untilStart>0 ? Math.min(untilStart,2000) : 2000
          this.timer=setTimeout(()=>this.refresh(),delay)
        }
      }
    }
  },
  toggleRules() { this.setData({rules:!this.data.rules,film:''}) },
  playFilm() {
    if (!this.data.featured || !this.data.rules || this.data.busy) return
    const muted=wx.getStorageSync?.('practice-sound')===false || wx.getStorageSync?.('practice-effects-volume')===0
    this.setData({film:'playing',muted})
  },
  closeFilm() { if (this.data.film) this.setData({film:''}) },
  filmError() { if (this.data.film==='playing') this.setData({film:'error'}) },
  retryFilm() { this.playFilm() },
  async enter(e) {
    const {board,busy}=this.data
    if (busy || this.data.film || !board?.open) return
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
