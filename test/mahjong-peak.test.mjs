import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {localTable} from './local-room.mjs'
import {peakReplayRows,archiveBatch,archiveView} from '../server/replay-storage.mjs'
import game from '../miniprogram/mahjong/engine/table.js'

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
  const room=await playHand(h,call,first.room)
  const r=room.peak.result
  assert.equal(r.score,room.game.players[0].score)
  assert.equal(r.rating,1000+r.delta)
  assert.ok(Math.abs(r.delta)<=24)
  assert.equal(r.starsEarned,0)
  assert.equal(r.tier,'定位中')
  assert.deepEqual((await call('mjstate',{id})).room.peak.result,r)
  await assert.rejects(enter(),/进度/)
  const after=await call('mjpeak')
  assert.deepEqual([after.mine.played,after.mine.stars,after.mine.rating,after.mine.best],[1,r.starsEarned,r.rating,Math.max(1000,r.rating)])
  assert.equal(after.active,false)
  assert.deepEqual(after.last,r)
  assert.equal(after.rows.length,0)
  const db=new DatabaseSync(file)
  db.prepare('UPDATE mahjong_peak_entries SET played=20 WHERE season=?').run(b.season)
  db.prepare('INSERT INTO mahjong_peak_entries(season,person,name,played,rating,stars) VALUES(?,?,?,?,?,?)').run(b.season,'fixture','同分牌友',20,r.rating,20)
  db.close()
  const ranked=await call('mjpeak')
  assert.equal(ranked.mine.rank,1)
  assert.deepEqual(Array.from(ranked.rows,row=>row.rank),[1,1])
  assert.equal(ranked.rows[0].tier,ranked.rows[1].tier)
  assert.equal(ranked.rows[0].stars,ranked.rows[1].stars)
  const again=await call('mjpeakstart',{season:b.season,played:20})
  assert.notEqual(again.room.id,id)
  h.advance(28*86400000)
  // December 12 + 28 days lands in the January challenge window.
  await assert.rejects(call('mjpeak'),e=>e.status===409 && /更新小程序/.test(e.message))
  const next=await call('mjpeak',{rulesVersion:3})
  assert.equal(next.limit,16)
  assert.equal(next.mine.stars,0)
  assert.equal(next.mine.rating,1000)
  assert.equal(next.last,null)
  await assert.rejects(enter(),/赛季/)
})

test('四局同场逐局独立比牌，结算可续打，全场汇总与赛季账一致',async t=>{
  let file
  const h=await localTable(t,path=>{file=path}), player=h.device(), peer=h.device()
  await peer.boot()
  const db=new DatabaseSync(file)
  t.after(()=>db.close())
  await player.boot()
  const call=(a,b={})=>player.page.call(a,b)
  const board=await call('mjpeak'), season=board.season
  const enter=played=>call('mjpeakstart',{season,played,roundLimit:4})
  let {room}=await enter(0)
  const id=room.id, tickets=new Set()
  let stars=0,delta=0,score=0
  for(let i=1;i<=4;i++){
    assert.equal(room.roundLimit,4)
    assert.equal(room.game.round,i)
    assert.equal(room.peak.number,i)
    assert.equal(room.peak.result,undefined)
    const opening=room.game.players[0].hand
    tickets.add(room.game.wallProof.header.ticket)
    room=await playHand(h,call,room)
    const r=room.peak.result
    assert.equal(room.replayAvailable,false)
    assert.equal((await call('mjreplays')).items.length,0)
    assert.equal((await call('mjmatches')).items.length,0)
    await assert.rejects(call('mjmatchrounds',{id}),e=>e.status===404)
    for(const p of [player,peer])await assert.rejects(p.page.call('mjreplay',{id,round:i}),e=>e.status===404)
    const person=db.prepare('SELECT person FROM mahjong_peak_entries WHERE room=?').get(id).person
    const frames=peakReplayRows(db,id,i,person).map(f=>JSON.parse(f.frame))
    assert.equal(frames[0].phase,'exchange')
    assert.deepEqual(frames[0].players[0].hand,opening)
    assert.ok(frames.length>=3)
    assert.deepEqual(frames.flatMap(f=>f.ownDiscard || []),
      frames.flatMap((f,j)=>j && frames[j-1].phase==='turn' && frames[j-1].actor===0
        ? [{source:'fold',tile:frames[j-1].players[0].hand.at(-1)}] : []))
    assert.ok(frames.every(f=>f.round===i && f.peak.number===i))
    assert.equal(frames.filter(f=>f.phase==='ended').length,1)
    assert.deepEqual(frames.at(-1).peak.result,r)
    stars+=r.starsEarned;delta+=r.delta;score+=r.score
    assert.equal(room.game.players[0].score,score)
    assert.equal(r.rating,1000+delta)
    assert.equal(room.game.matchFinished,i===4)
    const after=await call('mjpeak')
    assert.equal(after.mine.played,i)
    assert.equal(after.active,i<4)
    if(i<4){
      assert.equal(room.peak.summary,undefined)
      if(i===2)await h.restart()
      assert.equal((await enter(i)).room.id,id)
      const next=()=>call('mjnext',{id,round:i})
      const responses=await Promise.allSettled([next(),next()])
      assert.equal(responses.filter(x=>x.status==='fulfilled').length,1)
      room=responses.find(x=>x.status==='fulfilled').value.room
    }
  }
  assert.equal(tickets.size,4)
  assert.deepEqual([room.peak.summary.starsEarned,room.peak.summary.delta,room.peak.summary.previous],[stars,delta,1000])
  await assert.rejects(call('mjnext',{id,round:4}),/本场已结束/)
  const {person}=db.prepare('SELECT person FROM mahjong_peak_entries WHERE room=?').get(id)
  const read=()=>[1,2,3,4].map(i=>peakReplayRows(db,id,i,person))
  const original=read()
  const fresh=(await enter(4)).room
  assert.notEqual(fresh.id,id)
  h.advance(28*86400000)
  await call('mjpeak')
  await h.restart()
  const later=board.endsAt+86400000
  for(const key of archiveBatch(db,later))archiveView(db,key,later)
  assert.equal(db.prepare('SELECT count(*) AS n FROM mahjong_peak_archives WHERE room=?').get(id).n,4)
  assert.deepEqual(structuredClone(read()),structuredClone(original))
  assert.equal(db.prepare('SELECT count(*) AS n FROM mahjong_frames WHERE room=?').get(id).n,0)
  await assert.rejects(call('mjreplay',{id,round:1}),e=>e.status===404)
  assert.deepEqual([fresh.game.round,fresh.peak.number,fresh.peak.summary],[1,5,undefined])
})

