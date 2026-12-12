import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {build} from '../tools/player-review/build.mjs'
import {defenseExamples} from '../tools/terminator/draw-review.mjs'
import analyzer from '../tools/player-review/analyze.cjs'

test('两次换打保留一向听，分别因无胡牌资格和听口耗尽失去进张',()=>{
  const examples=defenseExamples()
  assert.deepEqual(examples.map(r=>r.seed),[7412,7348])
  for(const [i,row] of examples.entries()) {
    const {actual:a,alternatives:[b]}=analyzer.progression(row)
    assert.deepEqual([a.discard,a.structural,a.qualified,a.effective,b.discard,b.effective],
      i===0?['5m',21,0,0,'8s',16]:['8p',8,8,0,'1m',12])
    assert.ok(row.view.players.slice(1).every(p=>!('hand' in p)))
    assert.doesNotMatch(JSON.stringify(row),/"(wall|wallKey|final|results|dealerMa|score|outcomes|receivedBySeat)"/)
  }
})

test('防守页默认对照经典实际选择，两处可以来回切换',()=>{
  const nodes=new Map()
  const getElementById=id=>{
    if(!nodes.has(id)) nodes.set(id,{children:[]})
    return nodes.get(id)
  }
  const page=build({defense:true})
  runInNewContext(page.match(/<script>([\s\S]+)<\/script>/)[1],{document:{getElementById},structuredClone})
  const detail=getElementById('detail')
  const click=id=>detail.onclick({target:{closest:()=>({id,dataset:{}})}})
  assert.match(detail.innerHTML,/7412/)
  assert.match(detail.innerHTML,/经典.*8索/)
  assert.match(detail.innerHTML,/有效 16 张/)
  click('next')
  assert.match(detail.innerHTML,/7348/)
  assert.match(detail.innerHTML,/听口耗尽/)
  click('prev')
  assert.match(detail.innerHTML,/7412/)
})
