function title(mode,event) {
  if(mode==='king')return '第 '+event+' 届'
  const d=new Date(event+8*3600000)
  return d.getUTCFullYear()+' 年 '+(d.getUTCMonth()+1)+' 月 '+d.getUTCDate()+' 日'
}
Page({
  data:{items:[],mode:'',busy:false,error:'',selected:null},
  onLoad(options) {
    this.mode=options.mode==='king'?'king':'weekend'
    this.preferred=Number(options.event)
    this.setData({mode:this.mode})
  },
  onShow(){return this.load()},
  onHide(){this.request=null},
  onUnload(){this.onHide()},
  async load(){
    const request=this.request={}
    this.setData({busy:true,error:''})
    try{
      const result=await getApp().account.call('mjcupreplays',{mode:this.mode})
      if(request!==this.request)return
      const items=result.items.map(r=>{
        const bands=[]
        for(let i=0;i<r.rounds.length;i+=16){
          const rounds=r.rounds.slice(i,i+16)
          bands.push({rounds,first:rounds[0],last:rounds[rounds.length-1]})
        }
        return {...r,bands,label:title(this.mode,r.event)}
      })
      const event=this.data.selected?.event || this.preferred
      const selected=items.find(x=>x.event===event)||items[0]||null
      this.setData({items,selected,busy:false})
    }catch(e){
      if(request===this.request)this.setData({busy:false,error:e.message||'暂时无法读取回放'})
    }
  },
  select(e) {
    const selected=this.data.items.find(x=>x.event===Number(e.currentTarget.dataset.event))
    if(selected)this.setData({selected})
  },
  play(e){
    const {selected,mode}=this.data
    const round=Number(e.currentTarget.dataset.round)
    if(!selected?.rounds.includes(round))return
    const params=mode==='king'?'king='+selected.event+'&slot='+selected.slot:'weekend='+selected.event
    wx.navigateTo({url:'/mahjong/pages/table/table?'+params+'&replay='+round,
      fail:()=>wx.showToast({title:'未能打开回放，请重试',icon:'none'})})
  },
})
