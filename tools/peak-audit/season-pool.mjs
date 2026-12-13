// Generate matched final scores. Seat zero follows each policy against
// the three actual ranked lineups. Every cell uses the same original deal.
import assert from 'node:assert/strict'
import game from '../../miniprogram/mahjong/engine/table.js'
import fair from '../../miniprogram/mahjong/fair/protocol.js'
import {classic,terminator,upgraded,exchangeBot,playBot} from '../../server/peak-bots.mjs'

const versions=[classic,terminator,upgraded]
function score(key,player,opponents){
  const g=game.newRound(null,20,{key})
  const random=fair.integers(key,'weak-discard')
  game.exchangeAll(g,g.players.map((p,s)=>exchangeBot(s?opponents:player??classic,p.hand)))
  for(let step=0;g.phase!=='ended';step++){
    assert.ok(step<600)
    const seat=game.actor(g)
    if(seat!==0 || player || g.phase==='kokushiRoll'){
      playBot(game,g,seat,seat===0?player:opponents)
    }else if(g.phase==='turn'){
      game.takeTurn(g,game.turnOptions(g).find(o=>o.kind==='win') ||
        {kind:'discard',tile:g.players[0].hand[random(g.players[0].hand.length)]})
    }else game.respond(g,game.responseOptions(g,0).includes('win')?'win':'pass',0)
  }
  assert.equal(g.players.reduce((n,p)=>n+p.score,0),0)
  return g.players[0].score
}
const [start,count]=process.argv.slice(2).map(Number)
assert.ok(Number.isSafeInteger(start)&&start>=0&&Number.isSafeInteger(count)&&count>0)
for(let i=start;i<start+count;i++){
  const key=fair.hash(['985-peak-season-v1',i])
  console.log(JSON.stringify([i,...versions.map(op=>[...versions,null].map(p=>score(key,p,op)))]))
}
