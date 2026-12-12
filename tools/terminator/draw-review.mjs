// Revisit two simulated decisions after confirmation. Only project the current
// seat as a normal player would see it. Do not send the deal or future to HTML.
import assert from 'node:assert/strict'
import game from '../../miniprogram/mahjong/engine/table.js'
import {deal} from './experiment.mjs'
import {compareActions} from './strategy.mjs'
import {analyze} from '../player-review/analyze.cjs'

function frame(g,eventNumber) {
  return {
    round:g.round,viewSeat:0,phase:g.phase,actor:game.actor(g),eventNumber,
    drawn:g.phase==='turn' && g.turn===0?g.drawn:null,indicators:g.indicators.slice(),
    players:g.players.map((p,i)=>({
      riichi:p.riichi,river:p.river.slice(),...(i===0?{hand:p.hand.slice()}:{}),
      melds:p.melds.map(({kind,tile})=>i!==0 && kind==='concealedKan'?{kind}:{kind,tile}),
    })),
  }
}

function example(seed,step) {
  const g=deal(seed,'confirm')
  for(let n=1;n<step;n++) game.autoStep(g)
  assert.equal(game.actor(g),0)
  const {classic,selected,review}=compareActions(g,0,game.turnOptions(g),false,'terminator-v2')
  assert.equal(review.reason,'defend')
  const before=frame(g,0)
  game.takeTurn(g,selected)
  const after={...frame(g,1),event:g.event}
  const {approaches}=analyze({frames:[before,after]})
  assert.equal(approaches.length,1)
  const [turn]=approaches
  assert.ok(turn.options.includes(classic.tile) && turn.discard===selected.tile)
  return {...turn,seed,step,options:[selected.tile,classic.tile]}
}

export function defenseExamples() {
  return [example(7412,59),example(7348,33)]
}
