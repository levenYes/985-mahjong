import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import game from '../../miniprogram/mahjong/engine/table.js'
import tiles from '../../miniprogram/mahjong/engine/tiles.js'
import {deal,play} from './experiment.mjs'
import {compareActions,strategyName} from './strategy.mjs'

const relative=['自己','下家','对家','上家']
const name=tile=>({east:'东风',south:'南风',west:'西风',north:'北风',red:'红中',green:'发财',white:'白板'})[tile]||tiles.tileLabel(tile)

function outcome(run,seat,id,action,defend) {
  const winner=run.final.results.find(r=>r.seat===seat)
  const {net,withoutMa,dealIn}=run.outcomes[seat]
  const other=run.final.results[0]
  const lastKan=run.actions.findLast(([kind])=>kind==='takeTurn')?.[1]
  const robbed=other?.liability?.reason==='rob' && dealIn
  const win=robbed?name(other.tile)+(lastKan?.kind==='addedKan'?'加杠':'暗杠')+'被抢':winner?(winner.source==null?'自摸':'吃胡')+name(winner.tile):
    !other?'流局':dealIn?'放铳'+name(other.tile):other.source==null?'对手自摸'+name(other.tile):'他家点炮'
  return {
    name:strategyName(id), action:defend?'打'+name(action.tile):action.kind==='riichi'?'立直':'默听',
    tile:action.tile, net, withoutMa, win, fan:winner?.result.totalFan??0,
    scoring:winner?[...winner.result.qualifications,...winner.result.bonuses]
      .map(b=>b.label+' '+b.fan+' 番').join(' · '):'',
  }
}

// Only development examples. Two policies are grouped on a button only when
// they play the same entire line, not just when their displayed scores agree.
function example(index,seat,defend=false) {
  const g=deal(index,'dev')
  const baseline=play(g,'classic',seat), first=play(g,'terminator',seat), second=play(g,'terminator-v2',seat)
  const trial=defend?second:first
  const {step,hand,classic,selected,hint,wallCount}=trial.change
  const v2=second.change?1:0
  if(defend) assert.deepEqual(first.actions,baseline.actions)
  else assert.deepEqual(second.actions,v2?first.actions:baseline.actions)
  for(let n=1;n<step;n++) game.autoStep(g)
  assert.equal(game.actor(g),seat)
  assert.deepEqual(g.players[seat].hand,hand)
  assert.equal(g.drawn,hand.at(-1))
  const players=g.players.slice(seat).concat(g.players.slice(0,seat))
  const {review}=compareActions(g,seat,game.turnOptions(g),false,'terminator-v2')
  const row={index,seat,step,wallCount,hand,discard:classic.tile,v2,defend,review,
    dealer:relative[(g.dealer-seat+4)%4],indicators:g.indicators,
    rivers:players.map((p,i)=>({who:relative[i],river:p.river,riichi:p.riichi,
      calls:p.melds.map(m=>({kind:m.kind,tile:m.tile}))})),
    melds:players[0].melds.map(m=>m.tile),
    lines:[outcome(baseline,seat,'classic',classic,defend),outcome(trial,seat,'terminator',selected,defend)]}
  if(defend) {
    assert.equal(review.reason,'defend')
    assert.ok(players[0].melds.every(m=>m.kind==='pon'))
    return row
  }
  assert.equal(classic.tile,selected.tile)
  assert.equal(hint.cards.length,1)
  const {tile:wait,remaining:unseen}=hint.cards[0]
  const from=players.findIndex(p=>p.river.includes(wait))
  assert.ok(from>=0 && hand.includes(wait) && unseen===2)
  return {...row,wait,unseen,riverSeat:relative[from]}
}

export function cases() {
  return [example(38,3),example(71,1)]
}

export function reviewCases() {
  return [...cases(),example(319,2,true),example(259,0,true),example(463,3,true),example(387,0,true)]
}

export function build() {
  const rows=reviewCases()
  const faces={}
  for (const id of tiles.TILE_IDS) {
    const url=new URL('../../miniprogram/mahjong/assets/tiles/'+id+'.png',import.meta.url)
    faces[id]={src:'data:image/png;base64,'+readFileSync(url,'base64'),label:name(id)}
  }
  const page=readFileSync(new URL('showcase.html',import.meta.url),'utf8')
  return page.replace('/* data */',()=>JSON.stringify({rows,faces}).replaceAll('<','\\u003c'))
}

if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  const output=resolve(process.argv[2]||join(mkdtempSync(join(tmpdir(),'985-terminator-')),'index.html'))
  writeFileSync(output,build(),{flag:'wx',mode:0o600})
  console.log(output)
}
