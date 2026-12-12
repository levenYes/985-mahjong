import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readReplay,mahjongRooms} from '../server/mahjong.mjs'
import {initializeArchives, archiveView} from '../server/replay-storage.mjs'
import hints from '../miniprogram/mahjong/engine/wait-hint.js'
import review from '../tools/player-review/analyze.cjs'
import examples from '../tools/player-review/examples.cjs'

test('本人相对座位为 0，同帧换听，出牌仍算已见',()=>{
  const replay=examples()[0]
  const before=replay.frames.at(-2)
  assert.notEqual(before.viewSeat,0)
  const result=review.analyze(replay)
  assert.equal(result.checked,1)
  const [point]=result.points
  assert.deepEqual([point.frame,point.event,point.drawn],[5,5,'south'])
  assert.deepEqual([point.actual.discard,point.actual.total,point.alternatives[0].discard,point.alternatives[0].total],
    ['south',0,'east',3])
  for(const option of [point.actual,...point.alternatives]){
    const hint=hints.waitHint(before,before.players[0].hand.indexOf(option.discard),false)
    assert.equal(option.total,hint.total)
    assert.deepEqual(option.cards.map(c=>c.tile),hint.cards.map(c=>c.tile))
    assert.equal(option.cards[0].sevenPairs,true)
  }
  assert.deepEqual(point.actual.cards[0].seen,{hand:1,rivers:[0,1,1,1],melds:0,indicators:0})
  assert.equal(point.alternatives[0].cards[0].seen.hand,1)
})

test('同一视角经现有 readReplay 读出，归档前后分析一致',()=>{
  const db=new DatabaseSync(':memory:')
  try {
    initializeArchives(db)
    db.exec('CREATE TABLE mahjong_rooms(updated,data); CREATE TABLE mahjong_frames(room,round,person,version,frame,finished)')
    const replay=examples()[0]
    const end=structuredClone(replay.frames.at(-1))
    end.phase='ended'
    end.event={seat:1,text:'流局'}
    replay.frames.push(end)
    replay.frames.forEach((f,i)=>db.prepare('INSERT INTO mahjong_frames VALUES(?,?,?,?,?,?)')
      .run('demo',1,'local',i,JSON.stringify(f),f.phase==='ended'?1:null))
    const read=()=>review.analyze(readReplay(db,'demo',1,'local'))
    assert.deepEqual(read(),review.analyze(replay))
    assert.ok(archiveView(db,{room:'demo',round:1,person:'local'},70000))
    assert.deepEqual(read(),review.analyze(replay))
  } finally { db.close() }
})

test('暗手、暗杠补值、结算和未来信息不进入对照或导出',()=>{
  const replay=examples()[0], before=replay.frames.at(-2)
  const guard={get(){throw Error('读取了禁用字段')}}
  before.players[1].melds=[Object.defineProperty({kind:'concealedKan'},'tile',guard)]
  const clean=review.analyze(replay)
  for(const f of replay.frames) {
    for(const prop of ['wall','wallProof','names','results']) Object.defineProperty(f,prop,guard)
    for(const p of f.players.slice(1)) {
      Object.defineProperty(p,'hand',guard)
      Object.defineProperty(p,'revealedHand',guard)
    }
  }
  assert.deepEqual(review.analyze(replay),clean)
  const after=replay.frames.at(-1)
  after.players[2].river.push('south')
  replay.frames.push({phase:'ended',round:1,viewSeat:2,eventNumber:6,players:after.players})
  assert.deepEqual(review.analyze(replay).points,clean.points)
  assert.equal(clean.points[0].alternatives[0].total,3)
  assert.equal(clean.points[0].hiddenKans,1)
})

test('桌型只由换牌状态分类，缺失不猜，反向牌例不判错',()=>{
  const samples=examples()
  const unknown=examples()[0]
  unknown.frames.shift()
  const rows=[...samples,unknown].map(review.analyze)
  assert.deepEqual(rows.map(r=>r.table),['solo','mixed','human','unknown'])
  assert.equal(rows[1].points[0].actual.total,3)
  assert.equal(rows[2].points[0].actual.total,1)
  assert.equal(rows[2].points[0].alternatives[0].total,2)
  assert.ok(rows.every(r=>r.partial))
  assert.deepEqual(review.group(rows).map(g=>[g.samples,g.checked,g.points]),Array(4).fill([1,1,1]))
})

