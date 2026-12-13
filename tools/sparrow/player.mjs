import scoring from '../../miniprogram/mahjong/engine/scoring.js'
import shanten from '../../miniprogram/mahjong/engine/shanten.js'
import tiles from '../../miniprogram/mahjong/engine/tiles.js'
import { observe } from './view.mjs'
import { attack } from './attack.mjs'
import { danger } from './risk.mjs'

export const displayName = '天降'

const { countsFromTiles, tileIndex, TILE_IDS, isTerminalOrHonorIndex: outside } = tiles
// Tie-break distant hands by pairs, useful neighbors, flush and outside potential.
function potential(h) {
  const colors = [0, 0, 0, 0]
  let pairs = 0,
    ends = 0,
    distinct = 0,
    links = 0,
    triples = 0
  for (let i = 0; i < 34; i++)
    if (h[i]) {
      colors[Math.floor(i / 9)] += h[i]
      pairs += h[i] >> 1
      triples += +(h[i] >= 3)
      if (outside(i)) {
        ends += h[i]
        distinct++
      }
      if (i < 27) {
        if (i % 9 < 8 && h[i + 1]) links += 1
        if (i % 9 < 7 && h[i + 2]) links += 0.65
      }
    }
  const mono = colors[3] + Math.max(...colors.slice(0, 3))
  return (
    6.5 * pairs +
    1.8 * triples +
    links +
    0.53 * Math.max(0, mono - 4) ** 2 +
    0.38 * Math.max(0, ends - 5) ** 2 +
    0.8 * Math.max(0, distinct - 5) ** 2
  )
}
export function exchange(hand) {
  const h = countsFromTiles(hand)
  const view = { live: h.map((n) => 4 - n), dora: Array(34).fill(0) }
  const tested = new Set()
  let best = -Infinity,
    picks
  for (const group of [0, 1, 2, 3]) {
    const pool = hand
      .map(tileIndex)
      .filter((i) => (group === 3 ? outside(i) : Math.floor(i / 9) === group))
    for (let a = 0; a < pool.length; a++)
      for (let b = a + 1; b < pool.length; b++)
        for (let c = b + 1; c < pool.length; c++) {
          const send = [pool[a], pool[b], pool[c]]
          const id = send.join()
          if (tested.has(id)) continue
          tested.add(id)
          for (const i of send) h[i]--
          const mass = attack(view, tiles.tilesFromCounts(h), [], false)[34]
          // Each extra required draw discounts the route by a factor of 15.
          const near = mass[3] * 225 + mass[4] * 15 + mass[5]
          const score =
            potential(h) +
            2.5 * Math.log1p(near / 1500) -
            1.2 * (+(send[0] === send[1]) + +(send[1] === send[2]))
          for (const i of send) h[i]++
          if (score > best) {
            best = score
            picks = send.map((i) => TILE_IDS[i])
          }
        }
  }
  return picks
}

export function choose(g, seat, options, responding) {
  if (options.some((o) => o.kind === 'win')) return { kind: 'win' }
  return decide(observe(g, seat), options, responding)
}

function decide(v, options, responding) {
  const { hand, melds, left } = v
  if (v.locked)
    return responding
      ? { kind: 'pass' }
      : options.find((o) => o.kind === 'concealedKan') || { kind: 'discard', tile: v.drawn }
  const risks = []
  const risk = (i) => (risks[i] ??= danger(v, i))
  // Discount long routes more heavily as the wall shrinks. The logarithm
  // keeps a large number of overlapping shapes from dominating danger.
  const q = 0.023 + 0.031 * Math.min(1, left / 42)
  const pressure = v.rivals.reduce((z, p) => z + p.ready + 0.12 * p.n, 0)
  function value(row) {
    let mass = 0
    for (let n = 5; n > 0; n--) mass = q * (mass + row[n])
    return 5 * Math.log1p(mass * 3)
  }
  let best = -Infinity,
    action
  function offer(a, score) {
    if (score > best) {
      best = score
      action = a
    }
  }
  function discard(cards, groups, pon) {
    const rows = attack(v, cards, groups, true)
    const h = countsFromTiles(cards)
    for (const tile of new Set(cards)) {
      const i = tileIndex(tile),
        row = rows[i],
        { loss, feed } = risk(i)
      h[i]--
      // Replace the approximate one-tile column with legal waits and actual
      // self-draw fan from the rule engine, excluding situational bonuses.
      let copies = 0,
        points = 0
      if (shanten.calculateShanten(h, groups.length) === 0) {
        const kept = tiles.tilesFromCounts(h)
        for (let j = 0; j < 34; j++)
          if (v.live[j]) {
            const t = TILE_IDS[j]
            const r = scoring.scoreWinningHand({
              concealedTiles: kept.concat(t),
              melds: groups,
              winTile: t,
              doraIndicators: v.indicators,
              context: { winMethod: 'tsumo' },
            })
            if (r.legal) {
              copies += v.live[j]
              points += v.live[j] * r.totalFan
            }
          }
      }
      const declare =
        copies > 0 &&
        !pon &&
        options.some((o) => o.kind === 'riichi' && o.tile === tile) &&
        (copies >= 2 || (left < 20 && pressure < 1))
      row[1] = points + copies * (declare ? 3.5 : 1)
      const score =
        value(row) +
        0.017 * potential(h) -
        (copies ? 1.3 : row[2] ? 1.55 : 2.25) * loss -
        0.55 * feed +
        (copies ? 1.8 + Math.min(3, copies * 0.45) : 0)
      h[i]++
      offer(pon ? { kind: 'pon' } : { kind: declare ? 'riichi' : 'discard', tile }, score)
    }
  }
  if (responding)
    offer(
      { kind: 'pass' },
      value(attack(v, hand, melds, false)[34]) + 0.017 * potential(countsFromTiles(hand)),
    )
  else discard(hand, melds, false)
  for (const { kind, tile = v.claim } of options) {
    const n = { pon: 2, openKan: 3, addedKan: 1, concealedKan: 4 }[kind]
    if (!n) continue
    const cards = hand.slice()
    for (let j = 0; j < n; j++) cards.splice(cards.indexOf(tile), 1)
    const groups =
      kind === 'addedKan'
        ? melds.map((m) => (m.tile === tile ? { kind, tile } : m))
        : [...melds, { kind, tile }]
    if (kind === 'pon') discard(cards, groups, true)
    else {
      const gain = kind === 'concealedKan' ? 6 : 3.5
      const rob = kind === 'addedKan' ? risk(tileIndex(tile)).loss * 6 : 0
      offer({ kind, tile }, value(attack(v, cards, groups, false)[34]) + gain - rob)
    }
  }
  return action
}
