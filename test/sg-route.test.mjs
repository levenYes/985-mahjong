import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const file=new URL('../miniprogram/account.js',import.meta.url)
const require=createRequire(file)
const direct='https://www.liwenye.cn/985-score/api/',sg='https://sg985.liwenye.cn/985-score/api/'
function client(){
  const module={exports:{}},log=[]
  const c={log,now:100000,direct:false,sg:true,marker:true}
  const wx={request(o){
    log.push(o.url)
    const backup=o.url.startsWith(sg)
    if(o.url.endsWith('/health')){
      assert.ok(!o.header?.['X-Demo-Session'])
      assert.ok(!o.data?.id && !o.data?.code)
      if(c.hold && backup){c.pending=o;return}
      if(backup?c.sg:c.direct||c.directProbe)return o.success({statusCode:200,data:{ok:true},header:backup&&c.marker?{'X-985-Path':'sg'}:{}})
      return o.fail({errMsg:'request:fail timeout'})
    }
    if(c.status)return o.success({statusCode:c.status,data:{error:'拒绝'}})
    if(backup?c.sg:c.direct)return o.success({statusCode:200,data:{id:'test',token:'ok'}})
    o.fail({errMsg:c.error||'request:fail timeout'})
  },login:o=>o.success({code:'once-'+log.length}),getStorageSync(){},setStorageSync(){}}
  vm.runInNewContext(readFileSync(file,'utf8'),{module,require,wx,Date:class extends Date{static now(){return c.now}}})
  const a=module.exports
  a.profile={id:'test',token:'mock'}
  c.account=a
  c.call=(action='mjstate')=>a.call(action,{id:'test'})
  c.fail=async action=>assert.rejects(c.call(action))
  return c
}
const settle=()=>new Promise(resolve=>setImmediate(resolve))
test('两次连接失败才探测。仅当前设备切换，直连连续恢复后自动回切',async()=>{
  const c=client(),other=client()
  await c.fail()
  assert.deepEqual(c.log,[direct+'mjstate'])
  await c.fail()
  await settle()
  assert.deepEqual(c.log.slice(2).sort(),[sg+'health',direct+'health'].sort())
  await c.call('mjturn')
  assert.equal(c.log.at(-1),sg+'mjturn')
  other.direct=true
  await other.call()
  assert.deepEqual(other.log,[direct+'mjstate'])
  c.now+=31000
  c.direct=true
  await c.call()
  await settle()
  assert.equal(c.log.filter(x=>x===direct+'health').length,2)
  assert.equal(c.account.routeName(),'新加坡加速')
  c.now+=31000
  await c.call()
  await settle()
  await c.call()
  assert.equal(c.log.at(-1),direct+'mjstate')
})
test('普通直连恢复、国内备用地址、加速未开均不切换，连续异常的探测限频',async()=>{
  for(const mode of ['direct','marker','sg']){
    const c=client()
    if(mode==='direct')c.hold=true
    else c[mode]=false
    await c.fail();await c.fail()
    if(c.hold){
      c.direct=true
      await c.call()
      c.pending.success({statusCode:200,data:{ok:true},header:{'x-985-path':'sg'}})
    }
    await settle()
    assert.equal(c.account.routeName(),'直连')
    if(!c.direct){await c.fail();await c.fail()}
    assert.equal(c.log.filter(url=>url===sg+'health').length,1)
    assert.ok(!c.log.includes(sg+'mjstate'))
  }
})
test('不重发写入，控制开关只走普通域名，加速中断后下一次直连',async()=>{
  const c=client()
  await c.fail('mjjoin');await c.fail('mjturn')
  assert.deepEqual(c.log,[direct+'mjjoin',direct+'mjturn'])
  await c.fail();await c.fail();await settle()
  await c.fail('gacontrol')
  assert.equal(c.log.at(-1),direct+'gacontrol')
  c.sg=false
  await c.fail('mjturn')
  assert.equal(c.log.filter(x=>x===sg+'mjturn').length,1)
  c.direct=true
  await c.call()
  assert.equal(c.log.at(-1),direct+'mjstate')
})
test('普通业务错误、系统断网、证书失败不切线，重连重新登录，离桌回直连',async()=>{
  const c=client()
  for(const error of ['offline','certificate','abort','not in domain list']){
    c.error=error
    await c.fail();await c.fail()
  }
  c.status=429;await c.fail();await c.fail()
  assert.ok(c.log.every(x=>x===direct+'mjstate'))
  c.error='';c.status=0;c.account.profile=null
  await c.fail('mjcurrent');await c.fail('mjcurrent');await settle()
  await c.call('mjcurrent')
  assert.deepEqual(c.log.slice(-2),[sg+'login',sg+'mjcurrent'])
  await c.call('mjleave')
  assert.equal(c.account.routeName(),'直连')
})
test('换网使旧探测失效，直连也探测成功时保持直连',async()=>{
  const c=client()
  c.hold=true
  await c.fail();await c.fail()
  c.account.resetRoute()
  c.pending.success({statusCode:200,data:{ok:true},header:{'X-985-Path':'sg'}})
  await settle()
  assert.equal(c.account.routeName(),'直连')
  c.hold=false
  c.directProbe=true
  await c.fail()
  await c.fail()
  await settle()
  assert.equal(c.account.routeName(),'直连')
})
test('恢复探测中断则重新累计，长时间未使用的加速线路不带到下一桌',async()=>{
  const c=client()
  await c.fail();await c.fail();await settle()
  for(const ok of [true,false,true]){
    c.now+=31000;c.direct=ok
    await c.call();await settle()
    assert.equal(c.account.routeName(),'新加坡加速')
  }
  c.now+=91000
  await c.call()
  assert.equal(c.log.at(-1),direct+'mjstate')
})
