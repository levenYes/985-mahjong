const {usage}=require('../../../usage')
const api = require('../../room')
const {avatarUrl}=require('../../../profile-avatar')
const {bloodCaps,practiceRoundLimits}=require('../../match')
const transient=new Set(['timeout','dns','proxy','reset','refused','unknown'])
Page({
  ...require('../choice/cards'),
  data:{room:null, numbers:Array.from('123456789'), number:'', tables:{}, loaded:false, busy:false, error:''},
  onShow() {
    usage.feature('lobby')
    this.showProfile()
    this.showDiagnostic()
    this.active=true
    if (!this.networkListener && wx.onNetworkStatusChange && wx.offNetworkStatusChange) {
      this.networkListener=({isConnected})=>{
        if (!isConnected || !this.awaitingNetwork || !this.active || this.reading || this.data.busy) return
        this.awaitingNetwork=false
        this.refresh()
      }
      wx.onNetworkStatusChange(this.networkListener)
    }
    this.refresh()
  },
  showDiagnostic() {
    if (getApp().account.lastFailure && !this.data.hasFailure) this.setData({hasFailure:true})
  },
  showProfile() {
    const profile=getApp().account.profile
    this.setData({profileName:profile?.name || '',profilePhoto:avatarUrl(profile?.avatar)})
  },
  onHide() {
    this.active=false
    this.sendGeneration=(this.sendGeneration || 0)+1
    this.closeChoice()
    clearTimeout(this.timer)
    this.timer=null
    if (this.networkListener) wx.offNetworkStatusChange(this.networkListener)
    this.networkListener=null
  },
  onUnload() { this.onHide() },
  selectRoom(e) {
    const number=String(e.currentTarget.dataset.number)
    if (!this.data.busy && this.data.numbers.includes(number) && this.data.tables[number]) {
      this.setData({number,error:''})
      api.prepare?.()
    }
  },
  updateTables(tables) {
    const {number,tables:previous}=this.data
    const keep=number && tables[number] && tables[number].key===previous[number]?.key
    this.setData({tables,number:keep ? number : '',loaded:true,room:null,error:''})
  },
  scheduleRefresh(delay) {
    clearTimeout(this.timer)
    this.timer=setTimeout(()=>{
      this.timer=null
      return this.refresh()
    },delay)
  },
  async refresh() {
    if (!this.active || this.reading || this.data.busy) return
    clearTimeout(this.timer)
    this.timer=null
    this.reading = true
    let fastRetry=false
    const previous = this.data.room, generation=this.sendGeneration
    try {
      const result = previous ? await api.call('mjstate',{id:previous.id,version:previous.version}) : await api.call('mjcurrent',{includeTables:true})
      if (!this.active || this.data.busy || generation!==this.sendGeneration || previous!==this.data.room) return
      this.awaitingNetwork=false
      this.retried=false
      if (!previous && !result.room) this.updateTables(result.tables || {})
      else this.setData({loaded:true,error:'',...(result.unchanged ? {} : {room:result.room})})
      this.showProfile()
    } catch (e) {
      if (this.active && !this.data.busy && generation===this.sendGeneration && previous===this.data.room) {
        this.showDiagnostic()
        // Only accelerate this existing lobby poll. Never replay send() or reuse a login code.
        const temporary=transient.has(e.connection)
        this.awaitingNetwork=temporary || e.connection==='offline'
        fastRetry=temporary && !this.retried
        if (fastRetry) this.retried=true
        const gone=previous && [403,404].includes(e.status)
        this.setData({loaded:true,error:fastRetry?'连接不稳，正在重试…':e.message,tables:{},number:'',...(gone ? {room:null} : {})})
      }
    } finally {
      this.reading = false
      if (this.active && !this.data.busy && this.timer==null) {
        const delay=fastRetry ? 500+Math.floor(Math.random()*250) : this.data.room ? 1300 : 4500
        this.scheduleRefresh(delay)
      }
    }
  },
  async send(action, body) {
    if (this.data.busy) return
    // A delayed read must not replace a newer join result or start a second poll.
    const generation=this.sendGeneration=(this.sendGeneration || 0)+1
    this.setData({busy:true,error:''})
    clearTimeout(this.timer)
    try {
      const result = await api.call(action,body,()=>this.active && this.sendGeneration===generation)
      if (this.active && this.sendGeneration===generation && result) {
        this.setData({room:result.room,number:'',tables:{}})
        if (result.room && (action==='mjjoin' || action==='mjsolo')) this.enter()
      }
    } catch (e) { if (this.active && this.sendGeneration===generation) { this.showDiagnostic(); this.setData({error:e.message}) } }
    finally {
      this.setData({busy:false})
      if (this.active) this.scheduleRefresh(action==='mjleave' ? 0 : 1500)
    }
  },
  openPractice() {
    if (this.data.busy || this.data.room) return
    api.prepare?.()
    usage.feature('practice')
    this.openChoice({title:'教学与练习',options:[
      {value:'learn',label:'985 新手入门'},
      {value:'985',label:'985 人机练习'},
      {value:'sichuan',label:'川麻人机练习'},
    ]}, value=>{
      if (this.data.room || this.data.busy) return
      if (value==='learn') return wx.navigateTo({url:'/mahjong/pages/learn/learn'})
      const options=practiceRoundLimits.map(n=>({value:n,label:n+' 局'}))
      this.openChoice({title:'选择练习局数',grid:true,options},roundLimit=>{
        if (this.data.room || this.data.busy) return
        const settings=value==='sichuan' ? {variant:'sichuan',cap:bloodCaps[0]} : {}
        return this.send('mjsolo',{...settings,roundLimit})
      })
    })
  },
  create() {
    if (this.entering || this.data.busy || this.data.room) return
    this.entering=true
    wx.navigateTo({
      url:'/mahjong/pages/setup/setup',
      events:{roomCreated:room=>this.setData({room})},
      fail:e=>this.setData({error:e.errMsg || '无法打开开房设置'}),
      complete:()=>{this.entering=false},
    })
  },
  watch() {
    const {number,tables,busy,room}=this.data
    const table=tables[number]
    if (table && table.state!=='ended' && !room && !busy)
      wx.navigateTo({url:'/mahjong/pages/watch/watch?number='+number+'&tableKey='+table.key})
  },
  join() {
    const {number,tables,busy,room}=this.data
    const table=tables[number]
    if (table?.state==='open' && !room && !busy) {
      usage.feature('join')
      return this.send('mjjoin',{number,tableKey:table.key})
    }
  },
  enter() {
    if (!this.entering && this.data.room) {
      this.entering = true
      wx.navigateTo({
        url:'/mahjong/pages/table/table?id='+this.data.room.id,
        fail:()=>this.setData({error:'牌桌加载失败，请点回到牌桌重试'}),
        complete:()=>{this.entering=false},
      })
    }
  },
  leave() {
    const r=this.data.room
    if (!r || r.leaveLocked) return
    const content = !r.started ? '座位将留给其他牌友。' : r.game?.matchFinished ? '本场已结束。' : '退出后，本场对局将结束。'
    this.openChoice({title:'退出麻将房间？',content,confirmText:'退出房间'}, () => {
      const current=this.data.room
      if (this.active && current?.id===r.id && !current.leaveLocked && current.started===r.started &&
          !!current.game?.matchFinished===!!r.game?.matchFinished) return this.send('mjleave',{id:r.id})
    })
  },
  recentProofs() { wx.navigateTo({url:'/mahjong/pages/proofs/proofs'}) },
  history() {
    wx.navigateTo({url:'/mahjong/pages/history/history'})
  }
})
