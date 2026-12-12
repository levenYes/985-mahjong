// Single experimental change over v2. Use only the current player's information.
import tiles from '../../miniprogram/mahjong/engine/tiles.js'
import shanten from '../../miniprogram/mahjong/engine/shanten.js'
import hints from '../../miniprogram/mahjong/engine/wait-hint.js'

const {TILE_IDS,countsFromTiles,knownPhysicalCounts}=tiles

function readyCopies(view,seat) {
  const player=view.players[seat]
  const others=view.players.filter((_,i)=>i!==seat).map(p=>({
    river:p.river,melds:p.melds.filter(m=>m.kind!=='concealedKan'),
  }))
  const seen=knownPhysicalCounts({concealedTiles:player.hand,melds:player.melds,
    doraIndicators:view.indicators,publicTiles:view.players.flatMap(p=>p.river),
    opponentMelds:others.flatMap(p=>p.melds)})
  return discard=>{
    const kept=player.hand.slice()
    kept.splice(kept.indexOf(discard),1)
    const river=player.river.concat(discard)
    let copies=0
    for(const [i,tile] of TILE_IDS.entries()) {
      if(seen[i]>=4) continue
      const hand=kept.concat(tile)
      if(shanten.calculateShanten(countsFromTiles(hand),player.melds.length)!==0) continue
      // A draw counts once if any following discard has a legal, unseen wait.
      // The hypothetical draw and both discards remain in the visible count.
      const self={hand,river,melds:player.melds,riichi:false}
      const next={phase:'turn',actor:0,indicators:view.indicators,players:[self,...others]}
      if(hand.some((out,j)=>hand.indexOf(out)===j && hints.waitHint(next,j,false)?.total>0))
        copies+=4-seen[i]
    }
    return copies
  }
}

export function protectDraws(view,seat,proposal) {
  const {classic,selected,review}=proposal
  if(review?.reason!=='defend' || review.original.generic!==1 || review.next.generic!==1 ||
     view.wall.length<4) return proposal
  const count=readyCopies(view,seat)
  if(count(selected.tile)>0) return proposal
  const kept=count(classic.tile)
  if(!kept) return proposal
  return {classic,selected:classic,review:{reason:'protect-draws',draws:[kept,0],rejected:selected.tile}}
}
