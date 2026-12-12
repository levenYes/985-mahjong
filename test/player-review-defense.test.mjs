import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {build} from '../tools/player-review/build.mjs'
import {defenseCases} from '../tools/player-review/defense.mjs'
import {defenseExamples} from '../tools/terminator/draw-review.mjs'
import review from '../tools/player-review/analyze.cjs'
import scoring from '../miniprogram/mahjong/engine/scoring.js'
import examples from '../tools/player-review/examples.cjs'

test('座 0 只保留两项出牌的可见证据，含码风险与二版决策一致',()=>{
  const rows=defenseCases(),baseline=defenseExamples()
  assert.equal(rows.length,2)
  for(const [i,p] of rows.entries()){
    const old=review.progression(baseline[i])
    assert.deepEqual([p.seed,p.step,p.seat,p.declared,p.remaining],
      i?[7348,33,0,[3],52]:[7412,59,0,[1],32])
    assert.deepEqual(p.hand,old.hand)
    assert.deepEqual(p.choices.map(c=>[c.discard,c.structural,c.qualified,c.effective]),
      [old.actual,old.alternatives[0]].map(c=>[c.discard,c.structural,c.qualified,c.effective]))
    const [v2,classic]=p.choices
    assert.ok(v2.risk.raw<classic.risk.raw)
    assert.deepEqual([v2,classic].map(o=>o.risk.weighted.toFixed(3)),
      i?['0.156','0.507']:['0.047','0.325'])
    assert.equal(v2.loss,i?'exhausted':'unqualified')
    assert.equal(classic.loss,null)
    assert.doesNotMatch(JSON.stringify(p),/"(players|wall|wallKey|receivedBySeat|results|scores?|outcomes|final|revealedHand|passedDiscards)"/)
  }
})

test('失去资格有成形反例，听口耗尽可逐家复核',()=>{
  const [first,second]=defenseCases()
  const a=first.choices[0]
  for(const draw of a.draws){
    assert.equal(draw.status,'unqualified')
    const {discard,wait}=draw.rejected
    const hand=a.hand.concat(draw.tile)
    assert.ok(hand.includes(discard))
    hand.splice(hand.indexOf(discard),1)
    for(const winMethod of ['ron','tsumo']){
      const result=scoring.scoreWinningHand({concealedTiles:hand.concat(wait),winTile:wait,
        context:{winMethod},doraIndicators:first.indicators})
      assert.equal(result.legal,false)
      assert.equal(result.shape,'standard')
    }
  }
  assert.deepEqual(second.spent.find(c=>c.tile==='6p').bySeat,[0,1,1,2])
  assert.ok(second.choices[0].draws.every(d=>d.routes.every(r=>r.cards.every(c=>c.tile==='6p'&&c.remaining===0))))
})

test('两侧试摸联动，切局重置，原导入和样本不混用',async()=>{
  const html=build({defense:true})
  const nodes=new Map()
  const getElementById=id=>{
    if(!nodes.has(id)) nodes.set(id,{children:[]})
    return nodes.get(id)
  }
  runInNewContext(html.match(/<script>([\s\S]+)<\/script>/)[1],{document:{getElementById},structuredClone})
  const detail=getElementById('detail')
  const click=(dataset,id='')=>detail.onclick({target:{closest:()=>({id,dataset})}})
  assert.match(detail.innerHTML,/0.325/)
  assert.match(detail.innerHTML,/0.047/)
  assert.match(detail.innerHTML,/无资格/)
  assert.match(detail.innerHTML,/清一色/)
  click({try:'4m'})
  assert.match(detail.innerHTML,/假设摸4万/)
  assert.match(detail.innerHTML,/不能进听/)
  click({stage:'2'})
  assert.match(detail.innerHTML,/假设摸4万/)
  click({},'next')
  assert.match(detail.innerHTML,/假设摸4万/)
  assert.match(detail.innerHTML,/听口耗尽/)
  assert.match(detail.innerHTML,/上家 2/)
  click({try:'9p'})
  assert.match(detail.innerHTML,/假设摸9筒/)
  assert.match(detail.innerHTML,/不能进听/)
  click({},'prev')
  assert.match(detail.innerHTML,/假设摸2万/)
  getElementById('switchView').onclick()
  assert.match(detail.innerHTML,/改打东风，未见数多 3 张/)
  const input=getElementById('files')
  input.files=[{size:1200,text:async()=>JSON.stringify(examples.approaches()[1])}]
  await input.onchange()
  assert.match(detail.innerHTML,/有效 10 张/)
  assert.doesNotMatch(detail.innerHTML,/7412|7348|含码风险/)
  getElementById('switchView').onclick()
  assert.match(detail.innerHTML,/7412/)
})
