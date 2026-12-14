const api = require('../../room')
const {avatarUrl}=require('../../../profile-avatar')
const {bloodCaps,practiceRoundLimits}=require('../../match')
Page({
  ...require('../choice/cards'),
  data:{room:null, numbers:Array.from('123456789'), number:'', tables:{}, loaded:false, busy:false, error:''},
  onShow() {
    this.showProfile()
    this.showDiagnostic()
    this.active = true; this.refresh() },
  showDiagnostic() {
    if (getApp().account.lastFailure && !this.data.hasFailure) this.setData({hasFailure:true})
  },
  showProfile() {
    const profile=getApp().account.profile
    this.setData({profileName:profile?.name || '',profilePhoto:avatarUrl(profile?.avatar)})
  },
  onHide() { this.active = false; this.closeChoice(); clearTimeout(this.timer) },
  onUnload() { this.onHide() },
  selectRoom(e) {
    const number=String(e.currentTarget.dataset.number)
    if (!this.data.busy && this.data.numbers.includes(number) && this.data.tables[number]) this.setData({number,error:''})
  },
  updateTables(tables) {
    const {number,tables:previous}=this.data
    const keep=number && tables[number] && tables[number].key===previous[number]?.key
    this.setData({tables,number:keep ? number : '',loaded:true,room:null,error:''})
  },
  async refresh() {
    clearTimeout(this.timer)
    if (!this.active || this.reading || this.data.busy) return
    this.reading = true
    const previous = this.data.room
    try {
      const result = previous ? await api.call('mjstate',{id:previous.id,version:previous.version}) : await api.call('mjcurrent',{includeTables:true})
      if (!this.active || this.data.busy || previous!==this.data.room) return
      if (!previous && !result.room) this.updateTables(result.tables || {})
      else this.setData({loaded:true,error:'',...(result.unchanged ? {} : {room:result.room})})
      this.showProfile()
    } catch (e) {
      if (this.active && !this.data.busy && previous===this.data.room) {
        this.showDiagnostic()
        const gone=previous && [403,404].includes(e.status)
        this.setData({loaded:true,error:e.message,tables:{},number:'',...(gone ? {room:null} : {})})
      }
    } finally {
      this.reading = false
      if (this.active) this.timer = setTimeout(()=>this.refresh(),this.data.room ? 1300 : 4500)
    }
  },
  async send(action, body) {
    if (this.data.busy) return
    this.setData({busy:true,error:''})
    clearTimeout(this.timer)
    try {
      const result = await api.call(action,body)
      if (this.active) {
        this.setData({room:result.room,number:'',tables:{}})
        if (result.room && (action==='mjjoin' || action==='mjsolo')) this.enter()
      }
    } catch (e) { if (this.active) { this.showDiagnostic(); this.setData({error:e.message}) } }
    finally {
      this.setData({busy:false})
      if (this.active) this.timer = setTimeout(()=>this.refresh(),action==='mjleave' ? 0 : 1500)
    }
  },
  openPractice() {
    if (this.data.busy || this.data.room) return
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
    if (table?.state==='open' && !room && !busy) return this.send('mjjoin',{number,tableKey:table.key})
  },
  enter() {
    if (!this.entering && this.data.room) {
      this.entering = true
      wx.navigateTo({url:'/mahjong/pages/table/table?id='+this.data.room.id,complete:()=>{this.entering=false}})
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
