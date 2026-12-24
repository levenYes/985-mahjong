const {standings}=require('../../peak-display')
const {usage}=require('../../../usage')
const api=require('../../room')
function day(stamp) {
  const date=new Date(stamp+8*3600000)
  return (date.getUTCMonth()+1)+'月'+date.getUTCDate()+'日'
}
Page({
  data:{board:null,previous:false,stats:false,busy:false,error:'',rules:false},
  onShow(){
    usage.feature('peak')
    this.visible=true;this.refresh()},
  onHide(){this.visible=false;this.reading=null;clearTimeout(this.timer)},
  onUnload(){this.onHide()},
  async refresh(){
    clearTimeout(this.timer)
    if(!this.visible || this.reading || this.data.busy)return
    const read=this.reading={}
    try{
      const board=standings(await api.call('mjpeak'))
      if(this.visible && read===this.reading){
        this.setData({board,period:day(board.season)+' – '+day(board.endsAt-1),error:''})
      }
    }catch(error){if(this.visible && read===this.reading)this.setData({error:error.message})}
    finally{
      if(read===this.reading){
        this.reading=null
        if(this.visible && !this.data.busy)this.timer=setTimeout(()=>this.refresh(),5000)
      }
    }
  },
  togglePrevious(){this.setData({previous:!this.data.previous,stats:false})},
  toggleStats(){this.setData({stats:!this.data.stats})},
  toggleRules(){this.setData({rules:!this.data.rules})},
  async enter(){
    const {board,busy}=this.data
    if(!board || busy || (board.day && board.today>=board.limit))return
    this.reading=null
    let changed=false
    clearTimeout(this.timer)
    this.setData({busy:true,error:''})
    try{
      const {room}=await api.call('mjpeakstart',{season:board.season,day:board.day,played:board.mine.played,roundLimit:4})
      if(this.visible)await wx.navigateTo({url:'/mahjong/pages/table/table?id='+encodeURIComponent(room.id)})
    } catch(error) {
      changed=error.status===409 && error.message.includes('刷新榜单')
      if(this.visible)this.setData({error:changed?'正在更新榜单…':error.message || '暂时无法进入牌桌'})
    } finally {
      this.setData({busy:false})
      if(this.visible && changed) await this.refresh()
      else if(this.visible)this.timer=setTimeout(()=>this.refresh(),1500)
    }
  }
})
