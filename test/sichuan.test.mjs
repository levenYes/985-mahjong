import test from 'node:test'
import assert from 'node:assert/strict'
import rules from '../miniprogram/mahjong/sichuan.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'
import {localTable} from './local-room.mjs'

const sc=await rules.load()
const hand=tiles.parseCompactTiles
const start=(i=0)=>sc.newRound(null,5,{key:String(i),dealer:0})
const winning='123456789m 34566p'
function fixture(version=2) {
  const g=sc.newRound(null,version===2?7:4,{key:'opening',dealer:0,bloodVersion:version})
  g.phase='dingque'
  g.players.forEach((p,i)=>{
    p.hand=hand(i===0?winning:'123456789s 1234m')
    sc.chooseSuit(g,i,'s')
  })
  return g
}
test('庄家定缺后直接胡为天胡，暗杠后补牌不算天胡，旧桌仍按原番数',()=>{
  for(const version of [1,2]){
    const g=fixture(version)
    sc.takeTurn(g,{kind:'win',tile:g.drawn})
    const {result}=g.results[0]
    assert.equal(result.qualifications[0].label,version===2?'天胡':'平胡')
    assert.equal(result.totalIncome,version===2?384:6)
  }
  const g=fixture()
  g.players[0].hand=hand('1111m 345678m 2345p')
  g.wall.push('5p')
  sc.takeTurn(g,{kind:'concealedKan',tile:'1m'})
  sc.takeTurn(g,{kind:'win',tile:'5p'})
  assert.equal(g.results[0].result.qualifications[0].label,'平胡')
  assert.deepEqual(g.results[0].result.bonuses.map(b=>b.label),['门清','1根','自摸','杠上花'])
})
test('闲家首次自摸算地胡，其他人先碰、杠、胡不影响，也不向已胡者收分',()=>{
  for(const action of ['pon','openKan']){
    const g=fixture()
    g.players[0].hand=hand('123456789m 34569p')
    g.players[1].hand=hand('999p 11224778m 15p')
    g.players[2].hand=hand('123456789m 2345p')
    g.players[3].hand=hand('123678p 3456m 888p')
    g.wall=action==='openKan'?['6m','7m','2p']:['6m','7m']
    sc.takeTurn(g,{kind:'discard',tile:'9p'})
    sc.respond(g,action,1)
    sc.takeTurn(g,{kind:'discard',tile:'5p'})
    sc.respond(g,'win',2)
    assert.equal(g.results[0].result.qualifications[0].label,'平胡')
    assert.equal(g.turn,3)
    assert.equal(g.players[3].draws,1)
    const restored=JSON.parse(JSON.stringify(g))
    sc.takeTurn(restored,{kind:'win',tile:'6m'})
    const w=restored.results[1]
    assert.equal(w.result.qualifications[0].label,'地胡')
    assert.deepEqual(w.payers,[0,1])
    assert.equal(w.result.totalIncome,256)
  }
})
test('闲家第二次摸牌不算地胡，缺门未清也不能天胡地胡',()=>{
  const g=fixture()
  g.players[0].missing='m'
  assert.ok(!sc.turnOptions(g).some(o=>o.kind==='win'))
  g.players[0].missing='s'
  g.players[1].hand=hand('123456789m 3456p')
  g.wall=['1s','2s','3s','4s','6p','7p']
  sc.takeTurn(g,{kind:'discard',tile:'9m'})
  assert.equal(g.turn,1)
  assert.ok(!sc.turnOptions(g).some(o=>o.kind==='win'))
  for(let i=0;i<4;i++)sc.takeTurn(g,{kind:'discard',tile:g.drawn})
  assert.equal(g.players[1].draws,2)
  sc.takeTurn(g,{kind:'win',tile:'6p'})
  assert.equal(g.results[0].result.qualifications[0].label,'平胡')
})
test('门清和中张独立叠加，暗杠保门清，七对不重复加，四杠独立计十八罗汉',()=>{
  const result=(tiles,melds=[])=>sc.score({missing:'s',melds},hand(tiles),5)
  const labels=(...args)=>result(...args).bonuses.map(b=>b.label)
  assert.deepEqual(labels('234567m 34567855p'),['门清','中张'])
  assert.deepEqual(labels('223344m 55667788p'),['中张'])
  assert.deepEqual(labels('222244m 55667788p'),['中张'])
  for(const kind of ['pon','openKan','addedKan','concealedKan']){
    const concealed=kind==='concealedKan'
    const melds=[{kind,tile:'9p'}]
    assert.deepEqual(labels('234567m 34555p',melds),[...(concealed?['门清']:[]),...(kind==='pon'?[]:['1根'])])
    melds[0].tile='8p'
    assert.ok(labels('234567m 34555p',melds).includes('中张'))
  }
  const four=['1m','3m','6p','8p'].map((tile,i)=>({tile,kind:i?'concealedKan':'openKan'}))
  const w=result('55m',four)
  assert.equal(w.qualifications[0].label,'十八罗汉')
  assert.equal(w.rawFan,6)
  assert.equal(w.pointsPerPayer,32)
  assert.deepEqual(w.bonuses,[])
  four[0].kind='pon'
  assert.equal(result('55m',four).qualifications[0].label,'金钩钓')
})
function choose(g) {
  sc.exchangeAll(g,g.players.map(p=>sc.suggestExchange(p.hand)))
  assert.equal(g.phase,'dingque')
  for (let seat=0;seat<4;seat++) sc.chooseSuit(g,seat,sc.suggestSuit(g.players[seat].hand))
}
test('四川血战：108 张、同门换三张、定缺优先、机器人从开局打到结算',()=>{
  assert.equal(sc.validExchange(['1m','9s','1p']),false)
  let continued=false,draws=0
  for(let i=0;i<36;i++){
    const g=start(i)
    assert.equal(g.wall.length,55)
    choose(g)
    let steps=0
    while(g.phase!=='ended'){
      assert.ok(++steps<400)
      const actor=sc.actor(g)
      assert.ok(!g.players[actor].won)
      const before=g.players.map(p=>p.won?p.score:null)
      sc.autoStep(g,actor)
      if(g.results.length && g.phase!=='ended')continued=true
      if(g.phase!=='ended')before.forEach((v,i)=>{if(v!==null)assert.equal(g.players[i].score,v)})
      assert.equal(g.players.reduce((n,p)=>n+p.score,0),0)
    }
    if(!g.wall.length)draws++
    assert.ok(!g.wall.length || g.results.length===3)
    assert.equal(new Set(g.results.map(w=>w.seat)).size,g.results.length)
    const all=g.wall.concat(g.players.flatMap(p=>p.hand.concat(p.river,p.melds.flatMap(m=>Array(m.kind==='pon'?3:4).fill(m.tile)))))
    assert.deepEqual(tiles.countsFromTiles(all).slice(0,27),Array(27).fill(4))
  }
  assert.ok(continued)
  assert.ok(draws)
})
test('四川血战：定缺禁出其他门，先胡两家后后两家继续，一炮多响共用同一张牌',()=>{
  const g=start()
  choose(g)
  for(const p of g.players)p.missing='s'
  g.players[0].hand=hand('123456789m 1234p 1s')
  assert.throws(()=>sc.takeTurn(g,{kind:'discard',tile:'4p'}),/定缺/)
  g.players[0].hand=hand('123456789m 12345p')
  g.players[1].hand=hand('112233m 667788p 5p')
  g.players[2].hand=hand('445566m 112233p 5p')
  g.players[3].hand=hand('123456789s 3456p')
  sc.takeTurn(g,{kind:'discard',tile:'5p'})
  assert.deepEqual(sc.activeResponses(g).map(r=>r.seat),[1,2])
  sc.respond(g,'win',2)
  sc.respond(g,'win',1)
  assert.equal(g.turn,3)
  assert.equal(g.phase,'turn')
  assert.deepEqual(g.results.map(w=>w.seat),[1,2])
  assert.deepEqual(g.players.map(p=>p.score),[-8,4,4,0])
})

