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

function lobbyHarness(t,wx) {
  const src=new URL('hall/pages/lobby/lobby.js',mini)
  const account=accountWith(wx),timers=new Map(),listeners=new Set()
  wx.onNetworkStatusChange=fn=>listeners.add(fn)
  wx.offNetworkStatusChange=fn=>listeners.delete(fn)
  let page
  vm.runInNewContext(readFileSync(src,'utf8'),{
    Page:p=>{page=p},getApp:()=>({account}),wx,
    require:path=>path==='../../room'?account:createRequire(src)(path),
    setTimeout(fn,ms){timers.set(fn,ms);return fn},clearTimeout:fn=>timers.delete(fn)
  })
  page.setData=data=>Object.assign(page.data,data)
  t.after(()=>page.onUnload())
  const delay=()=>{assert.equal(timers.size,1);return [...timers.values()][0]}
  const tick=async()=>{delay();const fn=[...timers.keys()][0];timers.delete(fn);await fn()}
  const network=async isConnected=>{
    for(const fn of listeners)fn({isConnected})
    await new Promise(resolve=>setImmediate(resolve))
  }
  return {account,page,timers,delay,tick,network,listeners}
}
test('大厅首次登录丢包只快速重试一次，用新凭证恢复并保留诊断，恢复后重新计次',async t=>{
  const calls=[]
  let serial=0
  const wx={getStorageSync(){},setStorageSync(){},login:o=>o.success({code:'code'+(++serial)}),
    request(o){
      const action=o.url.split('/').pop()
      if(action==='health')return o.fail({errMsg:'request:fail timeout'})
      calls.push(o.data.code || action)
      if(calls.length<=2 || calls.length===5)return o.fail({errMsg:'request:fail timeout'})
      o.success({statusCode:200,data:action==='login'?{id:'test',token:'local'}:{tables:{}}})
    }}
  const h=lobbyHarness(t,wx)
  h.page.active=true
  await h.page.refresh()
  assert.ok(h.delay()>=400 && h.delay()<=900)
  assert.match(h.page.data.error,/正在重试/)
  await h.tick()
  assert.equal(h.delay(),4500)
  assert.match(h.page.data.error,/暂时连不上/)
  await h.tick()
  assert.deepEqual(calls,['code1','code2','code3','mjcurrent'])
  assert.equal(h.page.data.error,'')
  assert.equal(h.page.data.hasFailure,true)
  assert.equal(h.account.lastFailure.action,'login')
  await h.tick()
  assert.ok(h.delay()<1000)
})
test('大厅复网立刻同步，去重、隐藏和卸载清理，不加速正常轮询',async t=>{
  let count=0,release
  const h=lobbyHarness(t,{request(o){
    count++
    if(count===1)return o.fail({errMsg:'request:fail net::ERR_INTERNET_DISCONNECTED'})
    release=()=>o.success({statusCode:200,data:{unchanged:true}})
  }})
  h.account.profile={id:'p'}
  h.page.data.room={id:'r',version:7}
  h.page.onShow()
  await h.network(false)
  assert.equal(count,1)
  assert.equal(h.delay(),1300)
  await h.network(true)
  await h.network(true)
  assert.equal(count,2)
  assert.equal(h.timers.size,0)
  release()
  await h.network(true)
  assert.equal(h.delay(),1300)
  assert.equal(count,2)
  h.page.onHide()
  assert.equal(h.listeners.size,0)
  assert.equal(h.timers.size,0)
  await h.network(true)
  assert.equal(count,2)
})
test('大厅证书、域名、取消、HTTP 拒绝和业务错误不抢重试，加入失败不重复入桌',async t=>{
  const calls=[]
  let fault
  const h=lobbyHarness(t,{request(o){
    calls.push(o.url.split('/').pop())
    if(typeof fault==='number')o.success({statusCode:fault,data:{error:'拒绝'}})
    else o.fail({errMsg:fault})
  }})
  h.account.profile={id:'p'}
  h.page.active=true
  for(fault of ['request:fail ssl handshake failed','url not in domain list','abort',429,403,409]){
    await h.page.refresh()
    assert.equal(h.delay(),4500)
  }
  fault='request:fail timeout'
  await h.page.send('mjjoin',{number:'3'})
  assert.equal(h.delay(),1500)
  await h.tick()
  assert.deepEqual(calls.slice(-2),['mjjoin','mjcurrent'])
  assert.ok(h.delay()<1000)
  h.page.onHide()
  assert.equal(h.timers.size,0)
})
test('大厅读取和入桌交错返回，仍只保留一个刷新定时器',async t=>{
  let pending
  const h=lobbyHarness(t,{request(o){
    if(o.url.endsWith('/mjcurrent'))pending=o
    else o.success({statusCode:409,data:{error:'房间已满'}})
  }})
  h.account.profile={id:'p'}
  h.page.active=true
  const reading=h.page.refresh()
  await new Promise(resolve=>setImmediate(resolve))
  await h.page.send('mjjoin',{number:'3'})
  pending.fail({errMsg:'request:fail timeout'})
  await reading
  assert.equal(h.timers.size,1)
  assert.equal(h.page.data.error,'房间已满')
})

test('连续读取超时后仍只向主站发起原来的请求，恢复时照常读到牌桌',async()=>{
  const calls=[]
  const account=accountWith({request(o){
    calls.push(o.url)
    if(calls.length<=2)o.fail({errMsg:'request:fail timeout'})
    else o.success({statusCode:200,data:{ok:true}})
  }})
  account.profile={id:'local',token:'example'}
  for(let i=0;i<2;i++)await assert.rejects(account.call('mjstate'),/暂时连不上/)
  assert.equal((await account.call('mjstate')).ok,true)
  assert.deepEqual(calls,Array(3).fill(require('./config').api+'mjstate'))
})
