Page({
  data:{info:null,busy:false,error:''},
  onLoad(query) {
    this.id=query.id
    this.refresh()
  },
  call(action,body) {
    const home=getCurrentPages().find(p=>p.route==='pages/table/table')
    if (!home) return Promise.reject(new Error('请重新打开邀请卡片'))
    return home.call(action,body)
  },
  async refresh() {
    if (this.data.busy) return
    this.setData({busy:true,error:'',info:null})
    try {
      const info=await this.call('mjseatpreview',{id:this.id})
      this.setData({info})
    } catch(e) { this.setData({error:e.message}) }
    finally { this.setData({busy:false}) }
  },
  async enter() {
    const info=this.data.info
    if (this.data.busy || !info) return
    this.setData({busy:true,error:''})
    try {
      await this.call('mjjoin',{id:this.id,number:info.number})
      wx.redirectTo({url:'/mahjong/pages/table/table?id='+encodeURIComponent(this.id),
        fail:()=>this.setData({busy:false,error:'已经入座，点按重试'})})
    } catch(e) { this.setData({busy:false,info:null,error:e.message}) }
  },
})
