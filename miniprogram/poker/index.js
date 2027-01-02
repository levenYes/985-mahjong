const {validRaise,point,buyInCap}=require('./presets')
const {bigBlind,describe,raiseMenu,format,units,parseAmount}=require('./view')
const {tableActions,socialTarget}=require('./actions')
const {createTableSound}=require('./sound')
const {sliderActions}=require('./slider')
const {clockActions}=require('./clock')
const {stageActions,clearStage}=require('./stage')
const {yearView,yearActions,yearRead,yearWrite,verifyYear,yearReceipt}=require('./newyear')
const prefs='985-poker-view-v1'
const api=()=>getApp().account
const lobby='/hall/pages/lobby/lobby'
const digits=['1','2','3','4','5','6','7','8','9','清空','0','退格']
const newKey=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2)
const titles={pause:'暂停',resume:'继续',create:'开桌',join:'加入',start:'开局',act:'操作',next:'下一手',fastNext:'直接下一手',nextSet:'开下一场',restart:'重新开局',leave:'离桌',
  watch:'站起围观',sit:'重新入座',away:'保座设置',awayNext:'下手暂离设置',ante:'前注设置',postStraddle:'补盲设置',
  react:'桌内回应',mute:'屏蔽设置',report:'举报',topup:'补入申请',show:'亮牌',straddle:'第三盲设置',shareStats:'统计设置'}
const shareable=r=>r?.mode==='friends' && !r.closing && !r.watching && (r.phase==='waiting' ||
  (r.edition===2||r.edition===3) && r.phase!=='queued' && r.players.filter(p=>!p.departed).length+(r.queue?.length||0)<8)

