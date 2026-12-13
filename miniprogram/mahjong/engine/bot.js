const {
  TILE_IDS,
  TERMINAL_HONOR_INDICES,
  countsFromTiles,
  knownPhysicalCounts,
  tileIndex,
  nextDora,
  isClosedHand,
  tilesFromCounts,
} = require('./tiles')
const { calculateShanten } = require('./shanten')
const { routeDistance, straightCoverage } = require('./routes')
const { discardDanger } = require('./bot-defense')
const { scoreWinningHand } = require('./scoring')

// Enumerate the one or two missing tiles, without searching permutations of a wall.
// Every standard group containing the first remaining tile is a possible branch.
function completions(counts, fixed, missing) {
  const found = new Map()
  function add(holes) {
    const sorted = holes.slice().sort((a, b) => a - b)
    found.set(sorted.join(','), sorted)
  }
  const work = counts.slice()
  const holes = []
  function use(group, start, pairUsed) {
    const taken = []
    const before = holes.length
    for (const i of group) {
      if (work[i]) {
        work[i]--
        taken.push(i)
      } else holes.push(i)
    }
    if (holes.length <= missing) visit(start, pairUsed)
    for (const i of taken) work[i]++
    holes.length = before
  }
  function visit(i, pairUsed) {
    while (i < 34 && !work[i]) i++
    if (i === 34) {
      if (pairUsed && holes.length === missing) add(holes)
      if (!pairUsed && holes.length + 2 === missing)
        for (let j = 0; j < 34; j++) add([...holes, j, j])
      return
    }
    if (!pairUsed) use([i, i], i, true)
    use([i, i, i], i, pairUsed)
    if (i < 27) {
      const suit = i - (i % 9)
      for (let s = Math.max(suit, i - 2); s <= Math.min(i, suit + 6); s++)
        use([s, s + 1, s + 2], i, pairUsed)
    }
  }
  visit(0, false)
  if (!fixed) {
    const odd = []
    for (let i = 0; i < 34; i++) if (counts[i] % 2) odd.push(i)
    if (odd.length === missing) add(odd)
    if (!odd.length && missing === 2) for (let i = 0; i < 34; i++) add([i, i])
    if (
      TERMINAL_HONOR_INDICES.reduce((n, i) => n + counts[i], 0) ===
      14 - missing
    ) {
      for (const pair of TERMINAL_HONOR_INDICES) {
        const needed = []
        for (const i of TERMINAL_HONOR_INDICES)
          for (let n = counts[i]; n < (i === pair ? 2 : 1); n++) needed.push(i)
        if (needed.length === missing) add(needed)
      }
    }
  }
  return [...found.values()]
}

function visibility(g, seat) {
  return knownPhysicalCounts({
    concealedTiles: g.players[seat].hand,
    melds: g.players[seat].melds,
    doraIndicators: g.indicators,
    publicTiles: g.players.flatMap((p,i) => i!==seat && p.openHand ? p.river.concat(p.openHand) : p.river),
    opponentMelds: g.players.flatMap((p, i) =>
      i === seat ? [] : p.melds,
    ),
  })
}

// Before exact waits are within reach, favour attainable qualifying patterns.
function shapeValue(counts, melds, shanten, dora) {
  const pairs = counts.reduce((n, c) => n + Math.floor(c / 2), 0)
  const suits = [0, 0, 0]
  let honors = 0,
    links = 0,
    treasure = 0,
    sets = 0
  for (let i = 0; i < 34; i++) {
    const n = counts[i]
    if (!n) continue
    if (i < 27) {
      suits[Math.floor(i / 9)] += n
      if (i % 9 < 8) links += Math.min(n, counts[i + 1])
      if (i % 9 < 7) links += 0.45 * Math.min(n, counts[i + 2])
    } else honors += n
    treasure += n * dora[i]
    if (n >= 3) sets++
  }
  const meldSuits = new Set()
  for (const m of melds) {
    const i = tileIndex(m.tile)
    if (i < 27) meldSuits.add(Math.floor(i / 9))
    treasure += (m.kind === 'pon' ? 3 : 4) * dora[i]
  }
  const offSuit = Math.min(
    ...suits.map((n, s) =>
      [...meldSuits].some((k) => k !== s)
        ? 13
        : suits.reduce((a, b) => a + b) - n,
    ),
  )
  const seven = melds.length ? 0 : Math.max(0, pairs - 2) * 13
  const flush = Math.max(0, 5 - offSuit) * 9
  const triplets = (sets + melds.length) * 5 + Math.min(pairs, 4) * 2
  return (
    -15 * shanten +
    Math.max(seven, flush, triplets) +
    Math.min(3, treasure) * 7 +
    0.8 * pairs +
    0.7 * links +
    (offSuit === 0 && !honors ? 2 : 0) +
    (isClosedHand(melds) ? 4 : 0)
  )
}

