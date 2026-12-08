import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {localTable} from './local-room.mjs'
import game from '../miniprogram/mahjong/engine/table.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'

for (const choices of [['win','win'], ['win','pass'], ['pass','pass']]) {
  test('一索同时能杠和胡，两名胡家先独立选择 '+choices.join('/'), async t=>{
    let path
    const h=await localTable(t,file=>{path=file})
    const clients=Array.from({length:4},()=>h.device())
    await Promise.all(clients.map(c=>c.boot()))
    const call=(i,a,b={})=>clients[i].page.call(a,b)
    const {room:{id,number}}=await call(0,'mjcreate')
    const state=async i=>(await call(i,'mjstate',{id})).room
    for(const i of [1,2,3]) await call(i,'mjjoin',{number})
    for(const i of [0,1,2,3]) await call(i,'mjready',{id})
    await call(0,'mjstart',{id,version:(await state(0)).version})
    const db=new DatabaseSync(path)
    t.after(()=>db.close())
    const room=JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(id).data)
    const g=room.game
    const hands=['123456m 234567p E 1s','111s 789m 789p 245p N','2344556678999s','23s CCC FFF PPP EE'].map(tiles.parseCompactTiles)
    const wall=tiles.TILE_IDS.flatMap(tile=>Array(4).fill(tile))
    for(const tile of hands.flat().concat('white')){
      const index=wall.indexOf(tile)
      assert.notEqual(index,-1)
      wall.splice(index,1)
    }
    Object.assign(g,{phase:'turn',turn:0,dealer:1,drawn:'1s',dice:[4,2],discards:8,indicators:['white'],wall})
    g.players.forEach((p,i)=>{p.hand=hands[i]})
    g.players[3].riichi=true
    db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify(room),id)
    const {room:{version}}=await call(0,'mjturn',{id,version:(await state(0)).version,kind:'discard',index:13})
    const options=async i=>(await state(i)).game.options.map(o=>o.kind)
    assert.deepEqual(await options(1),[])
    assert.deepEqual(await options(2),['win','pass'])
    assert.deepEqual(await options(3),['win','pass'])
    const answer=(i,kind,v=version)=>call(i,'mjrespond',{id,version:v,kind})
    await assert.rejects(answer(1,'openKan'),e=>e.status===403)
    // Both players tapped on the same displayed version, furthest seat first.
    await answer(3,choices[1])
    await assert.rejects(answer(3,choices[1]),e=>[403,409].includes(e.status))
    await h.restart()
    assert.deepEqual(await options(2),['win','pass'])
    const {room:after}=await answer(2,choices[0])
    if(choices[0]==='win'){
      const final=(await state(0)).game
      assert.equal(final.phase,'ended')
      assert.deepEqual(final.results.map(w=>[w.seat,w.source,w.tile]),choices[1]==='win'?[[2,0,'1s'],[3,0,'1s']]:[[2,0,'1s']])
      assert.deepEqual(final.kongPayments,[])
    } else {
      assert.deepEqual(await options(1),['pon','openKan','pass'])
      await assert.rejects(answer(1,'pass'),e=>e.status===409)
      await answer(1,'openKan',after.version)
      assert.equal((await state(1)).game.players[0].melds[0].kind,'openKan')
    }
  })
}

test('同一人过胡仍能碰；只有再过碰才记过碰',()=>{
  const g=game.newRound()
  g.phase='response'
  g.pending={source:3,tile:'1s',kind:'discard',answers:[],seats:[
    {seat:1,options:['win','pon'],fan:6},{seat:2,options:['win'],fan:6}]}
  game.respond(g,'pass',1)
  assert.equal(g.players[1].missedFan,6)
  assert.deepEqual(g.players[1].missedPon,[])
  game.respond(g,'pass',2)
  assert.equal(game.actor(g),1)
  assert.deepEqual(game.responseOptions(g),['pon'])
  game.respond(g,'pass',1)
  assert.deepEqual(g.players[1].missedPon,['1s'])
})

test('旧房间已报胡只剩碰杠时，恢复后直接结算',()=>{
  const g=game.newRound()
  Object.assign(g,{phase:'response',dice:[4,2],indicators:['white'],discards:5})
  g.players[2].hand=tiles.parseCompactTiles('2344556678999s')
  g.pending={source:0,tile:'1s',kind:'discard',seats:[
    {seat:2,options:['win'],fan:6},{seat:3,options:['pon']}],answers:[{seat:2,choice:'win'}]}
  assert.equal(game.actor(g),null)
  game.autoStep(g)
  assert.equal(g.phase,'ended')
  assert.deepEqual(g.results.map(w=>w.seat),[2])
})
