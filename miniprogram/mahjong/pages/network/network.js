const {api}=require('../../../config')
const {sample,timeout}=require('../../../network-diagnostic')

function probe(method) {
  const start=Date.now()
  return new Promise(resolve=>{
    const fail=e=>resolve({...sample(method,start,e),ok:false})
    try {
      wx.request({
        url:api+'health',method,timeout,data:{},
        header:{'Content-Type':'application/json'},
        success(res) {
          const ok=res.statusCode===200 && res.data?.ok===true
          const status=Number.isInteger(res.statusCode) ? 'HTTP '+res.statusCode : '无状态码'
          const label=status+(res.statusCode===200 && !ok?' 响应异常':'')
          resolve({...sample(method,start,res,label),ok})
        },
        fail
      })
    } catch(e) { fail(e) }
  })
}
function networkType() {
  return new Promise(resolve=>{
    const timer=setTimeout(()=>resolve('未知'),1200)
    const done=res=>{
      clearTimeout(timer)
      const type=res?.networkType
      resolve(['wifi','2g','3g','4g','5g','none','ethernet'].includes(type)?type:'未知')
    }
    try { wx.getNetworkType({success:done,fail:()=>done()}) } catch { done() }
  })
}
function environment(type) {
  let platform,base
  try { platform=wx.getDeviceInfo().platform } catch {}
  try { base=wx.getAppBaseInfo() } catch {}
  const safe=v=>typeof v==='string' && /^\d+(\.\d+){1,4}$/.test(v)?v:'未知'
  const os=['ios','android','windows','mac','devtools','ohos'].includes(platform)?platform:'其他'
  return [type,os,'微信 '+safe(base?.version),'基础库 '+safe(base?.SDKVersion)].join(' · ')
}
function line(r) {
  return [r.time,r.action,r.detail,r.ms+' ms',r.timings].filter(Boolean).join('  ')
}
Page({
  data:{running:false,rows:[],last:null},
  onLoad() {
    this.setData({last:getApp().account.lastFailure || null})
    return this.retry()
  },
  onUnload() { this.closed=true },
  async retry() {
    if (this.data.running) return
    this.setData({running:true,rows:[],summary:'正在检测服务器连接…',env:''})
    const [get,post,type]=await Promise.all([probe('GET'),probe('POST'),networkType()])
    if (this.closed) return
    const rows=[get,post],route=getApp().account.routeName?.() || '直连'
    const env='牌桌线路 '+route+' · '+environment(type)
    let summary='直连检测失败，可切换网络后再试'
    if (get.ok && post.ok) summary='直连正常，可返回大厅重试'
    else if (get.ok || post.ok) summary=(post.ok?'GET':'POST')+' 请求异常，请复制结果反馈'
    else if (route==='新加坡加速') summary='直连暂不可用，当前使用新加坡加速'
    else if (type==='none') summary='微信显示离线，请检查网络连接'
    this.report=['985 麻将 · 网络诊断',env,
      this.data.last?'最近异常  '+line(this.data.last):'本次运行暂无异常记录',
      '直连检测 /health（限时 '+timeout+' ms）',...rows.map(line)].join('\n')
    this.setData({running:false,rows,env,summary})
  },
  copy() {
    if (this.data.running || !this.report) return
    wx.setClipboardData({data:this.report,fail:()=>wx.showToast({title:'复制失败，请截图',icon:'none'})})
  }
})
