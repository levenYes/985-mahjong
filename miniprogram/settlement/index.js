const {settle,parsePercent,percent}=require('./score')
const {exportImage}=require('./poster')

Page({
  data:{options:[10,20,25,30,50,100],image:'',edit:null,problem:'',busy:false},
  onLoad() {
    this.getOpenerEventChannel().on('scores',({seats,detail,batch})=>{
      this.seats=seats
      this.batch=batch
      this.guestStart=seats.length
      this.plan={}
      this.guests=[]
      try { this.setData({detail,combined:!!batch,card:this.calculate()}) }
      catch (err) { this.setData({error:err.message}) }
    })
  },
  calculate(plan=this.plan,guests=this.guests) {
    return settle(this.seats,plan,guests,this.batch)
  },
  onHide() {
    this.pending=null
    if (this.data.busy) this.setData({busy:false})
  },
  onUnload() { this.pending=null },
  back() {
    if (this.data.image) return this.revise()
    if (this.data.edit) return this.cancel()
    wx.navigateBack()
  },
  reset() {
    if (this.data.busy) return
    if (this.undo) {
      this.plan=this.undo.plan
      this.guests=this.undo.guests
      this.undo=null
    } else {
      this.undo={plan:this.plan,guests:this.guests}
      this.plan={}
      this.guests=[]
    }
    this.setData({card:this.calculate(),undo:!!this.undo})
  },
  editSeat(e) {
    if (this.data.busy) return
    const source=this.data.card.sources[e.currentTarget.dataset.id]
    this.source=source
    this.fixed={...this.plan[source.id]}
    this.names=this.guests.slice()
    this.people=this.data.card.sources.filter(s=>!s.bot && s.id!==source.id)
      .map(({id,name})=>({id,name,auto:source.bot && (!this.seats[source.id].members || this.seats[source.id].members.includes(id))}))
      .concat(this.names.map((name,i)=>({id:i+this.guestStart,name})))
    const first=this.people.find(p=>this.fixed[p.id]!=null) || this.people[0]
    this.select(first?.id)
  },
  planForEdit() {
    const plan={...this.plan}
    if (Object.keys(this.fixed).length) plan[this.source.id]=this.fixed
    else delete plan[this.source.id]
    return plan
  },
  select(id) {
    this.holder=this.people.find(p=>p.id===id)
    const value=this.fixed[id]
    this.update(value==null?'':String(value/100))
  },
  choose(e) {
    if (!this.data.problem) this.select(e.currentTarget.dataset.id)
  },
  update(value) {
    const {id,bot,name,base}=this.source
    const holder=this.holder
    let problem='',card=this.data.card,hint=''
    try {
      if (holder) {
        const bp=value===''?null:parsePercent(value)
        if (bp==null || (!holder.auto && bp===0)) delete this.fixed[holder.id]
        else this.fixed[holder.id]=bp
      }
      card=this.calculate(this.planForEdit(),this.names)
      const score=card.sources[id].detail.find(d=>d.id===holder?.id)
      const left=10000-Object.values(this.fixed).reduce((a,b)=>a+b,0)
      hint=holder ? holder.name+' 分得 '+(score?.amount||'0')+' 分' : '添加一位场外牌友来分担输赢'
      if (holder) hint+='  ·  '+(bot?(left?'剩余 '+percent(left)+' 自动分':'已分完'):'本人留 '+percent(left))
    } catch(err) { problem=err.message }
    const people=this.people.map(p=>({...p,
      ratio:this.fixed[p.id]==null?(p.auto?'自动':''):percent(this.fixed[p.id])}))
    this.setData({card,problem,edit:{name,base,bot,people,value,hint,auto:!!holder?.auto,
      quarters:!bot && this.seats.length===4 && !card.robots && !this.names.length,canAdd:this.names.length<8,holder:holder?.id ?? -1}})
  },
  quarters() {
    if (!this.data.edit?.quarters) return
    this.fixed={}
    for (const p of this.people) this.fixed[p.id]=2500
    this.select(this.people[0].id)
  },
  quick(e) { this.update(String(e.currentTarget.dataset.value)) },
  inputPercent(e) { this.update(e.detail.value) },
  auto() { this.update('') },
  addGuest() {
    if (!this.data.problem) this.setData({adding:true,newName:'',nameError:''})
  },
  nameGuest(e) { this.setData({newName:e.detail.value,nameError:''}) },
  dismissGuest() { this.setData({adding:false}) },
  confirmGuest() {
    const name=this.data.newName.trim()
    if (!name || this.names.includes(name) || this.seats.some(p=>p.name===name) ||
        this.data.card.sources.some(s=>s.name===name)) return this.setData({nameError:name?'名字重复，请换个称呼':'请填写名字'})
    const id=this.names.length+this.guestStart
    this.names.push(name)
    this.people.push({name,id})
    this.dismissGuest()
    this.select(id)
  },
  apply() {
    if (this.data.problem) return
    this.plan=this.planForEdit()
    // Unused guest names should never use up a slot or leak into another edit.
    const ids=this.data.card.rows.filter(p=>p.guest).map(p=>p.id).sort((a,b)=>a-b)
    this.guests=ids.map(id=>this.names[id-this.guestStart])
    for (const id of Object.keys(this.plan)) {
      const previous=this.plan[id], next={}
      for (const key of Object.keys(previous)) {
        if (Number(key)<this.guestStart) next[key]=previous[key]
        else if (ids.includes(Number(key))) next[ids.indexOf(Number(key))+this.guestStart]=previous[key]
      }
      this.plan[id]=next
    }
    this.undo=null
    this.setData({edit:null,undo:false,card:this.calculate()})
  },
  cancel() {
    this.setData({edit:null,problem:'',adding:false,card:this.calculate()})
  },
  makeImage(raw) { return exportImage(this,raw) },
  original() { return this.generate(true) },
  async generate(raw) {
    if (this.data.edit || this.data.busy || !this.data.card) return
    const task=this.pending={}
    this.setData({busy:true})
    try {
      const image=await this.makeImage(raw===true)
      if (this.pending===task) this.setData({image,original:raw===true})
    } catch (_) {
      if (this.pending===task) wx.showToast({title:'生成失败，请重试',icon:'none'})
    } finally {
      if (this.pending===task) {this.pending=null;this.setData({busy:false})}
    }
  },
  revise() { this.setData({image:''}) },
  enlarge() {
    const path=this.data.image
    if (path) wx.previewImage({current:path,urls:[path],success:()=>{},fail:()=>wx.showToast({title:'无法打开，请重试',icon:'none'})})
  },
  send() {
    const path=this.data.image
    if (!path) return
    if (!wx.showShareImageMenu) return this.enlarge()
    wx.showShareImageMenu({path,needShowEntrance:false,fail:err=>{
      if (path===this.data.image && !/cancel/i.test(err.errMsg||'')) this.enlarge()
    }})
  }
})
