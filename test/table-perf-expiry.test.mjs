import assert from 'node:assert/strict'
import test from 'node:test'
import {fixture,localRun} from '../tools/table-perf/local.mjs'

test('过期边界清除离桌成员和未完牌谱，保留整局回放及仍活跃的房间',async()=>{
  await localRun(async env=>{
    const {db,stamp,post}=env
    const playing=await fixture(env,'meld')
    const finished=await fixture(env,'win')
    await finished.respond('win')
    const {token}=(await post('','login',{code:'alive'})).data
    const alive=(await post(token,'mjcreate',{})).data.room
    const frames=db.prepare('SELECT COUNT(*) AS n FROM mahjong_frames WHERE room=?')
    const recorded=frames.get(finished.id).n
    assert.ok(recorded>4 && frames.get(playing.id).n>0)
    const cutoff=stamp-3600000
    const age=db.prepare('UPDATE mahjong_rooms SET updated=? WHERE id=?')
    age.run(cutoff+1,playing.id)
    age.run(cutoff,finished.id)
    assert.equal((await post(token,'mjcurrent',{})).data.room.id,alive.id)
    const members=db.prepare('SELECT COUNT(*) AS n FROM mahjong_members WHERE room=?')
    const room=db.prepare('SELECT 1 FROM mahjong_rooms WHERE id=?')
    assert.equal(members.get(playing.id).n,4)
    assert.ok(room.get(playing.id))
    assert.equal(members.get(finished.id).n,0)
    assert.equal(room.get(finished.id),undefined)
    assert.equal(frames.get(finished.id).n,recorded)
    age.run(cutoff,playing.id)
    assert.equal((await post(token,'mjcurrent',{})).data.room.id,alive.id)
    assert.equal(members.get(playing.id).n,0)
    assert.equal(room.get(playing.id),undefined)
    assert.equal(frames.get(playing.id).n,0)
    assert.equal(frames.get(finished.id).n,recorded)
  })
})
