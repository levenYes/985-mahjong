// Offline only. Project the public result of a successful pon, never the
// other claimants' answers. No extra draw, kan indicator or closed-hand option.
import tiles from '../../miniprogram/mahjong/engine/tiles.js'
import shanten from '../../miniprogram/mahjong/engine/shanten.js'
import scoring from '../../miniprogram/mahjong/engine/scoring.js'
import {riskModel} from './reconsider.mjs'

export function projectPon(view,seat,source) {
  const tile=view.pending.tile
  if(!Number.isInteger(source) || source===seat || view.players[source]?.river.at(-1)!==tile) return
  const hand=view.players[seat].hand.slice()
  for(let i=0;i<2;i++){
    const j=hand.indexOf(tile)
    if(j<0) return
    hand.splice(j,1)
  }
  const players=view.players.map((p,i)=>{
    if(i===seat) return {...p,hand,melds:p.melds.concat({kind:'pon',tile}),passedDiscards:[]}
    if(i===source) return {...p,river:p.river.slice(0,-1)}
    const passed=p.passedDiscards||[]
    return {...p,passedDiscards:passed.includes(tile)?passed:passed.concat(tile)}
  })
  return {...view,players,options:[],drawn:null,pending:null}
}

// Count an unseen copy once even when both methods win. The maximum fan
// protects a high-value out. No bonus for an unknown later indicator.
export function liveWaits(player,indicators,seen,cut){
  const {melds}=player,hand=player.hand.slice()
  if(cut) hand.splice(hand.indexOf(cut),1)
  let copies=0,maxFan=0
  if(shanten.calculateShanten(tiles.countsFromTiles(hand),melds.length)===0){
    for(const [i,winTile] of tiles.TILE_IDS.entries()){
      const left=4-seen[i]
      if(left<=0) continue
      let fan=0
      const cards={concealedTiles:hand.concat(winTile),melds,winTile,doraIndicators:indicators}
      for(const winMethod of ['ron','tsumo']){
        const result=scoring.scoreWinningHand({...cards,context:{winMethod}})
        if(result.legal) fan=Math.max(fan,result.totalFan)
      }
      if(fan>0){
        copies+=left
        maxFan=Math.max(maxFan,fan)
      }
    }
  }
  return {copies,maxFan}
}

export function declinePon({before,after,risk,protectedCut}) {
  if(protectedCut || !after.copies || after.maxFan>3 || risk.raw<0.07) return false
  // Reuse the ordinary 0.21 v2 risk unit. Give a gain of at least four
  // unseen winning tiles one more unit of room to keep attacking.
  return risk.weighted >= (after.copies-before.copies>=4 ? 0.63 : 0.42)
}

export function tenthResponse(view,seat,source,classic,chooseCut){
  const hold={classic,selected:classic}
  const self=view.players[seat]
  if(self.melds.length>=3 || view.options.some(o=>o.kind==='openKan') ||
     !view.players.some((p,i)=>i!==seat && p.riichi)) return hold
  const projected=projectPon(view,seat,source)
  if(!projected) return hold
  const discard=chooseCut(projected)
  if(discard.kind!=='discard') return hold
  const cut=discard.tile
  // Two concealed copies and the claimed river tile become one public set.
  // The ensuing discard also remains visible, so both paths use one count.
  const seen=tiles.knownPhysicalCounts({concealedTiles:self.hand,melds:self.melds,
    doraIndicators:view.indicators,publicTiles:view.players.flatMap(p=>p.river),
    opponentMelds:view.players.flatMap((p,i)=>i===seat?[]:p.melds)})
  const dora=tiles.countsFromTiles(view.indicators.map(tiles.nextDora))
  const risk=riskModel(projected,seat,seen,dora)(cut)
  const protectedCut=projected.players.every((p,i)=>i===seat || !p.riichi || p.passedDiscards?.includes(cut))
  const before=liveWaits(self,view.indicators,seen)
  const after=liveWaits(projected.players[seat],view.indicators,seen,cut)
  const review={cut,risk,protectedCut,before,after}
  if(!declinePon(review)) return {...hold,review:{...review,reason:'keep-pon'}}
  return {classic,selected:{kind:'pass'},previous:classic,review:{...review,reason:'decline-pon'}}
}

// v11 only reverses wide-wait passes. Its comparison marker refers to v10.
export function preserveWidePon(tenth){
  if(!tenth.previous) return tenth
  const {previous,...same}=tenth
  const {before,after}=tenth.review
  if(after.copies-before.copies<4) return same
  return {classic:tenth.classic,selected:previous,previous:tenth.selected,
    review:{...tenth.review,reason:'restore-pon'}}
}
