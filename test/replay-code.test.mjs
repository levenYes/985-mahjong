import test from 'node:test'
import assert from 'node:assert/strict'
import {localTable} from './local-room.mjs'

test('回放码仅在本人结算后签发，匿名、单局、可撤销、24 小时失效',async t=>{
  const h=await localTable(t), owner=h.device(), friend=h.device()
  await Promise.all([owner.boot(),friend.boot()])
  const call=(op,b)=>owner.page.call(op,b), other=(op,b)=>friend.page.call(op,b)
  const {room:{id}}=await call('mjsolo',{})
  const body={id,round:1}
  const issue=()=>call('mjreplaycode',body)
  const missing=e=>e.status===404
  assert.equal((await h.post('mjreplaycode',body)).status,401)
  await assert.rejects(issue(),missing)
  await call('mjdrawrequest',{...body,revision:0})
  await assert.rejects(other('mjreplaycode',body),missing)
  await assert.rejects(other('mjreplay',body),missing)
  await assert.rejects(call('mjreplaycode',{...body,round:2}),missing)
  const original=await call('mjreplay',body)
  const {code}=await issue()
  assert.match(code,/^[0-9A-F]{16}$/)
  assert.equal((await issue()).code,code)
  const open=()=>other('mjreplay',{code})
  const shared=await open()
  assert.equal(shared.frames.length,original.frames.length)
  assert.equal(shared.frames.at(-1).phase,'ended')
  for (const frame of shared.frames) {
    assert.deepEqual(frame.names,['牌手一','牌手二','牌手三','牌手四'])
    assert.ok(frame.players.every(p=>!p.avatar && !p.stars))
    for(const field of ['wallProof','ownDiscard','seatSpeakers','seatVoicePacks']) assert.ok(!(field in frame))
    assert.equal(frame.round,1)
  }
  assert.ok(!JSON.stringify(shared).includes(id))
  await assert.rejects(other('mjreplay',{code,round:2}),missing)
  await assert.rejects(other('mjreplay',{code:'1234'}),missing)
  await assert.rejects(other('mjreplaycode',{...body,revoke:true}),missing)
  await h.restart()
  await open()
  await call('mjreplaycode',{...body,revoke:true})
  await assert.rejects(open(),missing)
  const fresh=await issue()
  assert.notEqual(fresh.code,code)
  h.advance(86400000)
  await assert.rejects(other('mjreplay',{code:fresh.code}),missing)
  assert.deepEqual((await call('mjreplay',body)).frames,original.frames)
})
