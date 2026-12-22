import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {localTable} from './local-room.mjs'
import game from '../miniprogram/mahjong/engine/table.js'
const start=Date.UTC(2026,11,21,16),day=86400000
async function ready(db){
  for(let i=0;i<600;i++){
    const pack=db.prepare('SELECT * FROM mahjong_peak_groups WHERE totals IS NOT NULL').get()
    if(pack)return pack
    await new Promise(r=>setTimeout(r,50))
  }
  assert.fail('同牌参考未入库')
}
async function setup(t){
  const h=await localTable(t)
  h.advance(start-Date.UTC(2026,0,1,10)+1000)
  const db=new DatabaseSync(h.file)
  t.after(()=>db.close())
  const player=h.device(), peer=h.device()
  await player.boot();await peer.boot()
  const call=(a,b={})=>player.page.call(a,b)
  const board=await call('mjpeak')
  assert.equal(board.season,start)
  assert.equal(board.endsAt,start+14*day)
  assert.equal(board.today,0)
  assert.equal(board.prize,288)
  const body={season:start,day:start,played:0,roundLimit:4}
  return {h,db,call,body,peer,player}
}
async function playHand(h,call,first) {
  const id=first.id
  const hand=first.game.players[0].hand,indices=[]
  for(const tile of game.suggestExchange(hand)) indices.push(hand.findIndex((v,i)=>v===tile&&!indices.includes(i)))
  let {room}=await call('mjexchange',{id,round:first.game.round,indices})
  for(let i=0;i<600 && room.game.phase!=='ended';i++){
    h.advance(9000)
    const g=room.game
    if(g.actor!==0) ({room}=await call('mjstate',{id}))
    else if(g.phase==='kokushiRoll') ({room}=await call('mjkokushiroll',{id,round:first.game.round,version:room.version}))
    else if(g.phase==='turn') ({room}=await call('mjturn',{id,version:room.version,kind:'discard',index:g.players[0].hand.length-1,discardSource:'fold'}))
    else ({room}=await call('mjrespond',{id,version:room.version,kind:'pass',passWin:true}))
  }
  assert.equal(room.game.phase,'ended')
  return room
}
test('新赛季四局才计分，断线重启和重复开桌不换牌，新日清场',async t=>{
  const {h,db,call,body,peer}=await setup(t)
  await assert.rejects(call('mjpeakstart',{...body,roundLimit:1}),/四局/)
  const open=()=>call('mjpeakstart',body)
  const [{room:first},{room:retry}]=await Promise.all([open(),open()])
  assert.equal(first.id,retry.id)
  assert.equal(first.peak.botVersion,'classic-v1')
  assert.doesNotMatch(JSON.stringify(first),/"secret"|"references"|"sequence"/)
  await assert.rejects(peer.page.call('mjstate',{id:first.id}),/不在/)
  await h.restart()
  let room=(await open()).room
  assert.equal(room.game.wallProof.header.ticket,first.game.wallProof.header.ticket)
  const id=room.id
  for(let round=1;round<=4;round++){
    room=await playHand(h,call,room)
    assert.equal(room.game.wallProof.secret,undefined)
    const b=await call('mjpeak')
    assert.equal(b.today,round)
    if(round<4){
      assert.equal(b.mine.rating,1000)
      assert.equal(room.peak.summary,undefined)
      if(round===3)await ready(db)
      room=(await call('mjnext',{round,id})).room
    }
  }
  const s=room.peak.summary
  assert.equal(s.references.length,4)
  const total=room.game.players[0].score
  const w=s.references.reduce((n,b)=>n+(b.score<total?1:b.score===total?0.5:0),0)
  assert.equal(s.wins,w)
  assert.equal(s.delta,[-2,1,3,5,6,8,10,13,15][w*2])
  assert.equal((await call('mjpeak')).mine.rating,1000+s.delta)
  assert.deepEqual((await call('mjstate',{id})).room.peak.summary,s)
  const next=(await call('mjpeakstart',{...body,played:4})).room
  h.advance(day)
  const fresh=await call('mjpeak')
  assert.equal(fresh.today,0)
  assert.equal(fresh.mine.rating,1000+s.delta)
  assert.equal(fresh.active,false)
  await assert.rejects(call('mjstate',{id:next.id}))
  await assert.rejects(call('mjpeakstart',{...body,played:4}),/刷新/)
  assert.equal(db.prepare('select count(*) n from mahjong_peak_deductions').get().n,0)
})

