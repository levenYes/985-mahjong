import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {localTable} from './local-room.mjs'
import game from '../miniprogram/mahjong/engine/table.js'
import {parseCompactTiles} from '../miniprogram/mahjong/engine/tiles.js'

test('普通 985 单人练习仅向轮到出牌的本人提供同一手牌的机器人选择，不改变牌局或写入牌谱',async t=>{
  let file
  const local=await localTable(t,path=>{file=path}), me=local.device(), other=local.device()
  await Promise.all([me.boot(),other.boot()])
  const {room}=await me.page.call('mjsolo',{roundLimit:4})
  const {id}=room
  assert.equal(room.game.botDiscard,undefined)
  assert.equal((await local.post('mjstate',{id})).status,401)
  await assert.rejects(other.page.call('mjstate',{id}),e=>e.status===403)
  const db=new DatabaseSync(file)
  t.after(()=>db.close())
  const read=()=>db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(id).data
  const r=JSON.parse(read()), g=r.game
  Object.assign(g,{turn:0,dealer:0,phase:'turn',drawn:'7s',indicators:['2s'],dice:[6,3]})
  g.players[0].hand=parseCompactTiles('356678889m 7p 5677s')
  const show=async()=>{
    db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify(r),id)
    const before=read()
    const {room:result}=await me.page.call('mjcurrent')
    assert.equal(read(),before)
    assert.ok(result.game.players.slice(1).every(p=>!p.hand))
    return result.game.botDiscard
  }
  assert.equal(await show(),'3m')
  for(const hand of ['111555999m NNN EW','1122m 3344p 5566s EE','1111m 257p 3456789s']){
    g.players[0].hand=parseCompactTiles(hand)
    g.drawn=g.players[0].hand.at(-1)
    let choice
    game.autoStep(structuredClone(g),0,([,action])=>{choice=action})
    assert.equal(await show(),['discard','riichi'].includes(choice.kind)?choice.tile:undefined)
  }
  g.players[0].hand=parseCompactTiles('356678889m 7p 5677s')
  g.drawn='7s'
  g.players[0].riichi=true
  assert.equal(await show(),undefined)
  g.players[0].riichi=false
  g.turn=1
  assert.equal(await show(),undefined)
  g.turn=0
  r.practice=false
  assert.equal(await show(),undefined)
  r.practice=true
  g.variant=r.variant='sichuan'
  assert.equal(await show(),undefined)
  assert.equal(db.prepare("SELECT count(*) n FROM mahjong_frames WHERE room=? AND json_type(frame,'$.botDiscard') IS NOT NULL").get(id).n,0)
})
