// node tools/terminator/boundary-replay.mjs
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import game from '../../miniprogram/mahjong/engine/table.js'
import tiles from '../../miniprogram/mahjong/engine/tiles.js'
import fair from '../../miniprogram/mahjong/fair/protocol.js'
import {observation,estimate,shares} from './boundary.mjs'

// Synthetic settlement fixture, not a claim about the preceding play. Allocate
// every physical copy once. Only the nominated opponent elects to win.
export function fixture({dealer=3,count=20,wall=20,open=false,payerReady=false,winnerReady=false}={}) {
  assert.ok(!open || !payerReady)
  const g = game.newRound(null,count,{dealer,key:fair.hash(['985-boundary',1])})
  Object.assign(g,{turn:0,phase:'turn',drawn:'7s',indicators:['9p']})
  const [payer,winner] = g.players
  payer.hand = tiles.parseCompactTiles(open ? '1122p 3344m 55s 7s' : '1122p 3344m 5566s E 7s')
  if (open) payer.melds = [{kind:'pon',tile:'7s'}]
  winner.hand = tiles.parseCompactTiles('123456789m 68s NN')
  Object.assign(payer,{riichi:payerReady,sinceRiichi:1})
  Object.assign(winner,{riichi:winnerReady,sinceRiichi:1})
  const rest = fair.wall(g.wallKey)
  for (const t of [...payer.hand,...winner.hand,...g.indicators,...payer.melds.flatMap(tiles.physicalTilesForMeld)]) {
    assert.ok(rest.includes(t))
    rest.splice(rest.indexOf(t),1)
  }
  for (const p of g.players.slice(2)) p.hand = rest.splice(0,13)
  assert.ok(Number.isInteger(wall) && wall>=0 && wall<=rest.length)
  g.wall = rest.splice(0,wall)
  rest.forEach((t,i) => g.players[i%4].river.push(t))
  g.discards = rest.length + Number(open)
  return g
}

// The estimate is made before the action. Only the ledger check below uses
// actual extra indicators, actual hit seats and the winner's settled fan.
export function settle(initial,kind) {
  const view = observation(initial,1)
  const forecast = estimate(view,kind)
  const g = structuredClone(initial)
  game.takeTurn(g,{kind,tile:'7s'})
  game.respond(g,'win',1)
  while (g.pending) game.respond(g,'pass')
  assert.equal(g.phase,'ended')
  assert.equal(g.results.length,1)
  const w = g.results[0]
  assert.deepEqual(w.payers,[0])
  assert.equal(w.liability?.reason,kind==='addedKan' ? 'rob' : undefined)
  assert.deepEqual(g.kongPayments,initial.kongPayments)
  assert.equal(g.players.reduce((s,p)=>s+p.score,0),0)
  const hits = [0,0,0,0]
  for (const card of g.dealerMa?.cards ?? []) hits[card.seat]++
  const fan = w.result.totalFan, unit = 2*fan
  const baseCost = w.result.totalIncome
  const kongMa = g.dealerMa?.kongDelta[0] ?? 0
  const maCost = kongMa - (g.dealerMa?.delta[0] ?? 0)
  const kongCost = initial.kongPayments.reduce((cost,{to,payers,amount}) =>
    cost + amount * (Number(payers.includes(0)) - (to===0 ? payers.length : 0)),0)
  const otherCost = kongCost-kongMa
  const net = g.players[0].score-g.openingScores[0]
  const actual = shares(view,kind,hits)
  assert.equal(baseCost,unit*actual.base)
  assert.equal(maCost,unit*actual.ma)
  assert.equal(net,-baseCost-maCost-otherCost)
  const fresh = g.dealerMa?.fresh ?? false
  assert.equal(forecast.extra,w.extra.length)
  assert.equal(forecast.fresh,fresh)
  return {estimate:forecast,extra:w.extra.length,fresh,afterWall:g.wall.length,hits,fan,baseCost,maCost,otherCost,net}
}

// Reproduce the two known development decisions with a fixed script. No
// research policy is needed and later policy tuning cannot change the script.
export function example387() {
  const g = game.newRound(null,20,{key:fair.hash(['985-terminator-v1','dev',387])})
  game.exchangeAll(g,g.players.map(p=>game.suggestExchange(p.hand)))
  for (let step=1; step<61; step++) {
    if (step===42 || step===46) {
      assert.equal(g.turn,0)
      game.takeTurn(g,{kind:'discard',tile:step===42?'6s':'2s'})
    } else game.autoStep(g)
  }
  assert.equal(g.turn,0)
  assert.equal(g.drawn,'7s')
  return {ron:settle(g,'discard'),rob:settle(g,'addedKan')}
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const boundary = []
  for (const wall of [19,20,21,22]) for (const payerReady of [false,true]) for (const winnerReady of [false,true]) {
    const flags = {wall,payerReady,winnerReady}
    const {extra,fresh,afterWall,estimate} = settle(fixture(flags),'discard')
    boundary.push({...flags,extra,fresh,afterWall,expectedShares:estimate.total})
  }
  console.log(JSON.stringify({boundary,dev387:example387()},null,2))
}
