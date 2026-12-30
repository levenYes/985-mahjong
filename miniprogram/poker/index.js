const {describe,raiseMenu}=require('./view')
const api=()=>getApp().account
const lobby='/hall/pages/lobby/lobby'
const digits=['1','2','3','4','5','6','7','8','9','清空','0','退格']
const newKey=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2)
const titles={create:'开桌',join:'加入',start:'开局',act:'操作',next:'下一手',restart:'重新开局',leave:'离桌'}

Page({
  data:{room:null,v:{},loading:true,busy:false,uncertain:false,error:'',sheet:'',digits,code:'',amount:0,seconds:0},
  onLoad(query={}) {
    this.serial=0
    wx.hideShareMenu?.()
    if(/^\d{6}$/.test(query.code||'')) {
      this.invite={code:query.code,id:query.invite || ''}
      this.setData({code:query.code})
    }
  },
  onShow() {
    this.active=true
    this.setData({loading:true})
    return this.refresh()
  },
  onHide() {
    this.active=false
    this.serial++
    clearTimeout(this.timer)
    clearInterval(this.clock)
    this.setData({busy:false,sheet:''})
  },
  onUnload(){this.onHide()},
  onShareAppMessage() {
    const r=this.data.room
    if(r?.phase==='waiting' && r.mode==='friends')
      return {title:'来打 985Poker · 房号 '+r.code,path:'/poker/index?code='+r.code+'&invite='+r.id}
    return {title:'985Poker · 无限注德州扑克',path:'/poker/index',imageUrl:'/assets/mahjong-felt.jpg'}
  },
  back() {
    if(getCurrentPages().length>1)wx.navigateBack()
    else wx.reLaunch({url:lobby})
  },
  copyCode() {
    const code=this.data.room?.code
    if(code)wx.setClipboardData({data:code})
  },
  // Retain only the action reference across interruptions. The server owns the cards and chips.
  syncOwner() {
    const id=api().profile?.id
    if(this.owner===id)return
    if(this.owner) {
      this.pending=null
      this.invite=null
      wx.hideShareMenu?.()
      clearInterval(this.clock)
      this.setData({room:null,v:{},code:'',sheet:'',error:'',loading:true,uncertain:false})
    }
    this.owner=id
  },
  pendingRef() {return '985-poker-pending:'+this.owner},
  remember(value) {
    const ref=this.pendingRef()
    this.pending=value
    try {
      if(value) wx.setStorageSync(ref,value)
      else wx.removeStorageSync(ref)
    } catch(_) {}
  },
  schedule() {
    clearTimeout(this.timer)
    const {room,v,error}=this.data
    if(!this.active || !room && !error)return
    let delay=error?2700:room?.phase==='playing'?900:1500
    if(!error && v.botTurn)delay=v.self.folded?180:395
    if(!error && v.solo && !v.botTurn)delay=8000
    this.timer=setTimeout(()=>this.refresh(),delay)
  },
  countdown(room,serverTime) {
    clearInterval(this.clock)
    if(!room?.deadline)return
    const end=Date.now()+room.deadline-serverTime
    const tick=()=>{
      const seconds=Math.max(0,Math.ceil((end-Date.now())/1000))
      if(this.data.seconds!==seconds)this.setData({seconds})
    }
    tick()
    this.clock=setInterval(tick,500)
  },
  display({room,serverTime},message='') {
    const prev=this.data.room
    const changed=!room || !prev || room.id!==prev.id || room.version!==prev.version || room.me!==prev.me
    const patch={loading:false,busy:false,error:message,uncertain:false}
    if(changed) {
      patch.room=room
      patch.v=describe(room)
      if(room?.phase==='waiting' && prev?.phase!=='waiting')wx.showShareMenu?.({menus:['shareAppMessage']})
      if(prev?.phase==='waiting' && room?.phase!=='waiting')wx.hideShareMenu?.()
      const invite=this.invite
      if(room) {
        if(invite && (invite.id?room.id===invite.id:room.code===invite.code))this.invite=null
        else if(invite && !invite.dismissed && !invite.warned) {
          invite.warned=true
          wx.showToast({title:'你还在另一桌，离桌后可加入邀请',icon:'none'})
        }
        if(!prev || room.id!==prev.id || prev.number!==room.number || this.data.sheet==='raise')patch.sheet=''
      } else if(invite && !invite.dismissed && this.data.sheet!=='join') {
        patch.sheet='join'
        patch.code=invite.code
      } else if(prev) {
        patch.sheet=''
        patch.code=''
      }
    }
    this.setData(patch)
    this.countdown(room,serverTime)
    this.schedule()
  },
  async refresh() {
    if(!this.active || this.data.busy)return
    const token=++this.serial
    clearTimeout(this.timer)
    try {
      this.syncOwner()
      if(!api().profile)await api().ensureProfile()
      if(token!==this.serial)return
      this.syncOwner()
      if(!this.pending) {
        try {this.pending=wx.getStorageSync(this.pendingRef())||null} catch(_) {}
      }
      const pending=this.pending
      // Do not read a negative acknowledgement while this same page is still sending.
      if(pending && this.writing===pending.key)return
      const status=await api().call('poker',{op:'state',...(pending?{key:pending.key,resolve:true}:{})})
      if(token!==this.serial)return
      const {room:prior}=this.data
      if(this.owner!==api().profile?.id)return this.refresh()
      this.display(status)
      if(pending) {
        this.remember(null)
        const title=status.accepted?pending.title+'已生效':'这次'+pending.title+'未生效，请按当前牌桌操作'
        wx.showToast({title,icon:'none',duration:2600})
      } else if(prior && !status.room)wx.showToast({title:'当前已不在桌上',icon:'none'})
    } catch(e) {
      if(token!==this.serial)return
      this.syncOwner()
      this.setData({loading:false,uncertain:true,error:this.pending?'未确认刚才的操作，请核对牌桌':e.message||'暂时连不上牌桌'})
      if(e.status!==409 || api().profile)this.schedule()
    }
  },
  async send(op,params={}) {
    if(!this.active || this.data.busy || this.data.loading || this.data.uncertain)return
    if(this.owner!==api().profile?.id)return this.refresh()
    const r=this.data.room
    const body={op,key:newKey(),...(r?{id:r.id,version:r.version}:{}),...params}
    const token=++this.serial
    clearTimeout(this.timer)
    this.remember({key:body.key,title:titles[op]})
    this.setData({busy:true,error:''})
    this.writing=body.key
    let state,error
    try {state=await api().call('poker',body)} catch(e) {error=e}
    if(this.writing===body.key)this.writing=null
    if(token!==this.serial) {
      if(this.active && this.pending?.key===body.key)return this.refresh()
      return
    }
    this.setData({busy:false})
    if(this.owner!==api().profile?.id) {
      this.syncOwner()
      if(error?.status===409 && !api().profile) {
        this.setData({loading:false,uncertain:true,error:error.message})
        return
      }
      return this.refresh()
    }
    if(!error) {
      this.remember(null)
      this.setData({sheet:''})
      this.display(state)
      return
    }
    if(error.status>=400 && error.status<500 && error.status!==408) {
      this.remember(null)
      wx.showToast({title:error.message,icon:'none',duration:2500})
    } else this.setData({uncertain:true,sheet:'',error:'正在核对刚才的操作…'})
    return this.refresh()
  },
  create(){return this.send('create',{mode:'friends'})},
  solo(){return this.send('create',{mode:'solo'})},
  matches(e) {
    const {id,version}=e.currentTarget.dataset
    return !!this.data.room && id===this.data.room.id && Number(version)===this.data.room.version
  },
  start(e){if(this.matches(e))return this.send('start')},
  leave(e){if(this.matches(e))return this.send('leave')},
  next(e){
    if(!this.matches(e))return
    const {op}=e.currentTarget.dataset
    const phase=this.data.room.phase
    if(op==='next' && phase==='settled' || op==='restart' && phase==='finished')return this.send(op)
  },
  join(){
    const {code}=this.data
    if(!/^\d{6}$/.test(code))return
    const invite=code===this.invite?.code?this.invite.id:''
    return this.send('join',{code,...(invite?{invite}:{})})
  },
  digit(e) {
    const key=e.currentTarget.dataset.key
    const code=this.data.code
    this.setData({code:key==='清空'?'':key==='退格'?code.slice(0,-1):(code+key).slice(0,6)})
  },
  open(e) {
    const sheet=e.currentTarget.dataset.sheet
    if(sheet==='raise') {
      const r=this.data.room
      if(!r?.options?.legal.includes('raise') || this.data.busy || this.data.uncertain)return
      const menu=raiseMenu(r)
      this.setData({sheet,menu,amount:menu.value,invalid:false})
    } else this.setData({sheet})
  },
  close(){
    if(this.data.busy)return
    if(this.data.sheet==='join' && this.invite)this.invite.dismissed=true
    this.setData({sheet:''})
  },
  noop(){},
  size(e) {
    const {lo,hi}=this.data.menu
    const raw=e.currentTarget.dataset.n ?? e.detail.value
    const amount=/^\d+$/.test(String(raw))?Number(raw):''
    this.setData({amount,invalid:!Number.isInteger(amount)||amount<lo||amount>hi})
  },
  play(e) {
    const {action}=e.currentTarget.dataset
    const {room,amount}=this.data
    if(!this.matches(e) || !room.options?.legal.includes(action))return
    if(action==='raise' && (!Number.isInteger(amount)||amount<room.options.minRaiseTo||amount>room.options.maxRaiseTo))return
    return this.send('act',{action,...(action==='raise'?{raiseTo:amount}:{})})
  }
})
