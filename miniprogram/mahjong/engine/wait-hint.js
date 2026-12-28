const { TILE_IDS, tileIndex, countsFromTiles, knownPhysicalCounts, tileLabel } = require('./tiles')
const { calculateShanten } = require('./shanten')
const { scoreWinningHand } = require('./scoring')

function visibleCounts(g) {
  const [self, ...others] = g.players
  const seen = knownPhysicalCounts({
    concealedTiles:self.hand, melds:self.melds, doraIndicators:g.indicators,
    opponentDiscards:g.players.flatMap(p => p.river),
    publicTiles:others.flatMap(p => p.openHand || []),
    opponentMelds:others.flatMap(p => p.melds.filter(m => m.tile)),
  })
  // A rob offer identifies all four copies, whether the kong was concealed or added.
  if (g.phase === 'rob' && g.pending) seen[tileIndex(g.pending.tile)] = 4
  return seen
}

function unseenCopies(g) {
  const seen = visibleCounts(g)
  const remaining = {}
  for (const tile of g.players[0].hand) remaining[tile] = Math.max(0, 4 - seen[tileIndex(tile)])
  return remaining
}

function passLimit(fan,cap) {
  return fan>=cap ? '已封顶，下次摸牌前不能再接炮' : '下次摸牌前，只能接'+(fan+1)+'番及以上的炮'
}

function offerLabel(offer) {
  return [...offer.tags,offer.fan+'番'].join(' · ')
}

function waitHint(g, selected, declaringRiichi) {
  if (!['turn', 'response', 'rob'].includes(g.phase)) return null
  const self = g.players[0]
  const base = self.hand.slice()
  const readyLength = 13 - 3 * self.melds.length
  let discard = ''
  if (base.length === readyLength + 1) {
    if (g.phase !== 'turn' || g.actor !== 0) return null
    const index = selected >= 0 ? selected : g.drawn ? base.lastIndexOf(g.drawn) : -1
    if (index < 0 || index >= base.length) return null
    discard = base.splice(index, 1)[0]
    if (declaringRiichi && !g.options.some(o => o.kind === 'riichi' && o.tile === discard)) return null
  }
  if (base.length !== readyLength || calculateShanten(countsFromTiles(base), self.melds.length) !== 0) return null

  if (g.variant==='sichuan') {
    const seen=visibleCounts(g)
    const earthly=g.bloodVersion===2 && g.dealer!==0 && self.draws===0
    // A selected discard previews a future hand, not the current winning draw.
    const offer=selected<0 && g.winOffer
    const selfDraw=g.phase==='turn'
    const offeredTile=offer && (selfDraw ? g.drawn : g.pending.tile)
    const notice=offer ? '本次'+tileLabel(offeredTile)+' · '+offerLabel(offer)
      : g.passedFan>=0 ? passLimit(g.passedFan,g.cap) : ''
    const cards=require('../sichuan').get().waits(self,base,g.cap,g.bloodVersion||1).map(({tile,fan})=>{
      const now=tile===offeredTile
      const drawFan=now && selfDraw ? offer.fan : earthly ? g.cap : Math.min(g.cap,fan+1)
      const pointFan=now && !selfDraw ? offer.fan : fan
      const point=g.passedFan==null || pointFan>g.passedFan ? '点胡'+pointFan+'番'
        : g.passedFan>=g.cap ? '暂不能接炮' : '点胡需加番'
      return {tile,label:tileLabel(tile),remaining:Math.max(0,4-seen[tileIndex(tile)]),
        fan:'自摸'+drawFan+'番 / '+point}
    })
    return cards.length?{cards,notice,discard:offer ? '' : discard && tileLabel(discard),total:cards.reduce((n,c)=>n+c.remaining,0)}:null
  }
  const held = knownPhysicalCounts({concealedTiles:base, melds:self.melds})
  const seen = visibleCounts(g)
  const cards = []
  let total = 0
  for (const [index, tile] of TILE_IDS.entries()) {
    if (held[index] >= 4) continue
    const hand = {concealedTiles:base.concat(tile), winTile:tile, melds:self.melds, doraIndicators:g.indicators}
    const context = {riichi:!!(self.riichi || declaringRiichi), openRiichi:!!self.openHand || declaringRiichi==='open'}
    const fanFor = winMethod => {
      const result = scoreWinningHand({...hand, context:{...context, winMethod}})
      if (!result.legal) return ''
      return result.shape === 'kokushi' ? result.totalFan + '–' + (result.totalFan + 5) : String(result.totalFan)
    }
    const selfDraw = fanFor('tsumo'), ron = fanFor('ron')
    if (!selfDraw && !ron) continue
    const fan = selfDraw === ron ? selfDraw + '番' :
      [selfDraw && '自摸' + selfDraw + '番', ron && '点胡' + ron + '番'].filter(Boolean).join(' / ')
    const remaining = Math.max(0, 4 - seen[index])
    cards.push({tile, label:tileLabel(tile), fan, remaining})
    total += remaining
  }
  return cards.length ? {cards, total, discard:discard && tileLabel(discard)} : null
}

function discardHints(g, declaringRiichi) {
  const self = g.players[0]
  if (g.phase !== 'turn' || g.actor !== 0 || self.hand.length !== 14 - 3 * self.melds.length) return []
  const byTile = new Map()
  return self.hand.map((tile, index) => {
    if (self.riichi && index !== self.hand.length - 1) return null
    if (!byTile.has(tile)) byTile.set(tile, waitHint(g, index, declaringRiichi))
    return byTile.get(tile)
  })
}

module.exports = {waitHint, discardHints, unseenCopies, visibleCounts, passLimit, offerLabel}
