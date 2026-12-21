// Freeze a version at the start of each hand. Existing hands without a
// version used classic opponents and must finish against the same policy.
import {easyAction,easyActionV2,easyExchange} from './easy-bot.mjs'
import game from '../miniprogram/mahjong/engine/table.js'
import bot from '../miniprogram/mahjong/engine/bot.js'
import {twelfthChoice} from '../tools/terminator/twelfth.mjs'
import {sevenWaitChoice} from '../tools/terminator/seven-wait.mjs'
import * as tianjiang from '../tools/sparrow/player.mjs'

const originalEasy='easy-v1'
export const easy='easy-v2'
export const classic='classic-v1'
export const terminator='terminator-v14'
export const original='tianjiang-v1'
export const upgraded='tianjiang-v2'
// Roll back new hands by setting this to original. Do not remove v2 on rollback.
export const currentTianjiang=upgraded
export function versionFor(tier){
  if(tier==='最强王者'||tier==='王者')return currentTianjiang
  if(tier==='铂金'||tier==='钻石')return terminator
  return classic
}
export function botName(version=classic){
  if(version===original||version===upgraded)return tianjiang.displayName
  if(version===terminator)return '终结者'
  if(version===easy||version===originalEasy)return '降级'
  if(version===classic)return '初代'
  throw Error('未知巅峰机器人版本')
}

// Matches the public information in a 985 room, including exposed kong faces.
// Never pass another hand, unannounced decisions, a shuffle key or wall tiles.
function publicView(g,seat,options,responding){
  return {
    players:g.players.map((p,i)=>({
      ...(i===seat?{hand:p.hand.slice()}:{}),river:p.river.slice(),
      ...(p.openHand?{openHand:p.openHand.slice()}:{}),
      melds:p.melds.map(({kind,tile})=>({kind,tile})),riichi:p.riichi,
      passedDiscards:p.passedDiscards?.slice(),
    })),
    discards:g.discards,wall:{length:g.wall.length},indicators:g.indicators.slice(),
    drawn:responding?null:g.drawn,pending:responding?{tile:g.pending.tile,kind:g.pending.kind}:null,options,
  }
}
export function chooseBot(version,g,seat,options,responding){
  if(version===classic)return bot.chooseAction(g,seat,options,responding)
  const view=publicView(g,seat,options,responding)
  if(version===originalEasy)return easyAction(view,seat,options,responding)
  if(version===easy)return easyActionV2(view,seat,options,responding)
  if(version===terminator){
    const base=bot.chooseAction(view,seat,options,responding)
    return base.kind==='riichi' ? sevenWaitChoice(view,seat,base,true).selected
      : twelfthChoice(view,seat,responding?g.pending.source:null,base).selected
  }
  if(version!==original&&version!==upgraded)throw Error('未知天降版本')
  const base=tianjiang.choose({...view,phase:g.phase},seat,options,responding)
  return version===upgraded && base.kind==='riichi' ? sevenWaitChoice(view,seat,base,true).selected : base
}
// Match autoStep's choice without advancing the game. A win or kong has no discard.
export function practiceDiscard(g,seat,options){
  const view=publicView(g,seat,options,false)
  const action=game.avoidOpenWait(view,seat,chooseBot(classic,view,seat,options,false))
  if(action.kind==='discard'||action.kind==='riichi')return action.tile
}
export function exchangeBot(version,hand){
  if(version===originalEasy)return easyExchange(hand)
  return version===original||version===upgraded?tianjiang.exchange(hand):game.suggestExchange(hand)
}
// Use the supplied engine for mutation so wall proofs record the actual action.
export function playBot(engine,g,seat,version){
  if(!version||version===classic||seat===null||g.phase==='kokushiRoll')return engine.autoStep(g,seat)
  const responding=g.phase!=='turn'
  const options=responding?engine.responseOptions(g,seat).map(kind=>({kind})):engine.turnOptions(g)
  const action=chooseBot(version,g,seat,options,responding)
  return responding?engine.respond(g,action.kind,seat):engine.takeTurn(g,game.avoidOpenWait(g,seat,action))
}
