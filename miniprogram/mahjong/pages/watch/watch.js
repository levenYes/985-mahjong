const {usage}=require('../../../usage')
const api=require('../../room')
const {roomGone}=require('../../../room-state')
const messages={denied:'对方婉拒了申请',revoked:'对方已收回授权',left:'已退出观战',closed:'观战已结束'}
Page({
  data:{seatLabels:['一席','二席','三席','四席'],targets:[],target:'',status:'',message:'',busy:false,lookupFailed:false},
  onLoad(query) {
    usage.feature('spectate')
    this.id=query.id
    this.number=query.number
    this.tableKey=query.tableKey
    this.preferred=query.target || ''
  },
  onShow() { this.active=true; this.refresh() },
  onHide() { this.active=false; clearTimeout(this.timer) },
  onUnload() {
    this.onHide()
    if (!this.entering && !this.leaving && this.pendingRequest)
      api.call('mjwatchstop',{id:this.id,request:this.pendingRequest}).catch(()=>{})
  },
  schedule() {
    clearTimeout(this.timer)
    if (!this.active || this.leaving || this.entering) return
    if (this.data.lookupFailed) {
      if (this.retryable) this.timer=setTimeout(()=>this.refresh(),3000)
    } else if (this.data.status==='pending') this.timer=setTimeout(()=>this.refresh(),900)
  },
  async refresh() {
    if (this.leaving || this.entering || this.loading || this.data.busy) return
    this.loading=true
    try {
      const r=await api.call('mjwatchfind',this.id ? {id:this.id} : {number:this.number,tableKey:this.tableKey})
      if (!this.active || this.leaving) return
      this.setData({lookupFailed:false})
      if (r.status==='closed') return this.closed()
      this.id=r.id
      this.pendingRequest=r.status==='pending' ? r.request : null
      const target=r.status==='pending' || r.status==='active' ? r.target : this.data.target || this.preferred || r.target
      this.setData({number:r.number,targets:r.targets,target:r.targets.some(p=>p.id===target) ? target : '',status:r.status,
        message:messages[r.status] || ''})
      if (r.status==='active') this.enter()
    } catch(e) {
      if (this.leaving || !this.active) return
      if (roomGone(e)) return this.closed()
      this.retryable=!e.status || e.status>=500 || e.status===408 || e.status===429
      if(this.active) this.setData({message:e.message,lookupFailed:true})
    }
    finally { this.loading=false; this.schedule() }
  },
  closed() {
    this.pendingRequest=null
    this.setData({status:'closed',message:'本场已结束',targets:[],target:'',lookupFailed:false})
  },
  choose(e) { if (this.data.status!=='pending') this.setData({target:e.currentTarget.dataset.id,message:''}) },
  async request() {
    if (this.leaving || this.entering || this.loading || !this.data.target || this.data.busy) return
    this.setData({busy:true,message:''})
    try {
      const {status,request}=await api.call('mjwatchask',{id:this.id,target:this.data.target})
      if (status==='closed') return this.closed()
      this.pendingRequest=status==='pending' ? request : null
      if (!this.active && this.pendingRequest) await api.call('mjwatchstop',{id:this.id,request})
      if (this.active) { this.setData({status}); if (status==='active') this.enter() }
    } catch(e) {
      if (!this.active) return
      if (roomGone(e)) return this.closed()
      if (e.status===404) {
        this.setData({target:'',status:'',targets:[],lookupFailed:true})
        this.retryable=true
      }
      this.setData({message:e.message})
    }
    finally { this.setData({busy:false}); this.schedule() }
  },
  enter() {
    if(this.entering) return
    this.entering=true
    wx.redirectTo({url:'/mahjong/pages/table/table?id='+encodeURIComponent(this.id)+'&watch=1',
      fail:()=>{this.entering=false;this.setData({message:'未能进入牌桌，请重试'})}})
  },
  async back() {
    if (this.data.busy || this.entering || this.leaving) return
    this.leaving=true
    clearTimeout(this.timer)
    if (this.data.status==='pending') {
      this.setData({busy:true})
      try { await api.call('mjwatchstop',{id:this.id,request:this.pendingRequest}) }
      catch(e) {
        if (!roomGone(e)) {
          this.leaving=false
          this.setData({busy:false,message:e.message})
          this.schedule()
          return
        }
      }
      this.pendingRequest=null
    }
    const home=()=>wx.reLaunch({url:'/hall/pages/lobby/lobby'})
    if (getCurrentPages().length>1) wx.navigateBack({fail:home})
    else home()
  },
})
