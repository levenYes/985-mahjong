// Uses only the acting seat's visible tile counts and each opponent's public play.
const { tileIndex } = require('./tiles')
function opponentView(player, wallCount) {
  const river = Array(34).fill(0),
    riverSuit = [0, 0, 0],
    meldSuit = [0, 0, 0]
  for (const tile of player.river) {
    const i = tileIndex(tile)
    river[i]++
    if (i < 27) riverSuit[Math.floor(i / 9)]++
  }
  for (const meld of player.melds) {
    if (meld.kind === 'concealedKan') continue
    const i = tileIndex(meld.tile)
    if (i < 27) meldSuit[Math.floor(i / 9)]++
  }
  const turns = Math.min(1, Math.max(0, (82 - wallCount) / 80))
  return {
    river,
    riverSuit,
    meldSuit,
    sets: player.melds.length,
    riverCount: player.river.length,
    ready: Number(player.riichi),
    turns,
    passed: new Set(player.passedDiscards || []),
  }
}
function tileShape(i, seen) {
  const copies = Math.max(0, 4 - seen[i])
  let sequences = 0,
    ways = 0
  if (i < 27) {
    const base = i - (i % 9)
    for (let s = Math.max(base, i - 2); s <= Math.min(i, base + 6); s++) {
      const a = s === i ? s + 1 : s,
        b = s + 2 === i ? s + 1 : s + 2
      const pairs = (4 - seen[a]) * (4 - seen[b])
      if (pairs > 0) {
        ways++
        sequences += pairs / 16
      }
    }
  }
  return { copies, ways, sequences }
}
function features(i, tile, shape, view, dora) {
  const { copies, ways, sequences } = shape,
    { sets, ready, turns, river, riverSuit, meldSuit } = view
  const honor = Number(i >= 27),
    suit = Math.floor(i / 9),
    r = i % 9
  const inside = Number(!honor && r > 0 && r < 8),
    passed = Number(view.passed.has(tile))
  const same = honor ? 0 : meldSuit[suit]
  const others = meldSuit.reduce((a, b) => a + b, 0) - same
  const color = Number(!honor && same > 0 && !others)
  const outside = Number(
    !honor && !same && others > 0 && meldSuit.filter((n) => n).length === 1,
  )
  const suitRatio = honor ? 0 : (riverSuit[suit] + 1) / (view.riverCount + 4)
  const inRiver = Number(river[i] > 0)
  const side = honor
    ? 0
    : Number((r >= 3 && river[i - 3] > 0) || (r <= 5 && river[i + 3] > 0))
  // Keep feature order stable: training and live inference share this function.
  return [
    1,
    turns,
    turns * turns,
    Number(sets === 1),
    Number(sets === 2),
    Number(sets >= 3),
    ready,
    turns * ready,
    turns * sets,
    honor,
    inside,
    Number(copies === 0),
    Number(copies === 1),
    Number(copies === 2),
    ways / 3,
    sequences / 3,
    honor * Number(copies === 0),
    outside,
    color,
    color * Math.min(same, 3),
    outside * Math.min(others, 3),
    suitRatio,
    color * suitRatio,
    Number(sets >= 2) * suitRatio,
    inRiver,
    side,
    passed,
    Number(dora[i] > 0),
    ready * honor,
    ready * color,
    ready * passed,
    sets * honor,
    Number(honor && copies >= 2),
    Number(!ways && !copies),
  ]
}

// Coefficients fitted on separate simulated deals, correcting the sampled
// negative class back to its natural frequency. No private game state is used.
const weights = [
  -9.888157, 4.983286, -0.951531, 3.25862, 3.630117, 3.702184, 5.755402,
  -1.288033, 0.350155, -1.530294, -0.203753, -0.811045, -0.720721, -0.415156,
  0.591515, 0.898673, -0.526183, 0.129658, -0.370657, 0.332958, -1.266041,
  -2.811721, 4.485299, 0.914447, -2.717567, -0.139901, -2.645238, 0.922104,
  0.029467, 0.0, -1.558192, 0.142191, 1.235477, -2.522002,
]
function ronChance(i, tile, shape, view, dora) {
  const values = features(i, tile, shape, view, dora)
  let logOdds = 0
  for (let j = 0; j < weights.length; j++) logOdds += weights[j] * values[j]
  return 1 / (1 + Math.exp(-logOdds))
}
module.exports = { opponentView, tileShape, ronChance }
