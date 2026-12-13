// First open set only. No guessing a supplementary tile, a new indicator,
// other players' answers or the hands behind their exposed sets.
import tiles from '../../miniprogram/mahjong/engine/tiles.js'
import bot from '../../miniprogram/mahjong/engine/bot.js'
import routes from '../../miniprogram/mahjong/engine/routes.js'
import shanten from '../../miniprogram/mahjong/engine/shanten.js'
import {distance} from './reconsider.mjs'
import {projectPon,liveWaits} from './tenth.mjs'

export function twelfthChoice(view,seat,source,classic){
  const keep={classic,selected:classic}
  const self=view.players[seat]
  if(!view.pending||self.melds.length||self.riichi||
     classic.kind!=='pon'||view.options.some(o=>o.kind==='win'))return keep
  const tile=view.pending.tile
  const honor=tiles.tileIndex(tile)>=27
  const counts=tiles.countsFromTiles(self.hand)
  const pairs=counts.reduce((n,x)=>n+(x>>1),0)
  if(pairs>2)return keep
  const seen=tiles.knownPhysicalCounts({concealedTiles:self.hand,melds:self.melds,
    doraIndicators:view.indicators,publicTiles:view.players.flatMap(p=>p.river),
    opponentMelds:view.players.flatMap((p,i)=>i===seat?[]:p.melds)})
  if(liveWaits(self,view.indicators,seen).copies)return keep
  if(!view.options.some(o=>o.kind==='pon'))return keep
  const next=projectPon(view,seat,source)
  if(!next)return keep
  // Calling consumes two copies from this hand and one from the river.
  // The visible counts stay fixed, including the ensuing discard.
  const cut=bot.chooseAction(next,seat,[],false).tile
  const after=liveWaits(next.players[seat],view.indicators,seen,cut)
  const dora=tiles.countsFromTiles(view.indicators.map(tiles.nextDora))
  const treasure=counts.reduce((n,c,i)=>n+c*dora[i],0)
  const before=routes.routeDistance(counts,0,0,seen,treasure,shanten.calculateShanten(counts))
  const projected=distance(next.players[seat],seen,dora,cut).route
  const review={pairs,cut,after,before,projected}
  if(after.copies)return keep
  const straight=!honor && routes.straightCoverage(counts)>=7
  if(projected<before&&!straight)return keep
  return {classic,selected:{kind:'pass'},review:{...review,reason:projected>=before?'stay-closed':'keep-straight'}}
}
