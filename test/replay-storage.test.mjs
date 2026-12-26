import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {setTimeout as delay} from 'node:timers/promises'
import {localTable} from './local-room.mjs'
import game from '../miniprogram/mahjong/engine/table.js'
import audit from '../miniprogram/mahjong/fair/verify.js'
import {archiveBatch,archiveView,replayRows} from '../server/replay-storage.mjs'

async function finishedGame(t) {
  let filename
  const table = await localTable(t, file => { filename = file })
  const player = table.device()
  await player.boot()
  const call = (action,body={}) => player.page.call(action,body)
  const {room:{id}} = await call('mjsolo')
  await call('mjdrawrequest',{id,round:1,revision:0})
  const db = new DatabaseSync(filename)
  t.after(()=>db.close())
  return {db,call,table,id}
}

test('同样打出摸牌也能区分来源，旧端和无效标记不猜测，归档后仍能复盘',async t=>{
  let file
  const h=await localTable(t,path=>{file=path}), me=h.device()
  await me.boot()
  const call=(action,body)=>me.page.call(action,body)
  await call('mjwalloffer',{for:'mjsolo'})
  const db=new DatabaseSync(file)
  t.after(()=>db.close())
  const fixture={ticket:'fold-discard-fixture',secret:(261216).toString(16).padStart(64,'0'),byPlayer:{}}
  db.prepare("UPDATE mahjong_wall_offers SET data=? WHERE scope LIKE 'solo/%'").run(JSON.stringify(fixture))
  const {room:first}=await call('mjsolo',{})
  const {id}=first,hand=first.game.players[0].hand,indices=[]
  for (const tile of game.suggestExchange(hand)) indices.push(hand.findIndex((v,i)=>v===tile && !indices.includes(i)))
  let {room}=await call('mjexchange',{id,round:1,indices})
  const sources=['manual','fold','autoDraw',undefined,'riichiAuto','unknown']
  const expected=[]
  for(let i=0;i<100 && sources.length;i++){
    h.advance(10000)
    const g=room.game, args={id,round:1,version:room.version}
    assert.notEqual(g.phase,'ended')
    if(g.actor!==0) room=(await call('mjstate',{id,discardSource:'fold'})).room
    else if(g.phase!=='turn') room=(await call('mjrespond',{...args,kind:'pass',passWin:true,discardSource:'fold'})).room
    else {
      const discardSource=sources.shift()
      const index=g.players[0].hand.length-1,tile=g.players[0].hand[index]
      if(discardSource==='autoDraw') assert.equal(tile,g.drawn)
      if(['manual','fold','autoDraw'].includes(discardSource)) expected.push({source:discardSource,tile})
      room=(await call('mjturn',{...args,kind:'discard',index,discardSource})).room
      assert.equal(room.game.ownDiscard,undefined)
      assert.equal(room.game.event.discardSource,undefined)
    }
  }
  assert.equal(sources.length,0)
  await call('mjdrawrequest',{id,round:1,revision:0})
  const {frames}=await call('mjreplay',{id,round:1})
  assert.deepEqual(frames.flatMap(f=>f.ownDiscard || []),expected)
  assert.ok(frames.every(f=>!f.ownDiscard || f.event.seat===0 && f.event.tile===f.ownDiscard.tile))
  assert.ok(!JSON.stringify(frames.at(-1).wallProof).includes('discardSource'))
  const now=Date.now(),[entry]=archiveBatch(db,now)
  if(entry) assert.ok(archiveView(db,entry,now))
  assert.equal(db.prepare('SELECT count(*) AS n FROM mahjong_replay_archives').get().n,1)
  assert.deepEqual((await call('mjreplay',{id,round:1})).frames,frames)
  const {code}=await call('mjreplaycode',{id,round:1})
  const guest=h.device()
  await guest.boot()
  const shared=await guest.page.call('mjreplay',{code})
  assert.equal(shared.frames.length,frames.length)
  assert.ok(shared.frames.every(f=>!f.ownDiscard && !f.wallProof && f.names[0]==='牌手一'))
  assert.equal(audit.replayHands(frames,id,1).length,frames.length)
})

