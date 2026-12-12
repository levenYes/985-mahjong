import test from 'node:test'
import assert from 'node:assert/strict'
import game from '../miniprogram/mahjong/engine/table.js'
import fair from '../miniprogram/mahjong/fair/protocol.js'
import {compareActions} from '../tools/terminator/strategy.mjs'
import {opening, compareDeal, complete, summarize, policy} from '../tools/terminator/independent.mjs'

const second = policy(compareActions,'terminator-v2')
const third = policy(compareActions,'terminator-v3')

test('独立起局使用第四轮专用牌组，拒绝主评测编号', () => {
  const g = opening(50000)
  assert.equal(g.wallKey,fair.hash(['985-terminator-v4','fourth',50000]))
  assert.equal(g.dealerMaCount,20)
  assert.equal(g.phase,'turn')
  assert.deepEqual(opening(50000),g)
  assert.throws(()=>opening(32767))
})

test('首次偏离经典后仍能发现更晚的分歧，四座单独从头运行得到相同结果', () => {
  const initial = game.newRound(null,20,{key:fair.hash(['985-terminator-v3','trial',47])})
  game.exchangeAll(initial,initial.players.map(p=>game.suggestExchange(p.hand)))
  const before = structuredClone(initial)
  const {seats} = compareDeal(initial,second,third)
  assert.equal(seats[3].fork,33)
  assert.equal(seats[3].change.step,58)
  assert.equal(seats[3].right.net-seats[3].left.net,14)
  for (const [seat,row] of seats.entries()) {
    assert.deepEqual(row.left,complete(initial,seat,second).score)
    assert.deepEqual(row.right,complete(initial,seat,third).score)
  }
  assert.deepEqual(initial,before)
})

test('三版对自身不产生分差，旧引擎从头运行仍给出相同基准', () => {
  const g = opening(50001)
  const row = compareDeal(g,third,third)
  while (g.phase!=='ended') game.autoStep(g)
  assert.deepEqual(row.seats.map(s=>s.classic.net),g.players.map(p=>p.score))
  for (const r of row.seats) {
    assert.deepEqual(r.left,r.right)
    assert.equal(r.change,undefined)
  }
})

function synthetic(index) {
  const score = {net:0,withoutMa:0,win:0,dealIn:0,riichi:0}
  return {index,dealer:0,seats:Array.from({length:4},()=>({classic:{...score},left:{...score},right:{...score}}))}
}

test('四座只算一副，独立样本是牌副，拒绝漏副、重号、缺座和无分歧的漂移', () => {
  const rows = [synthetic(40000),synthetic(40001)]
  for (const seat of [0,1]) {
    const s = rows[1].seats[seat]
    s.fork = 4
    s.change = {step:4,left:{kind:'discard',tile:'1m'},right:{kind:'discard',tile:'2m'}}
    s.right.net = 4
  }
  const report = summarize(rows,40000,2)
  assert.equal(report.changedSeats,2)
  assert.equal(report.changedDeals,1)
  assert.equal(report.deltas.net.mean,1)
  assert.deepEqual(report.deltas.net.ci95,[-0.96,2.96])
  assert.equal(report.deltas.ma.sum,8)
  assert.throws(()=>summarize(rows,40000,3))
  assert.throws(()=>summarize([rows[0],rows[0]],40000,2))
  for (const breakRow of [r=>r.seats.pop(), r=>r.seats[2].left.net++,
    r=>{ r.seats[0].change.step=2 }, r=>r.seats[0].classic.net++]) {
    const copy = structuredClone(rows)
    breakRow(copy[1])
    assert.throws(()=>summarize(copy,40000,2))
  }
})

test('对经典的差额单独复核，两版同时改打且分数一致也计入各自相对经典的结果', () => {
  const rows = [synthetic(40000),synthetic(40001)]
  for (const s of rows[0].seats.slice(0,2)) {
    s.fork=7
    s.left.net=s.right.net=4
  }
  const r=summarize(rows,40000,2)
  assert.equal(r.changedSeats,0)
  assert.equal(r.deltas.net.sum,0)
  assert.equal(r.leftVsClassic.mean,1)
  assert.equal(r.rightVsClassic.mean,1)
  assert.deepEqual(r.rightVsClassic.ci95,[-0.96,2.96])
})
