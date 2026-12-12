// Offline, conditional on ONE named opponent winning. No access to the engine's
// transfers, other hands, wall contents, future indicators or actual ma cards.
import assert from 'node:assert/strict'
import tiles from '../../miniprogram/mahjong/engine/tiles.js'
import rules from '../../miniprogram/mahjong/engine/call-rules.js'

export function observation(g,winner) {
  const payer = g.turn
  const visible = [...g.indicators,...g.players[payer].hand]
  for (const p of g.players) {
    visible.push(...p.river)
    for (const m of p.melds) visible.push(...Array(m.kind==='pon'?3:4).fill(m.tile))
  }
  return {payer,winner,dealer:g.dealer,count:g.dealerMaCount,wall:g.wall.length,
    payerReady:g.players[payer].riichi,winnerReady:g.players[winner].riichi,
    seen:tiles.countsFromTiles(visible)}
}

const honors = ['east','south','west','north','red','green','white']
function seatFor(tile,dealer) {
  const offset = honors.includes(tile) ? honors.indexOf(tile) : Number(tile[0])-1
  return (dealer+offset)%4
}

// Payer's loss in multiples of one share (= 2 x final fan). A ma on the
// winner makes a paying dealer pay themselves, hence zero net in that case.
export function shares({payer,winner,dealer},kind,hits) {
  assert.ok(kind==='discard' || kind==='addedKan')
  assert.ok([payer,winner,dealer].every(x=>Number.isInteger(x) && x>=0 && x<4))
  assert.notEqual(payer,winner)
  assert.ok(hits.length===4 && hits.every(n=>Number.isFinite(n) && n>=0))
  const own = hits[payer], winning = hits[winner]
  if (kind==='discard') return {base:1,ma:payer===dealer ? own : winning}
  const other = hits.reduce((a,b)=>a+b,0)-own-winning
  return {base:3,ma:3*own + (payer===dealer ? 0 : 3*winning) + other}
}

export function estimate(view,kind) {
  const {count,wall,payerReady,winnerReady,seen,dealer} = view
  assert.ok([count,wall].every(n=>Number.isSafeInteger(n) && n>=0))
  assert.ok([payerReady,winnerReady].every(b=>typeof b==='boolean'))
  assert.ok(seen.length===34 && seen.every(n=>Number.isInteger(n) && n>=0 && n<=4))
  if (kind==='addedKan') assert.ok(!payerReady && wall>=rules.minWallForKan)
  const extra = Math.min(wall,Number(payerReady)+Number(winnerReady))
  const fresh = wall-extra < count
  // With exchangeable unseen tiles, removing an unknown tail indicator does
  // not change marginal hit frequencies for the remaining head draws.
  const weights = [0,0,0,0]
  tiles.TILE_IDS.forEach((tile,i) => { weights[seatFor(tile,dealer)] += fresh ? 4 : 4-seen[i] })
  const total = weights.reduce((a,b)=>a+b,0)
  assert.ok(count===0 || total>0)
  const expectedHits = weights.map(n=>count ? n*count/total : 0)
  const {base,ma} = shares(view,kind,expectedHits)
  return {extra,fresh,base,ma,total:base+ma}
}
