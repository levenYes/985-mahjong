const {tileIndex, nextDora} = require('../../engine/tiles')
const {visibleCounts} = require('../../engine/wait-hint')
const {tileShape} = require('../../engine/risk-features')
const {scoreWinningHand} = require('../../engine/scoring')

// Use only the playing seat's view. A tile in a river can still win in 985.
function foldDiscardIndex(g, cards) {
  const others = g.players.slice(1).filter(p => !p.won)
  const open = others.filter(p => p.openHand)
  const hidden = others.filter(p => !p.openHand)
  const seen = visibleCounts(g)
  const dora = g.indicators.map(nextDora)
  let best = -1, bestRisk = Infinity
  // Start at the draw so a tie leaves the original hand intact.
  for (let i = cards.length - 1; i >= 0; i--) {
    const {tile, dim, risk} = cards[i]
    if (dim || tile !== g.players[0].hand[i]) continue
    if (open.some(p => scoreWinningHand({
      concealedTiles:p.openHand.concat(tile), melds:p.melds, winTile:tile,
      doraIndicators:g.indicators, context:{winMethod:'ron',riichi:true,openRiichi:true},
    }).legal)) continue

    // Avoid supplying a third honor set before comparing less certain risks.
    if (best >= 0 && risk && !cards[best].risk) continue
    const {copies, sequences} = tileShape(tileIndex(tile), seen)
    let exposure = 0
    for (const p of hidden) {
      if (p.missing && p.missing === tile[1]) continue
      const threat = p.riichi || p.melds.length >= 3 ? 2 : 1
      exposure += p.river.includes(tile) ? threat / 2 : threat
    }
    const danger = exposure * (copies + sequences) * (dora.includes(tile) ? 1.5 : 1)
    if (best < 0 || danger < bestRisk || (cards[best].risk && !risk)) {
      best = i
      bestRisk = danger
    }
  }
  return best
}

module.exports = {foldDiscardIndex}
