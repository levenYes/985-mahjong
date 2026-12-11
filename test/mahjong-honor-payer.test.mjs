import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {archiveBatch,archiveView} from '../server/replay-storage.mjs'
import {localTable} from './local-room.mjs'
import warnings from '../miniprogram/mahjong/pages/table/meld-warnings.js'

test('第三种三元牌和风牌的供牌人随房间持久化，四家各自视角都能读到两笔包牌关系', async t => {
  let filename
  const table = await localTable(t, file => { filename = file })
  const players = Array.from({length:4}, () => table.device())
  await Promise.all(players.map(p => p.boot()))
  const call = (seat, action, args) => players[seat].page.call(action, args)
  const {room:{id, number}} = await call(0,'mjcreate',{})
  for (let seat=1;seat<4;seat++) await call(seat,'mjjoin',{number})
  for (let seat=0;seat<4;seat++) await call(seat,'mjready',{id})
  const state = async seat => (await call(seat,'mjcurrent',{})).room
  await call(0,'mjstart',{id,version:(await state(0)).version})
  const db = new DatabaseSync(filename)
  t.after(()=>db.close())
  const room = JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(id).data)
  const g = room.game
  Object.assign(g,{phase:'turn',turn:0,drawn:'white',dice:[3,4],indicators:['6m'],discards:20})
  const pon = tile => ({kind:'pon',tile})
  g.players[0].hand=['white','9m']
  g.players[1].melds=['red','green'].map(pon)
  g.players[1].hand=['white','white','west','2m','3p','4s','5s']
  g.players[2].melds=['east','south'].map(pon)
  g.players[2].hand=['west','west','west','5p','3m','1p','2s']
  g.players[3].hand=['4m']
  db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify(room),id)
  async function act(seat, action, kind, tile) {
    const r = await state(seat)
    await call(seat,action,{id,version:r.version,kind,tile,index:tile ? r.game.players[0].hand.indexOf(tile) : undefined})
  }
  assert.equal(warnings.assignedHonorPayer((await state(2)).game,3),null)
  await act(0,'mjturn','discard','white')
  await act(1,'mjrespond','pon')
  await act(1,'mjturn','discard','west')
  await act(2,'mjrespond','openKan')
  await table.restart()
  for(let viewer=0;viewer<4;viewer++){
    const {game} = await state(viewer)
    const rel = seat => (seat-viewer+4)%4
    for (const [caller,payer,reason,type] of [[1,0,'threeDragons','三元'],[2,1,'fourWinds','四喜']]) {
      assert.deepEqual(game.players[rel(caller)].honorLiability,{reason,payer:rel(payer)})
      const badge = warnings.assignedHonorPayer(game,rel(caller))
      assert.equal(badge.label,game.names[rel(payer)]+'包'+type)
      assert.ok(badge.text.includes('若'+game.names[rel(caller)]+'自摸'))
    }
    const unrelatedEnd = {...game,phase:'ended',results:[]}
    assert.equal(warnings.assignedHonorPayer(unrelatedEnd,rel(1)),null)
  }
  const supplier = (await state(0)).game.names[0]
  await assert.rejects(call(0,'mjleave',{id}),e=>e.status===409)
  assert.equal(warnings.assignedHonorPayer((await state(1)).game,0).label,supplier+'包三元')

})
test('第四副成立后才向四席点名，历史回放按当步还原且不透露对手单听', async t => {
  let filename
  const table = await localTable(t, file => { filename = file })
  const devices = Array.from({length:4}, () => table.device())
  await Promise.all(devices.map(d => d.boot()))
  const call = (seat, action, body) => devices[seat].page.call(action, body)
  const {room:{id, number}} = await call(0,'mjcreate',{})
  for (let i=1;i<4;i++) await call(i,'mjjoin',{number})
  for (let i=0;i<4;i++) await call(i,'mjready',{id})
  const state = async i => (await call(i,'mjcurrent',{})).room
  await call(0,'mjstart',{id,version:(await state(0)).version})
  const db = new DatabaseSync(filename)
  t.after(()=>db.close())
  const room = JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(id).data)
  const g = room.game
  Object.assign(g,{phase:'turn',turn:1,drawn:'8m',indicators:['white','green','1s'],discards:12})
  g.players[0].hand=['7m','8m','8m','east']
  g.players[0].melds=[{kind:'addedKan',tile:'north'},{kind:'pon',tile:'3m'},{kind:'openKan',tile:'south'}]
  g.players[1].hand=['5s','8m']
  g.players[1].riichi=true
  g.players[2].hand=['3s']
  g.players[3].hand=['9s']
  db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify(room),id)
  async function act(i, action, kind, tile) {
    const r=await state(i)
    await call(i,action,{id,version:r.version,kind,tile,index:tile && r.game.players[0].hand.indexOf(tile)})
  }
  await act(1,'mjturn','discard','8m')
  await act(0,'mjrespond','pon')
  for (let i=0;i<4;i++) {
    const {game}=await state(i), caller=(4-i)%4, payer=(5-i)%4
    assert.equal(game.players[caller].fourthSetPayer,payer)
    assert.equal(game.players[caller].fourthSetWaits,undefined)
    assert.match(warnings.assignedFourthPayer(game,caller).detail,/成副时达标/)
  }
  await act(0,'mjturn','discard','7m')
  for (let i=0;i<4;i++){
    const {game}=await state(i), caller=(4-i)%4, payer=(5-i)%4
    assert.equal(game.players[caller].fourthSetPayer,payer)
    assert.equal(warnings.assignedFourthPayer(game,caller).label,game.names[payer]+'已包'+game.names[caller])
    if (i) assert.equal(game.players[caller].hand,undefined)
  }
  // Emulate old, settled archives without the new public field.
  db.prepare(`UPDATE mahjong_frames SET frame=json_remove(frame,
    '$.players[0].fourthSetByWait','$.players[1].fourthSetByWait','$.players[2].fourthSetByWait','$.players[3].fourthSetByWait',
    '$.players[0].fourthSetPayer','$.players[1].fourthSetPayer','$.players[2].fourthSetPayer','$.players[3].fourthSetPayer')
    WHERE room=?`).run(id)
  const {updated:finished}=db.prepare('SELECT updated FROM mahjong_rooms WHERE id=?').get(id)
  db.prepare('UPDATE mahjong_frames SET finished=? WHERE room=? AND version=(SELECT MAX(version) FROM mahjong_frames WHERE room=?)').run(finished,id,id)
  const original = await Promise.all(devices.map((_,i)=>call(i,'mjreplay',{id,round:1})))
  db.prepare('DELETE FROM mahjong_rooms WHERE id=?').run(id)
  const pending = archiveBatch(db, finished+60001)
  assert.equal(pending.length,4)
  for (const entry of pending) assert.ok(archiveView(db,entry,finished+60001))
  for (let i=0;i<4;i++){
    const {frames}=await call(i,'mjreplay',{id,round:1})
    assert.deepEqual(frames,original[i].frames)
    const caller=(4-i)%4, payer=(5-i)%4
    assert.equal(warnings.assignedFourthPayer(frames.at(-2),caller),null)
    assert.equal(frames.at(-1).players[caller].fourthSetPayer,payer)
    if (i) assert.equal(frames.at(-1).players[caller].hand,undefined)
  }
})
