const {standings}=require('../../peak-display')
const {usage}=require('../../../usage')
const api=require('../../room')
const {day,records,signup,challenge,confirmation,checked,topics}=require('./challenge')
Page({
  data:{board:null,previous:false,stats:false,busy:false,error:'',rules:false,
    topics,topic:'',challenge:false,panel:'register',form:null,arena:null,confirm:null,checking:false,notice:''},
  onShow(){
    usage.feature('peak')
    this.visible=true;this.refresh()},
  onHide(){this.visible=false;this.reading=null;clearTimeout(this.timer)},
  onUnload(){this.onHide()},
  display(raw){
    const board=standings(raw),{v3}=board
    const {board:old,form,confirm,checking,panel}=this.data
    const next={board,period:day(board.season)+' – '+day(board.endsAt-1),error:'',checking:false}
    if(board.previousV3){
      next.previousRecords=records(board.previousChallenge)
      const winners=board.previous.filter(p=>p.champion).map(p=>p.name)
      next.pastResult=winners.length?'上季冠军 · '+winners.join('、'):'无人打满 5 场常规，上季未产生冠军'
    }
    if(v3){
      const r=v3.registration,prior=old?.v3?.registration
      const sameDay=old?.day===board.day&&old?.season===board.season
      const samePhase=sameDay&&r?.phase===prior?.phase
      // Preserve the names too, so a player who disappears from the list
      // can be identified and removed from a draft after the next poll.
      const draft=samePhase&&form?.dirty?form.choices.filter(p=>p.selected):null
      next.form=signup(r,draft)
      next.arena=challenge(board)
      next.notice=''
      if(draft&&next.form.dirty&&r.revision!==prior.revision)next.notice='登记有变化，暂存的选择已保留。'
      if(!samePhase&&form?.dirty)next.notice='时段已变，未提交的选择未沿用。'
      if(v3.duel&&v3.duel.id!==old?.v3?.duel?.id)next.panel='duel'
      else if(!sameDay&&panel==='duel'&&!v3.duel)next.panel='history'
      if(confirm){
        const current=samePhase&&confirmation(board,next.form,confirm.action)
        if(JSON.stringify(current)!==JSON.stringify(confirm)){
          next.confirm=null
          next.notice='状态已更新，请重新确认。'
        }
      }
      if(checking)next.notice='已核对 · '+checked(board,this.verifyWrite)
    }else if(old?.v3){
      Object.assign(next,{challenge:false,confirm:null,arena:null,form:null,notice:'',topic:''})
    }
    this.setData(next)
  },
  async refresh(){
    clearTimeout(this.timer)
    if(!this.visible || this.reading || this.data.busy)return
    const read=this.reading={}
    try{
      const board=await api.call('mjpeak',{rulesVersion:3})
      if(this.visible && read===this.reading)this.display(board)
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
  toggleRules(){this.setData({rules:!this.data.rules,confirm:null})},
  expand({currentTarget:{dataset:{topic}}}){this.setData({topic:this.data.topic===topic?'':topic})},
  toggleChallenge(){
    const {challenge:show,rules,board,arena}=this.data
    const panel=arena.pending||arena.canPlay?'duel':board.v3.registration?'register':board.v3.duel?'duel':'register'
    this.setData({challenge:!show||rules,rules:false,previous:false,stats:false,panel,confirm:null,notice:''})
  },
  showPanel({currentTarget:{dataset:{panel}}}){
    this.setData({challenge:true,rules:false,panel,confirm:null,notice:''})
  },
  choose({currentTarget:{dataset:{key}}}){
    const {board,form,busy,checking,confirm}=this.data,r=board.v3?.registration
    if(busy||checking||confirm||!r||r.phase==='waiting')return
    const row=form.choices.find(p=>p.key===key)
    if(!row)return
    const selected=form.choices.filter(p=>p.selected&&p.key!==key)
    if(!row.selected){
      if(form.formal&&selected.length>=2)return
      if(!form.formal)selected.length=0
      selected.push(row)
    }
    this.setData({form:signup(r,selected),notice:''})
  },
  ask({currentTarget:{dataset:{action}}}){
    const {board,form,busy,checking}=this.data
    if(!busy&&!checking)this.setData({confirm:confirmation(board,form,action),notice:''})
  },
  cancel(){this.setData({confirm:null})},
  approve(){
    const {confirm,form}=this.data
    if(!confirm||this.data.busy||this.data.checking)return
    if(confirm.action==='enter')return this.startRegular()
    if(confirm.action==='submit')return this.write('mjpeakregister',{
      revision:confirm.revision,kind:form.formal?'apply':'intent',keys:form.keys})
    return this.write('mjpeakreply',{duelId:confirm.duelId,reply:confirm.action})
  },
  play(){
    if(this.data.arena?.canPlay)return this.write('mjpeakduel',{duelId:this.data.board.v3.duel.id,roundLimit:4})
  },
  startRegular(){
    return this.write('mjpeakstart',{played:this.data.board.mine.played,roundLimit:4,rulesVersion:3})
  },
  async write(action,payload){
    const {busy,checking,board}=this.data
    if(busy||checking||!board.v3)return
    this.reading=null
    clearTimeout(this.timer)
    this.setData({busy:true,confirm:null,error:'',notice:''})
    try{
      const result=await api.call(action,{season:board.season,day:board.day,...payload})
      if(action==='mjpeakstart'||action==='mjpeakduel'){
        if(this.visible)await wx.navigateTo({url:'/mahjong/pages/table/table?id='+encodeURIComponent(result.room.id)})
      }else this.display(result)
    }catch{
      // Never replay a write on transport failure. Keep controls locked
      // until a subsequent read has determined the actual state.
      this.verifyWrite={action,payload,when:board.day}
      this.setData({checking:true})
    }finally{
      this.setData({busy:false})
      if(this.visible&&this.data.checking)await this.refresh()
      else if(this.visible)this.timer=setTimeout(()=>this.refresh(),1500)
    }
  },
  async enter(){
    const {board,busy,form,checking,confirm}=this.data
    if(!board || busy || checking || confirm || (board.day && board.today>=board.limit))return
    if(board.v3){
      const warning=confirmation(board,form,'enter')
      if(warning)return this.setData({challenge:true,rules:false,panel:'register',confirm:warning})
      return this.startRegular()
    }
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