import verify from '../miniprogram/mahjong/fair/verify.js'
import tree from '../miniprogram/mahjong/fair/wall-tree.js'
const picks=p=>{
  const indices=[]
  for (const t of sc.suggestExchange(p.hand)) indices.push(p.hand.findIndex((tile,i)=>tile===t&&!indices.includes(i)))
  return indices
}
test('两种房间共存，四人独立定缺、重连、逐张验牌、结算复算、本人回放与续桌',async t=>{
  const h=await localTable(t)
  const clients=Array.from({length:5},()=>h.device())
  await Promise.all(clients.map(c=>c.boot()))
  const call=(i,action,args)=>clients[i].page.call(action,args)
  const seats=[0,1,2,3],variant='sichuan'
  for(const cap of [3,4,8,'6',5.5])await assert.rejects(call(0,'mjcreate',{variant,cap,bloodVersion:2}),/封顶/)
  const {room:{id,number}}=await call(0,'mjcreate',{variant,cap:7,roundLimit:4,bloodVersion:2})
  const state=async i=>(await call(i,'mjstate',{id})).room
  const old=(await call(4,'mjsolo')).room
  assert.equal(old.game.wallCount,83)
  assert.equal(old.game.variant,undefined)
  await assert.rejects(call(1,'mjjoin',{number}),/更新小程序/)
  await assert.rejects(call(1,'mjjoin',{number,supportsSichuan:true}),/更新小程序/)
  await assert.rejects(call(1,'mjjoin',{number,supportsSichuan:true,bloodVersion:2}),/更新小程序/)
  for (const i of seats.slice(1))assert.equal((await call(i,'mjjoin',{number,supportsSichuan:true,bloodVersion:2,supportsHighCaps:true})).room.variant,variant)
  for (const i of seats)await call(i,'mjready',{id})
  await call(0,'mjstart',{id,version:(await state(0)).version})
  for (let round=1;round<=4;round++){
    const records=[]
    function observe(g,i){
      const {header,index}=g.wallProof
      const record=records[i]??={lock:verify.fingerprint(header),opened:true,observed:{},seat:i}
      assert.equal(g.cap,7)
      assert.equal(header.bloodVersion,2)
      assert.equal(g.bloodVersion,2)
      assert.notEqual(verify.fingerprint({...header,bloodVersion:undefined}),record.lock)
      record.observed[index]=verify.stateDigest(g,i,false)
      record.high=index
      const p=tree.position(g)
      if(p)assert.ok(tree.check(header.wallHash,p.start,p.tiles,g.wallWitness,p.deal,108))
      if(g.phase!=='ended'){
        assert.ok(g.results.every(w=>!w.concealed))
        assert.ok(g.players.slice(1).every(p=>!p.hand&&!p.revealedHand))
      }
    }
    for(const i of seats){
      const g=(await state(i)).game
      observe(g,i)
      await call(i,'mjexchange',{id,round,indices:picks(g.players[0])})
    }
    for(const i of seats){
      const g=(await state(i)).game
      assert.equal(g.phase,'dingque')
      assert.ok(g.players.every(p=>p.missing===null))
      observe(g,i)
      await call(i,'mjdingque',{id,round,suit:sc.suggestSuit(g.players[0].hand)})
      await assert.rejects(call(i,'mjdingque',{id,round,suit:'s'}))
    }
    await h.restart()
    for(let n=0;;n++){
      assert.ok(n<300)
      const rooms=await Promise.all(seats.map(state))
      rooms.forEach(({game},i)=>observe(game,i))
      if(rooms[0].game.phase==='ended'){
        for(const i of seats){
          const g=rooms[i].game
          assert.ok(verify.verify(records[i],g)>20)
          const bad=structuredClone(g)
          assert.throws(()=>verify.verify(records[i],{...g,bloodVersion:1}),/计番版本/)
          bad.players[0].score++
          assert.throws(()=>verify.verify(records[i],bad),/终局/)
          const {frames}=await call(i,'mjreplay',{id,round})
          assert.ok(frames.some(f=>f.phase==='dingque'))
          assert.equal(frames.at(-1).viewSeat,i)
          const hands=verify.replayHands(frames,id,round)
          assert.deepEqual(hands.at(-1),g.players.map(p=>p.revealedHand))
          for(const [n,frame] of frames.entries())assert.deepEqual(hands[n][0],frame.players[0].hand)
          const history=(await call(i,'mjmatches',{byRound:true})).items[0]
          assert.equal(history.variant,variant)
          assert.equal(history.bloodVersion,2)
        }
        break
      }
      const i=rooms.findIndex(r=>r.game.actor===0)
      const {game:g,version}=rooms[i],p=g.players[0]
      const move=g.options[0] || {kind:'discard',index:p.hand.findIndex(t=>sc.mustDiscard(p,t))}
      await call(i,g.pending?'mjrespond':'mjturn',{id,version,...move})
    }
    if(round<4) for(const i of seats) await call(i,'mjnext',{id,round})
  }
  let next
  for(const i of seats)next=(await call(i,'mjrematch',{id})).room
  assert.equal(next.game.cap,7)
  assert.equal(next.game.bloodVersion,2)
  assert.equal(next.game.variant,variant)
  assert.equal(next.game.phase,'exchange')
  assert.equal((await call(4,'mjstate',{id:old.id})).room.game.variant,undefined)
})

