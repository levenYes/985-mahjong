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
  for(const [hand,kind] of [['111555999m NNN EW','riichi'],['1122m 3344p 5566s EE','win'],['1111m 257p 3456789s','concealedKan']]){
    g.players[0].hand=parseCompactTiles(hand)
    g.drawn=g.players[0].hand.at(-1)
    let choice
    game.autoStep(structuredClone(g),0,([,action])=>{choice=action})
    assert.equal(choice.kind,kind)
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
  r.people[1]={id:'guest',name:'另一位牌友'}
  assert.equal(await show(),undefined)
  r.people[1]=null
  g.variant=r.variant='sichuan'
  assert.equal(await show(),undefined)
})

test('正常换牌后每巡与机器人实打对照，提示不进入回放',async t=>{
  let file
  const local=await localTable(t,path=>{file=path}), me=local.device()
  await me.boot()
  const call=(name,body)=>me.page.call(name,body)
  const db=new DatabaseSync(file)
  t.after(()=>db.close())
  await call('mjwalloffer',{for:'mjsolo'})
  const fixture={ticket:'practice-arrow',secret:'a'.repeat(64),byPlayer:{}}
  db.prepare("UPDATE mahjong_wall_offers SET data=? WHERE scope LIKE 'solo/%'").run(JSON.stringify(fixture))
  let {room}=await call('mjsolo')
  const {id}=room,hand=room.game.players[0].hand,indices=[]
  for(const tile of game.suggestExchange(hand))indices.push(hand.findIndex((v,i)=>v===tile&&!indices.includes(i)))
  room=(await call('mjexchange',{id,round:1,indices})).room
  let turns=0
  for(let i=0;i<500 && room.game.phase!=='ended';i++){
    const g=room.game,args={id,round:1,version:room.version}
    local.advance(12000)
    if(g.actor===0 && g.phase==='turn'){
      const state=JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(id).data)
      let choice
      game.autoStep(state.game,g.viewSeat,([,action])=>{choice=action})
      assert.equal(g.botDiscard,['discard','riichi'].includes(choice.kind)?choice.tile:undefined)
      if(g.botDiscard)turns++
      const kind=g.options.some(o=>o.kind==='win')?'win':'discard'
      room=(await call('mjturn',{...args,kind,index:g.players[0].hand.length-1})).room
    } else {
      assert.equal(g.botDiscard,undefined)
      room=(g.actor===0?await call('mjrespond',{...args,kind:'pass'}):await call('mjstate',{id})).room
    }
  }
  assert.equal(room.game.phase,'ended')
  assert.ok(turns>1)
  const {frames}=await call('mjreplay',{id,round:1})
  assert.ok(frames.length>turns && frames.every(g=>!('botDiscard' in g)))
})
