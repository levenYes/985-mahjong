import assert from 'node:assert/strict'
import {peakDelta} from '../../server/mahjong-peak.mjs'
import game from '../../miniprogram/mahjong/engine/table.js'
import payments from '../../miniprogram/mahjong/engine/ma-payments.js'
import fair from '../../miniprogram/mahjong/fair/protocol.js'
import tiles from '../../miniprogram/mahjong/engine/tiles.js'

const seats = [0,1,2,3]
const full = tiles.TILE_IDS.flatMap(t=>[t,t,t,t])
const sum = xs => xs.reduce((a,b)=>a+b,0)
const honors = ['east','south','west','north','red','green','white']
function hit(tile,dealer) {
  const offset = honors.includes(tile) ? honors.indexOf(tile) : Number(tile[0])-1
  return (dealer+offset)%4
}

export function seedKey(index) {
  assert.ok(Number.isSafeInteger(index) && index>=0)
  return fair.hash(['peak-audit-v1',index])
}

// Only seat 0 changes its exchange. Pick the first legal triple in hand
// order, using no wall, opponent information or future result.
function firstLegal(hand) {
  for (let i=0;i<hand.length-2;i++)
    for (let j=i+1;j<hand.length-1;j++)
      for (let k=j+1;k<hand.length;k++) {
        const pick = [hand[i],hand[j],hand[k]]
        if (game.validExchange(pick)) return pick
      }
  throw Error('无合法换牌')
}

export function play(key,alternate=false) {
  const g = game.newRound(null,20,{key})
  const picks = g.players.map((p,i)=>alternate && i===0 ? firstLegal(p.hand) : game.suggestExchange(p.hand))
  game.exchangeAll(g,picks)
  const opening = {dealer:g.dealer, dice:g.dice, picks, wall:g.wall.slice(), indicators:g.indicators.slice()}
  for (let step=0;g.phase!=='ended';step++) {
    assert.ok(step<600)
    game.autoStep(g)
  }
  return {opening,g}
}

// Net effect on seat 0 of a single hit on each seat. Reconcile all four
// players against the engine before using the derived values in a candidate.
export function outcome(g) {
  assert.equal(g.phase,'ended')
  assert.equal(g.dealerMaCount,20)
  const net = g.players.map((p,i)=>p.score-g.openingScores[i])
  assert.equal(sum(net),0)
  const rank = 1+net.filter(v=>v>net[0]).length
  const info = {dealer:g.dealer,rank,score:net[0],tied:net.filter(v=>v===net[0]).length>1}
  if (!g.dealerMa) {
    assert.deepEqual(g.results,[])
    assert.deepEqual(net,[0,0,0,0])
    return {...info,ma:0,meanMa:0,source:'draw'}
  }
  const bills = [...g.kongPayments]
  for (const w of g.results) {
    bills.push({to:w.seat,payers:w.payers,amount:w.result.pointsPerPayer,liability:w.liability})
    if (w.riichiPayment) bills.push({to:w.seat,...w.riichiPayment})
  }
  const effects = seats.map(i=>{
    const row = [0,0,0,0]
    for (const bill of bills) payments.forEachMaTransfer(i,g.dealer,bill,(from,to,amount)=>{
      row[from]-=amount
      row[to]+=amount
    })
    return row
  })
  const {fresh,cards,delta} = g.dealerMa
  assert.equal(cards.length,20)
  for (const c of cards) assert.equal(hit(c.tile,g.dealer),c.seat)
  assert.deepEqual(seats.map(i=>sum(cards.map(c=>effects[c.seat][i]))),delta)
  // Fresh ma comes from a new deck, never a mixture with the old tail.
  if (fresh) assert.ok(g.wall.length<20)
  const pool = fresh ? full : cards.map(c=>c.tile).concat(g.wall)
  const end = 136 - (2*g.indicators.length-1) - sum(g.results.map(w=>w.extra.length))
  const start = fresh ? 0 : end-pool.length
  if (!fresh) assert.deepEqual(pool,fair.wall(g.wallKey).slice(start,end))
  else assert.deepEqual(cards.map(c=>c.tile),fair.wall(g.wallKey,'ma0').slice(0,20))
  const units = effects.map(row=>row[0])
  const hits = pool.map(t=>hit(t,g.dealer))
  const meanMa = 20*sum(hits.map(i=>units[i]))/hits.length
  return {...info,ma:delta[0],meanMa,source:fresh?'fresh':'wall',start,hits,units}
}

export function pair(index) {
  const key = seedKey(index)
  const a = play(key)
  const b = play(key,true)
  const {picks:ap,...left} = a.opening, {picks:bp,...right} = b.opening
  assert.deepEqual(left,right)
  assert.deepEqual(ap.slice(1),bp.slice(1))
  const changed = ap[0].join()!==bp[0].join()
  const reference = outcome(a.g), player = outcome(b.g)
  if (!changed) assert.deepEqual(reference,player)
  return {index,changed,reference,player}
}

// Keep the official reference and scores intact. Adjust only the comparison
// gap in memory, using the same weight for both paths. Never round a leg.
export function gap({player:p,reference:r}, weight=0) {
  assert.ok(Number.isFinite(weight) && weight>=0 && weight<=1)
  return p.score-r.score + weight*((p.meanMa-p.ma)-(r.meanMa-r.ma))
}
export function change(row,rating=1000,weight=0,played=0) {
  const score=row.player.score
  const reference=weight===0 ? row.reference.score : score-gap(row,weight)
  return peakDelta(score,reference,rating,played)
}

// Permute only wall positions that neither trajectory used in play. If
// both drew fresh ma, they use the same ordering of the same full deck.
// One fresh side can vary independently of the other side's live wall.
export function reshuffle(row,next) {
  const {player,reference} = row
  let start, hits
  if (player.source==='wall' && reference.source==='wall') {
    start = Math.max(player.start,reference.start)
    const end = Math.min(player.start+player.hits.length,reference.start+reference.hits.length)
    if (end<=start) return row
    hits = player.hits.slice(start-player.start,end-player.start)
    assert.deepEqual(hits,reference.hits.slice(start-reference.start,end-reference.start))
  } else if (player.source==='fresh' || reference.source==='fresh') {
    start = 0
    hits = (player.source==='fresh' ? player : reference).hits.slice()
  } else return row
  for (let i=hits.length-1;i>0;i--) {
    const j = next(i+1)
    ;[hits[i],hits[j]] = [hits[j],hits[i]]
  }
  function apply(side) {
    const fresh = player.source==='fresh' || reference.source==='fresh'
    if (side.source!==(fresh?'fresh':'wall')) return side
    const reordered = side.hits.slice()
    for (let i=0;i<reordered.length;i++) {
      const index = side.start+i-start
      if (index>=0 && index<hits.length) reordered[i] = hits[index]
    }
    const ma = sum(reordered.slice(0,20).map(i=>side.units[i]))
    // Rank belongs to the original table and is not estimated by this stress test.
    const {rank,tied,...held} = side
    return {...held,score:side.score-side.ma+ma,ma,hits:reordered}
  }
  return {...row,player:apply(player),reference:apply(reference)}
}
