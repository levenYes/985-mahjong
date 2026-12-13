import test from 'node:test'
import assert from 'node:assert/strict'
import {peakBaseDelta} from '../server/mahjong-peak.mjs'
import {sequence,slowerDelta,experiment} from '../tools/peak-audit/experiment.mjs'
import {change,gap,outcome,pair,reshuffle} from '../tools/peak-audit/model.mjs'
import {threeWay} from '../tools/985-audit/fixtures.mjs'
import fair from '../miniprogram/mahjong/fair/protocol.js'
import game from '../miniprogram/mahjong/engine/table.js'

test('候选 A 只平滑实际码分和平均码分的差，对称、零差、极值和非法权重',()=>{
  const player={score:200,ma:160,meanMa:100}
  const reference={score:120,ma:100,meanMa:120}
  const row={player,reference}
  assert.equal(gap(row,0),80)
  assert.equal(gap(row,.5),40)
  assert.equal(gap(row,1),0)
  assert.equal(gap({player:reference,reference:player},.5),-40)
  assert.equal(change(row),18)
  assert.equal(change(row,1000,.5),11)
  assert.equal(change({player,reference:player},1000,.5),1)
  assert.equal(change({player:{...player,score:10000},reference},1000,.5),24)
  assert.equal(change({player:{...player,score:-10000},reference},1000,.5),-24)
  for (const w of [-1,1.1,NaN,Infinity]) assert.throws(()=>gap(row,w))
})

test('新牌墙手算，中包家或胡家付三份，中其余家付一份，按真实牌数加权',()=>{
  const g=threeWay(true)
  // 牌墙余量不够 20 张时，从新的 136 张牌整批翻。未改变任何计分逻辑。
  for (let i=0;g.wall.length>19;i++) g.players[i%4].river.push(g.wall.pop())
  g.dealerMaCount=20
  game.takeTurn(g,{kind:'addedKan',tile:'3m'})
  game.respond(g,'win',2)
  game.respond(g,'pass',3)
  const r=outcome(g)
  assert.equal(r.source,'fresh')
  assert.deepEqual(r.units,[-42,-14,-42,-14])
  // 庄 3。0 中南类 8 种，2 中北类 7 种，其余共 19 种。
  assert.equal(r.meanMa,-20*(42*15+14*19)/34)
  assert.equal(r.score-r.ma,-42)
})

test('同墙重排只动两条路径都未用于行牌的区间，同策略同码相消',()=>{
  const next=fair.integers('audit','test')
  const {reference:control}=pair(0)
  const same={player:control,reference:structuredClone(control)}
  for (let i=0;i<16;i++) assert.equal(gap(reshuffle(same,next),.5),0)
  const units=[1,2,3,4]
  const player={source:'wall',start:10,hits:Array(20).fill(0).concat(Array(10).fill(1)),units,score:20,ma:20,meanMa:80/3}
  const reference={source:'wall',start:30,hits:Array(10).fill(1).concat(Array(10).fill(2)),units,score:50,ma:50,meanMa:50}
  const frozen=structuredClone({player,reference})
  const shuffled=reshuffle({player,reference},next)
  assert.equal(shuffled.player.score,20)
  assert.equal(shuffled.reference.score,50)
  assert.deepEqual({player,reference},frozen)
  assert.throws(()=>experiment(-1,1))
  assert.throws(()=>experiment(0,0))
})

test('定位期相同，定段后预期封顶与历史候选 B 均在第 17 局到达 1120 分',()=>{
  for (const rating of [900,1000,1300]) for (const d of [-10000,-80,0,80,10000]) {
    assert.equal(slowerDelta(d,rating,9),peakBaseDelta(d,rating))
    assert.ok(Math.abs(slowerDelta(d,rating,10))<=12)
  }
  assert.equal(slowerDelta(80,1000,10),9)
  assert.equal(slowerDelta(0,1000,10),0)
  const repeats=n=>[...Array(10).fill(0),...Array(n).fill(80)]
  assert.ok(sequence(repeats(16))<1120 && sequence(repeats(17))>=1120)
  assert.ok(sequence(repeats(16),1000,true)<1120 && sequence(repeats(17),1000,true)>=1120)
})

test('固定牌墙、码牌重排与抽样可复跑，小于 10 副不生成定段样本',()=>{
  const short=experiment(1,3)
  assert.deepEqual(short.samples,[])
  assert.deepEqual(experiment(1,3),short)
})
