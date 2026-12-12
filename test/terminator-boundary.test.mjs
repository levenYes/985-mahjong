import test from 'node:test'
import assert from 'node:assert/strict'
import {estimate, observation} from '../tools/terminator/boundary.mjs'
import {fixture, settle, example387} from '../tools/terminator/boundary-replay.mjs'

test('普通点胡先按双方立直状态翻牌，再判断整批码是否重洗', () => {
  for (const count of [6,20]) for (const payerReady of [false,true]) for (const winnerReady of [false,true]) {
    const extra = Number(payerReady) + Number(winnerReady)
    for (const wall of [count-1,count,count+1,count+2]) {
      const g = fixture({count,wall,payerReady,winnerReady})
      const result = settle(g,'discard')
      assert.equal(result.extra,extra)
      assert.equal(result.fresh,wall-extra<count)
      assert.equal(result.estimate.fresh,result.fresh)
      assert.equal(result.afterWall,wall-extra-(result.fresh ? 0 : count))
    }
  }
})

test('同一张牌直接放铳或加杠被抢，覆盖付款庄、胡牌庄、第三家庄及无庄码', () => {
  for (const dealer of [0,1,2,3]) for (const count of [0,6,20]) for (const wall of [19,20,21]) {
    const g = fixture({dealer,count,wall,open:true,winnerReady:true})
    const before = structuredClone(g)
    const ron = settle(g,'discard'), rob = settle(g,'addedKan')
    assert.deepEqual(g,before)
    assert.deepEqual(ron.hits,rob.hits)
    assert.equal(rob.fan,ron.fan+2)
    assert.equal(ron.baseCost,ron.fan*2)
    assert.equal(rob.baseCost,rob.fan*6)
    const [payer,winner] = rob.hits
    assert.equal(ron.maCost,2*ron.fan*(dealer===0 ? payer : winner))
    assert.equal(rob.maCost,2*rob.fan*(count+2*payer+(dealer===0 ? -1 : 2)*winner))
  }
})

test('开发 387 的同局反例，七索加杠被抢多付 768 分，旧杠账相同', () => {
  const {ron,rob} = example387()
  assert.deepEqual(ron.hits,[4,4,5,7])
  assert.deepEqual(rob.hits,ron.hits)
  assert.deepEqual([ron.baseCost,ron.maCost,ron.otherCost,ron.net],[18,72,6,-96])
  assert.deepEqual([rob.baseCost,rob.maCost,rob.otherCost,rob.net],[66,792,6,-864])
  assert.equal(ron.net-rob.net,768)
})

test('估算只能使用本座和公开信息，对手暗手、真实码牌和牌序均不可见', () => {
  const g = fixture({wall:21,open:true,winnerReady:true})
  const expected = observation(g,1)
  const forbid = () => { throw Error('读取了不可见信息') }
  for (const p of g.players.slice(1)) Object.defineProperty(p,'hand',{get:forbid})
  for (const k of ['wallKey','dealerMa','results','receivedBySeat','pending']) Object.defineProperty(g,k,{get:forbid})
  g.wall = new Proxy(g.wall,{get:(a,k) => k==='length' ? a.length : forbid()})
  assert.deepEqual(observation(g,1),expected)
  assert.equal(estimate(expected,'addedKan').fresh,false)
  assert.throws(() => estimate({...expected,winner:expected.payer},'discard'))
  assert.throws(() => estimate(expected,'concealedKan'))
})

test('整副 136 张作码时按实际收付反推倍率，庄家自己付给自己不产生损失', () => {
  for (const dealer of [0,1,2,3]) {
    const g = fixture({dealer,count:136,open:true,winnerReady:true})
    for (const kind of ['discard','addedKan']) {
      const r = settle(g,kind)
      assert.equal(r.fresh,true)
      assert.deepEqual(r.hits.slice(dealer).concat(r.hits.slice(0,dealer)),[44,32,32,28])
      assert.equal(r.estimate.total,-r.net/(2*r.fan))
      if (dealer===0) assert.equal(r.estimate.total,kind==='discard'?45:195)
    }
  }
})

test('只改变立直状态，20 张余墙时估算必须切换到整副码分布', () => {
  const g = fixture()
  const before = observation(g,1)
  const after = {...before,winnerReady:true}
  const plain = estimate(before,'discard')
  const ready = estimate(after,'discard')
  assert.equal(plain.total,1+20*10/59)
  assert.equal(ready.total,1+20*8/34)
  assert.notEqual(plain.fresh,ready.fresh)
  assert.equal(settle(fixture({wall:0,winnerReady:true}),'discard').extra,0)
  assert.equal(settle(fixture({wall:1,payerReady:true,winnerReady:true}),'discard').extra,1)
})

test('拒绝不可能的加杠和非法张数，零码只计基础付款', () => {
  const view = observation(fixture({open:true,count:0}),1)
  assert.equal(estimate(view,'discard').total,1)
  assert.equal(estimate(view,'addedKan').total,3)
  assert.throws(() => estimate({...view,payerReady:true},'addedKan'))
  assert.throws(() => estimate({...view,wall:1},'addedKan'))
  assert.throws(() => estimate({...view,seen:Array(34).fill(5)},'discard'))
})