import {compareGroup,dailySequence,referenceTotals} from '../server/peak-daily.mjs'
test('四档对照同分半胜，所有档位、全负与全正',()=>{
  for(let i=0;i<=8;i++){
    const scores=Array.from({length:4},(_,j)=>Math.sign(2*j+1-i)*100-500)
    assert.equal(compareGroup(-500,scores).delta,[-2,1,3,5,6,8,10,13,15][i])
  }
  assert.equal(compareGroup(0,[0,0,0,0]).delta,6)
  assert.throws(()=>compareGroup(0,[1,2,3]))
  for(let j=0;j<50;j++){
    const seq=dailySequence()
    assert.deepEqual([...seq].sort((a,b)=>a-b),Array.from({length:64},(_,i)=>i))
    for(let i=0;i<64;i+=4)assert.equal(new Set(seq.slice(i,i+4).map(n=>n>>2)).size,1)
  }
})

test('两人同组同席同墙，四档参考固定，无人在打也不扣分；同分并列封存，满 64 局拒绝再开',async t=>{
  const {h,db,call,body,peer,player}=await setup(t)
  const who=player.page.profile.id
  const {room}=await call('mjpeakstart',body)
  const seq=db.prepare('SELECT sequence FROM mahjong_peak_days WHERE person=?').get(who).sequence
  const pack=await ready(db)
  assert.equal(db.prepare('SELECT COUNT(*) n FROM mahjong_peak_groups').get().n,16)
  assert.deepEqual(JSON.parse(pack.totals),referenceTotals(JSON.parse(pack.deals)))
  db.prepare('INSERT INTO mahjong_peak_days(day,person,sequence) VALUES(?,?,?)').run(start,peer.page.profile.id,seq)
  const other=(await peer.page.call('mjpeakstart',body)).room
  assert.equal(other.game.wallProof.header.wallHash,room.game.wallProof.header.wallHash)
  assert.deepEqual(other.game.players[0].hand,room.game.players[0].hand)
  assert.equal(other.game.dealer,room.game.dealer)
  assert.equal(other.game.dealerMaCount,room.game.dealerMaCount)
  db.exec('UPDATE mahjong_peak_days SET played=64;UPDATE mahjong_peak_entries SET room=NULL,played=64,rating=1222')
  await assert.rejects(call('mjpeakstart',{...body,played:64}),/64/)
  assert.equal((await call('mjpeak')).today,64)
  h.advance(13*day)
  const b=await call('mjpeak')
  assert.deepEqual(b.rows.map(r=>r.rank),[1,1])
  assert.equal(b.mine.rating,1222)
  assert.equal(b.activity.dueAt,null)
  h.advance(day)
  const after=await call('mjpeak')
  assert.equal(after.season,start+14*day)
  assert.equal(after.mine.rating,1000)
  assert.equal(after.mine.played,0)
  assert.equal(after.previousPrize,true)
  assert.equal(after.prize,288)
  assert.deepEqual(after.previous.map(r=>r.rank),[1,1])
  assert.equal(after.previous[0].rating,1222)
})

test('旧赛季保留原榜，取消旧计时，不发旧季奖金，不允许旧版单局开桌',async t=>{
  const {h,db,call,body}=await setup(t)
  db.prepare('INSERT INTO mahjong_peak_entries(season,person,name,played,rating,idleDue) VALUES(?,?,?,?,?,?)')
    .run(start-10*day,'old','旧榜首',44,1111,start-1000)
  await h.restart()
  const b=await call('mjpeak')
  assert.equal(b.previousPrize,false)
  assert.equal(b.previous[0].rating,1111)
  assert.equal(b.mine.rating,1000)
  assert.equal(b.rows.length,0)
  await assert.rejects(call('mjpeakstart',{...body,day:undefined}),/更新小程序/)
  assert.equal(db.prepare('SELECT count(*) n FROM mahjong_peak_deductions').get().n,0)
})