function evaluator(g, seen, dora) {
  const fillCache = new Map()
  function fills(counts, fixed, missing) {
    const key = fixed + '/' + missing + '/' + counts.join('')
    if (!fillCache.has(key))
      fillCache.set(key, completions(counts, fixed, missing))
    return fillCache.get(key)
  }
  function forMelds(melds) {
    const scores = new Map()
    const suits = melds.reduce((mask, m) => {
      const i = tileIndex(m.tile)
      return i < 27 ? mask | (1 << Math.floor(i / 9)) : mask
    }, 0)
    const exposedDora = melds.reduce(
      (n, m) => n + (m.kind === 'pon' ? 3 : 4) * dora[tileIndex(m.tile)],
      0,
    )
    function unit(counts, win) {
      const key = counts.join('') + '/' + win
      if (scores.has(key)) return scores.get(key)
      const input = {
        concealedTiles: tilesFromCounts(counts),
        winTile: TILE_IDS[win],
        melds,
        doraIndicators: g.indicators,
      }
      function fan(winMethod) {
        const r = scoreWinningHand({
          ...input,
          context: { winMethod },
        })
        return r.legal ? r.totalFan : 0
      }
      const ron = fan('ron'),
        tsumo = fan('tsumo')
      const value = (ron + tsumo) / 2
      scores.set(key, value)
      return value
    }
    function waits(counts) {
      let copies = 0,
        points = 0
      for (const [i] of fills(counts, melds.length, 1)) {
        const live = 4 - seen[i]
        if (live <= 0) continue
        counts[i]++
        const fan = unit(counts, i)
        counts[i]--
        if (fan) {
          copies += live
          points += fan * live
        }
      }
      return { copies, points }
    }
    // For each possible draw keep the best next discard, weighting both draws
    // by visible remaining copies. The player can choose after seeing the draw.
    function nextWaits(counts) {
      const best = Array(34).fill(0)
      for (let cut = 0; cut < 34; cut++) {
        if (!counts[cut]) continue
        counts[cut]--
        const value = Array(34).fill(0)
        for (const [a, b] of fills(counts, melds.length, 2)) {
          if (seen[a] >= 4 || seen[b] + Number(a === b) >= 4) continue
          counts[a]++
          counts[b]++
          value[a] += (4 - seen[b] - Number(a === b)) * unit(counts, b)
          if (a !== b) value[b] += (4 - seen[a]) * unit(counts, a)
          counts[a]--
          counts[b]--
        }
        counts[cut]++
        for (let i = 0; i < 34; i++) best[i] = Math.max(best[i], value[i])
      }
      return best
    }
    return function evaluate(hand, canDeclare = false) {
      const counts = countsFromTiles(hand)
      const shanten = calculateShanten(counts, melds.length)
      const shape = shapeValue(counts, melds, shanten, dora)
      if (shanten === 0) {
        const { copies, points } = waits(counts)
        if (copies) {
          let declare = canDeclare
          if (canDeclare && copies <= 2 && g.wall.length >= 4) {
            const future = nextWaits(counts)
            const unseen = seen.reduce((n, c) => n + Math.max(0, 4 - c), 0)
            const gain = future.reduce(
              (n, v, i) => n + Math.max(0, v - points) * (4 - seen[i]),
              0,
            )
            const draws = Math.min(4, Math.floor(g.wall.length / 4))
            // Compare a few chances to improve against the certain two extra fan on a win.
            if (unseen && (draws * gain) / unseen > 2 * copies) declare = false
          }
          const value =
            125 +
            8 * Math.sqrt(points + (declare ? 2 * copies : 0)) +
            2 * copies
          return {
            value,
            declare,
            silentValue: 125 + 8 * Math.sqrt(points) + 2 * copies,
            copies,
          }
        }
      }
      const future =
        shanten <= 1
          ? nextWaits(counts).reduce(
              (total, v, i) => total + (4 - seen[i]) * Math.sqrt(v),
              0,
            )
          : 0
      return {
        value:
          shape +
          Math.min(85, 3 * Math.sqrt(future)) -
          16 *
            (routeDistance(
              counts,
              melds.length,
              suits,
              seen,
              exposedDora + counts.reduce((n, c, i) => n + c * dora[i], 0),
              shanten,
            ) -
              shanten),
        declare: false,
      }
    }
  }
  return forMelds
}

