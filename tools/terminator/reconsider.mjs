// Research only. Called with the same per-seat observations as the classic bot.
import tiles from '../../miniprogram/mahjong/engine/tiles.js'
import shanten from '../../miniprogram/mahjong/engine/shanten.js'
import routes from '../../miniprogram/mahjong/engine/routes.js'
import danger from '../../miniprogram/mahjong/engine/bot-defense.js'
import risk from '../../miniprogram/mahjong/engine/risk-features.js'
import scoring from '../../miniprogram/mahjong/engine/scoring.js'
import ma from '../../miniprogram/mahjong/engine/ma-payments.js'

const {TILE_IDS, countsFromTiles, tileIndex, nextDora, knownPhysicalCounts}=tiles

// Expected cost to the discarder of a one-point ordinary ron, including ma.
// Reuse the settlement transfer direction, including dealer-to-self transfers.
// The actual wall is not available. Even the fresh-wall boundary is an estimate
// because a win can reveal more indicators before dealing the ma.
export function exposure(seat, dealer, count, remaining, seen) {
  const factors=[1,1,1,1]
  if(!Number.isInteger(dealer) || dealer<0 || dealer>3 || !Number.isSafeInteger(count) || count<=0)
    return factors
  const weights=[0,0,0,0]
  for(let i=0;i<34;i++) {
    const offset=i<27?i%9:i-27
    weights[(dealer+offset)%4]+=remaining<count?4:Math.max(0,4-seen[i])
  }
  const total=weights.reduce((x,y)=>x+y,0)
  if(!total) return factors
  for(let to=0;to<4;to++) {
    if(to===seat) continue
    weights.forEach((weight,hit)=>{
      ma.forEachMaTransfer(hit,dealer,{to,payers:[seat],amount:1},(from,target,amount)=>{
        if(from===seat && target!==seat) factors[to]+=amount*count*weight/total
      })
    })
  }
  return factors
}

export function riskModel(view,seat,seen,dora) {
  const counts=exposure(seat,view.dealer,view.dealerMaCount,view.wall.length,seen)
  const opponents=view.players.map(p=>risk.opponentView(p,view.wall.length))
  return tile=>{
    const i=tileIndex(tile), shape=risk.tileShape(i,seen)
    let raw=0,weighted=0
    for(let other=0;other<4;other++) {
      if(other===seat) continue
      const value=risk.ronChance(i,tile,shape,opponents[other],dora)
      raw+=value
      weighted+=value*counts[other]
    }
    // The reference scale is a 20-ma table with evenly distributed hits.
    return {raw,weighted}
  }
}

// Remove the current singleton from six pairs. Count possible next draws that
// could replace it and leave more unseen winning copies without dropping fan.
// Evaluate only a single seven-pairs wait, not other hand shapes.
function switchDraws(view,player,seen,discard,hint) {
  if(player.melds.length || hint.cards.length!==1) return
  const rest=player.hand.slice()
  rest.splice(rest.indexOf(discard),1)
  const wait=hint.cards[0].tile
  if(!rest.includes(wait)) return
  rest.splice(rest.indexOf(wait),1)
  if(rest.length!==12 || countsFromTiles(rest).some(n=>n%2)) return
  const fan=tile=>{
    const score=scoring.scoreWinningHand({concealedTiles:rest.concat(tile,tile),
      winTile:tile,melds:[],doraIndicators:view.indicators,context:{winMethod:'ron',riichi:true}})
    return score.legal?score.totalFan:0
  }
  const before=fan(wait)
  if(!before) return
  let improving=0, unseen=0
  for(const [i,tile] of TILE_IDS.entries()) {
    const n=Math.max(0,4-seen[i])
    unseen+=n
    if(tile!==wait && n-1>hint.total && fan(tile)>=before) improving+=n
  }
  return {improving,unseen}
}

export function distance(player,seen,dora,tile) {
  const counts=countsFromTiles(player.hand)
  counts[tileIndex(tile)]--
  const fixed=player.melds.length
  const generic=shanten.calculateShanten(counts,fixed)
  let treasure=counts.reduce((sum,n,i)=>sum+n*dora[i],0), mask=0
  for(const m of player.melds) {
    const i=tileIndex(m.tile)
    treasure+=(m.kind==='pon'?3:4)*dora[i]
    if(i<27) mask|=1<<Math.floor(i/9)
  }
  return {generic,route:routes.routeDistance(counts,fixed,mask,seen,treasure,generic)}
}

export function reconsider(view,seat,classic,hint) {
  const player=view.players[seat], wall=view.wall.length
  const hold={classic,selected:classic}
  if(classic.kind!=='discard' || player.riichi || (!hint && wall>8 && !view.players.some(p=>p.riichi))) return hold
  const seen=knownPhysicalCounts({concealedTiles:player.hand,melds:player.melds,doraIndicators:view.indicators,
    publicTiles:view.players.flatMap(p=>p.river),opponentMelds:view.players.flatMap((p,i)=>i===seat?[]:p.melds)})
  const dora=countsFromTiles(view.indicators.map(nextDora))
  const riskFor=riskModel(view,seat,seen,dora)
  const before=riskFor(classic.tile)
  if(hint) {
    const draws=switchDraws(view,player,seen,classic.tile,hint)
    if(!draws) return hold
    const keep=hint.total<2 || draws.improving*4>=draws.unseen || before.weighted>=0.06
    const review={reason:keep?'keep-flexibility':'initiative',...draws,before}
    if(keep) return {...hold,review}
    return {classic,selected:{kind:'riichi',tile:classic.tile},hint,review}
  }

  const threshold=wall<=4?0.045:wall<=16?0.11:0.21
  if(before.weighted<threshold) return hold
  const original=distance(player,seen,dora,classic.tile)
  if(original.generic<=0) return hold
  const costs=danger.discardDanger(view,seat,seen,dora)
  const liability=tile=>Math.max(costs.honorCosts[tileIndex(tile)],costs.fourthCosts[tileIndex(tile)])
  let best=before,selected=classic,after=original
  for(const tile of new Set(player.hand)) {
    if(tile===classic.tile || liability(tile)>liability(classic.tile)) continue
    const alt=riskFor(tile)
    if(alt.raw>=before.raw || alt.weighted>=best.weighted || before.weighted-alt.weighted<threshold) continue
    const next=distance(player,seen,dora,tile)
    if(next.generic>original.generic || next.route>original.route) continue
    selected={kind:'discard',tile}
    best=alt
    after=next
  }
  if(selected===classic) return hold
  return {classic,selected,review:{reason:'defend',before,after:best,original,next:after}}
}