test('后台归档保留逐帧内容和战绩，重启后仍按本人身份读取',async t=>{
  const {db,call,table,id} = await finishedGame(t)
  const read = async () => Promise.all([
    call('mjreplay',{id,round:1}),call('mjreplays'),call('mjmatches',{byRound:true}),call('mjmatchrounds',{id})
  ])
  const before = await read()
  const archived = db.prepare('SELECT count(*) AS n FROM mahjong_replay_archives')
  for (let i=0;i<100 && !archived.get().n;i++) await delay(50)
  assert.equal(archived.get().n,1)
  assert.equal(db.prepare('SELECT count(*) AS n FROM mahjong_frames WHERE finished IS NULL').get().n,0)
  assert.deepEqual(archiveBatch(db,Date.now()),[])
  await table.restart()
  const after=await read()
  assert.deepEqual(after,before)
  const {frames}=after[0]
  assert.deepEqual(audit.replayHands(frames,id,1)[0],frames.at(-1).players.map(p=>p.revealedHand))
  assert.throws(()=>audit.replayHands(frames,'other',1))
  assert.throws(()=>audit.replayHands(frames,id,2))
  assert.throws(()=>audit.replayHands(frames.slice(0,-1),id,1))
  const stranger = table.device()
  await stranger.boot()
  await assert.rejects(stranger.page.call('mjreplay',{id,round:1}),e=>e.status===404)
})

test('归档让出进行中的牌桌，写入校验失败时保留原帧，可重试且不重复',async t=>{
  const {db,id} = await finishedGame(t)
  const {finished,person} = db.prepare('SELECT finished,person FROM mahjong_frames WHERE finished IS NOT NULL').get()
  const now = finished + 60_001
  assert.deepEqual(archiveBatch(db,finished),[])
  const [entry] = archiveBatch(db,now)
  const read = () => replayRows(db,id,1,person)
  const before = read()
  // The practice room already occupies a random two-digit number.
  db.prepare('INSERT INTO mahjong_rooms VALUES(?,?,?,?,?)').run('other','1',now,1,JSON.stringify({game:{phase:'turn'}}))
  assert.equal(archiveView(db,entry,now),false)
  db.exec("DELETE FROM mahjong_rooms WHERE id='other'")
  db.exec(`CREATE TRIGGER broken AFTER INSERT ON mahjong_replay_archives
    BEGIN UPDATE mahjong_replay_archives SET content=zeroblob(4); END;`)
  assert.throws(()=>archiveView(db,entry,now),/校验失败/)
  assert.deepEqual(read(),before)
  db.exec('DROP TRIGGER broken')
  assert.ok(archiveView(db,entry,now))
  assert.equal(archiveView(db,entry,now),false)
  assert.deepEqual(JSON.parse(JSON.stringify(read())), JSON.parse(JSON.stringify(before)))
  db.exec('UPDATE mahjong_replay_archives SET digest=zeroblob(32)')
  assert.throws(read,/校验失败/)
})

