const labels={trial:'七天试用中',opening:'正在开启',on:'加速中',closing:'正在关闭',off:'未开启'}
function minutes(seconds) {
  const n=Math.ceil(seconds/60)
  return (n>=60?Math.floor(n/60)+' 小时 ':'')+(n%60)+' 分钟'
}
function deadline(sec) {
  const date=new Date((sec+28800)*1000)
  return (date.getUTCMonth()+1)+' 月 '+date.getUTCDate()+' 日 '+date.getUTCHours()+':'+String(date.getUTCMinutes()).padStart(2,'0')
}
function view(s){
  const left=minutes(s.remaining)
  let hint=s.step
  if(s.phase==='trial')hint='北京时间 '+deadline(s.until)+' 到期。自动回收后可按需开启。'
  if(s.phase==='off')hint=s.canStart?'请提前 10～15 分钟开启。最多运行 8 小时。':
    '关闭后请等 2 分钟，24 小时内最多开启 4 次。'
  if(s.phase==='off' && s.why==='error')hint='上次开启失败，资源已回收。稍后可重新开启。'
  if(s.phase==='on'){
    if(s.until*1000-Date.now()<=900000)hint='即将达到 8 小时上限，线路会切回直连。'
    else if(s.players)hint='牌友正在桌上。连续 15 分钟无人使用后自动回收。'
    else hint=(s.used?'暂无牌友在桌，':'等待加速牌友，')+left+'后自动回收。'
  }
  if(s.phase==='closing' && s.remaining)hint='已恢复直连，约 '+left+'后释放实例。'
  const action=s.canStart?'start':s.canStop?'stop':''
  return {state:s,label:labels[s.phase],hint,action,elapsed:minutes(s.elapsed),
    price:Number(s.estimated).toFixed(2),volume:s.traffic==null?'统计中':Number(s.traffic).toFixed(1)+' MB'}
}
Page({
  data:{state:null,busy:false,error:'',action:''},
  onShow(){this.visible=true;return this.refresh()},
  onHide(){this.visible=false;clearTimeout(this.timer)},
  onUnload(){this.onHide()},
  schedule(){
    clearTimeout(this.timer)
    if (this.visible) this.timer=setTimeout(()=>this.refresh(),['opening','closing'].includes(this.data.state?.phase)?5000:20000)
  },
  async refresh(){
    if(this.data.busy || this.reading)return
    this.reading=true
    try {
      const result=await getApp().account.call('gacontrol',{action:'status'})
      if(this.visible)this.setData({...view(result),error:''})
    } catch(e){
      if(this.visible)this.setData({error:e.message || '无法读取加速状态',state:null,action:''})
    } finally {this.reading=false;this.schedule()}
  },
  async toggle(){
    const {action,state,busy}=this.data
    if(!this.visible || busy || this.reading || !action || !state || (state.alert && action==='start'))return
    clearTimeout(this.timer)
    this.setData({busy:true})
    const start=action==='start'
    try {
      const agreed=await new Promise(resolve=>wx.showModal({
        title:start?'开启新加坡加速？':'关闭新加坡加速？',
        content:start?'直连连续失败时，牌友可自动尝试新加坡线路。每小时约 0.14 元，流量约 7.49 元/GB。首次等候 30 分钟，最长 8 小时。':
          (state.players?'仍有 '+state.players+' 位牌友在桌，切换可能短暂断线。':'')+'将恢复直连，缓存过期后释放实例，其间仍计费。',
        confirmText:start?'确认开启':'确认关闭',success:r=>resolve(r.confirm),fail:()=>resolve(false)
      }))
      if(!agreed || !this.visible)return
      const result=await getApp().account.call('gacontrol',{action,revision:state.revision})
      if(this.visible)this.setData({...view(result),error:''})
    } catch(e){
      this.setData({action:'',error:(e.message || '操作结果未知')+' 请刷新核对。'})
    } finally {this.setData({busy:false});this.schedule()}
  }
})