function discardPlans(hand, evaluate, ready = []) {
  const plans = []
  for (const tile of new Set(hand)) {
    const rest = hand.slice()
    rest.splice(rest.indexOf(tile), 1)
    const { value, declare, silentValue, copies } = evaluate(
      rest,
      ready.includes(tile),
    )
    plans.push({ kind: declare ? 'riichi' : 'discard', tile, value, copies })
    if (declare)
      plans.push({ kind: 'discard', tile, value: silentValue, copies })
  }
  return plans
}

// Among close discards, count visible remaining draws that improve a qualifying
// route. A live pair that can be called for a pon can advance that route too.
function liveProgress(plan, player, seen, dora) {
  const counts = countsFromTiles(player.hand)
  counts[tileIndex(plan.tile)]--
  const fixed = player.melds.length
  const suitBit = (i) => (i < 27 ? 1 << Math.floor(i / 9) : 0)
  const mask = player.melds.reduce((m, x) => m | suitBit(tileIndex(x.tile)), 0)
  const held =
    player.melds.reduce(
      (s, x) => s + (x.kind === 'pon' ? 3 : 4) * dora[tileIndex(x.tile)],
      0,
    ) + counts.reduce((s, n, i) => s + n * dora[i], 0)
  const steps = (m, suits, treasure) =>
    routeDistance(counts, m, suits, seen, treasure, calculateShanten(counts, m))
  const before = steps(fixed, mask, held)
  if (before <= 1) return null
  let outs = 0
  for (let i = 0; i < 34; i++) {
    const live = 4 - seen[i]
    if (!live) continue
    seen[i]++
    counts[i]++
    if (steps(fixed, mask, held + dora[i]) < before) outs += live
    counts[i]--
    if (counts[i] >= 2 && fixed < 4) {
      counts[i] -= 2
      if (steps(fixed + 1, mask | suitBit(i), held + dora[i]) < before)
        outs += live
      counts[i] += 2
    }
    seen[i]--
  }
  return { before, outs }
}

