const {usage}=require('../../../usage')
const api=require('../../room')
const {roomGone}=require('../../../room-state')
const messages={denied:'对方婉拒了申请',revoked:'对方已收回授权',left:'已退出观战',closed:'观战已结束'}
const temporary=e=>!/^微信(登录|账号)/.test(e.message) && (!e.status || e.status>=500 || e.status===408 || e.status===429)
const validId=value=>typeof value==='string' && !!value.trim()
Page({
  data:{seatLabels:['一席','二席','三席','四席'],targets:[],target:'',status:'',message:'',busy:false,checking:false,confirming:false,lookupFailed:false},
  onLoad(query) {
    usage.feature('spectate')
    this.id=query.id
    this.number=query.number
    this.tableKey=query.tableKey
    this.preferred=query.target || ''
  },
  onShow() { this.active=true; this.refresh() },
  onHide() { this.active=false; this.view={}; this.loading=null; clearTimeout(this.timer) },
  onUnload() {
    this.unloaded=true
    this.onHide()
    if (!this.entering && !this.leaving) this.stopOnExit()
  },
  stopOnExit() {
    const request=this.pendingRequest
    this.pendingRequest=null
    if (request) api.call('mjwatchstop',{id:this.id,request}).catch(()=>{})
  },
  schedule() {
    clearTimeout(this.timer)
    if (!this.active || this.leaving || this.entering) return
    if (this.data.lookupFailed) {
      if (this.retryable) this.timer=setTimeout(()=>this.refresh(),3000)
    } else if (this.data.status==='pending') this.timer=setTimeout(()=>this.refresh(),900)
  },
  async refresh() {
    if (!this.active || this.leaving || this.entering || this.loading || this.data.busy) return
    clearTimeout(this.timer)
    const read=this.loading={}
    if (this.checkTarget) this.setData({checking:true,confirming:true,lookupFailed:false,targets:[],target:'',message:'正在核对申请结果…'})
    else if (this.data.status!=='pending') this.setData({checking:true})
    try {
      const r=await api.call('mjwatchfind',this.id ? {id:this.id} : {number:this.number,tableKey:this.tableKey})
      if (this.loading!==read || !this.active || this.leaving) return
      if (r.status==='closed') return this.closed()
      const bound=r.status==='pending' || r.status==='active'
      const expected=this.checkTarget || this.pendingRequest && this.data.target
      if (!validId(r.id) || this.id && this.id!==r.id || this.number && this.number!==String(r.number) ||
          !Array.isArray(r.targets) || r.targets.some(p=>!validId(p?.id)) || r.status==='pending' && !validId(r.request) ||
          bound && (!r.targets.some(p=>p.id===r.target) || expected && expected!==r.target ||
            this.pendingRequest && r.request && this.pendingRequest!==r.request))
        return this.unavailable({status:409,message:'观战申请已变更，请重新查询。'})
      this.id=r.id
      this.pendingRequest=r.status==='pending' ? r.request : null
      const target=bound ? r.target : this.checkTarget ? '' : this.data.target || this.preferred
      const message=messages[r.status] || (this.checkTarget && !bound ? '未查到待处理的申请，请重新选择牌友。' : '')
      this.checkTarget=''
      this.preferred=''
      this.setData({number:r.number,targets:r.targets,target:r.targets.some(p=>p.id===target) ? target : '',status:r.status,message,lookupFailed:false})
      if (r.status==='active') this.enter()
    } catch(e) {
      if (this.loading!==read || this.leaving || !this.active) return
      if (roomGone(e)) return this.closed()
      this.unavailable(e)
    } finally {
      if (this.loading===read) {
        this.loading=null
        if (this.data.checking) this.setData({checking:false,confirming:false})
        this.schedule()
      }
    }
  },
  unavailable(e) {
    const retryable=temporary(e)
    this.retryable=retryable && !this.checkTarget
    if (!retryable) { this.pendingRequest=null; this.checkTarget=''; this.preferred='' }
    this.setData({lookupFailed:true,targets:[],target:'',status:this.pendingRequest?'pending':'',
      message:this.checkTarget?'申请结果尚未确认，请重新查询。':e.message})
  },
  closed() {
    this.checkTarget=''
    this.pendingRequest=null
    this.setData({status:'closed',message:'本场已结束',targets:[],target:'',lookupFailed:false})
  },
  canChoose(id) {
    const {busy,lookupFailed,status,targets}=this.data
    return this.active && !this.leaving && !this.entering && !this.loading && !busy && !lookupFailed &&
      status!=='pending' && status!=='active' && id && targets.some(p=>p.id===id)
  },
  choose(e) {
    const target=e.currentTarget.dataset.id
    if (this.canChoose(target)) this.setData({target,message:''})
  },
  async request() {
    if (this.data.status==='active') return this.refresh()
    const id=this.id,target=this.data.target,view=this.view
    if (!id || !this.canChoose(target)) return
    this.setData({busy:true,message:''})
    try {
      const {status,request}=await api.call('mjwatchask',{id,target})
      this.pendingRequest=status==='pending' && validId(request) ? request : null
      if (this.unloaded) return this.stopOnExit()
      if (status==='closed') return this.closed()
      if (view!==this.view || !validId(request) || !['pending','active'].includes(status)) {
        this.checkTarget=target
        return
      }
      this.setData({status,target})
      if (status==='active') this.enter()
    } catch(e) {
      if (this.unloaded) return
      if (roomGone(e)) return this.closed()
      if (temporary(e)) this.checkTarget=target
      else this.unavailable(e)
    } finally {
      if (!this.unloaded) {
        this.setData({busy:false})
        // A lost reply must be reconciled by room id, never by resending the ask.
        if (this.checkTarget) await this.refresh()
        else this.schedule()
      }
    }
  },
  enter() {
    if(this.entering) return
    this.entering=true
    wx.redirectTo({url:'/mahjong/pages/table/table?id='+encodeURIComponent(this.id)+'&watch=1',
      fail:()=>{this.entering=false;this.setData({message:'未能进入牌桌，请重试'})}})
  },
  async back() {
    if (this.data.busy || this.data.confirming || this.entering || this.leaving) return
    this.leaving=true
    clearTimeout(this.timer)
    if (this.pendingRequest) {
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
