const {usage}=require('../../../usage')
const api = require('../../room')
const {showInLobby}=require('../../../weekend-notice')
const contestEntries=require('../../../contest-entries')
const {roomGone,resolveExit}=require('../../../room-state')
const {avatarUrl}=require('../../../profile-avatar')
const {bloodCaps,practiceRoundLimits}=require('../../match')
const transient=new Set(['timeout','dns','proxy','reset','refused','unknown'])
const roomStates={
  open:{kind:'occupied',label:'可加入',detail:'可加入，可申请观战',selectable:true},
  full:{kind:'watch-only',label:'满员',detail:'满员，可申请观战',selectable:true},
  playing:{kind:'watch-only',label:'局中',detail:'局中，可申请观战',selectable:true},
  ended:{kind:'ended',label:'已结束',detail:'已结束',selectable:false},
  unknown:{kind:'empty',label:'未知',detail:'状态未知',selectable:false},
}
const selectable=table=>typeof table?.state==='string' && !!roomStates[table.state]?.selectable &&
  typeof table.key==='string' && !!table.key.trim()
Page({
  ...require('../choice/cards'),
  data:{room:null, contestEntries, weekendLeft:0, roomStates, numbers:Array.from('123456789'), number:'', tables:{}, tablesUnavailable:false, vacant:false, loaded:false, busy:false, error:''},
  onShow() {
    usage.feature('lobby')
    this.showProfile()
    this.showDiagnostic()
    this.active=true
    this.contestRead=this.data.contestEntries.weekend ? {} : null
    this.showWeekend(null)
    // The table can end, be dissolved or move to a rematch while we are away.
    if (this.verifyOnShow) {
      this.verifyOnShow=false
      this.resetRoom()
    } else if (this.data.numbers.some(n=>selectable(this.data.tables[n]))) this.setData({loaded:false})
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
    this.setData({profileName:profile?.name || '',profilePhoto:profile ? avatarUrl(profile.avatar,null,profile.name) : ''})
  },
  onHide() {
    this.active=false
    this.contestRead=null
    this.showWeekend(null)
    this.verifyOnShow=!!this.data.room || this.data.busy
    this.reading=null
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
    if (this.data.loaded && !this.data.busy && !this.data.room && this.data.numbers.includes(number) && selectable(this.data.tables[number])) {
      this.setData({number,error:''})
      api.prepare?.()
    }
  },
  resetRoom() {
    this.closeChoice()
    this.setData({room:null,tables:{},number:'',loaded:false,error:''})
  },
  updateTables(tables) {
    const {numbers,number,tables:previous}=this.data
    const tablesUnavailable=!tables || typeof tables!=='object' || Array.isArray(tables)
    tables=tablesUnavailable ? {} : {...tables}
    for (const n of numbers) {
      if (n in tables && tables[n]?.state!=='ended' && !selectable(tables[n])) tables[n]={state:'unknown'}
    }
    const vacant=!tablesUnavailable && !Object.keys(tables).length
    const roomHint=tablesUnavailable ? '暂时无法读取房间' : vacant ? '暂时没有可加入的房间' :
      numbers.some(n=>selectable(tables[n])) ? '选择房间号' :
      numbers.some(n=>tables[n]?.state==='unknown') ? '暂时无法读取房间' : '暂无可进房间，可和朋友组桌'
    const keep=number && selectable(tables[number]) && tables[number].key===previous[number]?.key
    this.setData({tables,tablesUnavailable,vacant,roomHint,number:keep ? number : '',loaded:true,room:null,error:''})
  },
  scheduleRefresh(delay) {
    clearTimeout(this.timer)
    this.timer=setTimeout(()=>{
      this.timer=null
      return this.refresh()
    },delay)
  },
  showWeekend(board,serverTime=0) {
    clearTimeout(this.contestTimer)
    const {open,startsAt,endsAt,total,played,target}=board || {}, now=Math.max(Date.now(),serverTime)
    const current=open===true && [startsAt,endsAt,total,played,target].every(Number.isSafeInteger) &&
      startsAt<=now && now<endsAt && endsAt-startsAt<=604800000 &&
      played>=0 && played<target && target<=total && target%8===0 && target-played<=16
    const weekendLeft=current ? target-played : 0
    if (weekendLeft!==this.data.weekendLeft) this.setData({weekendLeft})
    if (current) this.contestTimer=setTimeout(()=>this.showWeekend(null),Math.min(endsAt-now,60000))
  },
  readWeekend() {
    const {id,token}=getApp().account.profile || {}, last=this.contestRead, now=Date.now()
    if (!last) return
    if (!token || this.data.announceWeekend) return this.showWeekend(null)
    if (last.id===id && now<last.until) return
    if (last.id!==id) this.showWeekend(null)
    const read=this.contestRead={id,until:now+50000}
    const finish=(board,date)=>{
      // A slow phone clock must not carry a countdown past the server deadline.
      const stamp=date && Date.parse(date)
      const current=getApp().account.profile
      if (read!==this.contestRead || read.done) return
      read.done=true
      this.showWeekend(current?.token===token && current.id===id && Date.now()<read.until && board,
        stamp ? stamp+Math.max(0,Date.now()-now) : 0)
    }
    // Optional standings must never download the table package or prompt for login on 401.
    try {
      wx.request({url:require('../../../config').api+'mjweekend',method:'POST',data:{},timeout:4000,
        header:{'Content-Type':'application/json','X-Demo-Session':token},
        success:res=>finish(res.statusCode===200 && res.data,res.header?.Date || res.header?.date),fail:()=>finish(null)})
    } catch { finish(null) }
  },
  async refresh() {
    if (!this.active || this.reading || this.data.busy) return
    clearTimeout(this.timer)
    this.timer=null
    const announceWeekend=this.data.contestEntries.weekend && showInLobby(Date.now())
    if (this.data.announceWeekend!==announceWeekend) this.setData({announceWeekend})
    const read=this.reading={}
    let fastRetry=false
    const previous = this.data.room, generation=this.sendGeneration
    try {
      const result = previous ? await api.call('mjstate',{id:previous.id,version:previous.version,dissolveConsent:true}) : await api.call('mjcurrent',{includeTables:true})
      if (!this.active || this.data.busy || generation!==this.sendGeneration || previous!==this.data.room) return
      this.awaitingNetwork=false
      this.retried=false
      if (result.dissolved) {
        this.resetRoom()
        this.scheduleRefresh(0)
      } else if (result.unchanged && result.dissolveConsent?.revision!==previous?.dissolveConsent?.revision) {
        this.setData({room:{...previous,dissolveConsent:result.dissolveConsent || null},error:''})
      } else if (!previous && !result.room) this.updateTables(result.tables)
      else this.setData({loaded:true,error:'',...(result.unchanged ? {} : {room:result.room})})
      this.showProfile()
      this.readWeekend()
    } catch (e) {
      if (this.active && !this.data.busy && generation===this.sendGeneration && previous===this.data.room) {
        this.showDiagnostic()
        if (this.contestRead?.id!==getApp().account.profile?.id) this.showWeekend(null)
        // Only accelerate this existing lobby poll. Never replay send() or reuse a login code.
        const temporary=transient.has(e.connection)
        this.awaitingNetwork=temporary || e.connection==='offline'
        fastRetry=temporary && !this.retried
        if (fastRetry) this.retried=true
        if (previous && roomGone(e)) {
          this.resetRoom()
          this.scheduleRefresh(0)
        } else this.setData({loaded:true,error:fastRetry?'连接不稳，正在重试…':e.message,tables:{},tablesUnavailable:true,vacant:false,roomHint:'暂时无法读取房间',number:''})
      }
    } finally {
      if (read===this.reading) this.reading=null
      if (this.active && !this.reading && !this.data.busy && this.timer==null && generation===this.sendGeneration) {
        const delay=fastRetry ? 500+Math.floor(Math.random()*250) : this.data.room ? 1300 : 4500
        this.scheduleRefresh(delay)
      }
    }
  },
  async send(action, body) {
    if (this.data.busy) return
    // A delayed read must not replace a newer join result or start a second poll.
    const generation=this.sendGeneration=(this.sendGeneration || 0)+1
    this.reading=null
    this.setData({busy:true,error:'',leaving:action==='mjleave'})
    let refreshNow=action==='mjleave'
    clearTimeout(this.timer)
    this.timer=null
    try {
      const result = await api.call(action,body,()=>this.active && this.sendGeneration===generation)
      if (this.active && this.sendGeneration===generation && result) {
        if (action==='mjleave') this.resetRoom()
        else {
          this.setData({room:result.room,number:'',tables:{}})
          if (result.room && (action==='mjjoin' || action==='mjsolo')) this.openTable()
        }
      }
    } catch (e) {
      const exit=action==='mjleave' && await resolveExit(api,body.id,e,!!this.data.room?.rematch)
      if (!this.active || this.sendGeneration!==generation) return
      if (exit.left) return this.resetRoom()
      if (exit.next) {
        this.setData({room:exit.next,loaded:true,error:''})
        return wx.showToast({title:'全员已确认，新桌已开，请回到牌桌',icon:'none',duration:3000})
      }
      if (exit.unknown || exit.stayed)
        return wx.showToast({title:exit.stayed?'仍在原桌，请重新退出':'退出结果未确认，正在核对牌桌',icon:'none'})
      this.showDiagnostic()
      if (action==='mjjoin' && (e.status===409 || e.status===404 && e.message==='没有找到这个麻将房间')) {
        refreshNow=true
        const changed=e.message==='房间已变更，请重新选择' || e.status===404
        this.setData({number:changed?'':this.data.number,loaded:false})
        wx.showToast?.({title:changed?'房间已变更，请重新选择':e.message,icon:'none'})
      }
      this.setData({error:e.message})
    } finally {
      this.setData({busy:false,leaving:false})
      if (this.active) this.scheduleRefresh(refreshNow || this.sendGeneration!==generation ? 0 : 1500)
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
      events:{roomCreated:room=>{
        this.verifyOnShow=true
        this.setData({room})
      }},
      fail:e=>this.setData({error:e.errMsg || '无法打开开房设置'}),
      complete:()=>{this.entering=false},
    })
  },
  watch() {
    const {number,tables,busy,room,loaded}=this.data
    const table=tables[number]
    if (loaded && selectable(table) && !room && !busy)
      wx.navigateTo({url:'/mahjong/pages/watch/watch?number='+number+'&tableKey='+encodeURIComponent(table.key)})
  },
  join() {
    const {number,tables,busy,room,loaded}=this.data
    const table=tables[number]
    if (loaded && table?.state==='open' && selectable(table) && !room && !busy) {
      usage.feature('join')
      return this.send('mjjoin',{number,tableKey:table.key})
    }
  },
  enter() {
    if (!this.data.busy) this.openTable()
  },
  openTable() {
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
    if (this.data.busy || !r || r.leaveLocked) return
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
