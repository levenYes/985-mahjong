const api=require('../../room')
function day(stamp) {
  const date=new Date(stamp+8*3600000)
  return (date.getUTCMonth()+1)+'月'+date.getUTCDate()+'日'
}
Page({
  data:{board:null,stats:false,busy:false,error:'',rules:false},
  onShow(){this.visible=true;this.refresh()},
  onHide(){this.visible=false;clearTimeout(this.timer)},
  onUnload(){this.onHide()},
  async refresh(){
    clearTimeout(this.timer)
    if(!this.visible || this.reading || this.data.busy)return
    this.reading=true
    try{
      const board=await api.call('mjpeak')
      if(this.visible)this.setData({board,period:day(board.season)+' – '+day(board.endsAt-1),error:''})
    }catch(error){if(this.visible)this.setData({error:error.message})}
    finally{
      this.reading=false
      if(this.visible && !this.data.busy)this.timer=setTimeout(()=>this.refresh(),5000)
    }
  },
  toggleStats(){this.setData({stats:!this.data.stats})},
  toggleRules(){this.setData({rules:!this.data.rules})},
  async enter(){
    const {board,busy}=this.data
    if(!board || busy)return
    clearTimeout(this.timer)
    this.setData({busy:true,error:''})
    try{
      const {room}=await api.call('mjpeakstart',{season:board.season,played:board.mine.played,roundLimit:4})
      if(this.visible)await wx.navigateTo({url:'/mahjong/pages/table/table?id='+encodeURIComponent(room.id)})
    }catch(error){if(this.visible)this.setData({error:error.message || '暂时无法进入牌桌'})}
    finally{
      this.setData({busy:false})
      if(this.visible)this.timer=setTimeout(()=>this.refresh(),1500)
    }
  }
})
