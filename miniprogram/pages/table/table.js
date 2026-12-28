const {usage}=require('../../usage')
const {local}=require('../../account')
const {avatarUrl,avatarList}=require('../../profile-avatar')
const expenses=require('./expenses')
const edits=require('./corrections')
const chart=require('./score-trend')
const historyView=require('./history')
const {historyDays}=require('../../history-window')
const points = value => (value > 0 ? '+' : '') + String(value / 100)
function scoreTone(value) {
  if (value > 0) return 'scorePositive'
  if (value < 0) return 'scoreNegative'
  return 'scoreZero'
}
const key = () => 'room-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
// 结算以 0.01 分为单位。未到输分上限的输家，结算分和原分之差就是分到的茶水。
// 其余输家全程参与均分，最后不足均分的尾数按原座次分配（见 server/settlement.mjs）。
function setUncapTargets(members, tea) {
  const limit = 920 * 100
  const capped = []
  for (const seat of members) {
    if (seat.settledPoints === -limit) capped.push(seat)
    else if (seat.points < 0) tea -= seat.settledPoints - seat.points
  }
  if (!capped.length) return
  const share = Math.floor(tea / capped.length)
  const remainder = tea % capped.length
  capped.forEach((seat, i) => {
    const credit = share + (i < remainder ? 1 : 0)
    // 按整分提示，刚好回到 -920 时还要再净赢 1 分。
    seat.uncapWin = Math.floor((-seat.points - credit - limit) / 100) + 1
  })
}
function timestamp(value) {
  const date = new Date(value)
  return (date.getMonth()+1) + '/' + date.getDate() + ' ' + [date.getHours(), date.getMinutes()].map(n => ('0'+n).slice(-2)).join(':')
}
// Stored entries arrive newest first. A hand starts with its oldest entry.
const sourcePreviewLimit = 3
function summarizeHand(hand, accounts, expandedSources, myId, teaDue, posted) {
  const net = new Map()
  const fees = new Map()
  const payers = new Set()
  for (const {sender,recipient,value} of hand.entries) {
    if (recipient === 'tea') {
      payers.add(sender)
      fees.set(sender,(fees.get(sender) || 0)+value)
    } else if (sender === 'tea') fees.set(recipient,(fees.get(recipient) || 0)-value)
    else {
      net.set(sender,(net.get(sender) || 0)-value)
      net.set(recipient,(net.get(recipient) || 0)+value)
    }
  }

  const teaPaid = payers.size > 0
  // A refund-only hand has no player transfers. Keep it visible for review.
  const teaExempt = !teaPaid && net.size > 0 && [...net.keys()].every(id => teaDue[id] === 0)
  // 两端都没净赢时，这笔收付没有赢家分组可放。按收分人汇总，
  // 同时列出他的转出，保证右栏是整把净分。普通记分和补记共用此规则。
  const extraRecipients = new Set()
  for (const {sender,recipient} of hand.entries) {
    if (sender==='tea' || recipient==='tea') continue
    if (net.get(sender) <= 0 && net.get(recipient) <= 0) extraRecipients.add(recipient)
  }
  const groups = new Map()
  for (const [id,value] of [...net].sort((a,b)=>b[1]-a[1])) {
    if (value <= 0 && !extraRecipients.has(id)) continue
    const fee = fees.get(id) || 0
    const due = teaDue[id] || 0
    groups.set(id,{id,name:accounts.get(id).name,isMe:id===myId,total:points(value),scoreTone:scoreTone(value),
      quickTea:!teaPaid && id===myId ? due : 0,
      feeLabel:fee>0 ? '已交 '+fee/100+' 分' : fee<0 ? '退回 '+(-fee)/100+' 分' : '',
      actual:fees.has(id) ? String((value-fee)/100) : '', lines:[]})
  }

  const other = {id:'other',lines:[]}
  for (const entry of hand.entries) {
    const line = {id:entry.id,sender:entry.sender,recipient:entry.recipient,
      from:accounts.get(entry.sender).name,to:accounts.get(entry.recipient).name,
      score:String(entry.value/100),late:!!entry.late,topup:!!entry.topup,supplement:entry.recordedAt!=null && !entry.quickTea && !entry.late}
    const from = groups.get(entry.sender), to = groups.get(entry.recipient)
    if (from) from.lines.push(line)
    if (to) to.lines.push(line)
    if (!from && !to) other.lines.push(line)
  }
  if (other.lines.length) groups.set(other.id,other)
  const summaries = Array.from(groups.values(), group=>{
    const groupId = hand.id+':'+group.id
    // A transfer may appear under two winners. Reveal just one copy, even past the fold.
    if (posted && !posted.groupId) {
      const index=group.lines.findIndex(line=>line.id===posted.id)
      if(index>=0) {
        posted.groupId=groupId
        if(index>=sourcePreviewLimit)expandedSources.add(groupId)
      }
    }
    const expanded = expandedSources.has(groupId)
    return {...group,groupId,expanded,extraCount:Math.max(0,group.lines.length-sourcePreviewLimit),
      lines:expanded ? group.lines : group.lines.slice(0,sourcePreviewLimit)}
  })
  const extraTea=teaPaid && !payers.has(myId) ? teaDue[myId] || 0 : 0
  const myNet=net.get(myId) || 0
  return {id:hand.id,number:hand.number,start:hand.start,lastStamp:hand.lastStamp,teaPaid,teaExempt,summaries,
    extraTea,teaPreview:extraTea ? {id:hand.id,number:hand.number,amount:extraTea,
      net:points(myNet),actual:String((myNet-extraTea*100)/100)} : null}
}
function buildHands(entries, accounts, expandedSources, myId, teaDue, posted) {
  return chart.orderedHands(entries).reverse().map(hand=>{
    hand.start=timestamp(hand.entries[0].stamp)
    return summarizeHand(hand,accounts,expandedSources,myId,teaDue?.[hand.id] || {},posted?.handId===hand.id ? posted : null)
  })
}
Page({
  ...chart.actions,
  ...historyView.actions,
  ...expenses.actions,
  ...edits.actions,
  onResize({size}) {
    this.setData({narrowScores:size.windowWidth<=360})
    if(this.data.sheet==='trend') chart.mount(this)
  },
  data: {
    screen:'home',historyDays,name:'牌友',avatarUrl:avatarUrl(),room:null,sheet:'',history:[],managingHistory:false,wins:0,total:'0',
    historyRows:[],historyFilter:'all',historyTop:0,fromHistory:false,
    categories:expenses.categories,amount:'',busy:false,error:'',pending:false,checking:false,posted:null,syncError:'',codeInput:'',
    selected:'',abnormalTeaOnly:false
  },
  onLoad(query) {
    usage.feature('ledger')
    this.setData({narrowScores:wx.getWindowInfo?.().windowWidth<=360})
    if (query?.watchRoom) {
      this.forwardWatch=true
      wx.redirectTo({url:'/mahjong/pages/watch/watch?id='+encodeURIComponent(query.watchRoom)+'&target='+encodeURIComponent(query.watchTarget || ''),
        fail:()=>{this.forwardWatch=false;this.setData({error:'无法打开观战邀请，请重试'});this.bootstrap()}})
      return
    }
    this.bootstrap()
  },
  onShow() {
    if (this.forwardWatch) return
    this.syncProfile()
    clearInterval(this.poll)
    this.poll = setInterval(()=>this.refresh(),2000)
    // A profile edit may change the name or photo even in a finished room.
    this.refresh(true)
  },
  onHide() { clearInterval(this.poll) },
  onUnload() {
    this.unloaded=true
    clearInterval(this.poll)
    clearTimeout(this.postedTimer)
    this.previewTicket=null
  },
  async ensureProfile() {
    await getApp().account.ensureProfile()
    this.syncProfile()
  },
  syncProfile() {
    const profile=getApp().account.profile
    if (!profile) return
    this.profile=profile
    const photo=avatarUrl(profile.avatar,null,profile.name)
    if (this.data.name!==profile.name || this.data.avatarUrl!==photo) this.setData({name:profile.name,avatarUrl:photo})
  },
  async call(action,body) {
    const result=await getApp().account.call(action,body)
    this.syncProfile()
    return result
  },
  updateRoomTitle(number) {
    if (number !== this.data.room?.number) {
      wx.setNavigationBarTitle({title:number ? '房号 '+number : '线下记分'})
    }
  },
  backToHall() {
    const pages=getCurrentPages()
    if (pages[pages.length-2]?.route==='hall/pages/lobby/lobby') wx.navigateBack()
    else wx.reLaunch({url:'/hall/pages/lobby/lobby'})
  },
  showFailure(error, background = false) {
    if (error.status === 401) {
      this.profile = null
      this.lastSnapshot = null
      this.previewTicket=this.historyCache=null
      this.updateRoomTitle()
      this.setData({screen:'home',room:null,sheet:'',pending:false,checking:false,posted:null,resume:'',history:[],historyRows:[],historyTabs:[],recentResults:[],fromHistory:false,wins:0,total:'0',
        syncError:'',error:'微信登录状态已失效，请重新打开小程序。'})
      return
    }
    if(background && this.data.pending) {
      this.setData({checking:true,syncError:'暂时无法核对，恢复连接后会自动再查。'})
      return
    }
    this.setData({[background ? 'syncError' : 'error']: error.message})
  },
  async act(task) {
    if(this.data.busy) return
    this.generation=(this.generation || 0)+1
    this.setData({busy:true,error:''})
    try { await task() } catch(e) {this.showFailure(e)}
    finally {this.setData({busy:false})}
  },
  async bootstrap() {
    await this.act(async()=>{
      await this.ensureProfile()
      const pending = wx.getStorageSync(local.transfer)
      const code = pending?.code || wx.getStorageSync(local.room)
      if (code) {
        let room
        try { room = await this.call('state', {code}) }
        catch (e) { if (e.status !== 404 && e.status !== 403) throw e }
        if (this.unloaded)return
        if (room && !room.closed) {
          if (this.deferredRoomNumber===room.number || this.deferredRoomNumber===room.code) this.deferredRoomNumber=''
          this.showRoom(room)
          return
        }
        wx.removeStorageSync(local.room)
        if (pending) {
          if (!room) {
            this.setData({error:'无法读取旧房间，请与同桌核对上次记分。'})
          } else if ((pending.mode==='expense' ? room.expenses||[] : room.entries).some(entry => entry.id === pending.key)) {
            this.showRoom(room)
            return this.loadHistory()
          } else {
            this.setData({error:'房间已结束，上次记分未入账。'})
          }
          wx.removeStorageSync(local.transfer)
        }
        if (this.resumeManualJoin()) return
      }
      await this.loadHistory()
    })
  },
  resumeManualJoin() {
    if (!this.deferredRoomNumber) return false
    this.setData({sheet:'join',codeInput:this.deferredRoomNumber})
    this.deferredRoomNumber=''
    return true
  },
  revealPosted() {
    const {posted}=this.data
    if(!posted || !wx.createSelectorQuery)return
    // Leave the seats in place when the highlighted line is already on screen.
    const query=wx.createSelectorQuery().in(this)
    query.select(posted.expense ? '.billScroll' : '.roomContent').boundingClientRect()
    query.select('#posted-entry').boundingClientRect()
    query.exec(([box,line])=>{
      if(box && line && this.data.posted?.id===posted.id && (line.top<box.top || line.bottom>box.bottom))
        this.setData({postedAnchor:'posted-entry'})
    })
  },
  viewPosted() {
    if(!this.data.posted || this.data.sheet || this.data.busy)return
    this.showRoom(this.lastSnapshot,false)
    this.setData({postedAnchor:'posted-entry'})
  },
  showRoom(raw, abnormalTeaOnly = this.data.abnormalTeaOnly) {
    // A late response must not consume the next page's pending payment.
    if(this.unloaded)return
    // 先按全桌成员分配头像，合并家庭、筛选观战和生成账单时都沿用本人那一张。
    const photos=avatarList(raw.seats.map(({id,name,avatar})=>({name,avatar,tie:id})))
    const names=expenses.labels(raw.seats)
    const members = raw.seats.map((seat,i) => ({
      ...seat, photo:photos[i], displayName:names.get(seat.id),
      isMe: seat.id === this.profile.id, score: points(seat.points), scoreTone: scoreTone(seat.points),
      uncapWin: 0
    }))
    const self = members.find(seat=>seat.isMe)
    const bill=expenses.summary(raw,members,self,timestamp)
    const byUnit=new Map(bill.rows.map(row=>[row.id,row]))
    const units=expenses.billSeats(raw,members)
    if (!raw.closed) setUncapTargets(units, raw.tea)
    const seats=[]
    const byId=new Map(members.map(s=>[s.id,s]))
    for(const unit of units){
      const active=(unit.ids || [unit.id]).map(id=>byId.get(id)).filter(s=>!s.spectator)
      if(!active.length)continue
      // Settlement includes reimbursements. The game-only settledPoints still determines
      // the 920 cap hint and win/loss record.
      const row=byUnit.get(unit.id)
      const actual={settlementScore:row.final,settlementTone:row.tone,uncapWin:unit.uncapWin||0}
      if(unit.ids?.length===2){
        for(const seat of active)seat.paired=true
        active[0].joint={score:points(unit.points),scoreTone:scoreTone(unit.points),
          ...actual,label:active.length===2?'两人合计':unit.name+' 合计'}
      }else Object.assign(active[0],actual)
      seats.push(...active)
    }
    // The two columns fit 8 and 6 tabular characters plus the decimal point.
    // If any amount is wider, stack both values for the entire table.
    const longScore=s=>s.score.replace('.','').length>8 || (s.settlementScore || '').replace('.','').length>6
    const longScores=seats.some(s=>longScore(s) || (s.joint && longScore(s.joint)))
    const accounts = new Map(members.map(seat => [seat.id, {name:seat.displayName,spectator:seat.spectator}]))
    accounts.set('tea', {name: '茶水'})
    if (this.data.room?.code !== raw.code) {
      this.expandedSources = new Set()
      abnormalTeaOnly = false
    }
    const pending=wx.getStorageSync(local.transfer)
    const recovering=pending && pending.code===raw.code
    const recent=this.data.room?.code===raw.code ? this.data.posted : null
    const expense=recovering ? pending.mode==='expense' : recent?.expense
    const paymentId=recovering ? pending.key : recent?.id
    const recorded=paymentId && (expense ? bill.entries : raw.entries).find(e=>e.id===paymentId)
    const posted=recorded && recorded.cancelled==null ? {id:recorded.id,expense,handId:recorded.handId || ''} : null
    const hands = buildHands(raw.entries, accounts, this.expandedSources, this.profile.id, raw.teaDue || raw.quickTea,posted)
    const room = {joint:!!raw.groups,bill,code: raw.code, number: raw.number || raw.code, closed: raw.closed,
      host:!!self?.host,spectator:!!self?.spectator,tea: raw.tea, teaScore: String(raw.tea / 100),
      seats, longScores, settlementLabel:raw.closed?'实结':'预计实结', handCount: hands.length,
      hands: abnormalTeaOnly ? hands.filter(hand => !hand.teaPaid && !hand.teaExempt) : hands}
    const previous=this.lastSnapshot
    if(previous!==raw) this.serverClockOffset=raw.serverTime-Date.now()
    this.lastSnapshot = raw
    const seconds=raw.handGapMs/1000
    const gapLabel=(Math.floor(seconds/60) ? Math.floor(seconds/60)+' 分 ' : '')+(seconds%60 ? seconds%60+' 秒' : '')
    const patch={room,gapLabel,abnormalTeaOnly,screen:'room',syncError:''}
    if(this.data.room?.code!==room.code)Object.assign(patch,{billRowId:'',postedAnchor:''})
    room.archive=edits.editLog(raw,accounts,hands)
    // Recompute the visible group on refresh, without restarting the three-second timer.
    if(posted) {
      if(expense)posted.message=recorded.category+' '+recorded.valueText+' 分 · 报销已入账'
      else {
        const hand=hands.find(h=>h.id===recorded.handId)
        const action=recorded.recipient==='tea' ? '已交茶水' : '已给'+accounts.get(recorded.recipient).name+(recorded.late?'补记':'记')
        posted.message='第 '+hand.number+' 把 · '+action+' '+recorded.value/100+' 分'
      }
      patch.postedHidden=!expense && !room.hands.some(h=>h.id===posted.handId)
    }
    patch.posted=posted
    if(recovering) {
      patch.checking=false
      const unavailable=room.spectator || accounts.get(pending.to)?.spectator
      if(recorded || room.closed || unavailable) {
        wx.removeStorageSync(local.transfer)
        Object.assign(patch,{pending:false,sheet:'',error: recorded ? '' : unavailable ? '成员已转为观战，上次记分未入账。' : '房间已结束，上次记分未入账。'})
        if(recorded && expense) {
          patch.sheet='bill'
          if(recorded.cancelled!=null)patch.error='这笔报销已撤销。'
        }
        if(posted) {
          patch.postedAnchor=''
          clearTimeout(this.postedTimer)
          this.postedTimer=setTimeout(()=>this.setData({posted:null,postedAnchor:''}),3000)
        }
      } else if(expense) {
        Object.assign(patch,{pending:true,sheet:'expense',amount:pending.amount,payer:pending.to,payerName:accounts.get(pending.to)?.name,
          category:pending.category,note:pending.note})
      } else {
        const hand=hands.find(h=>h.id===pending.handId)
        Object.assign(patch,{pending:true,sheet:'score',selected:pending.to,amount:pending.amount,
          scoreHand:hand ? {id:hand.id,number:hand.number} : null,scorePlayer:seats.find(s=>s.id===pending.to)||null})
      }
    }
    if(this.data.sheet==='trend' && !pending){
      const changed=previous.entries.length!==raw.entries.length ||
        raw.entries.some((e,i)=>e.id!==previous.entries[i].id || e.handId!==previous.entries[i].handId || e.value!==previous.entries[i].value) ||
        previous.seats.length!==raw.seats.length || previous.groups?.length!==raw.groups?.length ||
        raw.seats.some((p,i)=>p.id!==previous.seats[i].id || p.name!==previous.seats[i].name || p.spectator!==previous.seats[i].spectator)
      if(changed)patch.trend=chart.refreshTrend(this,raw,this.data.trend.mode,this.data.trend)
    } else if(!recovering && ((room.closed && this.data.sheet!=='history' || room.spectator) && this.data.sheet!=='bill' ||
        this.data.sheet==='score' && accounts.get(this.data.selected)?.spectator ||
        this.data.sheet==='spectate' && !seats.some(p=>p.id===this.data.spectateId))) patch.sheet=''
    if(room.closed && this.data.room?.code===room.code && !this.data.room.closed){
      if(!recovering)patch.sheet='bill'
      this.trendTicket=this.trendPlot=this.trendRows=this.trendWins=null
    }
    if((patch.sheet??this.data.sheet)==='undoExpense' && !bill.canUndo)patch.sheet=this.data.undoReturn
    if((patch.sheet??this.data.sheet)==='expense'){
      const payer=patch.payer??this.data.payer
      const payerIndex=room.bill.payers.findIndex(s=>s.id===payer)
      patch.payerIndex=Math.max(0,payerIndex)
      patch.payerName=room.bill.payers[payerIndex]?.name||'请重新选择'
      patch.preview=expenses.preview(raw,payer,patch.amount??this.data.amount)
    }
    const targetId = patch.selected || this.data.selected
    patch.scorePlayer = seats.find(seat => seat.id === targetId) || null
    this.updateRoomTitle(room.number)
    this.setData(patch,posted && (recovering || recent?.groupId!==posted.groupId) ? ()=>this.revealPosted() : undefined)
    if(patch.trend) chart.draw(this)
    if(!room.closed) {this.resumeNumber=room.number;wx.setStorageSync(local.room,room.code)}
  },
  async refresh(onShow=false) {
    if(this.data.busy || this.reading)return
    if(this.data.screen==='home'){
      if(this.expireHistory())return this.act(()=>this.loadHistory())
      return
    }
    if(!this.data.room)return
    if(this.data.room.closed){
      const expiry=this.lastSnapshot?.historyExpiry
      if(expiry && Date.now()+this.serverClockOffset>=expiry)return this.home()
      if(!onShow)return
    }
    const gen=this.generation, code=this.data.room.code
    this.reading=true
    try {
      const room=await this.call('state',{code})
      if(gen===this.generation && this.data.screen==='room') this.showRoom(room)
    } catch(e) {
      if(gen===this.generation && e.status===404 && !this.data.pending){
        if(wx.getStorageSync(local.room)===code)wx.removeStorageSync(local.room)
        await this.home()
      }
      if(gen===this.generation)this.showFailure(e, true)
    }
    finally {this.reading=false}
  },
  create() {
    if (wx.getStorageSync(local.transfer)) return this.bootstrap()
    return this.act(async()=>{
      const creation=wx.getStorageSync(local.create) || key()
      wx.setStorageSync(local.create,creation)
      let room
      try {room=await this.call('create',{key:creation})}
      catch(e){
        if(e.status===404)wx.removeStorageSync(local.create)
        throw e
      }
      wx.removeStorageSync(local.create)
      this.showRoom(room)
      if (!room.closed) this.setData({sheet:'roomNumber'})
    })
  },
  join() {
    const code=this.data.codeInput.trim()
    if (wx.getStorageSync(local.transfer)) {
      this.deferredRoomNumber=code
      return this.bootstrap()
    }
    return this.act(async()=>{
      if(!/^(?:[1-9]\d|\d{6})$/.test(code)) throw new Error('请输入两位房间号')
      const room=await this.call('join',{code})
      this.setData({sheet:''});this.showRoom(room)
    })
  },
  async home() {
    if(this.data.pending || this.data.busy) return
    this.generation++
    if(this.data.room && this.data.room.closed && wx.getStorageSync(local.room)===this.data.room.code) wx.removeStorageSync(local.room)
    const saved=wx.getStorageSync(local.room)
    const resume=saved && (saved===this.data.room?.code ? this.data.room.number : this.resumeNumber || saved)
    this.updateRoomTitle()
    this.historyCache=this.previewTicket=null
    this.expireHistory()
    this.setData({screen:'home',room:null,sheet:'',posted:null,postedAnchor:'',error:'',syncError:'',resume,fromHistory:false,historyRows:[]})
    await this.act(()=>this.loadHistory())
    this.resumeManualJoin()
  },
  resume() {return this.act(async()=>this.showRoom(await this.call('state',{code:wx.getStorageSync(local.room)})))},
  openSheet(e) {
    if(this.data.busy || this.data.pending) return
    const sheet=e.currentTarget.dataset.sheet
    if(this.data.room?.spectator && sheet==='profile') return
    if(sheet==='profile'){
      this.setData({error:''})
      return wx.navigateTo({
        url:'/pages/profile/profile',
        fail:()=>this.setData({error:'无法打开个人资料，请稍后重试'})
      })
    }
    const patch={sheet,error:''}
    if(sheet==='history'){
      this.historyCache=new Map()
      this.historyOffset=0
      Object.assign(patch,{managingHistory:false,historyFilter:'all',historyRows:[],historyTop:0})
    }
    if(sheet==='expense'){
      if(this.data.room.closed || this.data.room.spectator)return
      Object.assign(patch,{preview:null,category:expenses.categories[0],amount:'',payer:this.profile.id,payerIndex:this.data.room.bill.payers.findIndex(p=>p.id===this.profile.id),payerName:this.data.room.bill.payers.find(p=>p.id===this.profile.id)?.name,note:''})
    }
    if(sheet==='join')patch.codeInput=''
    this.setData(patch)
    if(sheet==='history') return this.act(()=>this.loadHistory())
  },
  closeSheet() {
    if(this.data.busy || this.data.pending)return
    if(this.data.sheet==='history'){
      this.historyCache=this.previewTicket=null
      this.setData({historyRows:[],managingHistory:false})
    }
    this.setData({sheet:this.data.sheet==='undoExpense'?this.data.undoReturn:'',error:''})
  },
  input(e) {
    const {field}=e.currentTarget.dataset
    const {value}=e.detail
    const patch={[field]:value}
    if(field==='amount' && this.data.sheet==='expense')patch.preview=expenses.preview(this.lastSnapshot,this.data.payer,value)
    this.setData(patch)
  },
  offerSpectator(e) {
    const {room,sheet,busy,pending}=this.data
    const target=room?.seats.find(p=>p.id===e.currentTarget.dataset.id)
    if(!room?.host || room.closed || !target || target.isMe || sheet || busy || pending) return
    this.setData({sheet:'spectate',spectateId:target.id,spectateName:target.displayName,error:''})
  },
  confirmSpectator() {
    const {room,sheet,spectateId}=this.data
    if(sheet!=='spectate' || !room?.host || room.closed) return
    return this.act(async()=>{
      this.showRoom(await this.call('spectate',{code:room.code,target:spectateId}))
      this.setData({sheet:''})
    })
  },
  score(e) {
    const {id}=e.currentTarget.dataset
    if(this.data.sheet==='spectate' || this.data.room.spectator || id===this.profile.id || this.data.room.closed || this.data.busy || this.data.pending) return
    const scorePlayer = this.data.room.seats.find(seat => seat.id === id) || null
    if(!scorePlayer)return
    const scoreHand=this.data.sheet==='pickScore' ? this.data.scoreHand : null
    this.setData({sheet:'score',scoreHand,selected:id,scorePlayer,amount:'',error:''})
  },
  openAddition(){
    const {room,correction}=this.data
    if(room.closed || room.spectator || this.data.busy || this.data.pending)return
    this.setData({sheet:'pickScore',scoreHand:{id:correction.hand,number:correction.number}})
  },
  extraTea(){
    const {room,correction,sheet,busy,pending}=this.data
    if(sheet!=='correction' || !room || room.closed || room.spectator || busy || pending)return
    const teaPreview=room.hands.find(h=>h.id===correction.hand)?.teaPreview
    if(!teaPreview)return this.setData({sheet:'',error:'本把已无需补交茶水'})
    this.setData({sheet:'teaConfirm',teaPreview,error:''})
  },
  confirmExtraTea(){
    const {room,sheet,teaPreview,busy,pending}=this.data
    if(sheet!=='teaConfirm' || !room || room.closed || room.spectator || busy || pending)return
    // Keep the displayed figures fixed until the player confirms. A late
    // transfer may change the net even if the rounded tea amount is identical.
    const latest=room.hands.find(h=>h.id===teaPreview.id)?.teaPreview
    if(!latest)return this.setData({sheet:'',error:'本把已无需补交茶水'})
    if(latest.net!==teaPreview.net || latest.amount!==teaPreview.amount || latest.number!==teaPreview.number){
      return this.setData({teaPreview:latest,error:'流水有变化，请核对后再确认'})
    }
    return this.act(()=>this.submitPayment({code:room.code,to:'tea',amount:String(latest.amount),handId:latest.id,key:key(),mode:'extra'}))
  },
  toggleSources(event) {
    const groupId = event.currentTarget.dataset.id
    if(this.data.posted?.groupId===groupId)this.setData({posted:null,postedAnchor:''})
    if (this.expandedSources.has(groupId)) this.expandedSources.delete(groupId)
    else this.expandedSources.add(groupId)
    this.showRoom(this.lastSnapshot)
  },
  filterTea(event) {
    this.showRoom(this.lastSnapshot, event.detail.value)
  },
  quickTea(event) {
    const {room,busy,pending,sheet}=this.data
    if(!room || room.spectator || room.closed || busy || pending || sheet) return
    const {id,amount}=event.currentTarget.dataset
    const hand=room.hands.find(h=>h.id===id)
    const summary=hand?.summaries.find(s=>s.id===this.profile.id)
    const due=summary?.quickTea
    if(!due || Number(amount)!==due) return
    return this.act(()=>this.submitPayment({code:room.code,to:'tea',amount:String(due),handId:id,key:key(),mode:'quick'}))
  },
  undoExpense() {
    const {room,busy,pending,sheet}=this.data
    if(busy || pending || (sheet && sheet!=='bill') || !room?.bill.canUndo)return
    const choices=room.bill.entries.filter(entry=>entry.canCancel)
    if(choices.length===1)return this.confirmExpenseCancellation(choices[0])
    this.setData({sheet:'undoExpense',undoReturn:sheet,error:''})
  },
  cancelExpense(e) {
    const {room,busy,pending}=this.data
    const entry=room?.bill.entries.find(x=>x.id===e.currentTarget.dataset.id)
    if(entry?.canCancel && !busy && !pending)this.confirmExpenseCancellation(entry)
  },
  confirmExpenseCancellation(entry) {
    const {code}=this.data.room
    wx.showModal({title:'撤销这笔报销？',
      content:entry.payerName+' 垫付 · '+entry.category+' '+entry.valueText+' 分\n'+entry.time+' · '+entry.authorName+' 登记'+(entry.note?'\n'+entry.note:''),
      confirmText:'撤销',confirmColor:'#ac422f',success:r=>{
        const {room,pending}=this.data
        if(!r.confirm || pending || room?.code!==code || !room.bill.entries.some(x=>x.id===entry.id && x.canCancel))return
        this.act(async()=>{
          this.showRoom(await this.call('cancelexpense',{code,key:entry.id}))
          if(this.data.sheet==='undoExpense')this.setData({sheet:this.data.undoReturn})
          wx.showToast({title:'已撤销报销',icon:'success'})
        })
      }})
  },
  async submitPayment(body) {
    wx.setStorageSync(local.transfer,body)
    clearTimeout(this.postedTimer)
    this.setData({pending:true,checking:false,posted:null,postedAnchor:'',syncError:'',sendingTea:body.mode==='quick'?body.handId:''})
    const action=body.mode==='expense' ? 'expense' : body.mode==='quick' ? 'quicktea' : body.mode==='extra' ? 'supplementtea' : body.mode==='late' ? 'addscore' : 'transfer'
    let result
    try {result=await this.call(action,body)}
    catch(e) {
      if(this.unloaded)return
      if(e.status>=400 && e.status<500 && e.status!==408 && e.status!==429) {
        wx.removeStorageSync(local.transfer)
        this.setData({pending:false,...(body.handId || body.to==='tea' ? {sheet:''} : {})})
        if((body.mode==='expense' || body.handId) && e.status===409)this.showRoom(await this.call('state',{code:body.code}))
        throw e
      }
      // Restore the locked form, then let the regular room poll check the original key.
      this.showRoom(this.lastSnapshot)
      this.setData({checking:true})
      return
    }
    this.showRoom(result)
  },
  send(event) {
    const {room,sheet,pending,checking}=this.data
    if(!room || room.spectator || room.closed || (sheet!=='score' && sheet!=='expense'))return
    if(pending && checking)return this.refresh()
    return this.act(async()=>{
      if(pending) {
        const saved=wx.getStorageSync(local.transfer)
        if(!saved || saved.code!==room.code)throw new Error('找不到原来的记录，请先与同桌核对。')
        return this.submitPayment(saved)
      }
      const {amount,selected,scoreHand}=this.data
      if(!/^\d{1,7}(\.\d{1,2})?$/.test(amount) || Number(amount)<=0) throw new Error('请输入大于零的分数，最多两位小数')
      const mode=event.currentTarget.dataset.mode || 'give'
      const body={code:room.code,amount,key:key(),mode}
      if(mode==='expense'){
        const {payer,category,note}=this.data
        return this.submitPayment({...body,to:payer,category,note,billVersion:this.lastSnapshot.billVersion})
      }
      if(mode!=='give' || !room.seats.some(s=>s.id===selected && !s.isMe))throw new Error('请选择本桌其他牌友')
      await this.submitPayment({...body,to:selected,...(scoreHand ? {mode:'late',handId:scoreHand.id} : {})})
    })
  },
  end() {
    if(this.data.room?.spectator) return
    wx.showModal({title:'结束本房间？',content:'所有成员将停止记分。有记分的房间会保留在战绩里。',confirmText:'结束房间',
      success:r=>{if(r.confirm)this.act(async()=>{this.showRoom(await this.call('end',{code:this.data.room.code}))})}})
  },
  removeHistory(e) {
    const code=e.currentTarget.dataset.code
    const {history,managingHistory,sheet}=this.data
    if(sheet!=='history' || !managingHistory || !history.length) return
    const row=code && history.find(item=>item.code===code)
    if(code && !row) return
    const version=this.historyVersion
    return this.act(async()=>{
      const confirmed=await new Promise(resolve=>wx.showModal({
        title:row?'删除这场战绩？':'清空近 '+historyDays+' 天战绩？',
        content:row ? row.label+' · 房间 '+row.number+' · '+row.score+' 分。仅从你的战绩中删除。'
                    : '将清空你近 '+historyDays+' 天的 '+history.length+' 场战绩，仅对你自己生效。',
        confirmText:row?'删除':'清空',confirmColor:'#ad392c',cancelText:'取消',
        success:result=>resolve(result.confirm),fail:()=>resolve(false)
      }))
      if(!confirmed) return
      try {
        const result=row ? await this.call('deletehistory',{code:row.code})
                         : await this.call('clearhistory',{version})
        this.showHistory(result)
      } catch(error) {
        if(error.status===409) await this.loadHistory()
        throw error
      }
    })
  }
})
