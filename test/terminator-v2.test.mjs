import test from 'node:test'
import assert from 'node:assert/strict'
import game from '../miniprogram/mahjong/engine/table.js'
import {deal,play,paired} from '../tools/terminator/experiment.mjs'
import {strategyName,compareActions} from '../tools/terminator/strategy.mjs'

const id='terminator-v2'
function position(index,step) {
  const g=deal(index,'dev')
  for(let i=1;i<step;i++) game.autoStep(g)
  return g
}
const decide=(g,key=id)=>compareActions(g,game.actor(g),game.turnOptions(g),false,key)

test('第二版沿用名称，开发局 71 保留改听七索的机会',()=>{
  assert.equal(strategyName(id),'麻将终结者')
  const g=position(71,63)
  const snapshot=structuredClone(g)
  assert.equal(decide(g,'terminator').selected.kind,'riichi')
  const v2=decide(g)
  assert.deepEqual(v2.selected,{kind:'discard',tile:'8m'})
  assert.equal(v2.review.reason,'keep-flexibility')
  assert.ok(v2.review.improving>0)
  assert.deepEqual(g,snapshot)
  const r=play(deal(71,'dev'),id,1)
  assert.ok(r.final.results.some(w=>w.seat===1 && w.tile==='7s'))
})

test('确认牌组独立，经典和第一版的旧样本不漂移',()=>{
  const v2=deal(20000,'confirm')
  for(const split of ['eval','dev']) assert.notDeepEqual(v2.wall,deal(20000,split).wall)
  assert.deepEqual(v2,deal(20000,'confirm'))
  const sample=paired(38,'dev','terminator')[3]
  assert.deepEqual([sample.classic.net,sample.selected.net],[304,456])
})

test('防守换打保持向听和成牌路线，不改变胡牌优先级和过牌响应',()=>{
  const g=position(1,68),before=structuredClone(g)
  const choice=decide(g)
  assert.equal(game.actor(g),2)
  assert.deepEqual(choice.classic,{kind:'discard',tile:'5p'})
  assert.deepEqual(choice.selected,{kind:'discard',tile:'north'})
  const {original,next,reason,before:risk,after}=choice.review
  assert.equal(reason,'defend')
  assert.ok(next.generic<=original.generic && next.route<=original.route)
  assert.ok(after.raw<risk.raw && after.weighted<risk.weighted)
  assert.deepEqual(g,before)
  assert.deepEqual(compareActions(g,2,[{kind:'win'}],false,id).selected,{kind:'win'})
  const options=[{kind:'pass'}]
  assert.deepEqual(compareActions(g,2,options,true,id).selected,{kind:'pass'})
  game.takeTurn(g,choice.selected)
  assert.equal(g.players[2].river.at(-1),'north')
})

test('两个分支都不能读取牌山、其他暗手、私有响应、结算或未来庄码',()=>{
  for(const [index,step] of [[1,68],[38,42],[71,63]]) {
    const g=position(index,step)
    const s=g.turn,options=game.turnOptions(g)
    const run=()=>compareActions(g,s,options,false,id)
    const expected=run()
    const forbid=()=>{throw Error('hidden information')}
    g.wall=new Proxy(g.wall,{get(a,k){return k==='length'?a.length:forbid()}})
    for(const k of ['dealerMa','results','pending','wallKey','receivedBySeat','openingScores'])
      Object.defineProperty(g,k,{get:forbid})
    g.players.forEach((p,i)=>{
      if(i!==s) Object.defineProperty(p,'hand',{get:forbid})
      for(const k of ['missedFan','missedPon','score']) Object.defineProperty(p,k,{get:forbid})
    })
    assert.deepEqual(run(),expected)
  }
})

test('按原引擎普通放铳的实际付款方向核对庄家、闲家和新牌墙',async()=>{
  const {exposure}=await import('../tools/terminator/reconsider.mjs')
  const seen=Array(34).fill(0)
  // 1,5,9 of each suit plus east and red hit dealer. Offsets 1..3 hit 8,8,7 kinds.
  assert.deepEqual(exposure(0,0,34,35,seen),[1,12,12,12])
  assert.deepEqual(exposure(1,0,34,35,seen),[12,1,9,8])
  assert.deepEqual(exposure(1,0,0,50,seen),[1,1,1,1])
  assert.deepEqual(exposure(1,undefined,20,50,seen),[1,1,1,1])
  seen[0]=4
  assert.deepEqual(exposure(2,1,33,33,seen),[8,11,1,9])
  assert.deepEqual(exposure(2,1,34,33,seen),[8,12,1,9])
})

test('防守和提前立直均可从原局独立复现，四次替换互不影响',()=>{
  for(const [i,seat] of [[1,2],[38,3],[9,3]]) {
    const initial=deal(i,'dev'), rows=paired(i,'dev',id)
    const expected=play(initial,id,seat)
    assert.deepEqual(rows[seat].selected,expected.outcomes[seat])
    assert.deepEqual(rows[seat].change,expected.change)
    assert.equal(expected.change.review.reason,i===38?'initiative':'defend')
    assert.equal(!!expected.change.hint,i===38)
    assert.deepEqual(initial,deal(i,'dev'))
  }
})

test('同一个决策仅更换公开庄码，第二版才调整防守强度',()=>{
  const g=position(1,68)
  const before=decide(g)
  assert.equal(g.dealerMaCount,20)
  assert.equal(before.review.reason,'defend')
  g.dealerMaCount=0
  assert.deepEqual(decide(g).selected,before.classic)
  assert.deepEqual(decide(g,'classic').selected,before.classic)
  assert.deepEqual(decide(g,'terminator').selected,before.classic)
})

test('被立直锁定时不能改打，已选择立直的动作不被提前立直实验覆盖',()=>{
  const g=position(71,75)
  assert.deepEqual(decide(g).selected,{kind:'riichi',tile:'4s'})
  game.takeTurn(g,decide(g).selected)
  for(let i=0;i<3;i++) game.autoStep(g)
  assert.equal(g.turn,1)
  assert.ok(g.players[g.turn].riichi)
  assert.deepEqual(decide(g).selected,{kind:'discard',tile:g.drawn})
})
