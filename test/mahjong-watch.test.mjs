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
