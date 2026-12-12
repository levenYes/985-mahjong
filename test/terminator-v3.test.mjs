import test from 'node:test'
import assert from 'node:assert/strict'
import game from '../miniprogram/mahjong/engine/table.js'
import {deal, play} from '../tools/terminator/experiment.mjs'
import {compareActions, strategyName} from '../tools/terminator/strategy.mjs'

const id='terminator-v3'
function position(index,step,split='confirm') {
  const g=deal(index,split)
  for(let i=1;i<step;i++) game.autoStep(g)
  return g
}
function decide(g,policy=id) {
  return compareActions(g,game.actor(g),game.turnOptions(g),false,policy)
}

test('第三版显式选择，原对照组与四参数默认不变，新牌组可复现',()=>{
  assert.equal(strategyName(id),'麻将终结者')
  const g=position(71,63,'dev')
  assert.equal(decide(g,'terminator').selected.kind,'riichi')
  assert.deepEqual(decide(g),decide(g,'terminator-v2'))
  assert.deepEqual(compareActions(g,1,game.turnOptions(g),false),decide(g,'classic'))
  const trial=deal(20000,'trial')
  for(const split of ['dev','eval','confirm']) assert.notDeepEqual(trial.wall,deal(20000,split).wall)
  assert.deepEqual(trial,deal(20000,'trial'))
})

for(const [index,step,prior,proposed,draws] of [[7412,59,'8s','5m',16],[7348,33,'1m','8p',12]]) {
  test('第三版挡住一向听进张归零，第二版原动作不变 '+index,()=>{
    const g=position(index,step)
    const snapshot=structuredClone(g)
    const old=decide(g,'terminator-v2')
    assert.equal(old.selected.tile,proposed)
    const next=decide(g)
    assert.deepEqual(next.selected,{kind:'discard',tile:prior})
    assert.deepEqual(next.selected,old.classic)
    assert.equal(next.review.reason,'protect-draws')
    assert.deepEqual(next.review.draws,[draws,0])
    assert.equal(next.review.rejected,proposed)
    assert.deepEqual(g,snapshot)
    const replay=play(deal(index,'confirm'),id,0)
    assert.deepEqual(replay.protection.review,next.review)
    assert.equal(replay.protection.step,step)
    assert.deepEqual(decide(g,'terminator-v2'),old)
  })
}

test('不读取他人手牌、牌山、底码或未来结算，响应和可胡均沿用原动作',()=>{
  const g=position(7412,59), turn=game.turnOptions(g)
  const expected=decide(g)
  const deny=()=>{throw Error('不可见')}
  g.wall=new Proxy(g.wall,{get(a,k){return k==='length'?a.length:deny()}})
  for(const p of g.players.slice(1)) Object.defineProperty(p,'hand',{get:deny})
  for(const key of ['results','dealerMa','wallKey','receivedBySeat']) Object.defineProperty(g,key,{get:deny})
  assert.deepEqual(compareActions(g,0,turn,false,id),expected)
  assert.equal(compareActions(g,0,[{kind:'win'}],false,id).selected.kind,'win')
  assert.equal(compareActions(g,0,[{kind:'pass'}],true,id).selected.kind,'pass')
})

test('旧牌例从头分座独立开局，与共享前缀的三策略对照逐项一致',async()=>{
  const {trialDeal,trialReport}=await import('../tools/terminator/guard-trial.mjs')
  const rows=[7412,7348].map(index=>trialDeal(index,'confirm'))
  for(const {index,seats} of rows) {
    const initial=deal(index,'confirm')
    for(const [seat,row] of seats.entries()) {
      for(const [k,policy] of [['classic','classic'],['v2','terminator-v2'],['v3',id]]) {
        assert.deepEqual(row[k],play(initial,policy,seat).outcomes[seat])
      }
    }
  }
  const report=trialReport(rows)
  assert.equal(report.vsSecond.pairs,8)
  assert.deepEqual(report.changes.filter(r=>!r.seat).map(r=>r.draws),[16,12])
  assert.throws(()=>trialReport([...rows,rows[0]]))
  assert.throws(()=>trialReport([rows[0],{...rows[1],split:'dev'}]))
})

test('首次偏离经典的动作相同，较晚才改变防守仍计为分歧',async()=>{
  const {trialDeal,trialReport}=await import('../tools/terminator/guard-trial.mjs')
  const row=trialDeal(47)
  const path=row.seats[3]
  assert.equal(path.second,33)
  assert.equal(path.third,33)
  assert.deepEqual(path.guard,{step:58,kept:'5m',rejected:'2p',draws:14})
  const change=trialReport([row]).changes.find(c=>c.seat===3)
  assert.equal(change.delta,14)
  assert.equal(change.withoutMa,0)
})

test('不足一圈或已进听的候选沿用原防守，两边都没有进张时不强攻',async()=>{
  const {protectDraws}=await import('../tools/terminator/protect.mjs')
  const g=position(7412,59)
  const old=decide(g,'terminator-v2')
  assert.equal(protectDraws({...g,wall:{length:3}},0,old),old)
  const ready={...old,review:{...old.review,next:{generic:0}}}
  assert.equal(protectDraws(g,0,ready),ready)
  // Repeat the zero-draw candidate on both sides to isolate the condition.
  const empty={...old,classic:old.selected}
  assert.equal(protectDraws(g,0,empty),empty)
})
