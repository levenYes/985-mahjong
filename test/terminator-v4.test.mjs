import test from 'node:test'
import assert from 'node:assert/strict'
import game from '../miniprogram/mahjong/engine/table.js'
import {deal,play} from '../tools/terminator/experiment.mjs'
import {compareActions,strategyName} from '../tools/terminator/strategy.mjs'

const id='terminator-v4'
function turn(i,split,seat,step) {
  const g=deal(i,split)
  for(let n=1;n<step;n++){
    if(game.actor(g)!==seat || g.phase!=='turn') game.autoStep(g)
    else game.takeTurn(g,compareActions(g,seat,game.turnOptions(g),false,'terminator-v3').selected)
  }
  assert.equal(game.actor(g),seat)
  return g
}

test('第四版明确选择，旧版仍走原局，新种子可复跑',()=>{
  assert.equal(strategyName(id),'麻将终结者')
  assert.deepEqual(deal(9,'fourth'),deal(9,'fourth'))
  for(const split of ['dev','trial','eval','confirm']) assert.notDeepEqual(deal(9,split).wall,deal(9,'fourth').wall)
  const initial=deal(387,'dev')
  assert.equal(play(initial,'terminator-v3',0).outcomes[0].net,-864)
  assert.equal(play(initial,id,0).outcomes[0].net,-96)
  assert.deepEqual(play(initial).outcomes,play(initial,'classic').outcomes)
})

test('开发 387 加杠风险过高则重选，跳过不等于消除放铳',()=>{
  const g=turn(387,'dev',0,61),options=game.turnOptions(g)
  const saved=structuredClone(g)
  const action=compareActions(g,0,options,false,id)
  assert.deepEqual(action.classic,{kind:'addedKan',tile:'7s'})
  assert.deepEqual(action.selected,{kind:'discard',tile:'7s'})
  assert.equal(action.review.reason,'avoid-rob')
  assert.ok(action.review.excess>1)
  assert.deepEqual(g,saved)
  assert.deepEqual(compareActions(g,0,[{kind:'win'},...options],false,id).selected,{kind:'win'})
  assert.deepEqual(compareActions(g,0,[{kind:'pass'}],true,id).selected,{kind:'pass'})
})

test('一向听仍有进张也考虑危险与巡目，保持玩家视角',()=>{
  for(const [i,split,s,n,expected] of [[25,'trial',2,68,'west'],[7412,'confirm',0,59,'8s'],[7348,'confirm',0,33,'1m'],[387,'dev',0,61,'7s']]){
    const g=turn(i,split,s,n), opts=game.turnOptions(g)
    const deny=()=>{throw Error('不可见')}
    g.wall=new Proxy(g.wall,{get:(a,k)=>k==='length'?a.length:deny()})
    for(const k of ['wallKey','results','dealerMa','receivedBySeat']) Object.defineProperty(g,k,{get:deny})
    g.players.forEach((p,j)=>{if(j!==s) Object.defineProperty(p,'hand',{get:deny})})
    const choice=compareActions(g,s,opts,false,id)
    assert.deepEqual(choice.selected,{kind:'discard',tile:expected})
    if(i===25) assert.equal(choice.review.reason,'limit-push')
  }
})

test('独立行动轨迹核对首次分歧、较晚分歧和无分歧，四座仍各自结算',async()=>{
  const {policy,compareDeal}=await import('../tools/terminator/independent.mjs')
  const {fourthDeal,fourthReport}=await import('../tools/terminator/fourth-study.mjs')
  const deals=[0,16,171].map(fourthDeal)
  for(const row of deals){
    const direct=compareDeal(deal(row.index,'fourth'),policy(compareActions,'terminator-v3'),policy(compareActions,id))
    for(const [i,{classic,v3,v4,revision}] of row.seats.entries()){
      const other=direct.seats[i]
      assert.deepEqual([classic,v3,v4],[other.classic,other.left,other.right])
      assert.equal(revision?.step,other.change?.step)
      assert.deepEqual(revision?.previous,other.change?.left)
      assert.deepEqual(revision?.selected,other.change?.right)
    }
  }
  const late=deals[2].seats[3]
  assert.equal(late.first,70)
  assert.equal(late.revision.step,82)
  assert.equal(late.revision.reason,'limit-push')
  assert.equal(fourthReport(deals).vsThird.pairs,12)
  assert.throws(()=>fourthReport([deals[0],deals[0]]))
})

test('没有可组成顺子的伴张且同牌用尽时，不一律取消加杠',async()=>{
  const {fourthChoice}=await import('../tools/terminator/fourth.mjs')
  const hand=['east','2m','3m','4m','5m','6m','7m','2s','3s','4s','5s']
  const players=[{hand,melds:[{kind:'pon',tile:'east'}],river:[],riichi:false},
    ...Array.from({length:3},()=>({melds:[],river:[],riichi:false}))]
  const classic={kind:'addedKan',tile:'east'}
  const view={players,wall:{length:65},dealerMaCount:0,dealer:0,indicators:['9m']}
  const base={classic,selected:classic}
  assert.equal(fourthChoice(view,0,base,base),base)
})
