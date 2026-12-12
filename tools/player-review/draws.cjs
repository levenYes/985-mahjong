'use strict'
const {calculateShanten,clearShantenCache}=require('../../miniprogram/mahjong/engine/shanten')
const {TILE_IDS,countsFromTiles,tileIndex,knownPhysicalCounts}=require('../../miniprogram/mahjong/engine/tiles')
const {discardHints}=require('../../miniprogram/mahjong/engine/wait-hint')
const {scoreWinningHand}=require('../../miniprogram/mahjong/engine/scoring')

function removeOne(hand,tile){
  const next=hand.slice()
  next.splice(next.indexOf(tile),1)
  return next
}

// Only index comparable turns on import. Enumerating continuations is deferred
// until a player selects a point. The view is already stripped by visibleTurn.
function approach({view,hiddenKans},discard){
  const {hand,melds}=view.players[0]
  const distance=out=>calculateShanten(countsFromTiles(removeOne(hand,out)),melds.length)
  if(distance(discard)!==1) return null
  const options=[]
  for(const out of new Set(hand)){
    const n=distance(out)
    if(n<1) return null
    if(n===1) options.push(out)
  }
  return options.length>1?{view,hiddenKans,discard,options}:null
}

function routesAfterDraw(view,first,hand,tile){
  const [self,...others]=view.players
  // Both the first discard and the hypothetical draw remain visible, even
  // when the second discard has the same value as a future winning tile.
  const next={...self,hand,river:self.river.concat(first)}
  const hints=discardHints({...view,drawn:tile,players:[next,...others]},false)
  const routes=[]
  for(const discard of new Set(hand)){
    const hint=hints[hand.indexOf(discard)]
    if(!hint) continue
    const base=removeOne(hand,discard)
    const cards=hint.cards.map(({tile,remaining})=>{
      const input={concealedTiles:base.concat(tile),melds:self.melds,winTile:tile,doraIndicators:view.indicators}
      const methods=[],qualifications=new Set()
      for(const winMethod of ['tsumo','ron']){
        const score=scoreWinningHand({...input,context:{winMethod}})
        if(!score.legal) continue
        methods.push(winMethod)
        for(const q of score.qualifications) qualifications.add(q.label)
      }
      return {tile,remaining,methods,qualifications:[...qualifications]}
    })
    routes.push({discard,cards,total:hint.total})
  }
  return routes.sort((a,b)=>b.total-a.total)
}

function progression({view,discard,options,hiddenKans}){
  const [self,...others]=view.players
  const rivers=view.players.flatMap(p=>p.river)
  const seen=knownPhysicalCounts({concealedTiles:self.hand,melds:self.melds,doraIndicators:view.indicators,
    opponentDiscards:rivers,opponentMelds:others.flatMap(p=>p.melds)})
  const count=(list,tile)=>list.filter(t=>t===tile).length
  const spent=TILE_IDS.filter((t,i)=>seen[i]===4).map(tile=>{
    const hand=count(self.hand,tile),discards=count(rivers,tile),indicators=count(view.indicators,tile)
    return {tile,hand,rivers:discards,melds:4-hand-discards-indicators,indicators}
  })
  const distance=hand=>calculateShanten(countsFromTiles(hand),self.melds.length)
  function evaluate(out){
    const hand=removeOne(self.hand,out).sort((a,b)=>tileIndex(a)-tileIndex(b))
    const draws=[]
    let structural=0,qualified=0,effective=0
    for(const [i,tile] of TILE_IDS.entries()){
      const remaining=4-seen[i]
      if(remaining<=0) continue
      const next=hand.concat(tile)
      if(distance(next)!==0 || ![...new Set(next)].some(t=>distance(removeOne(next,t))===0)) continue
      const routes=routesAfterDraw(view,out,next,tile)
      const status=!routes.length?'unqualified':routes[0].total===0?'exhausted':'effective'
      structural+=remaining
      if(routes.length) qualified+=remaining
      if(status==='effective') effective+=remaining
      draws.push({tile,remaining,status,routes})
    }
    return {discard:out,hand,draws,structural,qualified,effective}
  }
  try {
    const actual=evaluate(discard)
    const alternatives=options.filter(t=>t!==discard).map(evaluate)
      .sort((a,b)=>b.effective-a.effective || tileIndex(a.discard)-tileIndex(b.discard))
    return {hand:self.hand,drawn:view.drawn,hiddenKans,spent,actual,alternatives}
  } finally { clearShantenCache() }
}
module.exports={approach,progression}