test('跳帧、立直、强制摸切、无出牌回执、伪造牌河和非法牌面不给改打建议',()=>{
  for(const change of [
    (f,a)=>a.eventNumber++,
    (f,a)=>{a.event.text='立直';a.players[0].riichi=true},
    (f,a)=>{f.players[0].riichi=a.players[0].riichi=true},
    (f,a)=>a.players[0].hand.pop(),
    (f,a)=>a.players[0].river.pop(),
    f=>f.players[2].river.push('east'),
    f=>f.players[0].hand[1]='bad',
    (f,a,list)=>list.pop(),
  ]){
    const {frames}=examples()[0]
    change(frames.at(-2),frames.at(-1),frames)
    const result=review.analyze({frames})
    assert.equal(result.checked,0)
    assert.equal(result.points.length,0)
    assert.equal(result.skipped,1)
  }
  const {frames}=examples()[0]
  frames.splice(-1,0,structuredClone(frames.at(-2)))
  assert.equal(review.analyze({frames}).checked,1)
  assert.equal(review.analyze({frames}).skipped,0)
})

test('拒绝跨局、混合视角、川麻和空输入',()=>{
  for(const delta of [{round:2},{viewSeat:3},{variant:'sichuan'}]){
    const replay=examples()[0]
    Object.assign(replay.frames.at(-1),delta)
    assert.throws(()=>review.analyze(replay))
  }
  assert.throws(()=>review.analyze({frames:[]}))
})

test('内存房间真实记录一轮换牌与出牌，mjreplay 本人视角可直接分析',t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE player_profiles(person,avatar)')
  const rooms=mahjongRooms({db,availableNumber:()=>'12',
    one:(sql,...args)=>db.prepare(sql).get(...args),
    all:(sql,...args)=>db.prepare(sql).all(...args),
    run:(sql,...args)=>db.prepare(sql).run(...args),
    fail:message=>{throw Error(message)}})
  const call=(i,action,args={})=>rooms.handle(action,{id:'seat'+i,name:'seat'+i},args,Date.UTC(2026,11,12))
  const {id,number}=call(0,'mjcreate').room
  for(const i of [1,2,3]) call(i,'mjjoin',{number})
  for(const i of [0,1,2,3]) call(i,'mjready',{id})
  const current=i=>call(i,'mjcurrent').room
  const dealer=call(0,'mjstart',{id,version:current(0).version}).room.game.dealer
  for(const i of [0,1,2,3]){
    const hand=current(i).game.players[0].hand
    const indices=['m','p','s','honors'].map(s=>hand.flatMap((t,j)=>
      (t.length===2?t[1]:'honors')===s?[j]:[])).find(a=>a.length>=3).slice(0,3)
    call(i,'mjexchange',{id,round:1,indices})
  }
  call(dealer,'mjturn',{id,version:current(dealer).version,kind:'discard',index:13})
  const {proposal}=call(0,'mjdrawrequest',{id,round:1,revision:0}).room.drawConsent
  for(const i of [1,2,3]) call(i,'mjdrawvote',{id,round:1,proposal,agree:true})
  const result=review.analyze(call(dealer,'mjreplay',{id,round:1}))
  assert.deepEqual([result.table,result.checked,result.skipped,result.partial],['human',1,0,false])
})

test('可见副露三张、指示牌与打出后手牌逐项核对',()=>{
  const replay=examples()[0]
  const f=replay.frames.at(-2)
  for(const p of f.players) p.river=[]
  f.players[1].melds=[{kind:'pon',tile:'east'}]
  f.indicators=['south']
  const [point]=review.analyze(replay).points
  assert.equal(point.actual.cards[0].seen.melds,3)
  assert.equal(point.alternatives[0].cards[0].seen.indicators,1)
  assert.equal(point.alternatives[0].total,2)
  assert.deepEqual(point.actual.hand,replay.frames.at(-1).players[0].hand)
  assert.equal(point.alternatives[0].hand.at(-1),'south')
  assert.ok(!point.alternatives[0].hand.includes('east'))
})

test('留给策略的快照只含本人回合的可见字段，无引用回写',()=>{
  const f=examples()[0].frames.at(-2)
  f.results=['secret']
  f.wallProof={secret:1}
  f.players[1].hand=['secret']
  f.players[2].melds=[{kind:'concealedKan',tile:'secret'},{kind:'pon',tile:'west',other:'secret'}]
  const v=review.decisionView(f)
  assert.equal(JSON.stringify(v).includes('secret'),false)
  assert.deepEqual(v.players[2].melds,[{kind:'pon',tile:'west'}])
  v.players[0].hand.pop()
  assert.equal(f.players[0].hand.length,14)
  assert.equal(review.decisionView({...f,phase:'ended'}),null)
  assert.equal(review.decisionView({...f,actor:2}),null)
  assert.equal(review.decisionView({...f,variant:'sichuan'}),null)
})

test('同数听口不算差异，缺明牌信息不伪造未见数',()=>{
  const replay=examples()[0]
  const before=replay.frames.at(-2)
  for(const p of before.players) p.river=[]
  const equal=review.analyze(replay)
  assert.equal(equal.checked,1)
  assert.deepEqual(equal.points,[])
  delete before.indicators
  assert.equal(review.analyze(replay).checked,0)
})
