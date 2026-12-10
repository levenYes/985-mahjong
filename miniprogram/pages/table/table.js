const { api } = require('../../config')
const local = {
  profile: 'score985-cloud-profile-v1', room: 'score985-cloud-code-v1',
  create: 'score985-cloud-create-v1', transfer: 'score985-cloud-transfer-v1',
  showSettlement: 'score985-show-settlement', opponentsOnly: 'score985-opponents-only'
}
const points = value => (value > 0 ? '+' : '') + String(value / 100)
function scoreTone(value) {
  if (value > 0) return 'scorePositive'
  if (value < 0) return 'scoreNegative'
  return 'scoreZero'
}
const key = () => 'room-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
function timestamp(value) {
  const date = new Date(value)
  return (date.getMonth()+1) + '/' + date.getDate() + ' ' + [date.getHours(), date.getMinutes()].map(n => ('0'+n).slice(-2)).join(':')
}
// Stored entries arrive newest first. A hand starts with its oldest entry.
const sourcePreviewLimit = 3
function summarizeHand(hand, accounts, expandedSources, myId, teaDue) {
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
  let missingCents = 0
  const groups = new Map()
  for (const [id,value] of [...net].sort((a,b)=>b[1]-a[1])) {
    if (value <= 0) continue
    const fee = fees.get(id) || 0
    const due = teaDue[id] || 0
    const shortfall = payers.has(id) && due>0 ? Math.max(0,due*100-fee) : 0
    missingCents += shortfall
    groups.set(id,{shortfall:shortfall/100,id,name:accounts.get(id).name,isMe:id===myId,total:points(value),
      quickTea:!teaPaid && id===myId ? due : 0,
      feeLabel:fee>0 ? '已交 '+fee/100+' 分' : fee<0 ? '退回 '+(-fee)/100+' 分' : '',
      actual:fees.has(id) ? String((value-fee)/100) : '', lines:[]})
  }

  const other = {id:'other',lines:[]}
  for (const entry of hand.entries) {
    const line = {id:entry.id,sender:entry.sender,recipient:entry.recipient,
      from:accounts.get(entry.sender).name,to:accounts.get(entry.recipient).name,
      score:String(entry.value/100),topup:!!entry.topup,supplement:entry.recordedAt!=null && !entry.quickTea}
    const from = groups.get(entry.sender), to = groups.get(entry.recipient)
    if (from) from.lines.push(line)
    if (to) to.lines.push(line)
    if (!from && !to) other.lines.push(line)
  }
  if (other.lines.length) groups.set(other.id,other)
  const summaries = Array.from(groups.values(), group=>{
    const groupId = hand.id+':'+group.id
    const expanded = expandedSources.has(groupId)
    return {...group,groupId,expanded,extraCount:Math.max(0,group.lines.length-sourcePreviewLimit),
      lines:expanded ? group.lines : group.lines.slice(0,sourcePreviewLimit)}
  })
  return {id:hand.id,number:hand.number,start:hand.start,lastStamp:hand.lastStamp,teaPaid,shortfall:missingCents/100,summaries}
}
function buildHands(entries, accounts, expandedSources, myId, teaDue) {
  const hands = []
  let current
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]
    if (!current || entry.handId !== current.id) {
      current = {id: entry.id, number: hands.length + 1, start: timestamp(entry.stamp), entries: []}
      hands.push(current)
    }
    current.entries.push(entry)
    current.lastStamp = entry.stamp
  }
  return hands.reverse().map(hand=>summarizeHand(hand,accounts,expandedSources,myId,teaDue?.[hand.id] || {}))
}
function request(action, body, token) {
  return new Promise((resolve,reject)=>wx.request({
    url: api + action, method: 'POST', data: body, timeout: 6500,
    header: { 'Content-Type': 'application/json', 'X-Demo-Session': token || '' },
    success(res) {
      if(res.statusCode===200) return resolve(res.data)
      reject(Object.assign(new Error((res.data && res.data.error) || '请求失败'),{status:res.statusCode}))
    },
    fail() { reject(new Error('暂时连不上记分服务，请检查网络后重试。')) }
  }))
}
function wechatLogin(previous, useExisting = false) {
  return new Promise((resolve,reject)=>wx.login({
    timeout:5000,
    success: result => result.code ? resolve(result.code) : reject(new Error('微信登录未完成，请重试')),
    fail: () => reject(new Error('微信登录未完成，请重试'))
  })).then(code=>request('login',{code,useExisting},previous?.token))
}
function confirmAccountSwitch() {
  return new Promise(resolve=>wx.showModal({
    title:'使用已绑定的微信账号？',
    content:'本机旧房间与这个微信已绑定的战绩分开保存。继续将切换到已绑定账号。',
    confirmText:'切换账号', cancelText:'暂不切换',
    success: result=>resolve(result.confirm), fail:()=>resolve(false)
  }))
}
Page({
  data: {
    screen:'home',name:'牌友',initial:'友',room:null,sheet:'',history:[],managingHistory:false,wins:0,total:'0',
    amount:'',busy:false,error:'',pending:false,syncError:'',codeInput:'',nameInput:'',
    selected:'',selectedName:'',abnormalTeaOnly:false,showSettlement:false,opponentsOnly:false
  },
  updateNavLayout() {
    if (!wx.getMenuButtonBoundingClientRect) return
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    const menu = wx.getMenuButtonBoundingClientRect()
    const status = info.statusBarHeight || 0
    const height = menu.height > 0 ? menu.height + 2 * Math.max(0,menu.top-status) : 44
    const inset = menu.left > 0 ? info.windowWidth-menu.left+6 : 100
    this.setData({navStyle:'--status-top:'+status+'px;--nav-height:'+height+'px;--menu-inset:'+inset+'px'})
  },
  onResize() { this.updateNavLayout() },
  onLoad(query) {
    this.updateNavLayout()
    this.setData({showSettlement: wx.getStorageSync(local.showSettlement) === true,
      opponentsOnly: wx.getStorageSync(local.opponentsOnly) === true})
    this.watchInvite=query && query.watchRoom && {id:query.watchRoom,target:query.watchTarget || ''}
    this.invite = query && query.room || ''
    this.inviteNumber = query && query.number || ''
    this.bootstrap()
  },
  onShow() {
    clearInterval(this.poll)
    this.poll = setInterval(()=>this.refresh(),2000)
    this.refresh()
  },
  onHide() { clearInterval(this.poll) },
  onUnload() { clearInterval(this.poll) },
  async ensureProfile() {
    if (this.profile) return
    if (!this.signingIn) this.signingIn = this.loginProfile()
    try { await this.signingIn } finally { this.signingIn = null }
  },
  async loginProfile() {
    const previous = wx.getStorageSync(local.profile)
    let profile
    try { profile = await wechatLogin(previous) }
    catch (e) {
      if (e.status !== 409 || !await confirmAccountSwitch()) throw e
      profile = await wechatLogin(previous,true)
    }
    if (previous && previous.id !== profile.id) {
      // Keep pending work and the legacy identity on this device, isolated by player.
      const stateKeys = [local.room,local.create,local.transfer]
      const saved = {profile:previous}
      for (const k of stateKeys) saved[k] = wx.getStorageSync(k)
      wx.setStorageSync(local.profile + ':' + previous.id,saved)
      const restored = wx.getStorageSync(local.profile + ':' + profile.id)
      for (const k of stateKeys) {
        if (restored && restored[k]) wx.setStorageSync(k,restored[k])
        else wx.removeStorageSync(k)
      }
    }
    this.profile = profile
    this.applyPersonalProfile(profile)
  },
  applyPersonalProfile(profile) {
    Object.assign(this.profile,profile)
    wx.setStorageSync(local.profile,this.profile)
    this.showName(profile.name)
    this.setData({avatarUrl:profile.avatar ? require('../../profile-avatar').avatarUrl(profile.avatar) : ''})
  },
  async call(action,body={}) {
    await this.ensureProfile()
    const before = this.profile
    try { return await request(action,body,before.token) }
    catch (e) {
      if (e.status !== 401) throw e
      this.profile = null
      await this.ensureProfile()
      if (this.profile.id !== before.id) throw new Error('微信账号已切换，请重新打开小程序。')
      return request(action,body,this.profile.token)
    }
  },
  showFailure(error, background = false) {
    if (error.status === 401) {
      this.profile = null
      this.lastSnapshot = null
      this.setData({screen:'home',room:null,sheet:'',pending:false,resume:'',history:[],wins:0,total:'0',
        syncError:'',error:'微信登录状态已失效，请重新打开小程序。'})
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
      if (this.watchInvite) {
        const {id,target}=this.watchInvite
        this.watchInvite=null
        wx.navigateTo({url:'/mahjong/pages/watch/watch?id='+encodeURIComponent(id)+'&target='+encodeURIComponent(target)})
        return
      }
      const pending = wx.getStorageSync(local.transfer)
      if (!pending && this.openInvite()) return
      const code = pending?.code || wx.getStorageSync(local.room)
      if (code) {
        let room
        try { room = await this.call('state', {code}) }
        catch (e) { if (e.status !== 404 && e.status !== 403) throw e }
        if (room && !room.closed) {
          if (this.invite === code) this.invite = ''
          this.showRoom(room)
          return
        }
        wx.removeStorageSync(local.room)
        if (pending) {
          if (!room) {
            this.setData({error:'无法读取旧房间，请与同桌核对上次记分。'})
          } else if (!room.entries.some(entry => entry.id === pending.key)) {
            this.setData({error:'房间已结束，上次记分未入账。'})
          }
          wx.removeStorageSync(local.transfer)
        }
        if (this.openInvite()) return
      }
      await this.loadHistory()
    })
  },
  openInvite() {
    if (!this.invite) return false
    const labeled=/^\d{6}$/.test(this.invite) && /^[1-9]\d$/.test(this.inviteNumber)
    this.joinTarget=labeled ? {number:this.inviteNumber,code:this.invite} : null
    this.setData({sheet:'join', codeInput:labeled ? this.inviteNumber : this.invite})
    this.inviteNumber=''
    this.invite = ''
    return true
  },
  showName(name) {this.setData({name,initial:Array.from(name)[0]})},
  async loadHistory() {
    this.showHistory(await this.call('history'))
  },
  showHistory({list,version}) {
    this.historyVersion=version
    this.setData({managingHistory:this.data.managingHistory && list.length>0,history:list.map(r=>({...r,label:timestamp(r.stamp),score:points(r.points)})),
      wins:list.filter(r=>r.points>0).length,total:points(list.reduce((n,r)=>n+r.points,0))})
  },
  showRoom(raw, abnormalTeaOnly = this.data.abnormalTeaOnly, opponentsOnly = this.data.opponentsOnly) {
    const members = raw.seats.map((seat, index) => ({
       ...seat, photo:!this.data.webClient && seat.avatar ? require('../../profile-avatar').avatarUrl(seat.avatar) : '', initial: Array.from(seat.name)[0], color: 'c' + index % 5,
      isMe: seat.id === this.profile.id, score: String(seat.points / 100), scoreTone: scoreTone(seat.points),
      settlementScore: points(seat.settledPoints), settlementTone: scoreTone(seat.settledPoints)
    }))
    const seats = members.filter(seat=>!seat.spectator)
    const self = members.find(seat=>seat.isMe)
    const accounts = new Map(members.map(seat => [seat.id, seat]))
    accounts.set('tea', {name: '茶水'})
    if (this.data.room?.code !== raw.code) {
      this.expandedSources = new Set()
      abnormalTeaOnly = false
    }
    const hands = buildHands(raw.entries, accounts, this.expandedSources, this.profile.id, raw.teaDue || raw.quickTea)
    const room = {code: raw.code, number: raw.number || raw.code, closed: raw.closed, locked: raw.locked,
      ownScores:self && {score:self.score,scoreTone:self.scoreTone,settlementScore:self.settlementScore,settlementTone:self.settlementTone},
      host:!!self?.host,spectator:!!self?.spectator,capacity: raw.capacity, tea: raw.tea, teaScore: String(raw.tea / 100),
      multiPlayer:seats.length>1,seats:opponentsOnly ? seats.filter(seat=>!seat.isMe) : seats, handCount: hands.length,
      hands: abnormalTeaOnly ? hands.filter(hand => !hand.teaPaid || hand.shortfall > 0) : hands}
    if(this.lastSnapshot!==raw) this.serverClockOffset=raw.serverTime-Date.now()
    this.lastSnapshot = raw
    const seconds=raw.handGapMs/1000
    const gapLabel=(Math.floor(seconds/60) ? Math.floor(seconds/60)+' 分 ' : '')+(seconds%60 ? seconds%60+' 秒' : '')
    const patch={room,opponentsOnly,gapLabel,abnormalTeaOnly,screen:'room',syncError:''}
    const pending=wx.getStorageSync(local.transfer)
    if(pending && pending.code===room.code) {
      const recorded = raw.entries.some(e=>e.id===pending.key)
      const unavailable=room.spectator || accounts.get(pending.to)?.spectator
      if(recorded || room.closed || unavailable) {
        wx.removeStorageSync(local.transfer)
        Object.assign(patch,{pending:false,sheet:'',error: recorded ? '' : unavailable ? '成员已转为观战，上次记分未入账。' : '房间已结束，上次记分未入账。'})
      } else {
        Object.assign(patch,{pending:true,sheet:'score',selected:pending.to,selectedName:accounts.get(pending.to).name,amount:pending.amount,teaHand:pending.handId ? {id:pending.handId,number:hands.find(h=>h.id===pending.handId)?.number,quick:pending.mode==='quick',topup:pending.mode==='topup'} : null,...(pending.handId ? {scorePlayer:null} : {})})
      }
    }
    if(room.closed && this.data.sheet!=='history' || room.spectator ||
        this.data.sheet==='score' && accounts.get(this.data.selected)?.spectator ||
        this.data.sheet==='spectate' && !seats.some(p=>p.id===this.data.spectateId)) patch.sheet=''
    const targetId = patch.selected || this.data.selected
    patch.scorePlayer = seats.find(seat => seat.id === targetId) || null
    this.setData(patch)
    if(!room.closed) {this.resumeNumber=room.number;wx.setStorageSync(local.room,room.code)}
  },
  async refresh() {
    if(this.data.screen!=='room' || !this.data.room || this.data.room.closed || this.data.busy || this.reading) return
    const gen=this.generation, code=this.data.room.code
    this.reading=true
    try {
      const room=await this.call('state',{code})
      if(gen===this.generation && this.data.screen==='room') this.showRoom(room)
    } catch(e) {if(gen===this.generation)this.showFailure(e, true)}
    finally {this.reading=false}
  },
  create() {
    if (wx.getStorageSync(local.transfer)) return this.bootstrap()
    return this.act(async()=>{
      const creation=wx.getStorageSync(local.create) || key()
      wx.setStorageSync(local.create,creation)
      const room=await this.call('create',{key:creation})
      wx.removeStorageSync(local.create)
      this.showRoom(room)
      if (!room.closed) await this.invitation()
    })
  },
  async invitation() {
    this.setData({sheet:'invite',qr:''})
    const {qr}=await this.call('invite',{code:this.data.room.code})
    this.setData({qr})
  },
  inviteQuery() {
    const {code,number}=this.data.room
    return '?room='+code+(number!==code ? '&number='+number : '')
  },
  copyWebInvite() {
    wx.setClipboardData({data:'https://www.liwenye.cn/985-score/'+this.inviteQuery()})
  },
  scan() {
    wx.scanCode({success: result=>{
      const match=/^(?:table-score:room:|https:\/\/www\.liwenye\.cn\/985-score\/\?room=)(\d{6}|[1-9]\d)(?:&number=[1-9]\d)?$/.exec(result.result || '')
      if(!match) return this.setData({error:'请扫描本程序房间内的邀请二维码'})
      this.joinTarget=null
      this.setData({codeInput:match[1]});this.join()
    },fail:e=>{if(!/cancel/i.test(e.errMsg || ''))this.setData({error:'扫码未成功，也可以输入房间号加入'})}})
  },
  join() {
    const input=this.data.codeInput.trim()
    const target=this.joinTarget
    const code=target && target.number===input ? target.code : input
    if (wx.getStorageSync(local.transfer)) {
      this.invite = code
      this.inviteNumber = target && target.code===code ? target.number : ''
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
    this.setData({screen:'home',room:null,sheet:'',error:'',syncError:'',resume})
    await this.act(()=>this.loadHistory())
    this.openInvite()
  },
  resume() {return this.act(async()=>this.showRoom(await this.call('state',{code:wx.getStorageSync(local.room)})))},
  openSheet(e) {
    if(this.data.busy || this.data.pending) return
    const sheet=e.currentTarget.dataset.sheet
    if(this.data.room?.spectator && ['settings','invite','profile','rename'].includes(sheet)) return
    if(sheet==='profile') return wx.navigateTo({url:'/pages/profile/profile'})
    if(sheet==='invite') return this.act(()=>this.invitation())
    const patch={sheet,error:''}
    if(sheet==='history') patch.managingHistory=false
    if(sheet==='join'){this.joinTarget=null;patch.codeInput=''}
    if(sheet==='rename') patch.nameInput=this.data.name
    if(sheet==='settings') Object.assign(patch,{limit:this.data.room.capacity,locked:this.data.room.locked})
    this.setData(patch)
    if(sheet==='history') return this.act(()=>this.loadHistory())
  },
  closeSheet() {if(!this.data.busy && !this.data.pending)this.setData({sheet:'',error:''})},
  input(e) {
    if(e.currentTarget.dataset.field==='codeInput') this.joinTarget=null
    this.setData({[e.currentTarget.dataset.field]:e.detail.value})
  },
  rename() {
    return this.act(async()=>{
      const {name}=await this.call('rename',{name:this.data.nameInput})
      this.profile.name=name
      wx.setStorageSync(local.profile,this.profile)
      this.showName(name);this.setData({sheet:''})
    })
  },
  offerSpectator(e) {
    const {room,sheet,busy,pending}=this.data
    const target=room?.seats.find(p=>p.id===e.currentTarget.dataset.id)
    if(!room?.host || room.closed || !target || target.isMe || sheet || busy || pending) return
    this.setData({sheet:'spectate',spectateId:target.id,spectateName:target.name,error:''})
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
    const {id,name}=e.currentTarget.dataset
    if(this.data.sheet==='spectate' || this.data.room.spectator || id===this.profile.id || this.data.room.closed || this.data.busy || this.data.pending) return
    const scorePlayer = this.data.room.seats.find(seat => seat.id === id) || null
    this.setData({sheet:'score',teaHand:null,selected:id,selectedName:name,scorePlayer,amount:'',error:''})
  },
  offerTea(e) {
    const {room,busy,pending,sheet}=this.data
    if(!room || room.spectator || room.closed || busy || pending || sheet) return
    const hand=room.hands.find(h=>h.id===e.currentTarget.dataset.id)
    if(!hand || hand.teaPaid || Date.now()+this.serverClockOffset-hand.lastStamp<=this.lastSnapshot.handGapMs) return
    this.setData({sheet:'score',teaHand:{id:hand.id,number:hand.number},selected:'tea',selectedName:'茶水',scorePlayer:null,amount:'',error:''})
  },
  toggleOpponents(event) {
    const opponentsOnly = event.detail.value
    this.showRoom(this.lastSnapshot,this.data.abnormalTeaOnly,opponentsOnly)
    wx.setStorageSync(local.opponentsOnly, opponentsOnly)
  },
  toggleSettlement(event) {
    const showSettlement = event.detail.value
    this.setData({showSettlement})
    wx.setStorageSync(local.showSettlement, showSettlement)
  },
  toggleSources(event) {
    const groupId = event.currentTarget.dataset.id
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
    const {id,amount,mode}=event.currentTarget.dataset
    const topup=mode==='topup'
    const hand=room.hands.find(h=>h.id===id)
    const summary=hand?.summaries.find(s=>s.id===this.profile.id)
    const due=topup ? summary?.shortfall : summary?.quickTea
    if(!due || Number(amount)!==due) return
    return this.act(()=>this.submitPayment({code:room.code,to:'tea',amount:String(due),handId:id,key:key(),mode:topup?'topup':'quick'}))
  },
  async submitPayment(body) {
    wx.setStorageSync(local.transfer,body)
    this.setData({pending:true})
    const action=body.mode==='quick' ? 'quicktea' : body.handId ? 'supplementtea' : 'transfer'
    try {this.showRoom(await this.call(action,body))}
    catch(e) {
      if(e.status>=400 && e.status<500) {
        wx.removeStorageSync(local.transfer)
        this.setData({pending:false,...(body.handId && e.status===409 ? {sheet:''} : {})})
      } else if((body.mode==='quick' || body.mode==='topup') && this.lastSnapshot) this.showRoom(this.lastSnapshot)
      throw e
    }
  },
  send(event) {
    if(this.data.room?.spectator) return
    return this.act(async()=>{
      if(this.data.pending) return this.submitPayment(wx.getStorageSync(local.transfer))
      const {amount,selected,room,teaHand}=this.data
      if(!/^\d{1,7}(\.\d{1,2})?$/.test(amount) || Number(amount)<=0) throw new Error('请输入大于零的分数，最多两位小数')
      const body={code:room.code,to:selected,amount,key:key(),...(teaHand ? {handId:teaHand.id} : {}),mode:event.currentTarget.dataset.mode || 'give'}
      await this.submitPayment(body)
    })
  },
  lockChange(e) {this.setData({locked:e.detail.value})},
  settings() {if(this.data.room?.spectator) return; return this.act(async()=>{this.showRoom(await this.call('settings',{code:this.data.room.code,locked:this.data.locked,capacity:Number(this.data.limit)}));this.setData({sheet:''})})},
  end() {
    if(this.data.room?.spectator) return
    wx.showModal({title:'结束本房间？',content:'所有成员将停止记分。有记分的房间会保留在战绩里。',confirmText:'结束房间',
      success:r=>{if(r.confirm)this.act(async()=>{this.showRoom(await this.call('end',{code:this.data.room.code}));this.setData({sheet:''})})}})
  },
  toggleHistoryManagement() {
    if(!this.data.busy) this.setData({managingHistory:!this.data.managingHistory,error:''})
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
        title:row?'删除这场战绩？':'清空我的战绩？',
        content:row ? row.label+' · 房间 '+row.number+' · '+row.score+' 分。仅从你的战绩中删除。'
                    : '将清空你当前的 '+history.length+' 场战绩，仅对你自己生效。',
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
  },
  past(e) {return this.act(async()=>{this.setData({sheet:''});this.showRoom(await this.call('state',{code:e.currentTarget.dataset.code}))})},
  onShareAppMessage() {
    const code=this.data.room && !this.data.room.spectator && this.data.room.code
    return {title:code?'来我的记分房间 · '+this.data.room.number:'985记分',path:'/pages/table/table'+(code?this.inviteQuery():'')}
  }
})