function chooseAction(g, seat, options, responding) {
  const p = g.players[seat]
  if (options.some((o) => o.kind === 'win')) return { kind: 'win' }
  if (
    p.riichi &&
    !responding &&
    !options.some((o) => o.kind === 'concealedKan')
  )
    return { kind: 'discard', tile: g.drawn }
  if (
    responding &&
    !options.some((o) => o.kind === 'pon' || o.kind === 'openKan')
  )
    return { kind: 'pass' }
  const seen = visibility(g, seat)
  const dora = countsFromTiles(g.indicators.map(nextDora))
  const danger = discardDanger(g, seat, seen, dora)
  const assess = evaluator(g, seen, dora)
  const current = assess(p.melds)
  let plans
  if (responding) plans = [{ kind: 'pass', value: current(p.hand).value }]
  else if (p.riichi)
    plans = [
      {
        kind: 'discard',
        tile: g.drawn,
        value: current(p.hand.slice(0, -1)).value,
      },
    ]
  else
    plans = discardPlans(
      p.hand,
      current,
      options.filter((o) => o.kind === 'riichi').map((o) => o.tile),
    )
  for (const option of options) {
    const kind = option.kind
    if (!['pon', 'openKan', 'addedKan', 'concealedKan'].includes(kind)) continue
    const tile = responding ? g.pending.tile : option.tile
    const hand = p.hand.slice()
    const take = { pon: 2, openKan: 3, addedKan: 1, concealedKan: 4 }[kind]
    for (let n = 0; n < take; n++) hand.splice(hand.indexOf(tile), 1)
    const melds =
      kind === 'addedKan'
        ? p.melds.map((m) =>
            m.kind === 'pon' && m.tile === tile ? { kind, tile } : m,
          )
        : [...p.melds, { kind, tile }]
    const after = assess(melds)
    // Kans also pay immediately. Compare the position before the unknown supplement.
    const bonus = { pon: 0, openKan: 9, addedKan: 9, concealedKan: 18 }[kind]
    if (kind === 'pon') {
      for (const cut of discardPlans(hand, after))
        plans.push({ kind, tile, cut: cut.tile, value: cut.value })
    } else plans.push({ kind, tile, value: after(hand).value + bonus })
  }
  // Compare every action on the same scale. Sacrifice less attack value for
  // safety when our best available line already has strong live waits.
  const bestAttack = Math.max(...plans.map((plan) => plan.value))
  const push = Math.max(0, Math.min(1, (bestAttack - 25) / 165))
  const lossWeight = 8 + 34 * (1 - push) ** 2
  const horizon = Math.min(1, g.wall.length / (bestAttack >= 125 ? 4 : 12))
  // Only pay an extra safety premium late in a slow hand. A strong live wait
  // keeps its offensive value when the round still offers winning chances.
  const late = Math.max(0, 1 - g.wall.length / 32)
  const safetyPremium = 5 * late * (1 - push) ** 2
  let best,
    bestNet = -Infinity
  for (const plan of plans) {
    if (plan.kind === 'riichi' && !g.wall.length) continue
    let risk = 0
    if (
      plan.kind === 'discard' ||
      plan.kind === 'riichi' ||
      plan.kind === 'pon'
    ) {
      const i = tileIndex(plan.cut || plan.tile)
      risk = danger.costs[i] + Math.max(danger.honorCosts[i], danger.fourthCosts[i]) + safetyPremium * danger.forecast[i]
    }
    if (plan.kind === 'addedKan') {
      const i = tileIndex(plan.tile)
      risk = danger.costs[i] + safetyPremium * danger.forecast[i]
    }
    // Riichi also commits future draws to automatic discards. A wide wait
    // offers fewer turns of exposure; a short wall limits it either way.
    const lock =
      plan.kind === 'riichi'
        ? (danger.pressure * Math.min(g.wall.length / 4, 5)) / plan.copies
        : 0
    const net = horizon * plan.value - lossWeight * risk - lock
    plan.net = net
    if (net > bestNet) {
      best = plan
      bestNet = net
    }
  }
  if (
    best.kind === 'discard' &&
    !best.copies &&
    !p.riichi &&
    g.wall.length >= 12
  ) {
    const close = plans
      .filter(
        (plan) =>
          plan.kind === 'discard' && !plan.copies && bestNet - plan.net <= 5,
      )
      .sort((a, b) => b.net - a.net)
      .slice(0, 3)
    if (close.length > 1) {
      const leader = liveProgress(best, p, seen, dora)
      if (leader) {
        let score = bestNet
        for (const candidate of close.slice(1)) {
          const next = liveProgress(candidate, p, seen, dora)
          if (!next || next.before !== leader.before) continue
          const value =
            candidate.net +
            (0.65 * (next.outs - leader.outs)) / (1 + danger.pressure)
          if (value > score) {
            best = candidate
            score = value
          }
        }
      }
    }
  }
  return { kind: best.kind, ...(best.tile ? { tile: best.tile } : {}) }
}

// The first indicator is revealed after the exchange. Only this seat's
// original hand is known, including the three copies it is giving away.
const noDora = Array(34).fill(0)
function exchangeValue(kept, seen) {
  const generic = calculateShanten(kept)
  const qualifying = routeDistance(kept, 0, 0, seen, 0, generic)
  const straight = Math.max(0, straightCoverage(kept) - 6)
  return shapeValue(kept, [], generic, noDora) - 32 * qualifying + 4 * straight ** 2
}

module.exports = { chooseAction, exchangeValue }
