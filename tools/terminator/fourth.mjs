// Offline only. Scores below rank candidate decisions, not calibrated probabilities.
import bot from '../../miniprogram/mahjong/engine/bot.js'
import tiles from '../../miniprogram/mahjong/engine/tiles.js'
import risk from '../../miniprogram/mahjong/engine/risk-features.js'
import {estimate} from './boundary.mjs'

// Compare paying for a robbed added kong with discarding the same tile.
// Use the existing ron model as a proxy and one equal fan unit on each path.
export function addedExposure(view,seat,tile) {
  const self=view.players[seat]
  const seen=tiles.knownPhysicalCounts({concealedTiles:self.hand,melds:self.melds,
    doraIndicators:view.indicators,publicTiles:view.players.flatMap(p=>p.river),
    opponentMelds:view.players.flatMap((p,j)=>j===seat?[]:p.melds.filter(m=>m.kind!=='concealedKan'))})
  const dora=tiles.countsFromTiles(view.indicators.map(tiles.nextDora))
  const i=tiles.tileIndex(tile), shape=risk.tileShape(i,seen)
  let excess=0
  for(const [winner,p] of view.players.entries()) {
    if(winner===seat) continue
    const q=risk.ronChance(i,tile,shape,risk.opponentView(p,view.wall.length),dora)
    const data={payer:seat,winner,dealer:view.dealer,count:view.dealerMaCount,
      wall:view.wall.length,payerReady:false,winnerReady:!!p.riichi,seen}
    excess+=q*(estimate(data,'addedKan').total-estimate(data,'discard').total)
  }
  return excess
}

export function fourthChoice(view,seat,proposal,third) {
  const {classic,review}=third
  if(classic.kind==='addedKan' && !view.players[seat].riichi) {
    const excess=addedExposure(view,seat,classic.tile)
    if(excess>=0.5) {
      // Re-score legal alternatives. Don't force a discard of the dangerous tile.
      const options=view.options.filter(o=>o.kind!=='addedKan')
      const selected=bot.chooseAction({...view,options},seat,options,false)
      return {classic,selected,review:{reason:'avoid-rob',excess},previous:third.selected}
    }
  }
  if(review?.reason==='protect-draws') {
    const {before,after}=proposal.review
    const saved=review.draws[0]
    const premium=before.weighted-after.weighted
    const budget=0.04*saved*Math.min(1,view.wall.length/24)
    if(premium>budget) return {classic,selected:proposal.selected,previous:third.selected,
      review:{reason:'limit-push',saved,premium,budget}}
  }
  return third
}
