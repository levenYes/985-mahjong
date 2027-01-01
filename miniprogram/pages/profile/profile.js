const {usage}=require('../../usage')
const {nameLimit}=require('../../account')
const contestEntries=require('../../contest-entries')
const {avatarUrl,sparrows}=require('../../profile-avatar')
const genders=[{id:'private',name:'不公开'},{id:'female',name:'女'},{id:'male',name:'男'}]
function thumbnail(page,path) {
  return new Promise((resolve,reject)=>{
    wx.createSelectorQuery().in(page).select('#thumbnail').node(result=>{
      const canvas=result?.node
      if (!canvas) return reject(new Error('图片处理暂不可用'))
      canvas.width=160
      canvas.height=160
      const image=canvas.createImage()
      image.onerror=()=>reject(new Error('无法读取这张图片'))
      image.onload=()=>{
        const side=Math.min(image.width,image.height), ctx=canvas.getContext('2d')
        ctx.fillStyle='#fff'
        ctx.fillRect(0,0,160,160)
        ctx.drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,160,160)
        wx.canvasToTempFilePath({canvas,fileType:'jpg',quality:.80,
          success:({tempFilePath})=>wx.getFileSystemManager().readFile({filePath:tempFilePath,encoding:'base64',
            success:({data})=>resolve({data,url:tempFilePath}),fail:reject}),fail:reject},page)
      }
      image.src=path
    }).exec()
  })
}
Page({
  data:{sparrows,people:false,automatic:false,name:'',gender:'private',avatar:'',preview:'',genders,presets:[0,1,2,3].map(i=>({key:'p'+i,url:avatarUrl('p'+i)})),loaded:false,busy:false,error:''},
  async onLoad() {
    usage.feature('profile')
    this.setData({statsOn:usage.enabled()})
    this.account=getApp().account
    await this.load()
  },
  async load() {
    this.setData({error:''})
    try {
      const {name,gender,avatar,king}=await this.account.call('myprofile')
      if(contestEntries.king && king?.games)this.setData({king,kingRate:Math.round(100*(king.crowns+king.silver+king.bronze)/king.games)})
      this.originalName=name
      this.setData({name,gender,avatar,people:/^p[0-3]$/.test(avatar),automatic:!avatar,preview:avatarUrl(avatar,null,name),loaded:true,...nameLimit(name,name)})
    } catch(e) {this.setData({error:e.message || '无法读取资料'})}
  },
  toggleUsage(e) {
    const value=!!e.detail.value,statsOn=usage.enabled(value)
    this.setData({statsOn})
    if(statsOn!==value)wx.showToast({title:'设置未保存',icon:'none'})
  },
  nameInput(e) {
    if (this.data.busy) return
    const name=e.detail.value
    const patch={name,error:'',...nameLimit(name,this.originalName)}
    if (!this.data.avatar && !this.photo) patch.preview=avatarUrl('',null,name.trim())
    this.setData(patch)
  },
  selectGender(e) {if (!this.data.busy) this.setData({gender:e.currentTarget.dataset.id})},
  switchPortraits(e) {
    if (!this.data.busy) this.setData({people:e.currentTarget.dataset.kind==='people'})
  },
  async pickBird(e) {
    const item=sparrows[e.currentTarget.dataset.index]
    if (this.data.busy || !item || item.key===this.data.avatar) return
    this.setData({busy:true,error:''})
    try {
      const {data}=await new Promise((resolve,reject)=>wx.getFileSystemManager().readFile({
        filePath:item.url.slice(1),encoding:'base64',success:resolve,fail:reject
      }))
      this.photo=data
      this.setData({avatar:item.key,preview:item.url,automatic:false})
    } catch {this.setData({error:'未能读取头像，请重新选择'})}
    finally {this.setData({busy:false})}
  },
  preset(e) {
    if (this.data.busy) return
    const key=e.currentTarget.dataset.key
    this.photo=null
    this.setData({avatar:key,automatic:!key,people:!!key,preview:avatarUrl(key,null,this.data.name.trim()),error:''})
  },
  useWechat(e) {if(e.detail.avatarUrl) return this.usePhoto(e.detail.avatarUrl)},
  album() {
    wx.chooseMedia({count:1,mediaType:['image'],sourceType:['album'],success:r=>this.usePhoto(r.tempFiles[0].tempFilePath),
      fail:e=>{if(!/cancel/.test(e.errMsg || '')) this.setData({error:'无法打开相册，请检查相册权限'})}})
  },
  async usePhoto(path) {
    if (this.data.busy) return
    this.setData({busy:true,error:''})
    try {
      const photo=await thumbnail(this,path)
      this.photo=photo.data
      this.setData({avatar:'',automatic:false,preview:photo.url})
    } catch(e) {this.setData({error:'无法处理这张图片，请重新选择'})}
    finally {this.setData({busy:false})}
  },
  async save() {
    if (!this.data.loaded || this.data.busy || this.data.nameTooLong) return
    const {name,gender,avatar}=this.data
    if (!name.trim()) return this.setData({error:'请填写名字'})
    this.setData({busy:true,error:''})
    try {
      const profile=await this.account.call('saveprofile',{name,gender,avatar,...(this.photo?{photo:this.photo}:{})})
      this.account.applyPersonalProfile(profile)
      wx.showToast({title:'个人信息已保存'})
      wx.navigateBack()
    } catch(e) {this.setData({error:e.message || '保存失败，请重试'})}
    finally {this.setData({busy:false})}
  }
})
