// Build-time only. Reproduce the classic prefix and stop BEFORE the decision.
// No strategy imports in the replay analyzer or the browser.
import assert from 'node:assert/strict'
import {deal} from '../terminator/experiment.mjs'
import {compareActions} from '../terminator/strategy.mjs'
import game from '../../miniprogram/mahjong/engine/table.js'
import tiles from '../../miniprogram/mahjong/engine/tiles.js'
import scoring from '../../miniprogram/mahjong/engine/scoring.js'
import shanten from '../../miniprogram/mahjong/engine/shanten.js'
import review from './analyze.cjs'
import draws from './draws.cjs'

// Show one actual complete shape for which neither ordinary method qualifies.
// This explanation is separate from the exhaustive legal-wait enumeration.
function rejectedShape(view,option,draw){
  const {melds}=view.players[0]
  const next=option.hand.concat(draw.tile)
  for(const discard of new Set(next)){
    const base=next.slice()
    base.splice(base.indexOf(discard),1)
    if(shanten.calculateShanten(tiles.countsFromTiles(base),melds.length)!==0) continue
    const held=tiles.knownPhysicalCounts({concealedTiles:base,melds})
    for(const [i,wait] of tiles.TILE_IDS.entries()){
      if(held[i]>=4) continue
      const input={concealedTiles:base.concat(wait),winTile:wait,melds,doraIndicators:view.indicators}
      const failed=['ron','tsumo'].every(winMethod=>{
        const result=scoring.scoreWinningHand({...input,context:{winMethod}})
        return result.shape!=='none' && !result.legal
      })
      if(failed) return {discard,wait}
    }
  }
  assert.fail('缺少成形但没有胡牌资格的证据')
}

function defenseCase(seed,step){
  const g=deal(seed,'confirm')
  for(let n=1;n<step;n++) game.autoStep(g)
  assert.equal(game.actor(g),0)
  const view=review.decisionView({viewSeat:0,phase:g.phase,actor:0,drawn:g.drawn,
    players:g.players,indicators:g.indicators})
  assert.ok(view)
  // These two frozen examples are closed hands without opposing hidden kongs.
  // Reject drift instead of presenting an explanation from incomplete data.
  assert.equal(view.players[0].melds.length,0)
  const players=view.players.map((p,i)=>{
    assert.equal(p.melds.length,g.players[i].melds.length)
    return {...p,riichi:g.players[i].riichi,passedDiscards:g.players[i].passedDiscards?.slice()}
  })
  const visible={...view,players,discards:g.discards,wall:{length:g.wall.length},
    dealer:g.dealer,dealerMaCount:g.dealerMaCount}
  const {classic,selected,review:reason}=compareActions(visible,0,game.turnOptions(g),false,'terminator-v2')
  assert.equal(reason.reason,'defend')
  const point=draws.approach({view,hiddenKans:0},selected.tile)
  assert.ok(point?.options.includes(classic.tile))
  const {actual,alternatives,spent}=review.progression({...point,options:[selected.tile,classic.tile]})
  const choices=[actual,alternatives[0]].map((option,i)=>{
    const {raw,weighted}=i?reason.before:reason.after
    assert.ok(Number.isFinite(raw) && Number.isFinite(weighted))
    for(const draw of option.draws){
      if(draw.status==='unqualified') draw.rejected=rejectedShape(view,option,draw)
    }
    const loss=option.effective?null:!option.structural?'no-draw':option.qualified?'exhausted':'unqualified'
    return {...option,risk:{raw,weighted},loss}
  })
  // The two short explanations in the page describe these specific cases.
  // Stop on policy or rule drift rather than attaching a stale explanation.
  const [v2,base]=choices
  assert.equal(v2.loss,seed===7412?'unqualified':'exhausted')
  assert.ok(v2.risk.weighted<base.risk.weighted && base.effective>0)
  const live=base.draws.flatMap(d=>d.routes.flatMap(r=>r.cards.filter(c=>c.remaining)))
  if(seed===7412){
    assert.deepEqual(v2.hand.filter(t=>t.endsWith('s')),['5s','8s'])
    assert.ok(live.some(c=>c.qualifications.includes('清一色')))
  }else{
    assert.ok(v2.draws.every(d=>d.status==='exhausted' && d.routes.every(r=>
      r.cards.every(c=>c.tile==='6p' && c.qualifications.includes('三宝牌（3张）')))))
    assert.ok(live.some(c=>c.tile==='9p'))
    assert.ok(spent.some(s=>s.tile==='6p' && s.rivers===4))
    assert.equal(v2.hand.filter(t=>t==='3s').length,3)
    assert.deepEqual(view.indicators,['2s'])
  }
  return {seed,step,seat:0,hand:view.players[0].hand,drawn:view.drawn,indicators:view.indicators,
    remaining:visible.wall.length,dealer:visible.dealer,ma:visible.dealerMaCount,
    declared:players.flatMap((p,i)=>p.riichi?[i]:[]),choices,
    spent:spent.map(s=>({...s,bySeat:players.map(p=>p.river.filter(t=>t===s.tile).length)}))}
}
export function defenseCases(){
  return [defenseCase(7412,59),defenseCase(7348,33)]
}
