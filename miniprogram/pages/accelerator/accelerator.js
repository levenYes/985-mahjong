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
  if(s.phase==='off')hint=s.canStart?(s.auto?'指定牌友在大厅反复连不上或进入好友房时自动开启。':'自动开启已暂停，可手动开启。'):
    '关闭后请等 2 分钟，24 小时内最多开启 4 次。'
  if(s.phase==='off' && s.why==='error')hint='上次开启失败，资源已回收。稍后可重新开启。'
  if(s.phase==='on'){
    if(s.until*1000-Date.now()<=900000)hint='即将达到 8 小时上限，线路会切回直连。'
    else if(s.playerPlaying==null)hint='正在核对牌局状态…'
    else if(s.playerPlaying)hint='本场进行中，即使全员直连也会保留加速。'
    else hint=(s.afterMatch?'本场已结束或牌友已离桌，':'等待指定牌友开局，')+left+'后自动回收。'
  }
  if(s.phase==='closing' && s.remaining)hint='已恢复直连，约 '+left+'后释放实例。'
  const action=s.canStart?'start':s.canStop?'stop':''
  const standby=s.phase==='on' && s.playerPlaying && !s.players
  return {state:s,label:standby?'加速待命':labels[s.phase],hint,action,elapsed:minutes(s.elapsed),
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
  toggleAuto(){return this.toggle(true)},
  async toggle(auto=false){
    const {state,busy}=this.data
    // tap handlers also receive a WeChat event object.
    const setting=auto===true
    const action=setting?(state?.auto?'pause':'resume'):this.data.action
    if(!this.visible || busy || this.reading || !action || !state || (state.alert && action==='start'))return
    clearTimeout(this.timer)
    this.setData({busy:true})
    const start=action==='start'
    const pause=action==='pause'
    const terms='每小时约 0.14 元，流量约 7.49 元/GB。最长 8 小时，24 小时最多 4 次。'
    try {
      const agreed=await new Promise(resolve=>wx.showModal({
        title:setting?(pause?'暂停自动开启？':'恢复自动开启？'):(start?'开启新加坡加速？':'关闭新加坡加速？'),
        content:setting?(pause?'暂停后不再自动开通。已开启的线路仍按原规则计费和回收。':
          '指定牌友在大厅反复连不上或进入好友房时会自动付费开启。'+terms):
          start?'指定牌友打牌期间保留线路，未开局等候 30 分钟。'+terms:
          (state.players?'仍有 '+state.players+' 位牌友在使用加速。':'')+'将恢复直连，缓存过期后释放实例，其间仍计费。',
        confirmText:setting?(pause?'确认暂停':'确认恢复'):(start?'确认开启':'确认关闭'),
        success:r=>resolve(r.confirm),fail:()=>resolve(false)
      }))
      if(!agreed || !this.visible)return
      const result=await getApp().account.call('gacontrol',{action,revision:state.revision})
      if(this.visible)this.setData({...view(result),error:''})
    } catch(e){
      this.setData({action:'',error:(e.message || '操作结果未知')+' 请刷新核对。'})
    } finally {this.setData({busy:false});this.schedule()}
  }
})
