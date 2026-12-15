import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const routes=require('../miniprogram/route')
const {authorize}=require('../cloudfunctions/sgAssist/identity')
const context={SOURCE:'wx_client',APPID:'app',OPENID:'friend'}
const binding={appid:'app',allowed:createHash('sha256').update('friend').digest('hex')}
test('仅真实小程序的指定微信用户可以求助，无法通过参数冒充',()=>{
  const event={action:'help',userInfo:context,OPENID:'friend'}
  assert.equal(authorize(event,context,binding),'help')
  for(const bad of [{APPID:'bad'},{OPENID:'other'},{SOURCE:'wx_devtools'},{FROM_APPID:'other'},{SOURCE:'wx_client,scf'}, {SOURCE:'wx_http'}])
    assert.equal(authorize(event,{...context,...bad},binding),null)
  assert.equal(authorize({action:'start'},context,binding),null)
  assert.equal(authorize({action:'check'},{...context,SOURCE:'wx_devtools'},binding),'check')
})
const settle=()=>new Promise(resolve=>setImmediate(resolve))
function fixture(){
  const f={time:1,calls:[],requests:[],state:'opening'}
  const wx={cloud:{init(){},callFunction({data,success,fail}){
    f.calls.push(data)
    if(f.unreachable)return fail()
    success({result:{state:f.state}})
  }},request(o){
    f.requests.push(o.url)
    if(f.hold){f.pending=o;return}
    if(o.url==='a/health'&&!f.direct)return o.fail({errMsg:'request:fail timeout'})
    o.success({statusCode:f.http||200,data:{ok:true},header:{'X-985-Path':'sg'}})
  }}
  f.r=routes({api:'a/',accelerated:'b/',cloudEnv:'example'},()=>wx,()=>f.time)
  f.fail=(action='login',kind='timeout')=>f.r.begin(action).finish(0,kind)
  return f
}
test('大厅连续失败，独立求助一次，准备中不提前缓存备用域名，开启后先验线路',async()=>{
  const f=fixture()
  f.r.lobby(true)
  f.fail();await settle();assert.deepEqual(f.calls,[])
  f.fail();await settle()
  assert.deepEqual(f.calls,[{action:'help'}])
  assert.match(f.r.helpHint(),/准备/)
  assert.deepEqual(f.requests,['a/health'])
  f.fail();await settle()
  assert.equal(f.calls.length,1)
  f.time+=31000;f.state='on';f.fail();await settle()
  assert.deepEqual(f.calls[1],{action:'status'})
  assert.equal(f.r.begin('login').base,'b/')
  assert.equal(f.r.helpHint(),'')
})
test('离开大厅、换网、直连恢复、HTTP 拒绝、离线、牌桌或写操作均不发起求助',async()=>{
  for(const mode of ['hidden','hide','reset','direct','http','offline','mjstate','mjjoin','mixed']){
    const f=fixture()
    if(mode!=='hidden')f.r.lobby(true)
    f.direct=mode==='direct'||mode==='http'
    if(mode==='http')f.http=503
    f.hold=['hide','reset'].includes(mode)
    for(let i=0;i<2;i++)f.fail(mode.startsWith('mj')?mode:mode==='mixed'&&i===0?'mjstate':'mjcurrent',mode==='offline'?'offline':'timeout')
    if(f.hold){if(mode==='hide')f.r.lobby(false);else f.r.reset();f.pending.fail({errMsg:'request:fail timeout'})}
    await settle()
    assert.deepEqual(f.calls,[],mode)
  }
})
test('云不可达仍可用已有备用线路，普通用户不反复调用云',async()=>{
  for(const unreachable of [true,false]){
    const f=fixture()
    f.r.lobby(true);f.unreachable=unreachable;f.state='unavailable'
    f.fail();f.fail();await settle()
    assert.equal(f.r.begin('login').base,'b/')
    assert.equal(f.r.helpHint(),'')
  }
})
test('直连恢复后放弃尚未完成的检测',async()=>{
  const f=fixture()
  f.r.lobby(true)
  f.fail();f.fail();f.r.begin('mjcurrent').finish(200)
  await settle()
  assert.deepEqual(f.calls,[])
  assert.equal(f.r.helpHint(),'')
  assert.equal(f.r.begin('login').base,'a/')
})
