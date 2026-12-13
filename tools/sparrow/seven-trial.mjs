// One changed seat per replay. V2 can diverge only when declaring riichi.
// Until then, all seat comparisons reuse the same deterministic prefix.
import assert from 'node:assert/strict'
import game from '../../miniprogram/mahjong/engine/table.js'
import fair from '../../miniprogram/mahjong/fair/protocol.js'
import {original,upgraded,classic,chooseBot,exchangeBot} from '../../server/peak-bots.mjs'

const [pool,start,count]=process.argv.slice(2)
assert.ok(['mirror','classic'].includes(pool))
function run(g,hero,branches){
  for(let j=0;g.phase!=='ended';j++){
    assert(j<600)
    const s=game.actor(g)
    if(s===null||g.phase==='kokushiRoll'||(pool==='classic'&&s!==hero)){game.autoStep(g);continue}
    const r=g.phase!=='turn'
    const options=r?game.responseOptions(g,s).map(kind=>({kind})):game.turnOptions(g)
    const a=chooseBot(branches||s!==hero?original:upgraded,g,s,options,r)
    if(branches&&a.kind==='riichi'){
      const b=chooseBot(upgraded,g,s,options,r)
      if(a.tile!==b.tile){
        const copy=structuredClone(g)
        game.takeTurn(copy,b)
        branches[s]=run(copy,s,null)[s]
      }
    }
    if(r)game.respond(g,a.kind,s)
    else game.takeTurn(g,a)
  }
  assert.equal(g.players.reduce((a,p)=>a+p.score,0),0)
  return g.players.map((p,s)=>[p.score,p.score-(g.dealerMa?.delta[s]||0),+g.results.some(w=>w.seat===s),+g.results.some(w=>w.source===s)])
}
for(let i=+start;i<+start + +count;i++){
  const domain=pool==='mirror'?'985-peak-seven-v2':'985-peak-seven-classic'
  const g=game.newRound(null,20,{key:fair.hash([domain,i])})
  game.exchangeAll(g,g.players.map((p,s)=>exchangeBot(pool==='mirror'||s===i%4?original:classic,p.hand)))
  const branches={},base=run(g,i%4,branches)
  console.log(JSON.stringify([i,...Object.entries(branches).map(([s,b])=>[+s,base[s],b])]))
}
