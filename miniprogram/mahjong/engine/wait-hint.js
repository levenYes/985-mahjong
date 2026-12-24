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
    const cards=require('../sichuan').get().waits(self,base,g.cap,g.bloodVersion||1).map(({tile,fan})=>({
      tile,label:tileLabel(tile),remaining:Math.max(0,4-seen[tileIndex(tile)]),
      fan:'自摸'+(earthly?g.cap:Math.min(g.cap,fan+1))+'番 / 点胡'+fan+'番'
    }))
    return cards.length?{cards,discard:discard && tileLabel(discard),total:cards.reduce((n,c)=>n+c.remaining,0)}:null
  }
  const context = {riichi:!!(self.riichi || declaringRiichi), openRiichi:!!self.openHand || declaringRiichi==='open'}
  const cards = standardWaits(base, self.melds, g.indicators, context)
  const seen = visibleCounts(g)
  let total = 0
  for (const card of cards) {
    card.remaining = Math.max(0, 4 - seen[tileIndex(card.tile)])
    total += card.remaining
  }
  return cards.length ? {cards, total, discard:discard && tileLabel(discard)} : null
}

function standardWaits(base, melds, indicators, context) {
  const held = knownPhysicalCounts({concealedTiles:base, melds})
  const cards = []
  for (const [index, tile] of TILE_IDS.entries()) {
    if (held[index] >= 4) continue
    const hand = {concealedTiles:base.concat(tile), winTile:tile, melds, doraIndicators:indicators}
    const fanFor = winMethod => {
      const result = scoreWinningHand({...hand, context:{...context, winMethod}})
      if (!result.legal) return ''
      return result.shape === 'kokushi' ? result.totalFan + '–' + (result.totalFan + 5) : String(result.totalFan)
    }
    const selfDraw = fanFor('tsumo'), ron = fanFor('ron')
    if (!selfDraw && !ron) continue
    const fan = selfDraw === ron ? selfDraw + '番' :
      [selfDraw && '自摸' + selfDraw + '番', ron && '点胡' + ron + '番'].filter(Boolean).join(' / ')
    cards.push({tile, label:tileLabel(tile), fan})
  }
  return cards
}

// One entry per relative seat. Only the public declaration, kongs and
// indicators can affect the list. A later private draw must not change it.
function openWaitLabel(cache, seat, {openHand, melds}, indicators) {
  if (openHand.length !== 13 - 3 * melds.length || melds.some(m=>!m.tile)) return ''
  const key=JSON.stringify([openHand,melds,indicators])
  if (cache[seat]?.key===key) return cache[seat].label
  const cards=standardWaits(openHand,melds,indicators,{riichi:true,openRiichi:true})
  let label=cards.map(c=>c.label).join(' ')
  if (cards.length===13) label='1/9万筒索\n东南西北\n中发白'
  else if (cards.length===9 && cards.every(c=>c.tile[1]===cards[0].tile[1])) label='1–9'+cards[0].label[1]
  else if (cards.length>=3 && cards.every(c=>c.label[1] && c.label[1]===cards[0].label[1])) {
    const ranks=cards.map(c=>c.label[0])
    label=ranks.length<=4 ? ranks.join('·')+cards[0].label[1] : ranks.join('')+cards[0].label[1]
  } else if (cards.length>=3) label=cards.map((c,i)=>(!i?'':i%2?' ':'\n')+c.label).join('')
  cache[seat]={key,label}
  return label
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

module.exports = {openWaitLabel, waitHint, discardHints, unseenCopies, visibleCounts}
