import tiles from '../../miniprogram/mahjong/engine/tiles.js'
const { tileIndex, isClosedHand, countsFromTiles, isTerminalOrHonorIndex: outside } = tiles
const indices = Array.from({ length: 34 }, (_, i) => i)
const ends = indices.filter(outside)
const sets = indices.map((i) => [i, i, i])
for (let i = 0; i < 27; i++) if (i % 9 < 7) sets.push([i, i + 1, i + 2])
const straights = []
for (let s = 0; s < 27; s += 9) straights.push(indices.slice(s, s + 9))
for (let i = 0; i < 7; i++) straights.push([0, 9, 18].flatMap((s) => [s + i, s + i + 1, s + i + 2]))

// Accumulate weight for every cut that leaves a target reachable. A target
// requiring two identical draws has C(live,2) ways, not live squared.
export function attack(v, hand, melds, cut) {
  const h = countsFromTiles(hand),
    held = indices.filter((i) => h[i])
  const { live, dora } = v
  const closed = isClosedHand(melds)
  // Rows 0..33 correspond to cuts. Row 34 means keep all tiles (pass,
  // after a kan, or before receiving the exchange). Columns count missing
  // tiles. The search is heuristic: overlapping routes can reinforce one
  // another and every newly searched set must reuse a retained tile.
  const routes = Array.from({ length: 35 }, () => new Float64Array(6))
  const fixed = melds.map((m) => tileIndex(m.tile))
  let bonus = 0
  for (const m of melds) bonus += dora[tileIndex(m.tile)] * (m.kind === 'pon' ? 3 : 4)
  const target = new Int8Array(34)
  const limit = 5
  function credit(n, weight, fan) {
    if (n < 1 || n > limit) return
    const value = weight * (fan + 1.5 + (closed ? 2.7 : 0))
    if (!cut) routes[34][n] += value
    else for (const i of held) if (h[i] > target[i]) routes[i][n] += value
  }

  // Fill a partial pattern in place. Calls are possible for the last
  // copy of a triplet. Sequences and pairs require one's own draws.
  function fill(group, n, w) {
    for (const i of group) {
      const need = ++target[i] - h[i]
      if (need > 0) {
        n++
        w *= Math.max(0, live[i] + 1 - need) / need
      }
    }
    if (group.length === 3 && group[0] === group[2] && target[group[0]] > h[group[0]]) w *= 1.9
    return [n, w]
  }
  function undo(group) {
    for (const i of group) target[i]--
  }
  const pairs = held.map((i) => [i, i])
  const available = sets.filter((g) => g.some((i) => h[i]))
  function search(groups, eyes, k, fan, n = 0, w = 1, treasure = bonus, first = 0) {
    if (!k) {
      for (const pair of eyes) {
        const i = pair[0]
        if (target[i] >= h[i] && n + 2 > limit) continue
        const [m, p] = fill(pair, n, w)
        const extra = treasure + 2 * dora[i]
        if (p && (fan || extra >= 3)) credit(m, p, fan + extra)
        undo(pair)
      }
      return
    }
    for (let j = first; j < groups.length; j++) {
      const g = groups[j]
      const [a, b, c] = g
      if (target[a] >= h[a] && target[b] >= h[b] && target[c] >= h[c]) continue
      const [m, p] = fill(g, n, w)
      if (p && m <= limit)
        search(groups, eyes, k - 1, fan, m, p, treasure + dora[a] + dora[b] + dora[c], j)
      undo(g)
    }
  }
  const k = 4 - fixed.length
  for (let s = 0; s < 3; s++) {
    const suit = (i) => i >= 27 || Math.floor(i / 9) === s
    if (fixed.every(suit) && hand.length - hand.filter((t) => suit(tileIndex(t))).length <= limit) {
      search(
        available.filter((g) => suit(g[0])),
        pairs.filter((g) => suit(g[0])),
        k,
        closed ? 5 : 3,
      )
    }
  }
  if (fixed.every(outside)) {
    search(
      available.filter((g) => outside(g[0]) || outside(g[2])),
      pairs.filter((g) => outside(g[0])),
      k,
      closed ? 5 : 3,
    )
  }
  search(
    available.filter((g) => g[0] === g[2]),
    pairs,
    k,
    3,
  )
  if (k >= 3) {
    for (const line of straights) {
      const [n, w] = fill(line, 0, 1)
      if (w && n <= limit)
        search(
          available,
          pairs,
          k - 3,
          closed ? 5 : 3,
          n,
          w,
          bonus + line.reduce((a, i) => a + dora[i], 0),
        )
      undo(line)
    }
  }
  if (bonus + held.reduce((a, i) => a + dora[i] * h[i], 0) >= 2) search(available, pairs, k, 0)

  if (!fixed.length) {
    const [n, w] = fill(ends, 0, 1)
    if (w && n <= limit)
      for (const i of ends) {
        const [m, p] = fill([i], n, w)
        credit(m, p, 18)
        target[i]--
      }
    undo(ends)
    // Keep existing pairs, including two units for a quad. Enumerate
    // which odd copies will pair, counting a fourth copy as dragon pairs.
    const odd = []
    let units = 0,
      fan = 5
    for (const i of held) {
      target[i] = h[i] - (h[i] % 2)
      units += target[i] / 2
      fan += target[i] * dora[i] + (target[i] === 4 ? 4 : 0)
      if (h[i] % 2 && live[i]) odd.push(i)
    }
    function seven(start, needed, p, value) {
      if (!needed) return credit(7 - units, p, value)
      for (let j = start; j <= odd.length - needed; j++) {
        const i = odd[j]
        target[i] += 2
        seven(j + 1, needed - 1, p * live[i], value + 2 * dora[i] + (target[i] === 4 ? 4 : 0))
        target[i] -= 2
      }
    }
    if (units >= 2) seven(0, 7 - units, 1, fan)
  }
  return routes
}
