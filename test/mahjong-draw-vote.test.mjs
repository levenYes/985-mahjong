import test from 'node:test'
import assert from 'node:assert/strict'
import {localTable} from './local-room.mjs'
import game from '../miniprogram/mahjong/engine/table.js'

test('流局须所有真人同意，拒绝、重连和重复投票不改变牌局',async t=>{
  const h=await localTable(t)
  const clients=Array.from({length:5},()=>h.device())
  await Promise.all(clients.map(c=>c.boot()))
  const call=(i,action,args)=>clients[i].page.call(action,args)
  const {room:{id,number}}=await call(0,'mjcreate')
  for(const i of [1,2,3]) await call(i,'mjjoin',{number})
  for(const i of [0,1,2,3]) await call(i,'mjready',{id})
  const current=async i=>(await call(i,'mjstate',{id})).room
  const before=(await call(0,'mjstart',{id,version:(await current(0)).version})).room
  const open=(i,revision)=>call(i,'mjdrawrequest',{id,round:1,revision})
  const vote=(i,proposal,agree)=>call(i,'mjdrawvote',{id,round:1,proposal,agree})
  await assert.rejects(open(4,0),e=>e.status===403)
  const first=(await open(1,0)).room.drawConsent
  assert.equal(first.agreed,1)
  assert.equal(first.mine,true)
  assert.equal((await current(0)).version,before.version)
  await vote(0,first.proposal,false)
  await assert.rejects(vote(2,first.proposal,true),e=>e.status===409)
  await assert.rejects(open(1,0),e=>e.status===409)
  const declined=(await current(0)).drawConsent
  assert.equal(declined.rejected,true)
  const next=(await open(3,declined.revision)).room.drawConsent
  await assert.rejects(vote(0,first.proposal,true),e=>e.status===409)
  await Promise.all([vote(1,next.proposal,true),vote(2,next.proposal,true)])
  await vote(1,next.proposal,true)
  await h.restart()
  const waiting=await current(0)
  assert.equal(waiting.game.phase,'exchange')
  assert.equal(waiting.drawConsent.agreed,3)
  assert.equal(waiting.drawConsent.mine,false)
  const poll=await call(0,'mjstate',{id,version:waiting.version,drawConsent:true})
  assert.equal(poll.unchanged,true)
  assert.equal(poll.drawConsent.proposal,next.proposal)
  const ended=(await vote(0,next.proposal,true)).room
  assert.equal(ended.game.phase,'ended')
  assert.deepEqual(ended.game.results,[])
  assert.deepEqual(ended.game.players.map(p=>p.score),ended.game.openingScores)
  assert.equal(ended.drawConsent,null)
  assert.equal((await call(2,'mjreplays')).items[0].outcome,'流局')
  assert.equal((await call(2,'mjreplay',{id,round:1})).frames.length,2)
  for(const i of [0,1,2,3]) await call(i,'mjnext',{id,round:1})
  assert.equal((await current(0)).game.dealer,before.game.dealer)
  assert.equal((await current(0)).game.round,2)
  await assert.rejects(vote(0,next.proposal,true),e=>e.status===409)
})

test('单人练习确认申请即流局，补位机器人全数同意',async t=>{
  const h=await localTable(t),d=h.device()
  await d.boot()
  const {room:{id}}=await d.page.call('mjsolo')
  const {room}=await d.page.call('mjdrawrequest',{id,round:1,revision:0})
  assert.equal(room.game.matchFinished,true)
  assert.equal(room.game.event.text,'流局')
})

for(const legacy of [false,true]) test('协商流局清空待响应动作，'+(legacy?'旧局退杠分':'新局取消待结杠分'),()=>{
  const g=game.newRound()
  g.kongPayments=[{kind:'concealedKan',to:1,payers:[0,2,3],amount:2}]
  if(legacy){
    delete g.deferKongs
    g.players.forEach((p,i)=>{p.score=i===1?6:-2})
  }
  g.phase='rob'
  g.pending={answers:[]}
  game.endDraw(g,1)
  assert.equal(g.phase,'ended')
  assert.equal(g.pending,null)
  assert.deepEqual(g.kongPayments,[])
  assert.deepEqual(g.players.map(p=>p.score),g.openingScores)
})

