// Estimate the distance to common qualifying hands. Adding ordinary melds alone need not make a
// hand eligible under 985 rules. All counts below are from the acting seat.
const { standardShanten, kokushiShanten } = require('./shanten')

const straights = []
for (let suit = 0; suit < 3; suit++)
  straights.push(Array.from({ length: 9 }, (_, i) => suit * 9 + i))
for (let start = 0; start < 7; start++) {
  straights.push(
    [0, 9, 18].flatMap((suit) => [0, 1, 2].map((i) => suit + start + i)),
  )
}

function routeDistance(counts, fixed, meldSuitMask, seen, doraCount, generic) {
  // Three dora qualify an otherwise ordinary shape.
  if (doraCount >= 3) return generic
  let pairs = 0,
    liveSingles = 0,
    kinds = 0,
    pairKinds = 0,
    tripletKinds = 0
  for (let i = 0; i < 34; i++) {
    const n = counts[i]
    pairs += Math.floor(n / 2)
    liveSingles += Number(n % 2 === 1 && seen[i] < 4)
    kinds += Number(n > 0)
    pairKinds += Number(n >= 2)
    tripletKinds += Number(n >= 3)
  }
  // Every concealed group needs a first and second tile; only triplets need a third.
  const setsNeeded = 4 - fixed
  const retained =
    Math.min(kinds, setsNeeded + 1) +
    Math.min(pairKinds, setsNeeded + 1) +
    Math.min(tripletKinds, setsNeeded)
  let best = 3 * setsNeeded + 1 - retained
  if (!fixed) {
    const seven = 6 - pairs + Math.max(0, 7 - pairs - liveSingles)
    best = Math.min(best, seven, kokushiShanten(counts))
  }
  for (let suit = 0; suit < 3; suit++) {
    if (meldSuitMask & ~(1 << suit)) continue
    const suited = counts.slice()
    for (let i = 0; i < 27; i++) if (Math.floor(i / 9) !== suit) suited[i] = 0
    best = Math.min(best, standardShanten(suited, fixed))
  }
  if (fixed <= 1 && best > generic) {
    for (const pattern of straights) {
      let missing = 0
      for (const i of pattern) if (!counts[i]) missing += seen[i] >= 4 ? 14 : 1
      if (missing > best || missing > 3) continue
      const rest = counts.slice()
      for (const i of pattern) if (rest[i]) rest[i]--
      best = Math.min(best, missing + standardShanten(rest, 3 + fixed))
    }
  }
  return Math.max(generic, best)
}

// At the exchange, three tiles arrive together. Among similarly advanced
// hands, keep a near-complete three-suit sequence or full straight intact.
function straightCoverage(counts) {
  return Math.max(...straights.map(pattern =>
    pattern.reduce((n, tile) => n + Number(counts[tile] > 0), 0)))
}

module.exports = { routeDistance, straightCoverage }
