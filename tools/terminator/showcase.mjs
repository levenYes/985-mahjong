import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import game from '../../miniprogram/mahjong/engine/table.js'
import tiles from '../../miniprogram/mahjong/engine/tiles.js'
import {deal,play} from './experiment.mjs'
import {strategyName} from './strategy.mjs'

function outcome(run,seat,id,action) {
  const winner=run.final.results.find(r=>r.seat===seat)
  const {net,withoutMa}=run.outcomes[seat]
  assert.ok(winner || run.final.results.length===0)
  return {
    name:strategyName(id), action:action.kind==='riichi'?'立直':'默听', net, withoutMa,
    win:winner?(winner.source==null?'自摸':'吃胡')+tiles.tileLabel(winner.tile):'流局',
    fan:winner?.result.totalFan??0,
    scoring:winner?[...winner.result.qualifications,...winner.result.bonuses]
      .map(b=>b.label+' '+b.fan+' 番').join(' · '):'',
  }
}

// These two fixed development deals illustrate opposite outcomes. Export only
// the player's decision and the two settlement summaries, never the game state.
function example(index,seat) {
  const g=deal(index,'dev')
  const baseline=play(g,'classic',seat), trial=play(g,'terminator',seat)
  const {step,hand,classic,selected,hint,wallCount}=trial.change
  for(let n=1;n<step;n++) game.autoStep(g)
  assert.equal(game.actor(g),seat)
  assert.deepEqual(g.players[seat].hand,hand)
  assert.equal(g.drawn,hand.at(-1))
  assert.equal(classic.tile,selected.tile)
  assert.equal(hint.cards.length,1)
  const {tile:wait,remaining:unseen}=hint.cards[0]
  const from=g.players.findIndex(p=>p.river.includes(wait))
  assert.ok(from>=0 && hand.includes(wait) && unseen===2)
  return {index,step,wallCount,hand,discard:classic.tile,wait,unseen,
    riverSeat:['自己','下家','对家','上家'][(from-seat+4)%4],
    lines:[outcome(baseline,seat,'classic',classic),outcome(trial,seat,'terminator',selected)]}
}

export function cases() {
  return [example(38,3),example(71,1)]
}

export function build() {
  const rows=cases()
  const faces={}
  for (const id of new Set(rows.flatMap(row=>row.hand))) {
    const url=new URL('../../miniprogram/mahjong/assets/tiles/'+id+'.png',import.meta.url)
    const label=tiles.tileLabel(id)
    faces[id]={src:'data:image/png;base64,'+readFileSync(url,'base64'),label:id==='south'?label+'风':label}
  }
  const page=readFileSync(new URL('showcase.html',import.meta.url),'utf8')
  return page.replace('/* data */',()=>JSON.stringify({rows,faces}).replaceAll('<','\\u003c'))
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const output=resolve(process.argv[2]||join(mkdtempSync(join(tmpdir(),'985-terminator-')),'index.html'))
  writeFileSync(output,build(),{flag:'wx',mode:0o600})
  console.log(output)
}
