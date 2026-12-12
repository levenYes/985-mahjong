// Labels come from synthetic opponents. Only features from observe reach the model.
import game from '../../miniprogram/mahjong/engine/table.js'
import fair from '../../miniprogram/mahjong/fair/protocol.js'
import scoring from '../../miniprogram/mahjong/engine/scoring.js'
import shanten from '../../miniprogram/mahjong/engine/shanten.js'
import tiles from '../../miniprogram/mahjong/engine/tiles.js'
import { observe, features } from './view.mjs'
const [start, count] = process.argv.slice(2).map(Number)
for (let i = start; i < start + count; i++) {
  const key = fair.hash(['985-sparrow-v1', 'learn', i])
  const g = game.newRound(undefined, 20, { key })
  game.exchangeAll(
    g,
    g.players.map((p) => game.suggestExchange(p.hand)),
  )
  const data = []
  for (let j = 0; g.phase !== 'ended'; j++) {
    if (g.phase === 'turn' && !g.players[g.turn].riichi) {
      const v = observe(g, g.turn)
      const rival = v.rivals[(i + j) % 3],
        p = g.players[rival.s]
      const h = tiles.countsFromTiles(p.hand)
      const ready = shanten.calculateShanten(h, p.melds.length) === 0
      for (const tile of new Set(v.hand)) {
        const k = tiles.tileIndex(tile)
        const win =
          ready &&
          scoring.scoreWinningHand({
            concealedTiles: p.hand.concat(tile),
            winTile: tile,
            melds: p.melds,
            doraIndicators: g.indicators,
            context: { winMethod: 'ron', riichi: p.riichi },
          }).legal
        data.push(
          ...features(v, rival, k).map((x) => Math.round(x * 100)),
          +win,
          +(!p.riichi && h[k] >= 2),
        )
      }
    }
    game.autoStep(g)
  }
  process.stdout.write(Buffer.from(data))
}
