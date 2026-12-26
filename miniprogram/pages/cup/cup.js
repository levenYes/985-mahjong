function title(mode,event) {
  if(mode==='king')return '第 '+event+' 届'
  const d=new Date(event+8*3600000)
  return d.getUTCFullYear()+' 年 '+(d.getUTCMonth()+1)+' 月 '+d.getUTCDate()+' 日'
}

// Both lists arrive in round order. Missing recordings must not move the next group.
function groupRounds(rounds) {
  const bands=[]
  for(const round of rounds){
    const group=Math.floor((round-1)/16)
    let band=bands[bands.length-1]
    if(band?.group!==group){
      band={group,first:round,rounds:[]}
      bands.push(band)
    }
    band.last=round
    band.rounds.push(round)
  }
  return bands
}

const viewer=()=>getApp().account.profile?.id
const keyOf=item=>item.event+':'+(item.slot??'')
Page({
  data:{items:[],mode:'',busy:false,error:'',selected:null,bandIndex:0,lastRound:0,scores:{}},
  onLoad(options) {
    this.mode=options.mode==='king'?'king':'weekend'
    this.preferred=this.initial=Number(options.event)||0
    this.owner=viewer()
    this.visits=new Map()
    if(this.owner!=null && this.initial && options.round){
      const key=keyOf({event:this.initial,slot:Number(options.slot)||undefined})
      this.visits.set(key,{lastRound:Number(options.round),scores:{}})
    }
    this.setData({mode:this.mode})
  },
  onShow(){
    // Restore the chosen band immediately while the list refreshes.
    if(this.opening && this.owner===viewer())this.setData(this.selection(this.data.selected))
    this.opening=null
    return this.load()
  },
  onHide(){this.request=null},
  onUnload(){this.onHide();this.opening=null;this.visits.clear()},
  syncOwner(){
    const owner=viewer()
    if(owner===this.owner)return
    this.owner=owner
    this.opening=null
    this.visits.clear()
    this.preferred=this.initial
    this.setData({items:[],...this.selection(null)})
  },
  selection(selected){
    const visit=selected && this.visits.get(keyOf(selected))
    const lastRound=visit && selected.rounds.includes(visit.lastRound)?visit.lastRound:0
    const bandIndex=lastRound?selected.bands.findIndex(b=>b.rounds.includes(lastRound)):0
    const scores=visit?.scores||{}
    const missing=!selected && this.preferred?title(this.mode,this.preferred):''
    return {selected,missing,lastRound,bandIndex,scores,hasScores:Object.keys(scores).length>0}
  },
  async load(){
    this.syncOwner()
    const request=this.request={}
    const owner=this.owner
    this.setData({busy:true,error:''})
    try{
      const result=await getApp().account.call('mjcupreplays',{mode:this.mode})
      if(request!==this.request)return
      this.syncOwner()
      if(owner!=null && owner!==this.owner)throw new Error('账号已切换，请重新读取回放')
      const items=result.items.filter(r=>r.rounds.length).map(r=>({
        ...r,bands:groupRounds(r.rounds),label:title(this.mode,r.event)
      }))
      const event=this.data.selected?.event || this.preferred
      const selected=(event?items.find(x=>x.event===event):items[0])||null
      const next=this.selection(selected)
      // A tap or swipe may have changed the visible group during the request.
      // Match the group by round range, since missing recordings shift indexes.
      const current=this.data.selected
      if(selected && current && keyOf(selected)===keyOf(current)){
        const group=current.bands[this.data.bandIndex]?.group
        const index=selected.bands.findIndex(b=>b.group===group)
        if(index>=0)next.bandIndex=index
      }
      this.setData({items,...next,busy:false})
    }catch(e){
      if(request!==this.request)return
      this.syncOwner()
      this.setData({busy:false,error:e.message||'暂时无法读取回放'})
    }
  },
  select(e) {
    this.syncOwner()
    const selected=this.data.items.find(x=>x.event===Number(e.currentTarget.dataset.event))
    if(!selected)return
    this.preferred=selected.event
    this.setData(this.selection(selected))
  },
  showBand(bandIndex){
    this.syncOwner()
    if(this.data.selected?.bands[bandIndex])this.setData({bandIndex})
  },
  jump(e){this.showBand(Number(e.currentTarget.dataset.index))},
  swipe(e){if(e.detail.source==='touch')this.showBand(e.detail.current)},
  play(e){
    this.syncOwner()
    const {selected,mode}=this.data
    const round=Number(e.currentTarget.dataset.round)
    if(this.opening || !selected?.rounds.includes(round))return
    const params=mode==='king'?'king='+selected.event+'&slot='+selected.slot:'weekend='+selected.event
    const key=keyOf(selected),owner=this.owner
    const visit=this.opening={lastRound:round,scores:{...this.visits.get(key)?.scores}}
    // Only the opened replay can supply its own hand score, never a tournament net score.
    const current=()=>this.opening===visit && owner!=null && owner===viewer()
    wx.navigateTo({url:'/mahjong/pages/table/table?'+params+'&replay='+round,
      success:()=>{if(current())this.visits.set(key,visit)},
      events:{cupRoundScore:score=>{
        const delta=score?.delta
        if(current() && Number.isFinite(delta))visit.scores[round]=(delta>0?'+':'')+delta
      }},
      fail:()=>{
        if(this.opening===visit)this.opening=null
        wx.showToast({title:'未能打开回放，请重试',icon:'none'})
      }})
  },
})
