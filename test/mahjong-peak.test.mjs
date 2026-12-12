import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {localTable} from './local-room.mjs'
import game from '../miniprogram/mahjong/engine/table.js'

test('单排锁定牌局，完赛按同牌参考分结算一次，换季清零',async t=>{
  let file
  const h=await localTable(t,path=>{file=path}), player=h.device(), peer=h.device()
  h.advance(Date.UTC(2026,11,12)-Date.UTC(2026,0,1,10))
  await player.boot();await peer.boot()
  const call=(action,body={})=>player.page.call(action,body)
  const b=await call('mjpeak')
  assert.deepEqual([b.mine.rating,b.mine.stars,b.mine.played,b.rows.length],[1000,0,0,0])
  const enter=()=>call('mjpeakstart',{season:b.season,played:0})
  const [first,retry]=await Promise.all([enter(),enter()])
  assert.equal(first.room.id,retry.room.id)
  const id=first.room.id
  assert.equal(first.room.peak.result,undefined)
  assert.equal(first.room.peak.reference,undefined)
  assert.equal((await call('mjpeak')).active,true)
  await assert.rejects(peer.page.call('mjstate',{id}),/不在/)
  await assert.rejects(peer.page.call('mjwatchfind',{id}),/观战/)
  await assert.rejects(call('mjdrawrequest',{id}),/不支持/)
  await call('mjleave',{id});await h.restart()
  assert.deepEqual((await enter()).room.game.players[0].hand,first.room.game.players[0].hand)
  const hand=first.room.game.players[0].hand,indices=[]
  for(const tile of game.suggestExchange(hand)) indices.push(hand.findIndex((v,i)=>v===tile&&!indices.includes(i)))
  let {room}=await call('mjexchange',{id,round:1,indices})
  for(let i=0;i<600 && room.game.phase!=='ended';i++){
    h.advance(9000)
    const g=room.game
    if(g.actor!==0) ({room}=await call('mjstate',{id}))
    else if(g.phase==='kokushiRoll') ({room}=await call('mjkokushiroll',{id,round:1,version:room.version}))
    else if(g.phase==='turn') ({room}=await call('mjturn',{id,version:room.version,kind:'discard',index:g.players[0].hand.length-1}))
    else ({room}=await call('mjrespond',{id,version:room.version,kind:'pass',passWin:true}))
  }
  assert.equal(room.game.phase,'ended')
  const r=room.peak.result
  assert.equal(r.score,room.game.players[0].score)
  assert.equal(r.rating,1000+r.delta)
  assert.ok(Math.abs(r.delta)<=24)
  assert.equal(r.starsEarned,r.score>r.reference?2:1)
  assert.deepEqual((await call('mjstate',{id})).room.peak.result,r)
  await assert.rejects(enter(),/进度/)
  const after=await call('mjpeak')
  assert.deepEqual([after.mine.played,after.mine.stars,after.mine.rating,after.mine.best],[1,r.starsEarned,r.rating,Math.max(1000,r.rating)])
  assert.equal(after.active,false)
  assert.deepEqual(after.last,r)
  assert.equal(after.rows.length,0)
  const db=new DatabaseSync(file)
  db.prepare('UPDATE mahjong_peak_entries SET played=10 WHERE season=?').run(b.season)
  db.prepare('INSERT INTO mahjong_peak_entries(season,person,name,played,rating,stars) VALUES(?,?,?,?,?,?)').run(b.season,'fixture','同分牌友',12,r.rating,20)
  db.close()
  const ranked=await call('mjpeak')
  assert.equal(ranked.mine.rank,1)
  assert.deepEqual(Array.from(ranked.rows,row=>row.rank),[1,1])
  assert.ok(ranked.rows.some(row=>row.tier==='黄金'))
  const again=await call('mjpeakstart',{season:b.season,played:10})
  assert.notEqual(again.room.id,id)
  h.advance(28*86400000)
  const next=await call('mjpeak')
  assert.equal(next.mine.stars,0)
  assert.equal(next.mine.rating,1000)
  assert.equal(next.last,null)
  await assert.rejects(enter(),/赛季/)
})