test('既有玩家按当前分数定段，段内进度与历史完赛星无关',async t=>{
  let file
  const h=await localTable(t,path=>{file=path}), player=h.device()
  await player.boot()
  const board=()=>player.page.call('mjpeak',{})
  const {season}=await board()
  const db=new DatabaseSync(file)
  t.after(()=>db.close())
  const insert=db.prepare('INSERT INTO mahjong_peak_entries(season,person,name,played,rating,stars) VALUES(?,?,?,?,?,999)')
  const expected=new Map()
  for(const [floor,below,above] of [[960,'青铜','白银'],[1040,'白银','黄金'],[1120,'黄金','铂金'],[1200,'铂金','钻石'],[1280,'钻石','王者'],[1360,'王者','最强王者']]){
    for(const [rating,tier,stars] of [[floor-1,below,4],[floor,above,0]]){
      insert.run(season,String(rating),String(rating),20,rating)
      expected.set(rating,[tier,stars])
    }
  }
  const result=await board()
  assert.equal(result.mine.tier,'定位中')
  assert.equal(result.rows.length,expected.size)
  for(const row of result.rows)assert.deepEqual([row.tier,row.stars],expected.get(row.rating))
})

test('第 10 至 13 局同场跨定段，重进后以赛季累计局数决定计分力度',async t=>{
  let file
  const h=await localTable(t,path=>{file=path}), player=h.device()
  await player.boot()
  const call=(a,b={})=>player.page.call(a,b)
  const {season}=await call('mjpeak')
  const db=new DatabaseSync(file)
  t.after(()=>db.close())
  db.prepare('INSERT INTO mahjong_peak_entries(season,person,name,played) VALUES(?,?,?,9)')
    .run(season,player.page.profile.id,'定位测试')
  let {room}=await call('mjpeakstart',{season,played:9,roundLimit:4})
  const id=room.id
  let rating=1000
  for(let i=1;i<=4;i++) {
    room=await playHand(h,call,room)
    const r=room.peak.result, k=i===1 ? 24 : 10
    const d=Math.round(k*(Math.tanh((r.score-r.reference)/80)-Math.tanh(((i===1?rating:Math.min(rating,1000))-1000)/400)))
    const floor=r.score>0 ? 1 : r.score===0 ? 0 : -k
    const delta=Math.max(floor,Math.min(k,d)) || 0
    assert.equal(r.number,i+9)
    assert.equal(r.delta,delta)
    rating+=delta+(i===4 && room.game.players[0].score>0 ? 4+Math.max(0,1000-rating-delta) : 0)
    assert.equal(r.rating,rating)
    if(i===1) await h.restart()
    if(i<4) ({room}=await call('mjnext',{id,round:i}))
  }
  assert.equal(room.peak.summary.delta,rating-1000)
  assert.equal((await call('mjpeak')).mine.rating,rating)
})
