import test from 'node:test'
import assert from 'node:assert/strict'
import {localTable} from './local-room.mjs'

test('观战须本人同意，从授权时看单一视角，收回后断开', async t => {
  const h=await localTable(t)
  const players=Array.from({length:3},()=>h.device())
  await Promise.all(players.map(p=>p.boot()))
  const [host,owner,fan]=players.map(p=>p.page)
  const {room}=await host.call('mjcreate',{})
  const {id,number}=room
  await owner.call('mjjoin',{number})
  const {targets}=await fan.call('mjwatchfind',{number})
  assert.deepEqual(targets.map(p=>p.seat),[0,1])
  const target=targets[1].id
  await assert.rejects(host.call('mjwatchask',{id,target}))
  await fan.call('mjwatchask',{id,target})
  assert.equal((await fan.call('mjwatchlive',{id})).status,'pending')
  const {pending}=await owner.call('mjwatchlist',{id})
  const consent={id,request:pending[0].request,decision:'allow'}
  await assert.rejects(host.call('mjwatchdecide',consent))
  await owner.call('mjwatchdecide',consent)
  const initial=await fan.call('mjwatchlive',{id})
  assert.equal(initial.status,'active')
  await assert.rejects(fan.call('mjjoin',{number}))
  await host.call('mjready',{id}); await owner.call('mjready',{id})
  const state=await host.call('mjcurrent')
  await host.call('mjstart',{id,version:state.room.version})
  const live=await fan.call('mjwatchlive',{id,after:initial.room.version})
  const pov=live.frames.at(-1).game
  assert.equal(pov.viewSeat,1)
  assert.ok(pov.players[0].hand.length>=13)
  assert.ok(pov.players.slice(1).every(p=>!p.hand && !p.revealedHand))
  await assert.rejects(fan.call('mjturn',{id,kind:'discard',index:0,version:live.frames.at(-1).version}))
  await assert.rejects(fan.call('mjreplay',{id,round:1}))
  await owner.call('mjwatchdecide',{...consent,decision:'remove'})
  assert.equal((await fan.call('mjwatchlive',{id})).status,'revoked')
  await assert.rejects(fan.call('mjwatchask',{id,target:targets[0].id}))
  const lockedList=await fan.call('mjwatchfind',{id})
  assert.deepEqual(lockedList.targets,[targets[1]])
  await fan.call('mjwatchask',{id,target})
  await assert.rejects(owner.call('mjwatchdecide',consent))
  await assert.rejects(owner.call('mjleave',{id}),e=>e.status===409)
  assert.equal((await fan.call('mjwatchlive',{id})).status,'pending')
})

for (const state of ['撤回','待处理','拒绝','获准','收回']) {
  test('观战申请'+state+'后仍能原班续桌，观战权限不带入新场',async t=>{
    const h=await localTable(t)
    const devices=Array.from({length:5},()=>h.device())
    await Promise.all(devices.map(d=>d.boot()))
    const call=(i,action,args)=>devices[i].page.call(action,args)
    const seats=[0,1,2,3]
    const {room:{id,number}}=await call(0,'mjcreate',{roundLimit:4})
    for (const i of [1,2,3]) await call(i,'mjjoin',{number})
    for (const i of seats) await call(i,'mjready',{id})
    const {room}=await call(0,'mjcurrent')
    await call(0,'mjstart',{id,version:room.version})

    const target=room.seats[1].playerId
    const {request}=await call(4,'mjwatchask',{id,target})
    const decide=decision=>call(1,'mjwatchdecide',{id,request,decision})
    if (state==='撤回') await call(4,'mjwatchstop',{id,request})
    if (state==='拒绝') await decide('deny')
    if (state==='获准' || state==='收回') {
      await decide('allow')
      assert.equal((await call(4,'mjwatchlive',{id})).status,'active')
      if (state==='收回') await decide('remove')
    }
    for (let round=1;round<=4;round++) {
      const {room:{drawConsent:{proposal}}}=await call(0,'mjdrawrequest',{id,round,revision:0})
      for (const i of [1,2,3]) await call(i,'mjdrawvote',{id,round,proposal,agree:true})
      if (round<4) for (const i of seats) await call(i,'mjnext',{id,round})
    }
    const again=i=>call(i,'mjrematch',{id})
    for (const i of [0,1,3]) await again(i)
    const waiting=(await call(2,'mjcurrent')).room
    assert.equal(waiting.rematch.count,3)
    if (state==='获准') assert.equal((await call(4,'mjwatchfind',{id})).outcome,'流局')

    const {room:fresh}=await again(2)
    assert.notEqual(fresh.id,id)
    assert.equal(fresh.number,number)
    assert.equal(fresh.game.round,1)
    assert.deepEqual(fresh.seats.map(p=>p.playerId),room.seats.map(p=>p.playerId))
    assert.equal((await again(2)).room.id,fresh.id)
    assert.equal((await call(4,'mjwatchlive',{id:fresh.id})).status,'none')
    await assert.rejects(call(4,'mjwatchlive',{id}),e=>e.status===404)
    assert.equal((await call(4,'mjwatchask',{id:fresh.id,target})).status,'pending')
  })
}
