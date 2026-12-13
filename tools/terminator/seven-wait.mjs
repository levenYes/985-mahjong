// Estimate the relative value of the two legal riichi discards at six
// pairs. Each vector describes the tile we would keep as the single wait.
// No wall contents, hidden hands, outcome fields, deal numbers or player IDs.
import tiles from '../../miniprogram/mahjong/engine/tiles.js'
import defense from '../../miniprogram/mahjong/engine/bot-defense.js'
import risk from '../../miniprogram/mahjong/engine/risk-features.js'

// Ridge coefficients for NEW minus ORIGINAL. See fit-seven-wait.mjs.
// The sign ranks actions. Its magnitude is not a calibrated gain in points.
const weights=[
  0.397487,1.001135,0.158517,0.500879,0.152458,-0.070945,-0.362329,
  -1.262467,-0.809961,0.386016,0.706016,-0.023690,-0.702576,0.023889,
  0.467106,0.009338,0.542772,1.078340,-0.404239,-0.156680,-0.776758,
  1.171190,0.224081,1.841984,-0.339132,0.559243,0.037047,0.824601,
]
const sum=a=>a.reduce((x,y)=>x+y,0)

// Refit on 38,480 development deals with a blended outcome target.
export const blendedWeights=Object.freeze([
  0.515863,0.363968,0.224209,-0.324139,-0.259034,0.563441,-0.823762,
  -0.990883,-0.804210,0.457824,1.202193,0.421592,-0.571005,0.651763,
  0.867604,0.114178,0.926041,0.125248,0.058403,-0.368431,-0.746267,
  1.156149,0.423746,2.326204,-0.032818,-0.202311,0.519892,0.140432,
])

export function waitComparison(view,seat,options,classic){
  const p=view.players[seat]
  if(classic.kind!=='riichi'||p.melds.length)return
  const held=tiles.countsFromTiles(p.hand)
  const odd=tile=>held[tiles.tileIndex(tile)]%2
  if(sum(held.map(n=>n>>1))!==6||!odd(classic.tile))return
  const other=options.find(o=>o.kind==='riichi'&&o.tile!==classic.tile&&odd(o.tile))
  if(!other)return
  const opponents=view.players.filter((_,j)=>j!==seat)
  const seen=tiles.knownPhysicalCounts({concealedTiles:p.hand,melds:p.melds,
    doraIndicators:view.indicators,publicTiles:view.players.flatMap(q=>q.river),
    opponentMelds:opponents.flatMap(q=>q.melds)})
  if(seen[tiles.tileIndex(classic.tile)]>=4)return
  const dora=tiles.countsFromTiles(view.indicators.map(tiles.nextDora))
  const danger=defense.discardDanger(view,seat,seen,dora)
  const ready=sum(opponents.map(q=>Number(q.riichi)))
  const wall=view.wall.length
  const publicViews=opponents.map(q=>risk.opponentView(q,wall))

  function features(tile){
    const i=tiles.tileIndex(tile),rank=i%9,suit=Math.floor(i/9)
    const honor=Number(i>=27),edge=Number(!honor&&(rank===0||rank===8))
    const center=Number(!honor&&rank>=2&&rank<=6)
    const shape=risk.tileShape(i,seen)
    const chance=sum(publicViews.map(v=>risk.ronChance(i,tile,shape,v,dora)))
    const available=d=>!honor && rank+d>=0 && rank+d<9 ? 4-seen[i+d] : 0
    const adjacent=available(-1)+available(1),wide=available(-2)+available(2)
    const same=t=>!honor&&Math.floor(tiles.tileIndex(t)/9)===suit
    const suits=opponents.map(o=>o.river.filter(same).length)
    const near=opponents.map(o=>o.river.filter(t=>same(t)&&Math.abs(tiles.tileIndex(t)-i)<=2).length)
    const colors=sum(opponents.map(o=>o.melds.filter(m=>same(m.tile)).length))
    const passed=opponents.filter(q=>q.passedDiscards?.includes(tile)).length
    const rivers=opponents.filter(q=>q.river.includes(tile)).length
    const cost=danger.costs[i]+Math.max(danger.honorCosts[i],danger.fourthCosts[i])
    const live=4-seen[i]
    return [
      live,dora[i],Number(held[i]===3),edge,center,honor,shape.sequences,
      adjacent/4,wide/4,Math.min(2,cost),Math.min(0.3,chance)*10,passed,rivers,
      sum(suits)/10,Math.min(...suits)/3,Math.max(...suits)/3,sum(near)/5,
      Math.min(...near),Math.max(...near)/3,colors,honor*wall/60,honor*ready,
      center*ready,cost*Number(ready>0),chance*Number(!ready)*10,
      dora[i]*wall/60,live*wall/60,live*ready,
    ]
  }
  // Changing the discard also swaps which tile we are waiting for.
  const from=features(other.tile),to=features(classic.tile)
  return {other,x:to.map((v,i)=>v-from[i]),copies:[from[0],to[0]]}
}

export function sevenWaitChoice(view,seat,classic,blended=false){
  const choice=waitComparison(view,seat,view.options,classic)
  if(choice){
    const {x,other,copies}=choice
    const model=blended?blendedWeights:weights
    const margin=sum(model.map((w,i)=>w*x[i]))
    if(margin>(blended?0.5:0))return {classic,selected:{kind:'riichi',tile:other.tile},previous:classic,
      review:{reason:'rank-seven-waits',copies,margin}}
  }
  return {classic,selected:classic}
}
