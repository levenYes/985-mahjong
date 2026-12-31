const {describe,raiseMenu,format,units,parseAmount}=require('./view')
const {tableActions}=require('./actions')
const {createTableSound}=require('./sound')
const prefs='985-poker-view-v1'
const api=()=>getApp().account
const lobby='/hall/pages/lobby/lobby'
const digits=['1','2','3','4','5','6','7','8','9','清空','0','退格']
const newKey=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2)
const titles={create:'开桌',join:'加入',start:'开局',act:'操作',next:'下一手',restart:'重新开局',leave:'离桌',
  topup:'补入申请',show:'亮牌',straddle:'第三盲设置',shareStats:'统计设置'}
const shareable=r=>r?.mode==='friends' && (r.phase==='waiting' ||
  r.edition===2 && r.phase!=='queued' && r.players.filter(p=>!p.departed).length+(r.queue?.length||0)<8)

Page({
  ...tableActions(api,wx),
  data:{room:null,motion:null,v:{},loading:true,busy:false,uncertain:false,error:'',sheet:'',digits,code:'',amount:0,seconds:0,
    autoNext:true,prefold:false,nextSeconds:0,peek:[],peeking:false,profile:null,focusPlayer:null,historyStats:false,statsError:'',
    bb:true,green:true,sound:true,safeTop:22,safeRight:100,safeBottom:0},
  onLoad(query={}) {
    this.serial=0
    try {
      const stored=wx.getStorageSync(prefs)
      this.setData({autoNext:stored?.autoNext!==false,bb:stored?.bb!==false,green:stored?.green!==false,sound:stored?.sound!==false})
    } catch(_) {}
    this.cues=createTableSound(getApp().pokerAudio || wx)
    this.cues.setEnabled(this.data.sound)
    wx.hideShareMenu?.()
    if(/^\d{6}$/.test(query.code||'')) {
      this.invite={code:query.code,id:query.invite || ''}
      this.setData({code:query.code})
    }
  },
  measure() {
    // The first call while navigating from the lobby can still be landscape.
    const w=wx.getWindowInfo?.()
    if(!w || w.windowWidth>w.windowHeight)return
    const cap=wx.getMenuButtonBoundingClientRect?.()
    const fits=cap?.left>w.windowWidth/2 && cap.right<=w.windowWidth && cap.top<100
    const safeTop=Math.max(w.statusBarHeight||0,fits?cap.top-5:0)
    const safeRight=fits?Math.ceil(w.windowWidth-cap.left+5):100
    const safeBottom=Math.max(0,w.screenHeight-(w.safeArea?.bottom||w.screenHeight))||0
    if(safeTop!==this.data.safeTop || safeRight!==this.data.safeRight || safeBottom!==this.data.safeBottom)
      this.setData({safeTop,safeRight,safeBottom})
  },
  onResize() {this.measure()},
  onReady() {this.measure()},
  preference(e) {
    const {bb,green,sound,room,sheet,autoNext}=this.data
    if(sheet && sheet!=='menu')return
    const toggle=e.currentTarget.dataset.toggle
    const next={autoNext:toggle==='auto'?!autoNext:autoNext,bb:toggle==='unit'?!bb:bb,green:toggle==='felt'?!green:green,sound:toggle==='sound'?!sound:sound}
    if(toggle==='auto')this.nextPaused=!next.autoNext
    if(next.sound!==sound) {
      this.cues.setEnabled(next.sound)
      if(next.sound)this.cues.preview()
    }
    try {wx.setStorageSync(prefs,next)} catch(_) {}
    this.setData({...next,...(next.bb!==bb?{v:describe(room,next.bb)}:{})})
  },
  onShow() {
    this.measure()
    this.active=true
    this.setData({loading:true})
    return this.refresh()
  },
  onHide() {
    this.cues?.pause()
    this.active=false
    this.serial++
    clearTimeout(this.timer)
    clearInterval(this.clock)
    this.stopMotion()
    this.setData({...this.resetActions(),busy:false,sheet:'',motion:null})
    this.nextPaused=!!this.data.v.done
  },
  onUnload(){this.onHide(); this.cues?.destroy()},
  onShareAppMessage() {
    const r=this.data.room
    if(shareable(r))
      return {title:'来打 985Poker · 房号 '+r.code,imageUrl:'/poker/deep.jpg',path:'/poker/index?code='+r.code+'&invite='+r.id}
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
      this.cues?.pause()
      this.pending=null
      this.invite=null
      wx.hideShareMenu?.()
      clearInterval(this.clock)
      this.stopMotion()
      this.setData({...this.resetActions(),room:null,motion:null,v:{},code:'',sheet:'',error:'',loading:true,uncertain:false})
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
    if(!error && v.botTurn)delay=Math.max(v.self.folded?180:395,(this.revealUntil||0)-Date.now())
    if(!error && v.solo && !v.botTurn)delay=8000
    this.timer=setTimeout(()=>this.refresh(),delay)
  },
  stopMotion() {
    clearTimeout(this.cleanupMotion)
    this.latestMotion=null
    this.revealUntil=0
  },
  paint(patch,motion,start) {
    if(motion===undefined)return this.setData(patch)
    this.stopMotion()
    this.latestMotion=motion
    patch.motion=motion
    // Let newly dealt cards turn face up before asking the next bot to act.
    // Human controls and the server action clock are never held up.
    if(motion?.botAfter)this.revealUntil=Date.now()+motion.botAfter
    this.setData(patch,()=>{
      if(!this.active || this.latestMotion!==motion)return
      start()
      if(motion)this.cleanupMotion=setTimeout(()=>{
        if(this.latestMotion!==motion)return
        this.stopMotion()
        this.setData({motion:null})
      },motion.until)
    })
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
      patch.v=describe(room,this.data.bb)
      if(shareable(room)&&!shareable(prev))wx.showShareMenu?.({menus:['shareAppMessage']})
      if(shareable(prev)&&!shareable(room))wx.hideShareMenu?.()
      if(!room||!prev||room.id!==prev.id||room.me!==prev.me||room.number!==prev.number) {
        Object.assign(patch,this.resetActions())
      } else {
        if(room.hand?.street!==prev.hand?.street)patch.prefold=false
        const seat=this.data.focusPlayer?.seat
        if(this.data.sheet==='stats'&&seat!=null) {
          if(patch.v.seats[seat]?.departed||room.hand?.result&&!prev.hand?.result) {
            this.inspecting=null
            Object.assign(patch,{sheet:'',profile:null,historyStats:false,focusPlayer:null})
          } else if(seat!==room.me&&!patch.v.seats[seat]?.shareStats&&this.data.profile?.history) {
            Object.assign(patch,{profile:{table:this.data.profile.table,history:null},historyStats:false})
          }
        }
        if(patch.v.ready)Object.assign(patch,{peek:[],peeking:false})
      }
      const invite=this.invite
      if(room) {
        const added=patch.v.self.added-(this.data.v.self?.added||0)
        if(prev?.id===room.id&&prev.me===room.me&&prev.number+1===room.number&&added>0)
          wx.showToast({title:'已补入 '+format(added,this.data.bb),icon:'none'})
        if(invite && (invite.id?room.id===invite.id:room.code===invite.code))this.invite=null
        else if(invite && !invite.dismissed && !invite.warned) {
          invite.warned=true
          wx.showToast({title:'你还在另一桌，离桌后可加入邀请',icon:'none'})
        }
        const sameTurn=room.options && room.actionVersion!=null && prev?.actionVersion===room.actionVersion
        if(!prev || room.id!==prev.id || prev.number!==room.number || room.me!==prev.me ||
            !sameTurn && ['raise','freeFold','allCall'].includes(this.data.sheet) ||
            this.data.sheet==='show' && (!room.canShow || patch.v.ready) ||
            this.data.sheet==='topup' && room.topUpMax!==prev.topUpMax)patch.sheet=''
      } else if(invite && !invite.dismissed && this.data.sheet!=='join') {
        patch.sheet='join'
        patch.code=invite.code
      } else if(prev) {
        patch.sheet=''
        patch.code=''
      }
    }
    if(this.active && this.cues)this.cues.update(room,(motion,start)=>this.paint(patch,motion,start))
    else this.setData(patch)
    this.countdown(room,serverTime)
    this.armNext()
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
      if(!pending)return this.followAction()
    } catch(e) {
      if(token!==this.serial)return
      this.syncOwner()
      this.pauseNext()
      this.setData({prefold:false,loading:false,uncertain:true,error:this.pending?'未确认刚才的操作，请核对牌桌':e.message||'暂时连不上牌桌'})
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
    if(this.data.v.done)this.pauseNext()
    this.inspecting=null
    this.setData({busy:true,error:'',prefold:false,peeking:false})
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
      this.setData({sheet:'',profile:null,focusPlayer:null,historyStats:false})
      this.display(state)
      if(op==='topup')wx.showToast({title:'已申请补入 '+format(params.amount,this.data.bb)+'，下一手到账',icon:'none'})
      if(op==='straddle'&&r.mode==='solo')wx.showToast({title:params.enabled?'下一手启用第三盲':'下一手仅收大小盲',icon:'none'})
      if(op==='shareStats')wx.showToast({title:params.enabled?'已向本桌展示好友桌历史':'已停止展示好友桌历史',icon:'none'})
      return
    }
    if(error.status>=400 && error.status<500 && error.status!==408) {
      this.remember(null)
      wx.showToast({title:error.message,icon:'none',duration:2500})
    } else this.setData({uncertain:true,sheet:'',error:'正在核对刚才的操作…'})
    return this.refresh()
  },
  create(){return this.send('create',{mode:'friends',edition:2})},
  solo(){return this.send('create',{mode:'solo',edition:2})},
  matches(e) {
    const {id,version}=e.currentTarget.dataset
    return !!this.data.room && id===this.data.room.id && Number(version)===this.data.room.version
  },
  matchesTurn(e) {
    if(this.matches(e))return true
    const {id,version}=e.currentTarget.dataset
    const r=this.data.room
    return !!r?.options && r.id===id && r.actionVersion!=null &&
      Number.isSafeInteger(Number(version)) && Number(version)>=r.actionVersion && Number(version)<=r.version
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
    return this.send('join',{code,edition:2,...(invite?{invite}:{})})
  },
  digit(e) {
    const key=e.currentTarget.dataset.key
    const code=this.data.code
    this.setData({code:key==='清空'?'':key==='退格'?code.slice(0,-1):(code+key).slice(0,6)})
  },
  open(e) {
    const sheet=e.currentTarget.dataset.sheet
    if(this.data.busy)return
    if(this.data.v.done)this.pauseNext()
    if(this.data.prefold)this.setData({prefold:false})
    if(sheet==='show'&&(!this.matches(e)||!this.data.room.canShow||this.data.v.ready))return
    if(sheet==='topup')return this.openTopup()
    if(sheet==='raise') {
      const r=this.data.room
      if(!this.matchesTurn(e) || !r.options?.legal.includes('raise') || this.data.busy || this.data.loading || this.data.uncertain)return
      const {bb}=this.data
      const menu=raiseMenu(r,bb)
      const pick=e.currentTarget.dataset.n
      if(pick!=null && !menu.quick.some(item=>item.n===Number(pick)))return
      const amount=pick==null?menu.value:Number(pick)
      this.setData({sheet,menu,amount,edit:units(amount,bb),summary:format(amount,bb),invalid:false})
    } else this.setData({sheet})
  },
  close(){
    if(this.data.busy)return
    if(this.data.sheet==='join' && this.invite)this.invite.dismissed=true
    if(this.data.sheet==='stats')this.inspecting=null
    this.setData({sheet:'',profile:null,focusPlayer:null,statsError:'',historyStats:false})
    this.armNext()
  },
  noop(){},
  size(e) {
    if(!['raise','topup'].includes(this.data.sheet) || this.data.busy)return
    const {menu:{lo,hi},bb}=this.data
    const input=e.currentTarget.dataset.input
    const raw=e.currentTarget.dataset.n ?? e.detail.value
    const amount=input?parseAmount(raw,bb):Number(raw)
    const edit=input?String(raw):units(amount,bb)
    const invalid=!Number.isInteger(amount)||amount<lo||amount>hi
    this.setData({amount,edit,invalid,summary:invalid?'':format(amount,bb)})
  },
  play(e) {
    const {action}=e.currentTarget.dataset
    const {room,amount}=this.data
    if(!this.matchesTurn(e) || !room.options?.legal.includes(action))return
    const confirm=action==='fold'&&this.data.v.freeFold?'freeFold':
      action==='call'&&this.data.v.modern&&this.data.v.callAll?'allCall':''
    if(confirm) {
      if(!this.data.sheet)return this.setData({sheet:confirm})
      if(this.data.sheet!==confirm||e.currentTarget.dataset.confirm!==confirm)return
    }
    if(action==='raise' && (this.data.sheet!=='raise'||this.data.invalid||!Number.isInteger(amount)||amount<room.options.minRaiseTo||amount>room.options.maxRaiseTo))return
    return this.send('act',{action,...(action==='raise'?{raiseTo:amount}:{})})
  }
})
