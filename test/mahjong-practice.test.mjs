import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {localTable} from './local-room.mjs'

test('两种人机练习按所选局数开桌，到最后一局才结束，续桌保留设置',async t=>{
  let file
  const h=await localTable(t,path=>{file=path}), device=h.device()
  await device.boot()
  const call=(action,body)=>device.page.call(action,body)
  const db=new DatabaseSync(file)
  t.after(()=>db.close())
  for (const roundLimit of [1,12,0,'8',null])
    await assert.rejects(call('mjsolo',{roundLimit}),/局数/)
  for (const variant of ['985','sichuan']) {
    for (const roundLimit of [4,8,16,32]) {
      const {room}=await call('mjsolo',{variant,roundLimit})
      const {id}=room
      assert.equal(room.practice,true)
      assert.equal(room.game.roundLimit,roundLimit)
      assert.equal((await call('mjsolo',{roundLimit:4})).room.id,id)
      // Move the isolated fixture to the penultimate settlement and exercise both boundaries.
      const finish=round=>db.prepare(`UPDATE mahjong_rooms SET data=json_set(data,
        '$.game.phase','ended','$.game.round',?) WHERE id=?`).run(round,id)
      finish(roundLimit-1)
      const last=(await call('mjnext',{id,round:roundLimit-1})).room
      assert.equal(last.game.round,roundLimit)
      assert.equal(last.game.phase,'exchange')
      finish(roundLimit)
      assert.equal((await call('mjcurrent')).room.game.matchFinished,true)
      await assert.rejects(call('mjnext',{id,round:roundLimit}),/已结束/)
      const next=(await call('mjrematch',{id})).room
      assert.notEqual(next.id,id)
      assert.equal(next.game.round,1)
      assert.equal(next.roundLimit,roundLimit)
      assert.equal(next.practice,true)
      await call('mjleave',{id:next.id})
    }
  }
  assert.equal((await call('mjsolo')).room.roundLimit,1)
})