import bills from '../miniprogram/mahjong/pages/table/round-bills.js'
import hints from '../miniprogram/mahjong/engine/wait-hint.js'
test('点胡、自摸、龙七对、封顶和听牌提示只采用川麻规则',()=>{
  const g=start()
  choose(g)
  const p=g.players[0]
  p.missing='s'
  const plain=hand('123456789m 34566p')
  assert.equal(sc.score(p,plain,3,{legacy:true}).pointsPerPayer,1)
  assert.equal(sc.score(p,plain,3).pointsPerPayer,2)
  assert.equal(sc.score(p,plain,3,{self:true}).pointsPerPayer,4)
  assert.equal(sc.score(p,hand('11112233445566m'),3).pointsPerPayer,8)
  assert.equal(sc.score(p,hand('11112233445566m'),5).pointsPerPayer,32)
  p.hand=plain.slice(0,-1)
  g.actor=2
  const hint=hints.waitHint(g,-1)
  assert.match(hint.cards.find(c=>c.tile==='6p').fan,/自摸2番.*点胡1番/)
  g.dealer=1
  assert.match(hints.waitHint(g,-1).cards.find(c=>c.tile==='6p').fan,/自摸5番.*点胡1番/)
  assert.ok(hint.cards.every(c=>!c.tile.endsWith('s')))
  p.won=true
  assert.equal(hints.waitHint(g,-1),null)
})
test('牌墙摸完查花猪、查大叫、退税，逐笔账单与实际净分相符',()=>{
  const g=start()
  choose(g)
  const [a,b,c,d]=g.players
  for(const p of g.players)p.missing='s'
  g.wall=[]
  g.names=['甲','乙','丙','丁']
  a.hand=hand('123558m 234577p 12s')
  b.hand=hand('13579m 24789p')
  b.melds=[{kind:'concealedKan',tile:'6p'}]
  c.hand=hand('123456789m 3455p')
  d.won=true
  g.kongPayments=[{kind:'concealedKan',to:1,payers:[0,2,3],amount:2}]
  g.players.forEach((p,i)=>p.score=[-2,6,-2,-2][i])
  sc.takeTurn(g,{kind:'discard',tile:'1s'})
  assert.equal(g.phase,'ended')
  assert.deepEqual(g.adjustments.map(a=>a.label),['查花猪','查花猪','查花猪','查大叫','退税','退税','退税'])
  assert.deepEqual(g.players.map(p=>p.score),[-96,30,34,32])
  const rows=bills.roundBills(g)
  assert.ok(rows.every(row=>!row.summary.includes('其他已记分')))
  assert.match(rows[1].summary,/退税 -6/)
})
test('加杠遇抢杠只结算胡分，保留原碰牌，牌河记被抢的第四张',()=>{
  const g=start()
  choose(g)
  for (const p of g.players)p.missing='s'
  g.players[0].hand=hand('123456m 12789p')
  g.players[0].melds=[{kind:'pon',tile:'1p'}]
  g.drawn='1p'
  g.players[1].hand=hand('123456789m 2355p')
  g.players[2].hand=g.players[3].hand=hand('1234567s 234567m')
  sc.takeTurn(g,{kind:'addedKan',tile:'1p'})
  assert.equal(g.phase,'rob')
  sc.respond(g,'win',1)
  assert.equal(g.players[0].melds[0].kind,'pon')
  assert.deepEqual(g.players[0].river,['1p'])
  assert.equal(g.kongPayments.length,0)
  assert.deepEqual(g.players.map(p=>p.score),[-4,4,0,0])
})

test('过胡后同番不能再接炮，摸牌后解除',()=>{
  const g=start()
  choose(g)
  g.players.forEach(p=>p.missing='s')
  g.players[0].hand=hand('1356789m 1223489p')
  g.players[1].hand=hand('123456789m 6789p')
  g.players[2].hand=hand('123456789m 2355p')
  g.players[3].hand=hand('123456789s 6789p')
  g.wall=['1p','2s','3s']
  sc.takeTurn(g,{kind:'discard',tile:'1p'})
  assert.ok(sc.activeResponses(g).some(o=>o.seat===2&&o.options.includes('win')))
  sc.respond(g,'pass',2)
  assert.equal(g.players[2].passed,1)
  sc.takeTurn(g,{kind:'discard',tile:'1p'})
  assert.equal(g.turn,2)
  assert.equal(g.players[2].passed,-1)
})
