const { TILE_IDS, tileIndex } = require('./tiles')
const { qualifiedFourthSetWaits } = require('./scoring')
const { opponentView, tileShape, ronChance } = require('./risk-features')

const { windTiles, dragonTiles, minWallForRiichiOrPon, minWallForKan } = require('./call-rules')

// The extra exposure is the two other shares if this player later self-draws
// the qualifying hand. Add it only to a tile that can actually be called.
function addHonorCosts(costs, player, exposed, remaining, wallSize) {
  if (player.riichi || exposed.length < 2 || player.melds.length === 4 || wallSize < minWallForKan) return
  for (const family of [windTiles, dragonTiles]) {
    const called = exposed.filter(m => family.includes(m.tile))
    if (called.length !== 2) continue
    const missing = family.filter(tile => !called.some(m => m.tile === tile))
    for (const tile of missing) {
      const i = tileIndex(tile)
      const copies = remaining[i]
      const kanOnly = wallSize < minWallForRiichiOrPon
      if (copies < (kanOnly ? 3 : 2)) continue
      const fourthWind = missing.find(other => other !== tile)
      if (fourthWind && remaining[tileIndex(fourthWind)] < 2 &&
          !player.melds.some(m => m.tile === fourthWind)) continue
      // Three unseen copies contain three possible pairs. Short walls leave
      // fewer self-draws, though an open kan still gets a supplement.
      const pairWeight = kanOnly ? 0.25 : copies * (copies - 1) / 6
      const draws = Math.min(1, wallSize / 24)
      costs[i] += 2 * pairWeight * draws * (fourthWind ? 0.7 : 1)
    }
  }
}

// With three visible sets, price only the extra shares of a possible fourth-set liability.
function fourthSetCost(melds, tile, remaining, wallSize, indicators) {
  const copies = remaining[tileIndex(tile)]
  if (copies < 2 || wallSize < minWallForKan) return 0
  let cost = 0
  for (const kind of ['pon','openKan']) {
    if (kind === 'pon' ? wallSize < minWallForRiichiOrPon : copies < 3) continue
    const waits = qualifiedFourthSetWaits([...melds,{kind,tile}],indicators)
    const live = waits.reduce((n,wait) => n + remaining[tileIndex(wait)],0)
    const callWeight = kind === 'pon' ? copies*(copies-1)/6 : 0.25
    cost = Math.max(cost, 2*callWeight*Math.min(1,live/12)*Math.min(1,wallSize/24))
  }
  return cost
}

// Relative danger, not a calibrated probability. A discard can complete a
// pair/triplet, any of three sequences, or a special hand such as kokushi.
function discardDanger(g, seat, seen, dora) {
  const remaining = seen.map((n) => Math.max(0, 4 - n))
  const shapeRisk = TILE_IDS.map((_, i) => {
    const same = remaining[i]
    let risk = 0.04 + (0.43 * same) / 3 + (0.24 * same * (same - 1)) / 6
    if (i < 27) {
      const suitStart = i - (i % 9)
      for (
        let start = Math.max(suitStart, i - 2);
        start <= Math.min(i, suitStart + 6);
        start++
      ) {
        const other = [start, start + 1, start + 2].filter((j) => j !== i)
        risk += (0.24 * remaining[other[0]] * remaining[other[1]]) / 16
      }
    }
    return risk
  })
  const held = [...new Set(g.players[seat].hand)].map(tileIndex)
  const shapes = held.map((i) => tileShape(i, seen))
  const honorCosts = Array(34).fill(0)
  const fourthCosts = Array(34).fill(0)
  const forecast = Array(34).fill(0)
  const costs = Array(34).fill(0)
  let pressure = 0
  const declaredCosts = Array(34).fill(0)
  for (let other = 0; other < 4; other++) {
    if (other === seat) continue
    const p = g.players[other]
    const sets = p.melds.length
    const exposed = p.melds.filter((m) => m.kind !== 'concealedKan')
    addHonorCosts(honorCosts, p, exposed, remaining, g.wall.length)
    if (!p.riichi && sets === 3 && exposed.length === 3) {
      for (const i of held) fourthCosts[i] += fourthSetCost(exposed,TILE_IDS[i],remaining,g.wall.length,g.indicators)
    }
    const suits = new Set()
    let publicDora = 0
    for (const m of exposed) {
      const i = tileIndex(m.tile)
      if (i < 27) suits.add(Math.floor(i / 9))
      publicDora += dora[i] * (m.kind === 'pon' ? 3 : 4)
    }
    const late = Math.max(0, 1 - g.wall.length / 60)
    // A declaration confirms tenpai. Calls and a dwindling wall only suggest it.
    const alert = p.riichi
      ? 1
      : Math.min(
          0.8,
          late * late * 0.16 +
            Math.max(0, sets - 1) * 0.06 +
            sets * late * 0.06,
        )
    const stakes = 1 + Math.min(publicDora, 6) * 0.12
    pressure += alert * stakes
    if (g.discards > 0) {
      const publicView = opponentView(p, g.wall.length)
      for (let k = 0; k < held.length; k++) {
        const i = held[k]
        forecast[i] +=
          ronChance(i, TILE_IDS[i], shapes[k], publicView, dora) *
          stakes *
          (p.riichi ? 0.4 : 1)
      }
    }
    if (!alert) continue
    for (let i = 0; i < 34; i++) {
      let risk = shapeRisk[i]
      if (suits.size === 1 && exposed.length >= 2) {
        risk *= i >= 27 || suits.has(Math.floor(i / 9)) ? 1.45 : 0.48
      }
      if (p.river.includes(TILE_IDS[i])) risk *= 0.8
      // A public discard that passed against the same hand is stronger evidence
      // than a river tile. Neither is guaranteed safe under the 985 rules.
      if (p.passedDiscards?.includes(TILE_IDS[i])) risk *= 0.1
      const cost = alert * stakes * risk * (1 + 0.2 * dora[i])
      costs[i] += cost
      if (p.riichi) declaredCosts[i] += cost
    }
  }
  if (g.discards > 0) {
    // The policy uses relative danger units. Keep a heuristic component for
    // rare hands and unseen human play styles.
    for (const i of held) {
      // Riichi confirms a locked ready hand even very early in the round.
      // Keep the tile-completion evidence for this known threat.
      costs[i] = 0.15 * costs[i] + 0.85 * declaredCosts[i] + 4 * forecast[i]
    }
  }
  return { costs, pressure, forecast, honorCosts, fourthCosts }
}

module.exports = { discardDanger, fourthSetCost }
