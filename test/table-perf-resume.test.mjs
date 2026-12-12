import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate} from 'node:timers/promises'
import {tableHarness} from '../tools/table-perf/render.mjs'
import {fixture,localRun} from '../tools/table-perf/local.mjs'

function requests() {
  const calls=[],accepted=[]
  const api={call(action,body) {
    assert.equal(action,'mjstate')
    const req=Promise.withResolvers()
    calls.push({body,...req})
    return req.promise
  }}
  const {page,measure,advance}=tableHarness({api})
  measure(()=>{})
  Object.assign(page,{version:5,audioPackReady:true,syncMusic(){},updateWatchInfo(){},
    accept(room){this.version=room.version;accepted.push(room.version);this.data.waiting=false}})
  return {page,calls,accepted,advance}
}

const snapshot={room:{version:6,game:{phase:'turn'}}}

test('全量读取失败保留退避，成功后立即订阅，无长轮询支持时不空转',async()=>{
  const {page,calls,advance}=requests()
  page.onShow()
  calls[0].reject(Error('offline'))
  await setImmediate()
  assert.equal(page.data.syncError,'offline')
  advance(699)
  assert.equal(calls.length,1)
  advance(700)
  assert.equal(calls[1].body.version,0)
  calls[1].resolve(snapshot)
  await setImmediate()
  advance(700)
  assert.equal(calls[2].body.wait,true)
  assert.equal(calls[2].body.version,6)
  calls[2].resolve({unchanged:true,liveWait:false})
  await setImmediate()
  advance(1399)
  assert.equal(calls.length,3)
  advance(1400)
  assert.equal(calls.length,4)
  page.onUnload()
  calls[3].resolve({unchanged:true,liveWait:true})
  await setImmediate()
  advance(3000)
  assert.equal(calls.length,4)
})

test('旧长轮询占位，只用完成信号发起一次新请求，再次隐藏后不唤醒',async()=>{
  for (const hide of [false,true]) {
    const {page,calls,accepted,advance}=requests()
    const first=page.refresh(true)
    page.onHide()
    page.onShow()
    calls[1].resolve(snapshot)
    await setImmediate()
    advance(0)
    assert.equal(calls[2].body.wait,true)
    calls[2].resolve({unchanged:true,liveWait:false})
    await setImmediate()
    if (hide) page.onHide()
    calls[0].resolve({room:{version:100},liveWait:true,cursor:100})
    await first
    advance(700)
    assert.deepEqual(accepted,[6])
    assert.equal(calls.length,hide?3:4)
    if (!hide) {
      assert.equal(calls[3].body.version,6)
      assert.equal(calls[3].body.cursor,undefined)
      calls[3].resolve({room:{...snapshot.room,version:7},liveWait:true})
      await setImmediate()
      assert.deepEqual(accepted,[6,7])
    }
  }
})

test('重复确认只提交一份牌桌，保留异步落牌、同版设置和实际牌面变化',async()=>{
  await localRun(async env=>{
    const mid=await fixture(env,'mid')
    const before=(await mid.state(mid.seat,0)).data.room
    const after=(await mid.turn(13)).data.room
    const preference=(await mid.privateDraw(mid.seat)).data.room
    assert.equal(preference.version,after.version)
    for(const callbackMs of [0,16]) {
      const {page,measure,advance,timeline}=tableHarness({geometry:true,callbackMs})
      const accept=room=>measure(()=>page.accept(structuredClone(room)))
      accept(before)
      advance(callbackMs)
      measure(()=>assert.ok(page.startPendingDiscard(13)))
      advance(callbackMs+10)
      assert.equal(accept(after).boardBytes.length,1)
      assert.deepEqual(accept(after).boardBytes,[])
      assert.deepEqual(accept(preference).boardBytes,[])
      assert.equal(page.data.drawConsent.privateDraw.enabled,true)
      const updated=structuredClone(preference)
      updated.game.names[1]='更新'
      assert.equal(accept(updated).boardBytes.length,1)
      assert.equal(page.data.players[1].name,'更新')
      advance(callbackMs+10+callbackMs)
      assert.equal(timeline.target,callbackMs+10+callbackMs)
      advance(callbackMs+10+callbackMs+280)
      assert.equal(page.data.pendingDiscard,null)
    }
  })
})

test('手动读取版本零不等于切回前台，不抢先开启长轮询',async()=>{
  const {page,calls,advance}=requests()
  page.version=0
  const done=page.refresh()
  calls[0].resolve(snapshot)
  await done
  advance(699)
  assert.equal(calls.length,1)
  page.onHide()
  advance(700)
  assert.equal(calls.length,1)
})