Page({
  ...tableActions(api,wx),
  ...sliderActions(wx),
  ...clockActions(),
  ...stageActions(),
  ...yearActions(wx,api),
  data:{isYear:false,yearAllowed:false,yearDenied:false,year:null,room:null,...clearStage(),v:{},loading:true,busy:false,uncertain:false,error:'',sheet:'',digits,shortDigits:digits.slice(0,9),legacyCode:false,code:'',slideId:0,draft:0,amount:0,seconds:0,elapsed:0,urgent:false,timeUp:false,
    response:null,awaySeconds:[],contact:null,autoNext:true,prefold:false,nextSeconds:0,peek:[],peeking:false,profile:null,focusPlayer:null,historyStats:false,statsError:'',
    quiet:false,bb:false,green:true,sound:true,safeTop:22,safeRight:100,safeBottom:0},
  onLoad(query={}) {
    this.serial=0
    try {
      // Older releases wrote bb:true even on a sound-only change.
      const stored=wx.getStorageSync(prefs)
      this.setData({quiet:stored?.quiet===true,autoNext:stored?.autoNext!==false,bb:stored?.unit==='bb',green:stored?.green!==false,sound:stored?.sound!==false})
    } catch(_) {}
    this.cues=createTableSound(getApp().pokerAudio || wx)
    this.cues.setEnabled(this.data.sound)
    wx.hideShareMenu?.()
    if(query.event==='ny2027') {
      this.setData({isYear:true})
    } else if(/^(?:[1-9]|\d{6})$/.test(query.code||'')) {
      this.invite={code:query.code,id:query.invite || ''}
      this.setData({code:query.code,legacyCode:query.code.length===6})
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
  onResize() {this.measure(); this.measureSlider()},
  onReady() {this.measure()},
  preference(e) {
    const {bb,green,sound,room,sheet,autoNext}=this.data
    const toggle=e.currentTarget.dataset.toggle
    const editing=sheet==='raise' && toggle==='unit'
    if(sheet && sheet!=='menu' && !editing)return
    if(editing && (this.drag||this.data.busy||this.expired()))return
    const next={quiet:toggle==='quiet'?!this.data.quiet:this.data.quiet,autoNext:toggle==='auto'?!autoNext:autoNext,bb:toggle==='unit'?!bb:bb,
      green:toggle==='felt'?!green:green,sound:toggle==='sound'?!sound:sound}
    if(toggle==='auto')this.nextPaused=!next.autoNext
    if(next.sound!==sound) {
      this.cues.setEnabled(next.sound)
      if(next.sound)this.cues.preview()
    }
    const mode=next.bb
    try {wx.setStorageSync(prefs,{...next,unit:next.bb?'bb':'points'})} catch(_) {}
    if(next.bb!==bb)next.v=describe(room,mode)
    if(editing) {
      const {amount,invalid}=this.data
      const menu=raiseMenu(room,mode)
      // Never reinterpret partial or invalid input in a different unit.
      Object.assign(next,{menu,edit:invalid?'':units(amount,mode,room),
        summary:invalid?'':format(amount,mode,room),raiseLeft:invalid?'':format(menu.hi-amount,mode,room)})
    }
    this.setData(next)
  },
  onShow() {
    this.measure()
    this.active=true
    this.setData({loading:true})
    return this.refresh()
  },
  onHide() {
    if(this.data.isYear) {
      this.dismissYearNotice()
      // Only explicit Pause stops time. Revalidate before painting again,
      // even when WeChat resumes with the same cached display name.
      if(this.data.room?.options) {
        const {id,version,phase}=this.data.year
        this.backgroundTurn={id,version,phase}
      }
      this.setData({year:null,room:null,v:{},loading:true})
    } else if(this.data.yearAllowed)this.setData({yearAllowed:false})
    this.cues?.pause()
    this.active=false
    this.serial++
    clearTimeout(this.timer)
    this.stopClock()
    this.stopMotion()
    this.setData({...this.resetActions(),busy:false,sheet:'',...clearStage()})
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
    if(this.data.isYear && this.data.room && !this.data.uncertain)return this.pauseYear()
    this.leavePokerPage()
  },
  leavePokerPage() {
    if(getCurrentPages().length>1)wx.navigateBack()
    else if(this.data.isYear)wx.redirectTo({url:'/poker/index'})
    else wx.reLaunch({url:lobby})
  },
  explainClock() {
    const {room,seconds,v}=this.data
    if(!room?.options || !room.deadline || !seconds)return
    wx.showToast({title:seconds+' 秒后自动'+(v.call?'弃牌':'过牌')+'，倒计时继续',icon:'none',duration:1400})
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
      if(this.data.isYear)this.dismissYearNotice()
      this.cues?.pause()
      this.pending=null
      this.yearAtTable=false
      this.backgroundTurn=null
      this.invite=null
      wx.hideShareMenu?.()
      this.stopClock()
      this.stopMotion()
      this.setData({...this.resetActions(),room:null,year:null,yearDenied:false,yearAllowed:false,...clearStage(),v:{},code:'',sheet:'',error:'',loading:true,uncertain:false})
    }
    this.owner=id
  },
  pendingRef() {return (this.data.isYear?'985-poker-ny2027:':'985-poker-pending:')+this.owner},
  remember(value) {
    const ref=this.pendingRef()
    this.pending=value
    try {
      if(value) wx.setStorageSync(ref,value)
      else wx.removeStorageSync(ref)
    } catch(_) {}
  },
  display(status,message='',dealt=false) {
    const {serverTime}=status
    const room=this.data.isYear&&!this.yearAtTable ? null : status.room
    const prev=this.data.room
    const roleChanged=!!room&&!!prev&&(room.phase==='ended'&&prev.phase!=='ended'||prev.watching!==room.watching||!!room.waitingSeat!==!!prev.waitingSeat||
      !!room.players[room.me]?.awayUntil!==!!prev.players[prev.me]?.awayUntil||room.phase==='queued'&&prev.phase!=='queued')
    const changed=roleChanged||!room || !prev || room.id!==prev.id || room.version!==prev.version || room.me!==prev.me || room.closing!==prev.closing ||
      room.social?.reactionSet!==prev.social?.reactionSet
    const patch={loading:false,busy:false,error:message,uncertain:false}
    if(this.data.isYear) {
      patch.year=yearView(status)
      patch.yearDenied=false
    } else if(this.data.yearAllowed!==(status.newYearAvailable===true))patch.yearAllowed=status.newYearAvailable===true
    if(changed) {
      patch.room=room
      patch.v=describe(room,this.data.bb)
      if(shareable(room)&&!shareable(prev))wx.showShareMenu?.({menus:['shareAppMessage']})
      if(shareable(prev)&&!shareable(room))wx.hideShareMenu?.()
      if(roleChanged||!room||!prev||room.id!==prev.id||room.me!==prev.me||room.number!==prev.number) {
        Object.assign(patch,this.resetActions())
      } else {
        if(room.hand?.street!==prev.hand?.street)patch.prefold=false
        const seat=this.data.focusPlayer?.seat
        if(['stats','report'].includes(this.data.sheet)&&seat!=null) {
          const target=patch.v.seats[seat]
          patch.contact=socialTarget(room,patch.v,seat)
          if(!target||target.departed||target.awayUntil||target.waiting||room.hand?.result&&!prev.hand?.result) {
            this.inspecting=null
            Object.assign(patch,{sheet:'',profile:null,historyStats:false,focusPlayer:null})
          } else if(seat!==room.me&&!patch.v.seats[seat]?.shareStats&&this.data.profile?.history) {
            Object.assign(patch,{profile:{table:this.data.profile.table,history:null},historyStats:false})
          }
        }
        if(this.data.sheet==='people'&&!patch.v.social)patch.sheet=''
        if(room.autoDeal&&patch.v.done&&!this.data.v.done&&this.data.sheet==='record')patch.sheet=''
        if(patch.v.ready)Object.assign(patch,{peek:[],peeking:false})
      }
      const invite=this.invite
      if(room) {
        const added=patch.v.self.added-(this.data.v.self?.added||0)
        if(prev?.id===room.id&&prev.number+1===room.number&&added>0)
          wx.showToast({title:'已补入 '+format(added,this.data.bb,room),icon:'none'})
        if(invite && (invite.id?room.id===invite.id:room.code===invite.code))this.invite=null
        else if(invite && !invite.dismissed && !invite.warned) {
          invite.warned=true
          wx.showToast({title:'你还在另一桌，离桌后可加入邀请',icon:'none'})
        }
        const sameTurn=room.options && room.actionVersion!=null && prev?.actionVersion===room.actionVersion
        if(roleChanged || !prev || room.id!==prev.id || prev.number!==room.number || room.me!==prev.me ||
            !sameTurn && ['raise','freeFold','allCall'].includes(this.data.sheet) ||
            this.data.sheet==='show' && (!room.canShow || patch.v.ready) ||
            this.data.sheet==='topup' && (room.topUpMax!==prev.topUpMax || (room.cash||room.funded) && room.phase!==prev.phase) ||
            this.data.sheet==='awayNext'&&(!room.canAwayNext||room.awayNext) ||
            this.data.sheet==='watch'&&!room.canWatch || this.data.sheet==='away'&&!room.canAway)patch.sheet=''
      } else if(invite && !invite.dismissed && !['join','buyin','returnSeat'].includes(this.data.sheet)) {
        patch.sheet='join'
        patch.code=invite.code
        patch.legacyCode=invite.code.length===6
      } else if(prev) {
        patch.sheet=''
        patch.code=''
      }
    }
    const v=patch.v||this.data.v
    if(v.done && room.turnSeconds && (v.timeout&&!this.data.isYear || this.data.loading))this.nextPaused=true
    this.pace(room,prev,v)
    this.countdown(room,serverTime,patch)
    if(patch.sheet!=null)this.clearSlider()
    if(this.active && this.cues)this.cues.update(room,(motion,start)=>this.paint(patch,motion,start),
      this.data.isYear?dealt:undefined,this.data.isYear&&v.done&&v.self.folded)
    else this.setData(patch)
    this.updateResponse(room,this.data.v,serverTime)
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
      // Don't consume an unseen bot's turn just by opening the table.
      const visible=this.data.room?this.data.year:this.backgroundTurn
      const query=this.data.isYear?yearRead(pending,this.yearAtTable&&visible):{op:'state',cashVersion:1,...(pending?{key:pending.key,resolve:true}:{})}
      const status=await api().call('poker',query)
      if(this.data.isYear)verifyYear(status,query)
      if(token!==this.serial)return
      const {room:prior}=this.data
      if(this.owner!==api().profile?.id)return this.refresh()
      if(this.data.isYear) {
        this.backgroundTurn=null
        if(!status.room||status.paused)this.yearAtTable=false
        // A live decision keeps its deadline even after closing the page.
        // Bring it straight back into view, never behind a Continue button.
        else if(pending||status.room.options)this.yearAtTable=true
      }
      this.display(status,'',!!(status.accepted&&['next','nextSet','start'].includes(pending?.step)))
      if(pending) {
        this.remember(null)
        const title=this.data.isYear?yearReceipt(pending,status):
          status.accepted?pending.title+'已生效':'这次'+pending.title+'未生效，请按当前牌桌操作'
        if(this.data.isYear)this.yearNoticeUntil=Date.now()+2600
        wx.showToast({title,icon:'none',duration:2600})
      } else if(prior && !status.room && !this.data.isYear)wx.showToast({title:'当前已不在桌上',icon:'none'})
      if(!pending)return this.followAction()
    } catch(e) {
      if(token!==this.serial)return
      if(this.data.isYear&&e.status===403&&e.code==='NY_PRIVATE'&&this.owner===api().profile?.id)return this.denyYear()
      this.syncOwner()
      this.pauseNext()
      this.cancelSlide()
      const retry=this.data.isYear?'操作结果待确认，请核对赛程':'未确认刚才的操作，请核对牌桌'
      this.setData({prefold:false,loading:false,uncertain:true,error:this.pending?retry:e.message||'暂时连不上牌桌'})
      if(e.status!==409 || api().profile)this.schedule()
    }
  },
  async send(op,params={}) {
    if(!this.active || this.data.busy || this.data.loading || this.data.uncertain||this.drag)return
    if(this.owner!==api().profile?.id)return this.refresh()
    if(op==='act' && this.expired())return
    const r=this.data.room
    const {isYear,year}=this.data
    if(isYear && (!year || !['start','next','nextSet','act','reveal','pause','resume'].includes(op)))return
    if(isYear)this.dismissYearNotice()
    const body=isYear?yearWrite(year,op,newKey(),params):{op,key:newKey(),...(r?{id:r.id,version:r.version}:{}),...params}
    const token=++this.serial
    clearTimeout(this.timer)
    this.remember({key:body.key,title:op==='reveal'?'揭榜':titles[op],...(isYear?{version:body.version,step:op}:{})})
    if(this.data.v.done)this.pauseNext()
    this.inspecting=null
    this.setData({busy:true,error:'',prefold:false,peeking:false})
    this.writing=body.key
    let state,error
    try {
      state=await api().call('poker',body)
      if(isYear)verifyYear(state,body)
    } catch(e) {error=e}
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
      this.setData({sheet:'',profile:null,focusPlayer:null,contact:null,historyStats:false})
      if(isYear)this.yearAtTable=!!state.room&&!state.paused
      this.display(state,'',op==='next'||op==='nextSet'||op==='start')
      if(op==='topup')wx.showToast({title:'已申请补入 '+format(params.amount,this.data.bb,r)+'，下一手到账',icon:'none'})
      if(op==='straddle'&&r.mode==='solo')wx.showToast({title:params.enabled?'下一手启用第三盲':'下一手仅收大小盲',icon:'none'})
      if(op==='awayNext')wx.showToast({title:params.enabled?'本手照常打，结算后暂离':'已取消下手暂离',icon:'none'})
      if(op==='mute')wx.showToast({title:params.enabled?'已屏蔽这位牌友的回应':'已取消屏蔽',icon:'none'})
      if(op==='report')wx.showToast({title:'举报已记录',icon:'none'})
      if(op==='ante'&&r.mode==='solo')wx.showToast({title:params.enabled?'下一手每人前注 '+format(bigBlind(r)/2,this.data.bb,r):'下一手不收前注',icon:'none'})
      if(op==='shareStats')wx.showToast({title:params.enabled?'已向本桌展示好友桌历史':'已停止展示好友桌历史',icon:'none'})
      return
    }
    if(isYear&&error.status===403&&error.code==='NY_PRIVATE')return this.denyYear()
    if(error.status>=400 && error.status<500 && error.status!==408 && !(isYear&&error.status===403)) {
      this.remember(null)
      wx.showToast({title:error.message,icon:'none',duration:2500})
    } else this.setData({uncertain:true,sheet:'',error:'正在核对刚才的操作…'})
    return this.refresh()
  },
  create(){
    const {room,isYear,sheet,busy,loading,uncertain}=this.data
    if(this.active&&!room&&!isYear&&!sheet&&!busy&&!loading&&!uncertain)this.openBuyin(buyInCap,'friends')
  },
  matches(e) {
    const {id,version}=e.currentTarget.dataset
    return !!this.data.room && id===this.data.room.id && Number(version)===this.data.room.version
  },
  matchesTurn(e) {
    if(this.data.controlsPending||this.expired())return false
    if(this.matches(e))return true
    const {id,version}=e.currentTarget.dataset
    const r=this.data.room
    return !!r?.options && r.id===id && r.actionVersion!=null &&
      Number.isSafeInteger(Number(version)) && Number(version)>=r.actionVersion && Number(version)<=r.version
  },
  dismissTable(e) {
    if(this.matches(e)&&this.data.room.phase==='ended')return this.send('leave')
  },
  start(e){if(this.matches(e))return this.send('start')},
  leave(e) {
    const {room,sheet}=this.data
    if(!this.active || sheet!=='leave' || !room?.canLeave || room.id!==e.currentTarget.dataset.id)return
    if(!this.matches(e)) {
      wx.showToast({title:'牌桌已更新，请重新确认',icon:'none'})
      return
    }
    return this.send('leave')
  },
  fastNext(e) {
    const {room,v,sheet,isYear}=this.data
    const {id,number}=e.currentTarget.dataset
    if(isYear||sheet||!room?.cash||room.id!==id||room.number!==Number(number)||
       room.phase!=='playing'||!v.self.folded||v.self.out||!v.botTurn)return
    return this.send('fastNext',{number:room.number})
  },
  next(e){
    if(this.data.sheet||this.data.controlsPending||!this.matches(e))return
    const {op}=e.currentTarget.dataset
    const phase=this.data.room.phase
    if(this.data.isYear) {
      const {year}=this.data
      if(!year||this.data.busy||this.data.uncertain||this.data.loading||phase!=='settled')return
      const expected=year.phase==='complete'?'reveal':year.setEnd?'nextSet':'next'
      if(op===expected)return this.send(op)
      return
    }
    if(this.data.room.autoDeal||this.data.room.cash&&!this.data.v.mayNext)return
    if(op==='next' && phase==='settled' || op==='restart' && phase==='finished')return this.send(op)
  },
  join(){
    const {code,legacyCode,sheet,busy}=this.data
    if(sheet!=='join'||busy||!(legacyCode?/^\d{6}$/:/^[1-9]$/).test(code))return
    const invite=code===this.invite?.code?this.invite.id:''
    const target={code,...(invite?{invite}:{})}
    if(legacyCode)return this.send('join',{...target,edition:3})
    return this.friendEntry(target)
  },
  async friendEntry(target,sit=false) {
    const {busy,loading,uncertain,sheet}=this.data
    if(!this.active||busy||loading||uncertain)return
    const token=++this.serial
    clearTimeout(this.timer)
    this.setData({busy:true})
    try {
      const {entry}=await api().call('poker',{op:'entry',...target})
      if(token!==this.serial||this.owner!==api().profile?.id||sheet!==this.data.sheet)return
      if(!entry||entry.code!==target.code||!entry.id)throw Error('请更新后重新选择房号')
      if(entry.balance) {
        this.setData({sheet:'returnSeat',entry,summary:format(entry.balance,this.data.bb),sit})
      } else this.openBuyin(buyInCap-entry.invested,sit?'sit':'join',entry)
      this.entryCountdown(entry)
    } catch(e) {
      if(token===this.serial)wx.showToast({title:e.message||'暂时无法查询房号',icon:'none'})
    } finally {
      if(token===this.serial) {
        this.setData({busy:false})
        this.schedule()
      }
    }
  },
  returnSeat(e) {
    const {sheet,entry,sit}=this.data
    if(sheet!=='returnSeat'||entry.id!==e.currentTarget.dataset.id)return
    return sit?this.send('sit'):this.send('join',{code:entry.code,invite:entry.id,edition:3})
  },
  switchCode(){
    if(!this.data.busy)this.setData({legacyCode:!this.data.legacyCode,code:''})
  },
  digit(e) {
    const key=e.currentTarget.dataset.key
    const {code,legacyCode,busy}=this.data
    if(busy)return
    this.setData({code:!legacyCode?key:key==='清空'?'':key==='退格'?code.slice(0,-1):(code+key).slice(0,6)})
  },
  open(e) {
    const sheet=e.currentTarget.dataset.sheet
    if(this.data.runout && sheet!=='menu' && sheet!=='help')return
    if(sheet==='people'&&!this.data.v.social)return
    if(this.data.controlsPending && (['raise','show'].includes(sheet)||sheet==='record'&&this.data.room?.autoDeal&&this.data.v.done))return
    if(this.data.busy)return
    if(this.data.v.done) {
      if(this.data.isYear)this.stopNextTimer()
      else this.pauseNext()
    }
    if(this.data.prefold)this.setData({prefold:false})
    if(sheet==='awayNext'&&(!this.data.room?.canAwayNext||this.data.room.awayNext))return
    if(sheet==='away'&&!this.data.room?.canAway || sheet==='watch'&&!this.data.room?.canWatch)return
    if(sheet==='show'&&(!this.matches(e)||!this.data.room.canShow||this.data.v.ready))return
    if(sheet==='topup')return this.openTopup()
    if(sheet==='raise') {
      const r=this.data.room
      if(this.data.sheet||!this.matchesTurn(e) || !r.options?.legal.includes('raise') || this.data.busy || this.data.loading || this.data.uncertain)return
      const bb=this.data.bb
      const menu=raiseMenu(r,bb)
      const pick=e.currentTarget.dataset.n
      if(pick!=null && !menu.quick.some(item=>!item.disabled&&item.n===Number(pick)))return
      const amount=pick==null?menu.value:Number(pick)
      this.clearSlider()
      this.setData({sheet,menu,draft:this.data.draft+1,amount,edit:units(amount,bb,r),summary:format(amount,bb,r),raiseLeft:format(menu.hi-amount,bb,r),invalid:false,slideId:0},()=>this.measureSlider())
    } else {
      this.clearSlider()
      this.setData({sheet})
    }
  },
  close(){
    if(this.data.busy)return
    this.clearSlider()
    if(['join','buyin','returnSeat'].includes(this.data.sheet) && this.invite)this.invite.dismissed=true
    if(this.data.sheet==='stats')this.inspecting=null
    this.setData({sheet:'',profile:null,focusPlayer:null,contact:null,statsError:'',historyStats:false})
    this.armNext()
  },
  noop(){},
  matchesDraft(e) {
    // A tap delivered after a slider change or a cancelled sheet must
    // never commit a different price (especially a later All-in).
    const {draft,amount,unit}=e.currentTarget.dataset
    const d=this.data
    return Number(draft)===d.draft && Number(amount)===d.amount &&
      unit===(d.bb?'bb':'points')
  },
  size(e) {
    if(this.drag || this.data.loading || this.data.uncertain)return
    const {n,input,unit,draft}=e.currentTarget.dataset
    if(draft!=null && Number(draft)!==this.data.draft)return
    if(input && unit && unit!==(this.data.bb?'bb':'points'))return
    // A legacy all-in can be a partial final tick on the native slider.
    const raw=n??e.detail.value, menu=this.data.menu
    const end=!input && n==null && menu && Number(raw)===menu.railMax
    this.changeSize(end?menu.hi:raw,input)
  },
  changeSize(raw,input=false) {
    if(!['raise','topup'].includes(this.data.sheet) || this.data.busy)return
    const {menu:{lo,hi},room,bb}=this.data
    if(this.data.sheet==='topup'&&(room?.cash||room?.funded))return
    const amount=input?parseAmount(raw,bb,room):Number(raw)
    const edit=input?String(raw):units(amount,bb,room)
    const invalid=!Number.isSafeInteger(amount)||amount<lo||amount>hi||
      (this.data.sheet==='raise'?!validRaise(this.data.room,amount):amount%point!==0)
    const patch={amount,edit,invalid,summary:invalid?'':format(amount,bb,room)}
    if(this.data.sheet==='topup')patch.topupTotal=invalid?'':format(this.data.v.self.chips+amount,bb,room)
    else patch.raiseLeft=invalid?'':format(hi-amount,bb,room)
    this.setData(patch)
  },
  play(e) {
    const {action}=e.currentTarget.dataset
    const {room,amount}=this.data
    if(!this.matchesTurn(e) || !room.options?.legal.includes(action))return
    const confirm=action==='fold'&&this.data.v.freeFold?'freeFold':
      action==='call'&&this.data.v.modern&&this.data.v.callAll?'allCall':''
    if(this.data.sheet && action!=='raise' && this.data.sheet!==confirm)return
    if(confirm) {
      if(!this.data.sheet) {
        if(e.currentTarget.dataset.confirm)return
        return this.setData({sheet:confirm})
      }
      if(this.data.sheet!==confirm||e.currentTarget.dataset.confirm!==confirm)return
    }
    if(action==='raise' && (this.data.sheet!=='raise'||!this.matchesDraft(e)||this.data.invalid||!validRaise(room,amount)))return
    return this.send('act',{action,...(action==='raise'?{raiseTo:amount}:{})})
  }
})