test('原班续桌须每位真人确认，旧场回放保留，旧请求不会在新场执行',async t=>{
  const h=await localTable(t)
  const clients=Array.from({length:5},()=>h.device())
  await Promise.all(clients.map(c=>c.boot()))
  const call=(i,a,b)=>clients[i].page.call(a,b)
  const {room:{id,number}}=await call(0,'mjcreate',{roundLimit:4,minDealerMa:12})
  for(const i of [1,2,3]) await call(i,'mjjoin',{number})
  for(const i of [0,1,2,3]) await call(i,'mjready',{id})
  const current=async i=>(await call(i,'mjcurrent')).room
  await call(0,'mjstart',{id,version:(await current(0)).version})
  for(let round=1;round<=4;round++){
    const {room:{drawConsent:{proposal}}}=await call(0,'mjdrawrequest',{id,round,revision:0})
    for(const i of [1,2,3]) await call(i,'mjdrawvote',{id,round,proposal,agree:true})
    if(round<4) for(const i of [0,1,2,3]) await call(i,'mjnext',{id,round})
  }
  const final=await current(0)
  const replay=async()=>(await call(0,'mjreplay',{id,round:4})).frames
  const frames=await replay()
  const again=i=>call(i,'mjrematch',{id})
  await assert.rejects(again(4),e=>e.status===403)
  assert.equal((await again(0)).room.rematch.count,1)
  assert.equal((await again(0)).room.rematch.count,1)
  await h.restart()
  assert.equal((await current(0)).rematch.mine,true)
  await Promise.all([again(1),again(2),again(3)])
  const fresh=await current(0)
  assert.notEqual(fresh.id,id)
  assert.equal(fresh.number,number)
  assert.deepEqual(fresh.seats.map(p=>p.playerId),final.seats.map(p=>p.playerId))
  assert.deepEqual([fresh.roundLimit,fresh.minDealerMa,fresh.game.round,fresh.game.phase],[4,12,1,'exchange'])
  for(const i of [0,1,2,3]) assert.equal((await call(i,'mjstate',{id,version:1})).room.id,fresh.id)
  assert.equal((await again(0)).room.id,fresh.id)
  await assert.rejects(call(0,'mjleave',{id}),e=>e.status===403)
  assert.deepEqual(await replay(),frames)
})

for (const humans of [1,2,4]) test(humans+' 名真人私下开启弃胡可流局，机器人自动同意',async t=>{
  const h=await localTable(t)
  const devices=Array.from({length:humans+1},()=>h.device())
  await Promise.all(devices.map(d=>d.boot()))
  const call=(i,action,args)=>devices[i].page.call(action,args)
  const {room:{id,number}}=await call(0,'mjcreate',{roundLimit:4})
  for(let i=1;i<humans;i++) await call(i,'mjjoin',{number})
  for(let i=0;i<humans;i++) await call(i,'mjready',{id})
  const current=async i=>(await call(i,'mjcurrent')).room
  const start=(await call(0,'mjstart',{id,version:(await current(0)).version})).room
  const set=(i,enabled,revision=0,round=1)=>call(i,'mjprivatedraw',{id,round,enabled,revision})
  await assert.rejects(set(humans,true),e=>e.status===403)
  const before=humans>1 && await current(1)
  await set(0,true)
  if(humans>1){
    assert.deepEqual(await current(1),before)
    assert.equal((await current(0)).drawConsent.privateDraw.enabled,true)
    await set(0,true)
    await h.restart()
    const poll=await call(0,'mjstate',{id,version:start.version,drawConsent:true})
    assert.equal(poll.unchanged,true)
    assert.deepEqual(poll.drawConsent.privateDraw,{enabled:true,revision:1})
    await set(0,false,1)
    await assert.rejects(set(0,true,0),e=>e.status===409)
    await Promise.all(Array.from({length:humans-1},(_,i)=>set(i+1,true)))
    assert.equal((await current(0)).game.phase,'exchange')
    await set(0,true,2)
  }
  const ended=await current(0)
  assert.equal(ended.game.phase,'ended')
  assert.equal(ended.game.event.drawReason,'consent')
  const {frames}=await call(0,'mjreplay',{id,round:1})
  assert.equal(frames.length,2)
  assert.doesNotMatch(JSON.stringify(frames),/privateDraw/)
  for(let i=0;i<humans;i++)await call(i,'mjnext',{id,round:1})
  assert.deepEqual((await current(0)).drawConsent.privateDraw,{enabled:false,revision:0})
  await assert.rejects(set(0,true),e=>e.status===409)
})
