import test from 'node:test'
import assert from 'node:assert/strict'
import review from '../tools/player-review/analyze.cjs'
import examples from '../tools/player-review/examples.cjs'
import hints from '../miniprogram/mahjong/engine/wait-hint.js'
import scoring from '../miniprogram/mahjong/engine/scoring.js'

function report(replay){
  const row=review.analyze(replay)
  assert.equal(row.points.length,0)
  assert.equal(row.approaches.length,1)
  return review.progression(row.approaches[0])
}

test('七对一向听，两种弃牌在同帧比较，按进张牌去重，不累加各条改打路线',()=>{
  const replay=examples.approaches()[0]
  const {actual,alternatives}=report(replay)
  assert.equal(actual.discard,'south')
  assert.equal(actual.effective,6)
  const other=alternatives.find(o=>o.discard==='east')
  assert.equal(other.effective,9)
  assert.deepEqual(other.draws.map(d=>[d.tile,d.remaining]),[['south',3],['west',3],['north',3]])
  const south=other.draws[0]
  assert.equal(south.routes.length,2)
  assert.deepEqual(south.routes.map(r=>r.cards[0].tile).sort(),['north','west'])
  for(const path of south.routes){
    assert.deepEqual(path.cards[0].qualifications,['七对'])
    assert.equal(path.total,3)
  }
  assert.ok(!actual.draws.some(d=>d.tile==='east'))
  const west=actual.draws.find(d=>d.tile==='west')
  assert.equal(west.routes.find(r=>r.discard==='north').total,0)
  assert.equal(west.routes.find(r=>r.discard==='east').total,3)
})

test('形听但不够资格的进张不计，三色同顺只列合规一端',()=>{
  const {actual}=report(examples.approaches()[1])
  const bad=actual.draws.find(d=>d.tile==='4s')
  assert.equal(bad.status,'unqualified')
  assert.deepEqual(bad.routes,[])
  const east=actual.draws.find(d=>d.tile==='east')
  const route=east.routes.find(r=>r.discard==='north')
  assert.deepEqual(route.cards.map(c=>[c.tile,c.qualifications]),[['1s',['三色同顺']]])
  assert.equal(actual.effective,actual.draws.filter(d=>d.status==='effective').reduce((n,d)=>n+d.remaining,0))
  const none=report(examples.approaches()[2])
  assert.equal(none.actual.effective,0)
  assert.ok(none.actual.structural>0)
})

test('未见数核算含已打出牌和假设摸入牌，合法但全耗尽的路线不计有效',()=>{
  const replay=examples.approaches()[0]
  const f=replay.frames.at(-2)
  f.players[1].melds=[{kind:'pon',tile:'west'}]
  const {actual}=report(replay)
  assert.equal(actual.structural,3)
  assert.equal(actual.effective,0)
  assert.deepEqual(actual.draws.map(d=>d.status),['exhausted'])
  for(const route of actual.draws[0].routes) assert.equal(route.total,0)
})

test('逐条对照引擎听牌提示与自摸、点胡资格，实际弃牌放回本人牌河',()=>{
  for(const replay of examples.approaches()){
    const {actual,alternatives}=report(replay)
    for(const option of [actual,...alternatives]) for(const draw of option.draws){
      const g=review.decisionView(replay.frames.at(-2))
      const self=g.players[0]
      self.river.push(option.discard)
      self.hand=[...option.hand,draw.tile]
      g.drawn=draw.tile
      const engine=hints.discardHints(g,false)
      const legal=self.hand.filter((t,i)=>engine[i] && self.hand.indexOf(t)===i)
      assert.deepEqual(draw.routes.map(r=>r.discard).sort(),legal.sort())
      for(const r of draw.routes){
        const hint=engine[self.hand.indexOf(r.discard)]
        assert.equal(r.total,hint.total)
        assert.deepEqual(r.cards.map(c=>[c.tile,c.remaining]),hint.cards.map(c=>[c.tile,c.remaining]))
        const concealed=self.hand.slice()
        concealed.splice(concealed.indexOf(r.discard),1)
        for(const c of r.cards) for(const winMethod of ['tsumo','ron']){
          const score=scoring.scoreWinningHand({concealedTiles:concealed.concat(c.tile),winTile:c.tile,
            melds:self.melds,doraIndicators:g.indicators,context:{winMethod}})
          assert.equal(score.legal,true)
          assert.deepEqual(c.qualifications,score.qualifications.map(q=>q.label))
        }
      }
    }
  }
})

test('本人视角、三类桌型、缺失和已听点互不混入',()=>{
  const samples=examples.approaches()
  const rows=[...examples(),...samples].map(review.analyze)
  assert.deepEqual(review.group(rows).map(g=>[g.samples,g.points,g.approaches]),[[2,1,1],[2,1,1],[2,1,1],[0,0,0]])
  const replay=samples[0]
  const expected=report(replay)
  const guard={get(){throw Error('禁止读取')}}
  for(const f of replay.frames){
    for(const key of ['wall','wallProof','results']) Object.defineProperty(f,key,guard)
    for(const p of f.players.slice(1)){
      Object.defineProperty(p,'hand',guard)
      Object.defineProperty(p,'revealedHand',guard)
    }
  }
  replay.frames.at(-2).players[2].melds=[Object.defineProperty({kind:'concealedKan'},'tile',guard)]
  replay.frames.at(-1).players[1].river.push('north')
  assert.deepEqual(report(replay).actual,expected.actual)
  replay.frames.at(-1).eventNumber++
  assert.equal(review.analyze(replay).approaches.length,0)
  assert.equal(review.analyze(examples()[0]).approaches.length,0)
})

test('本人有碰，假设摸东再听东需从 3 扣到 2，打后有对对胡与三宝牌资格',()=>{
  const replay=examples.approaches()[1]
  for(const f of replay.frames.slice(-2)){
    const self=f.players[0]
    self.melds=[{kind:'pon',tile:'1m'}]
    self.hand=['2m','2m','2m','3m','3m','3m','1p','1p','east','north']
    if(f.actor===0) self.hand.push('south')
  }
  const east=report(replay).actual.draws.find(d=>d.tile==='east')
  assert.equal(east.remaining,3)
  const wait=east.routes.find(r=>r.discard==='north').cards.find(c=>c.tile==='east')
  assert.equal(wait.remaining,2)
  assert.deepEqual(wait.qualifications,['对对胡','三宝牌（3张）'])
  assert.deepEqual(wait.methods,['tsumo','ron'])
})

test('当下已见四张的牌标明来源，不模拟第五张',()=>{
  const p=report(examples.approaches()[0])
  assert.deepEqual(p.spent,[{tile:'east',hand:1,rivers:3,melds:0,indicators:0}])
  assert.equal([p.actual,...p.alternatives].some(o=>o.draws.some(d=>d.tile==='east')),false)
})
