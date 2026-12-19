const request=(action,data)=>getApp().account.call(action,{...data,deferKongs:true})
const {avatarUrl}=require('../../profile-avatar')

function view(board){
  const {rows,capacity,endsAt,now,mine,stats}=board
  const seats=Array.from({length:capacity},(_,i)=>rows.find(r=>r.slot===i+1)||{slot:i+1,empty:true})
  for(const r of rows){
    r.photo=avatarUrl(r.avatar)
    r.initial=Array.from(r.name)[0]||'友'
  }
  const minutes=Math.max(0,Math.ceil((endsAt-now)/60000))
  const left=Math.floor(minutes/60)+' 小时 '+minutes%60+' 分'
  const canPlay=board.state==='playing' && mine && mine.played<board.total
  const resume=canPlay && mine.played<mine.target
  const rate=stats.games?Math.round((stats.crowns+stats.silver+stats.bronze)*100/stats.games):0
  return {board,seats,left,others:board.active.filter(item=>item.event!==board.event),canPlay:!!canPlay,resume:!!resume,rate}
}

Page({
  data:{board:null,busy:false,error:'',panel:'',rounds:[]},
  onShow(){this.visible=true;this.read(this.data.board?.event)},
  onHide(){this.visible=false;this.request=null;clearTimeout(this.timer)},
  onUnload(){this.onHide()},
  later(){
    clearTimeout(this.timer)
    if(this.visible)this.timer=setTimeout(()=>this.read(this.data.board?.event),3000)
  },
  async read(event){
    if(!this.visible||this.data.busy)return
    clearTimeout(this.timer)
    const req=this.request={}
    try{
      const board=await request('mjking',{event})
      if(this.request!==req)return
      this.setData({...view(board),error:'',...(this.data.board?.event!==event?{panel:''}:{})})
    }catch(e){
      if(this.request===req)this.setData({error:e.message||'读取失败，正在重试'})
    }finally{if(this.request===req)this.later()}
  },
  switchEvent(e){
    const event=Number(e.currentTarget.dataset.event)
    if(event>=1 && event<=this.data.board.waiting)this.read(event)
  },
  toggleRules(){this.setData({panel:this.data.panel==='rules'?'':'rules'})},
  close(){this.setData({panel:''})},
  confirmJoin(){this.setData({panel:'join'})},
  async act(e){
    const {board,busy}=this.data
    if(busy||!board)return
    const {action,size}=e.currentTarget.dataset
    this.request=null
    clearTimeout(this.timer)
    this.setData({busy:true,error:'',panel:''})
    try{
      const result=await request(action,{event:board.event,played:board.mine?.played,roundLimit:size})
      if(!this.visible)return
      if(action==='mjkingstart')await wx.navigateTo({url:'/mahjong/pages/table/table?id='+result.room.id})
      else this.setData(view(result))
    }catch(e){
      if(this.visible){
        const error=e.message||'操作未确认，请查看最新名单'
        this.setData({error})
        wx.showToast({title:error,icon:'none'})
      }
    }finally{
      this.setData({busy:false})
      if(this.visible)this.later()
    }
  },
  pick(e){
    const {board}=this.data
    const row=board.rows.find(r=>r.slot===Number(e.currentTarget.dataset.slot))
    if(board.state!=='closed'||!row?.played)return
    this.setData({panel:'replay',selected:row,rounds:Array.from({length:row.played},(_,i)=>i+1)})
  },
  replay(e){
    const {board,selected}=this.data
    wx.navigateTo({url:'/mahjong/pages/table/table?king='+board.event+'&slot='+selected.slot+'&replay='+e.currentTarget.dataset.round})
  },
  back(){wx.navigateBack({fail:()=>wx.reLaunch({url:'/hall/pages/lobby/lobby'})})},
})
