const config=require('./config')
const route=require('./route')(config,()=>wx,()=>Date.now())
const {sample,timeout}=require('./network-diagnostic')
const local = {
  profile: 'score985-cloud-profile-v1', room: 'score985-cloud-code-v1',
  create: 'score985-cloud-create-v1', transfer: 'score985-cloud-transfer-v1',
  showSettlement: 'score985-show-settlement', opponentsOnly: 'score985-opponents-only'
}
// Count Unicode code points, not UTF-16 units. An unchanged legacy name
// can still be submitted with an avatar or gender change.
function nameLimit(value,current) {
  const name=value.trim()
  const units=Array.from(name).reduce((n,c)=>n+(/[\x00-\x7f\uff61-\uffdc\uffe8-\uffee]/.test(c)?1:2),0)
  const nameTooLong=units>14 && name!==current
  const prefix=nameTooLong?'名字过长，':units>14?'原名可保留，改名时':''
  return {nameTooLong,nameHint:prefix+'最多 7 个汉字或 14 个半角字符'}
}
function connectionError(action,start,error,message) {
  const failure=sample(action,start,error)
  module.exports.lastFailure=failure
  return Object.assign(new Error(message),{connection:failure.kind})
}
function request(action, body, token) {
  const start=Date.now(),path=route.begin(action)
  return new Promise((resolve,reject)=>wx.request({
    url: path.base + action, method: 'POST', data: body, timeout,
    header: { 'Content-Type': 'application/json', 'X-Demo-Session': token || '' },
    success(res) {
      path.finish(res.statusCode)
      if(res.statusCode===200) return resolve(res.data)
      if (res.statusCode>=500 || [408,429].includes(res.statusCode) || (res.statusCode===403 && !res.data?.error))
        module.exports.lastFailure=sample(action,start,res,'HTTP '+res.statusCode)
      reject(Object.assign(new Error((res.data && res.data.error) || '请求失败'),{status:res.statusCode}))
    },
    fail(error) {
      const failure=connectionError(action,start,error,'暂时连不上服务，请检查网络后重试。')
      path.finish(0,failure.connection)
      reject(failure)
    }
  }))
}
function wechatLogin(previous, useExisting = false) {
  const start=Date.now()
  return new Promise((resolve,reject)=>{
    const failed=error=>{
      reject(connectionError('wx.login',start,error,'微信登录未完成，请重试'))
    }
    wx.login({
      timeout:5000,
      success: result => result.code ? resolve(result.code) : failed(result),
      fail: failed
    })
  }).then(code=>request('login',{code,useExisting},previous?.token))
}
function confirmAccountSwitch() {
  return new Promise(resolve=>wx.showModal({
    title:'使用已绑定的微信账号？',
    content:'本机旧房间与这个微信已绑定的战绩分开保存。继续将切换到已绑定账号。',
    confirmText:'切换账号', cancelText:'暂不切换',
    success: result=>resolve(result.confirm), fail:()=>resolve(false)
  }))
}
module.exports = {
  local, nameLimit, routeName:route.name, lobbyVisible:route.lobby, helpHint:route.helpHint, resetRoute:route.reset,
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
  },
  async call(action,body={}) {
    await this.ensureProfile()
    const before = this.profile
    try { return await request(action,body,before.token) }
    catch (e) {
      if (e.status !== 401) throw e
      if (this.profile === before) this.profile = null
      await this.ensureProfile()
      if (this.profile.id !== before.id) throw new Error('微信账号已切换，请重新打开小程序。')
      return request(action,body,this.profile.token)
    }
  },
}
