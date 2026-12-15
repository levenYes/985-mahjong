const {tileIndex, suitOfIndex, nextDora} = require('../../engine/tiles')
const {visibleCounts} = require('../../engine/wait-hint')
const {tileShape} = require('../../engine/risk-features')
const {fourthSetCost} = require('../../engine/bot-defense')
const {scoreWinningHand} = require('../../engine/scoring')

function publicThreat(p, standard) {
  const exposed = p.melds.filter(m => m.kind !== 'concealedKan' && m.tile)
  const suits = exposed.map(m => suitOfIndex(tileIndex(m.tile))).filter(s => s !== null)
  const flushSuit = standard && suits.length >= 2 && suits.every(s => s === suits[0]) ? suits[0] : null
  const canClaimFourth = standard && !p.riichi && exposed.length === 3 && p.melds.length === 3
  return {p, flushSuit, canClaimFourth}
}

// Use only the playing seat's view. A tile in a river can still win in 985.
function foldDiscardIndex(g, cards) {
  const others = g.players.slice(1).filter(p => !p.won)
  const open = others.filter(p => p.openHand)
  const hidden = others.filter(p => !p.openHand).map(p => publicThreat(p, g.variant !== 'sichuan'))
  const seen = visibleCounts(g)
  const remaining = seen.map(n => Math.max(0, 4 - n))
  const dora = g.indicators.map(nextDora)
  const checked = new Set()
  let best = -1, bestRisk = Infinity
  // Start at the draw so a tie leaves the original hand intact.
  for (let i = cards.length - 1; i >= 0; i--) {
    const {tile, dim, risk} = cards[i]
    if (dim || tile !== g.players[0].hand[i] || checked.has(tile)) continue
    checked.add(tile)
    if (open.some(p => scoreWinningHand({
      concealedTiles:p.openHand.concat(tile), melds:p.melds, winTile:tile,
      doraIndicators:g.indicators, context:{winMethod:'ron',riichi:true,openRiichi:true},
    }).legal)) continue

    // Avoid supplying a third honor set before comparing less certain risks.
    if (best >= 0 && risk && !cards[best].risk) continue
    const index = tileIndex(tile), suit = suitOfIndex(index)
    const {copies, sequences} = tileShape(index, seen)
    let exposure = 0, liability = 0
    for (const {p, flushSuit, canClaimFourth} of hidden) {
      if (p.missing && p.missing === tile[1]) continue
      let threat = p.riichi || p.melds.length >= 3 ? 2 : 1
      if (flushSuit !== null && (suit === null || suit === flushSuit)) threat *= 1.5
      const last = p.river.lastIndexOf(tile)
      if (last >= 0) threat /= 2
      // A discard made after locking the hand is stronger evidence than an earlier discard.
      if (p.riichi && Number.isInteger(p.riichiRiverIndex) && last > p.riichiRiverIndex) threat /= 2
      exposure += threat
      if (canClaimFourth) liability += fourthSetCost(p.melds, tile, remaining, g.wallCount ?? 0, g.indicators)
    }
    const danger = exposure * (copies + sequences) * (dora.includes(tile) ? 1.5 : 1) + liability
    if (best < 0 || danger < bestRisk || (cards[best].risk && !risk)) {
      best = i
      bestRisk = danger
    }
  }
  return best
}

module.exports = {foldDiscardIndex}
