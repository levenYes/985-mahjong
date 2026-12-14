import assert from 'node:assert/strict'
import test from 'node:test'
import {existsSync,readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import vm from 'node:vm'
import {compiler,mini,mounted} from './wechat-page.mjs'

const file=new URL('account.js',mini)
const require=createRequire(file)
function accountWith(wx) {
  const module={exports:{}}
  vm.runInNewContext(readFileSync(file,'utf8'),{wx,module,require})
  return module.exports
}
test('微信取码、登录请求和房间读取的失败分开记录，恢复后仍可查，排除账号和原始报文',async()=>{
  const wx={getStorageSync:()=>null,login:o=>o.fail({errMsg:'login:fail timeout'})}
  const account=accountWith(wx)
  await assert.rejects(account.call('mjcurrent'),/微信登录未完成/)
  assert.equal(account.lastFailure.action,'wx.login')
  wx.login=o=>o.success({code:'private-code'})
  wx.request=o=>o.fail({errno:600001,errMsg:'request:fail net::ERR_NAME_NOT_RESOLVED https://private.example/1.2.3.4'})
  await assert.rejects(account.call('mjcurrent'),/暂时连不上服务/)
  assert.equal(account.lastFailure.action,'login')
  assert.match(account.lastFailure.detail,/DNS.*600001/)
  assert.doesNotMatch(JSON.stringify(account.lastFailure),/private|1\.2\.3\.4/)
  account.profile={token:'private-token'}
  wx.request=o=>o.fail({errMsg:'request:fail ssl handshake failed'})
  await assert.rejects(account.call('mjstate',{id:'private-id'}))
  const last=account.lastFailure
  assert.equal(last.action,'mjstate')
  assert.match(last.detail,/TLS/)
  wx.request=o=>o.success({statusCode:200,data:{ok:true}})
  await account.call('mjcurrent')
  wx.request=o=>o.success({statusCode:409,data:{error:'房间已满'}})
  await assert.rejects(account.call('mjjoin'),/房间已满/)
  assert.equal(account.lastFailure,last)
  wx.request=o=>o.success({statusCode:503,data:{error:'private'}})
  await assert.rejects(account.call('login'))
  assert.match(account.lastFailure.detail,/HTTP 503/)
  assert.doesNotMatch(JSON.stringify(account.lastFailure),/private/)
})
const skip=!existsSync(compiler)
test('大厅出错和恢复后均能打开同包诊断，不改变普通大厅',{skip},()=>{
  const lobby=mounted('lobby',{}, {})
  const url='/mahjong/pages/network/network'
  assert.ok(!lobby.find(lobby.draw(),'url',url))
  for(const error of ['暂时连不上服务，请检查网络后重试。','']){
    lobby.page.setData({loaded:true,error,hasFailure:true})
    assert.ok(lobby.find(lobby.draw(),'url',url))
  }
  const app=JSON.parse(readFileSync(new URL('app.json',mini)))
  assert.ok(app.subPackages.find(p=>p.root==='mahjong').pages.includes('pages/network/network'))
})
test('只探测 health，不带会话，区分假成功、超时与恢复。仅手动复制白名单字段',{skip},async()=>{
  let copied='',requests=[]
  const wx={getNetworkType:o=>o.success({networkType:'wifi',ssid:'private'}),
    getDeviceInfo:()=>({platform:'ios',model:'private'}),
    getAppBaseInfo:()=>({version:'8.0.60',SDKVersion:'3.8.1'}),
    request:o=>requests.push(o),setClipboardData:o=>{copied=o.data;o.success?.()}}
  const view=mounted('network',{},wx)
  const run=view.page.onLoad()
  await view.page.retry()
  assert.deepEqual(requests.map(o=>o.method),['GET','POST'])
  for(const item of requests){
    assert.match(item.url,/\/api\/health$/)
    assert.ok(!item.header?.['X-Demo-Session'])
    assert.equal(item.timeout,6500)
  }
  requests[0].success({statusCode:200,data:'<html>private</html>'})
  requests[1].fail({errMsg:'request:fail timeout private',errno:42})
  await run
  assert.equal(copied,'')
  await view.use('copy')
  assert.match(copied,/响应异常/)
  assert.match(copied,/POST.*超时.*42/)
  assert.match(copied,/wifi/)
  assert.doesNotMatch(copied,/private/)
  requests=[]
  wx.request=o=>o.success({statusCode:200,data:{ok:true},profile:{domainLookUpStart:4,domainLookUpEnd:12,peerIP:'private'}})
  await view.use('retry')
  await view.use('copy')
  assert.match(copied,/DNS 8 ms/)
  assert.doesNotMatch(copied,/private|响应异常|超时/)
})
test('断网、域名校验、代理、系统代码和未知错误不混淆，不保留任意文字',()=>{
  const {sample}=require('./network-diagnostic')
  for (const [errMsg,pattern] of [
    ['net::ERR_INTERNET_DISCONNECTED',/网络未连接/],
    ['request:fail url not in domain list',/域名校验/],
    ['net::ERR_TUNNEL_CONNECTION_FAILED',/代理/],
    ['Error Domain=NSURLErrorDomain Code=-1001',/NSURLError -1001/],
    ['request:fail',/未明确原因/]
  ]) {
    const row=sample('login',Date.now(),{errMsg:errMsg+' private',errCode:'private',profile:{peerIP:'private'}})
    assert.match(row.detail,pattern)
    assert.doesNotMatch(JSON.stringify(row),/private/)
  }
})
