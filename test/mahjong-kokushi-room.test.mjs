import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {localTable} from './local-room.mjs'
import tiles from '../miniprogram/mahjong/engine/tiles.js'

for (const manual of [true,false]) test(manual ? '胡家按钮只生效一次，全桌和回放看到相同骰点，重连后继续结算' :
  '旧版客户端确认胡牌后也能重摇并完成结算',async t=>{
  let file
  const table=await localTable(t,path=>{file=path})
  const devices=[table.device(),table.device()]
  await Promise.all(devices.map(d=>d.boot()))
  const call=(i,action,args)=>devices[i].page.call(action,args)
  const {room:{id,number}}=await call(0,'mjcreate',{})
  await call(1,'mjjoin',{number})
  const state=async i=>(await call(i,'mjcurrent',{})).room
  for (const i of [0,1]) await call(i,'mjready',{id})
  await call(0,'mjstart',{id,version:(await state(0)).version})
  if (manual) await call(1,'mjprivatedraw',{id,round:1,revision:0,enabled:true})
  const db=new DatabaseSync(file)
  t.after(()=>db.close())
  const room=JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(id).data)
  const g=room.game
  Object.assign(g,{phase:'turn',turn:1,drawn:'east',dice:[6,6],discards:8,indicators:['2m']})
  g.players[1].hand=tiles.TERMINAL_HONOR_INDICES.map(i=>tiles.TILE_IDS[i]).concat('east')
  db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify(room),id)
  await call(1,'mjturn',{id,version:(await state(1)).version,kind:'win',...(manual ? {manualKokushiRoll:true} : {})})
  const pending=await state(0)
  assert.deepEqual(pending.game.kokushiRoll,{seat:1,dice:null})
  const args={id,round:g.round,version:pending.version}
  await assert.rejects(call(0,'mjkokushiroll',args),e=>e.status===403)
  table.advance(700)
  const observed=(await call(0,'mjstate',{id})).room
  if (manual) assert.equal(observed.game.kokushiRoll.dice,null)
  const rolled=manual ? (await call(1,'mjkokushiroll',args)).room : await state(1)
  const dice=rolled.game.kokushiRoll.dice
  assert.equal(rolled.game.kokushiRoll.seat,0)
  assert.equal(dice.length,2)
  assert.ok(dice.every(n=>Number.isInteger(n)&&n>=1&&n<=6))
  await assert.rejects(call(1,'mjkokushiroll',args),e=>e.status===409)
  assert.deepEqual((await state(0)).game.kokushiRoll.dice,dice)
  await table.restart()
  const poll=async()=>(await call(0,'mjstate',{id,version:0})).room.game
  assert.deepEqual((await poll()).kokushiRoll.dice,dice)
  table.advance(5001)
  const end=await poll()
  assert.equal(end.phase,'ended')
  assert.deepEqual(end.results[0].kokushiDice,dice)
  assert.equal(end.results[0].result.qualifications.find(q=>q.code==='kokushi').fan,13+Math.max(...dice))
  const {frames}=await call(0,'mjreplay',{id,round:g.round})
  assert.ok(frames.some(f=>f.kokushiRoll?.dice?.join()===dice.join()))
  assert.deepEqual(frames.at(-1).results[0].kokushiDice,dice)
})
