import assert from 'node:assert/strict'
import game from '../../miniprogram/mahjong/engine/table.js'
import tiles from '../../miniprogram/mahjong/engine/tiles.js'

const parse = tiles.parseCompactTiles
export const scores = g => g.players.map(p => p.score)
export const seats = [0, 1, 2, 3]
const deck = tiles.TILE_IDS.flatMap(t => Array(4).fill(t))

function physical(g) {
  return g.players.flatMap(p => [
    ...p.hand, ...p.river, ...p.melds.flatMap(m => Array(m.kind === 'pon' ? 3 : 4).fill(m.tile)),
  ]).concat(g.indicators, g.wall, g.results.flatMap(w => w.extra))
}

export function checkTable(g) {
  const values = scores(g)
  assert.ok(values.every(Number.isSafeInteger))
  assert.equal(values.reduce((a,b) => a+b, 0), 0)
  const cards = physical(g)
  if (g.dealerMa && !g.dealerMa.fresh) cards.push(...g.dealerMa.cards.map(c => c.tile))
  // A discard stays in the river. The fourth tile of a robbed kong is shared once.
  if (g.kokushi?.winPhase === 'rob') cards.push(g.kokushi.tile)
  else if (g.results[0] && g.results[0].source !== null && !g.event.fromDiscard) cards.push(g.results[0].tile)
  assert.deepEqual(cards.sort(), deck.slice().sort(), '34 种牌各四张')
}

// Synthetic post-exchange positions. Reserve the head and tail before filling the
// unseen wall. Only earlier pons are preplaced. Every scored kong is played out.
export function position({hands, pons = {}, head, tail = '', indicator = 'south', dealer = 3,
  count = 6, turn = 0, left}) {
  const g = game.newRound(null, count, {key:'985-audit', dealer})
  Object.assign(g, {phase:'turn', turn, dice:[2,4], indicators:[indicator], wall:[]})
  for (const i of seats) {
    const p = g.players[i]
    p.melds = (pons[i] || []).map(tile => ({kind:'pon',tile}))
    p.hand = parse(hands[i])
    assert.equal(p.hand.length + 3*p.melds.length, i === turn ? 14 : 13, '座位 '+i)
  }
  g.drawn = g.players[turn].hand.at(-1)
  const front = parse(head), back = parse(tail)
  const rest = deck.slice()
  for (const t of physical(g).concat(front, back)) {
    const index = rest.indexOf(t)
    assert.notEqual(index, -1, '多用了 '+t)
    rest.splice(index, 1)
  }
  const riverCount = left == null ? 8 + (turn-dealer+4)%4 : rest.length + front.length + back.length - left
  assert.ok(riverCount >= 0 && riverCount <= rest.length)
  for (let i=0; i<riverCount; i++) g.players[(dealer+i)%4].river.push(rest.pop())
  g.discards = riverCount + g.players.reduce((n,p) => n+p.melds.length, 0)
  g.wall = front.concat(rest, back)
  checkTable(g)
  return g
}

export function threeWay(rob = false) {
  return position({
    hands:[
      rob ? '4578p 6789s NF 3m' : '4578p 56789s NWFC 3m',
      rob ? '147m 258p 369s WNSP' : '12333m 123p 123s 55p',
      '12m 456789m 456p EE', // 一条龙 + 门清
      '12m 123p 123789s 99p', // 纯全带幺九 + 三色同顺 + 门清
    ],
    pons:rob ? {0:['3m']} : {},
    head:rob ? '26p 3s 48m 1s 2p 6s' : '26p 3s 48m 1s',
    count:rob ? 8 : 6,
  })
}