test('最近15个北京时间自然日限制列表、场次与直达回放，原帧和归档保留',async t=>{
  const {db,call,table,id}=await finishedGame(t)
  const {finished}=db.prepare('SELECT finished FROM mahjong_frames WHERE finished IS NOT NULL').get()
  const day=86400000
  const midnight=Math.floor((finished+8*3600000)/day)*day-8*3600000
  table.advance(midnight+15*day-1-finished)
  assert.equal((await call('mjmatches',{byRound:true})).items.length,1)
  assert.equal((await call('mjmatchrounds',{id})).items.length,1)
  assert.ok((await call('mjreplay',{id,round:1})).frames.length)
  const settled=db.prepare('SELECT count(*) AS n FROM mahjong_frames WHERE finished IS NOT NULL').get().n
  table.advance(1)
  for (const [action,args] of [['mjmatches',{}],['mjmatches',{byRound:true,start:0}],['mjreplays',{}]]) {
    assert.deepEqual((await call(action,args)).items,[])
  }
  for (const action of ['mjmatchrounds','mjreplay','mjreplaycode']) {
    await assert.rejects(call(action,{id,round:1}),e=>e.status===404)
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM mahjong_frames WHERE finished IS NOT NULL').get().n,settled)
  const {person}=db.prepare('SELECT person FROM mahjong_frames WHERE finished IS NOT NULL').get()
  assert.ok(replayRows(db,id,1,person).length)
})

test('回放码期限不越过战绩最后一个可见日，旧码也不能延长查询时间',async t=>{
  const {db,call,table,id}=await finishedGame(t)
  const {finished}=db.prepare('SELECT finished FROM mahjong_frames WHERE finished IS NOT NULL').get()
  const expires=Date.parse('2026-01-16T00:00:00+08:00')
  table.advance(expires-finished-1)
  const body={id,round:1}
  const issued=await call('mjreplaycode',body)
  assert.equal(issued.expires,expires)
  const shared={code:issued.code}
  assert.ok((await call('mjreplay',shared)).frames.length)
  db.prepare('UPDATE mahjong_replay_codes SET expires=? WHERE code=?').run(expires+3600000,issued.code)
  assert.deepEqual(await call('mjreplaycode',body),issued)
  table.advance(1)
  await assert.rejects(call('mjreplay',shared),e=>e.status===404)
})

test('跨15天的同一场按末局整场进出，归档回放仅本人可看',async t=>{
  const {db,table,call,id}=await finishedGame(t)
  const old=db.prepare('SELECT * FROM mahjong_frames WHERE finished IS NOT NULL').get()
  const first=JSON.parse(old.frame)
  first.players.forEach((p,i)=>{p.score=[20,-20,0,0][i]})
  db.prepare('UPDATE mahjong_frames SET frame=? WHERE room=? AND finished IS NOT NULL').run(JSON.stringify(first),id)
  const day=86400000, recent=old.finished+15*day
  const [entry]=archiveBatch(db,recent)
  if (entry) assert.ok(archiveView(db,entry,recent))
  assert.equal(db.prepare('SELECT count(*) AS n FROM mahjong_replay_archives').get().n,1)
  table.advance(15*day)
  const frame=JSON.parse(old.frame)
  frame.round=2
  frame.openingScores=[20,-20,0,0]
  frame.players.forEach((p,i)=>{p.score=[23,-23,0,0][i]})
  db.prepare('INSERT INTO mahjong_frames(room,round,person,version,frame,finished,outcome) VALUES(?,?,?,?,?,?,?)')
    .run(id,2,old.person,old.version+1,JSON.stringify(frame),recent,old.outcome)
  const legacy=(await call('mjmatches')).items
  assert.deepEqual(legacy.map(r=>[r.round,r.total]),[[2,23]])
  assert.deepEqual(legacy[0].participants.map(p=>p.score),[23,-23,0,0])
  const rounds=(await call('mjmatches',{byRound:true})).items
  assert.deepEqual(rounds.map(r=>[r.round,r.total]),[[2,3],[1,20]])
  const detail=(await call('mjmatchrounds',{id})).items
  assert.deepEqual(detail.map(r=>[r.round,r.delta,r.total]),[[1,20,20],[2,3,23]])
  assert.ok((await call('mjreplay',{id,round:1})).frames.length)
  assert.ok((await call('mjreplay',{id,round:2})).frames.length)
  assert.deepEqual((await call('mjreplays')).items.map(r=>r.round),[2,1])
  const stranger=table.device()
  await stranger.boot()
  for(const a of ['mjmatchrounds','mjreplay'])
    await assert.rejects(stranger.page.call(a,{id,round:1}),e=>e.status===404)
  table.advance(15*day)
  assert.deepEqual((await call('mjmatches',{byRound:true})).items,[])
  for(const round of [1,2])await assert.rejects(call('mjreplay',{id,round}),e=>e.status===404)
  await assert.rejects(call('mjmatchrounds',{id}),e=>e.status===404)
})
