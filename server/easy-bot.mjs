// A casual player values nearby tiles and pairs. No wall order, opponent
// hands, score targeting, or hidden random handicap is used.
import game from '../miniprogram/mahjong/engine/table.js'
import bot from '../miniprogram/mahjong/engine/bot.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'
import shanten from '../miniprogram/mahjong/engine/shanten.js'

function connections(hand,indicators=[]){
  const counts=tiles.countsFromTiles(hand)
  const bonuses=tiles.countsFromTiles(indicators.map(tiles.nextDora))
  return tile=>{
    const i=tiles.tileIndex(tile)
    let value=4*(counts[i]-1)+2*bonuses[i]
    if(i<27)for(const gap of [-2,-1,1,2]){
      if(Math.floor((i+gap)/9)===Math.floor(i/9) && counts[i+gap])value+=3-Math.abs(gap)
    }
    return value
  }
}

export function easyExchange(hand){
  const value=connections(hand)
  // Give away the least connected valid group, without planning the kept hand's scoring route.
  let best, low=Infinity
  for(let i=0;i<hand.length-2;i++)for(let j=i+1;j<hand.length-1;j++)for(let k=j+1;k<hand.length;k++){
    const group=[hand[i],hand[j],hand[k]]
    if(!game.validExchange(group))continue
    const total=value(hand[i])+value(hand[j])+value(hand[k])
    if(total<low){low=total;best=group}
  }
  return best
}

export function easyAction(view,seat,options,responding){
  if(options.some(o=>o.kind==='win'))return {kind:'win'}
  const p=view.players[seat]
  // Keep normal calls and close finishes. On earlier draws use a short
  // local comparison instead of looking ahead or estimating each rival's risk.
  const counts=tiles.countsFromTiles(p.hand)
  if(responding || p.riichi || options.length || shanten.calculateShanten(counts,p.melds.length)<=0)
    return bot.chooseAction(view,seat,options,responding)
  const value=connections(p.hand,view.indicators)
  let tile,low=Infinity
  for(const t of new Set(p.hand)){
    const i=tiles.tileIndex(t)
    counts[i]--
    const distance=shanten.calculateShanten(counts,p.melds.length)
    counts[i]++
    const cost=distance*10+value(t)
    if(cost<low){low=cost;tile=t}
  }
  return {kind:'discard',tile}
}

// V2 keeps the opening plan and takes danger seriously near the end.
// In a quiet middle game the simpler V1 discard still misses some threats.
export function easyActionV2(view,seat,options,responding){
  if(view.discards<32 || view.wall.length<=28 || view.players.filter(p=>p.riichi).length>=2)
    return bot.chooseAction(view,seat,options,responding)
  return easyAction(view,seat,options,responding)
}
