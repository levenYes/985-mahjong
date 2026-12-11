import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {localTable} from './local-room.mjs'
import game from '../miniprogram/mahjong/engine/table.js'

const hour = 3600000
const friday = Date.UTC(2026,0,2,10)
async function event(t) {
  let file
  const h = await localTable(t, path => { file=path })
  const db = new DatabaseSync(file)
  t.after(()=>db.close())
  const players = [h.device(),h.device()]
  await Promise.all(players.map(d=>d.boot()))
  const [call,other] = players.map(d=>(action,body)=>d.page.call(action,body))
  const start = (roundLimit=8,played=0) => call('mjweekendstart',{startsAt:friday,roundLimit,played})
  return {h,db,call,other,start}
}

test('周末赛按北京时间开关，微信身份限一次，关赛后仅完赛者争冠',async t=>{
  const {h,db,call,other,start}=await event(t)
  h.advance(24*hour-1)
  assert.equal((await call('mjweekend')).open,false)
  await assert.rejects(start(),/未开放/)
  h.advance(1)
  const live=await call('mjweekend')
  assert.equal(live.startsAt,friday)
  assert.equal(live.open,true)
  const guest=await h.post('profile')
  assert.equal((await h.post('mjweekend',{},guest.data.token)).status,403)
  assert.equal((await h.post('mjweekendstart',{startsAt:friday,roundLimit:8,played:0},guest.data.token)).status,403)
  await assert.rejects(start(4),/局数/)
  const {room}=await start(16)
  assert.equal((await start()).room.id,room.id)
  assert.equal(room.roundLimit,16)
  assert.equal(room.drawConsent,null)
  assert.equal(room.game.wallProof.secret,undefined)
  assert.equal(room.game.players.filter(p=>p.hand).length,1)
  await assert.rejects(other('mjstate',{id:room.id}),e=>e.status===403)
  await assert.rejects(other('mjwatchfind',{id:room.id}),/观战/)
  for(const action of ['mjdrawrequest','mjprivatedraw','mjrematch','mjwalloffer'])
    await assert.rejects(call(action,{id:room.id}),/周末/)
  await call('mjleave',{id:room.id})
  h.advance(2*hour)
  await h.restart()
  assert.deepEqual((await start()).room.game,room.game)
  assert.equal((await call('mjcurrent')).room,null)
  await other('mjweekendstart',{startsAt:friday,roundLimit:8,played:0})
  const entries=db.prepare('SELECT * FROM mahjong_weekend_entries').all()
  assert.equal(entries.length,2)
  assert.notEqual(entries[0].sequence,entries[1].sequence)
  for(const entry of entries)
    assert.deepEqual(JSON.parse(entry.sequence).sort((a,b)=>a-b),Array.from({length:48},(_,i)=>i))
  db.prepare('UPDATE mahjong_weekend_entries SET played=48, score=-5 WHERE room=?').run(room.id)
  h.advance(52*hour-1)
  const board=await other('mjweekend')
  assert.equal(board.open,true)
  assert.deepEqual(board.rows.map(r=>r.score),[0,-5])
  assert.ok(board.rows.every(r=>!r.champion && !r.person && !r.sequence && !r.room))
  h.advance(1)
  const final=await call('mjweekend')
  assert.equal(final.open,false)
  assert.deepEqual(final.rows.map(r=>[r.rank,r.champion]),[[1,true],[null,false]])
  await assert.rejects(start(),/未开放/)
  await assert.rejects(call('mjstate',{id:room.id}))
  h.advance(114*hour)
  assert.deepEqual((await call('mjweekend')).rows,[])
  await assert.rejects(start(),/未开放/)
})

test('周末赛通过真实行牌结算，下一局固定庄码，退桌和重复请求不改分',async t=>{
  const {h,call,other,start}=await event(t)
  h.advance(24*hour)
  let {room}=await start()
  const {id}=room
  room=await play(h,call,room)
  const score=room.game.players[0].score
  await call('mjvoice',{id,speaker:'dylan'})
  const result=await other('mjweekend')
  assert.deepEqual(result.rows.map(r=>[r.played,r.score,r.rank]),[[1,score,1]])
  const next=(await call('mjnext',{id,round:1})).room
  assert.equal(next.game.round,2)
  assert.equal(next.game.dealerMaCount,20)
  assert.equal(next.game.openingScores[0],score)
  await assert.rejects(call('mjnext',{id,round:1}))
  assert.equal((await call('mjweekend')).rows[0].played,1)
})

async function play(h,call,room) {
  const {id}=room, hand=room.game.players[0].hand
  const indices=[]
  for(const tile of game.suggestExchange(hand))
    indices.push(hand.findIndex((v,i)=>v===tile && !indices.includes(i)))
  room=(await call('mjexchange',{id,round:room.game.round,indices})).room
  for(let i=0;i<450 && room.game.phase!=='ended';i++){
    h.advance(5000)
    const g=room.game, version=room.version
    if(g.actor!==0) room=(await call('mjstate',{id})).room
    else if(g.phase==='turn')
      room=(await call('mjturn',{id,version,kind:'discard',index:g.players[0].hand.length-1})).room
    else room=(await call('mjrespond',{id,version,kind:'pass',passWin:true})).room
  }
  assert.equal(room.game.phase,'ended')
  return room
}

test('相同牌跨场次保持起手、庄位与骰子，同分由先完赛者获胜',async t=>{
  const {h,db,call,other,start}=await event(t)
  h.advance(24*hour)
  const first=await start()
  const second=await other('mjweekendstart',{startsAt:friday,roundLimit:16,played:0})
  // Put both players at the last hand, with the same remaining deal.
  const order=db.prepare('SELECT sequence FROM mahjong_weekend_entries WHERE room=?').get(first.room.id).sequence
  db.prepare('UPDATE mahjong_weekend_entries SET sequence=?,played=47,target=48').run(order)
  for(const {room} of [first,second]){
    const r=JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(room.id).data)
    r.weekend.offset=48-r.roundLimit
    r.game.round=r.roundLimit-1
    r.game.phase='ended'
    db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify(r),room.id)
  }
  const results=[]
  for(const [player,{room}] of [[other,second],[call,first]]){
    const last=(await player('mjnext',{id:room.id,round:room.roundLimit-1})).room
    const final=await play(h,player,last)
    assert.equal(final.game.matchFinished,true)
    assert.equal(final.rematch,undefined)
    results.push([last.game.players[0].hand,last.game.wallProof.header.wallHash,last.game.dealer,
      final.game.dice,final.game.players[0].score])
  }
  assert.deepEqual(results[0],results[1])
  await assert.rejects(start(),/已完赛/)
  h.advance(54*hour)
  assert.deepEqual((await other('mjweekend')).rows.map(r=>[r.mine,r.champion,r.rank]),[[true,true,1],[false,false,2]])
})
