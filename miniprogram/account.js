const {api}=require('./config')
const local = {
  profile: 'score985-cloud-profile-v1', room: 'score985-cloud-code-v1',
  create: 'score985-cloud-create-v1', transfer: 'score985-cloud-transfer-v1',
  showSettlement: 'score985-show-settlement', opponentsOnly: 'score985-opponents-only'
}
function request(action, body, token) {
  return new Promise((resolve,reject)=>wx.request({
    url: api + action, method: 'POST', data: body, timeout: 6500,
    header: { 'Content-Type': 'application/json', 'X-Demo-Session': token || '' },
    success(res) {
      if(res.statusCode===200) return resolve(res.data)
      reject(Object.assign(new Error((res.data && res.data.error) || '请求失败'),{status:res.statusCode}))
    },
    fail() { reject(new Error('暂时连不上服务，请检查网络后重试。')) }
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
module.exports = {
  local,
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
