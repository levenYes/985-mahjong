import tiles from '../../miniprogram/mahjong/engine/tiles.js'
const { tileIndex, countsFromTiles, nextDora, TILE_IDS } = tiles

// Keep the wall, shuffle key, other players' hands, concealed kongs and votes outside the policy.
export function observe(g, seat) {
  const me = g.players[seat]
  const seen = countsFromTiles([...me.hand, ...g.indicators])
  const dora = countsFromTiles(g.indicators.map(nextDora))
  const rivals = []
  for (const [s, p] of g.players.entries()) {
    const river = countsFromTiles(p.river)
    const suits = [0, 0, 0, 0],
      called = [0, 0, 0, 0]
    let treasure = 0
    for (let i = 0; i < 34; i++) {
      seen[i] += river[i]
      suits[Math.floor(i / 9)] += river[i]
    }
    for (const m of p.melds) {
      if (m.kind === 'concealedKan' && s !== seat) continue
      const i = tileIndex(m.tile),
        n = m.kind === 'pon' ? 3 : 4
      seen[i] += n
      called[Math.floor(i / 9)]++
      treasure += dora[i] * n
    }
    if (s !== seat)
      rivals.push({
        s,
        river,
        suits,
        called,
        treasure,
        n: p.melds.length,
        ready: +p.riichi,
        passed: new Set(p.passedDiscards || []),
        turns: p.river.length,
      })
  }
  return {
    hand: me.hand.slice(),
    melds: me.melds.map(({ kind, tile }) => ({ kind, tile })),
    locked: me.riichi,
    drawn: g.phase === 'turn' ? g.drawn : null,
    claim: g.pending?.kind === 'discard' ? g.pending.tile : undefined,
    indicators: g.indicators.slice(),
    left: g.wall.length,
    live: seen.map((n) => 4 - n),
    dora,
    rivals,
  }
}

export function features({ left, live, dora }, p, i) {
  const s = Math.floor(i / 9),
    r = i % 9,
    honor = s === 3
  const reach = (k) => (!honor && r + k >= 0 && r + k < 9 ? live[i + k] : 0)
  const a = reach(-2),
    b = reach(-1),
    c = reach(1),
    d = reach(2)
  const colors = p.called[0] + p.called[1] + p.called[2]
  return [
    Math.min(1, left / 80),
    p.ready,
    p.n / 4,
    p.treasure / 4,
    +honor,
    +(!honor && (r === 0 || r === 8)),
    live[i] / 3,
    Math.max(a * b, b * c, c * d) / 16,
    (a * b + b * c + c * d) / 48,
    +!!dora[i],
    +p.passed.has(TILE_IDS[i]),
    +!!p.river[i],
    p.called[s] / 4,
    (colors - (honor ? 0 : p.called[s])) / 4,
    p.suits[s] / (p.turns + 1),
    p.suits[3] / (p.turns + 1),
    +(!honor && ((r >= 3 && p.river[i - 3] > 0) || (r <= 5 && p.river[i + 3] > 0))),
    +(!honor && ((r >= 1 && p.river[i - 1] > 0) || (r <= 7 && p.river[i + 1] > 0))),
    +(!honor && p.called[s] > 0 && colors === p.called[s]),
    +(!honor && colors > 0 && !p.called[s]),
    +(!honor && r >= 2 && r <= 6),
    p.turns / 20,
  ]
}
