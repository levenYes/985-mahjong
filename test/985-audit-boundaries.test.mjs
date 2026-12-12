import assert from 'node:assert/strict'
import test from 'node:test'
import game from '../miniprogram/mahjong/engine/table.js'
import {firstOffer} from '../tools/985-audit/pass-win.mjs'
import {audit} from '../tools/985-audit/selfplay.mjs'
import {checkTable, scores} from '../tools/985-audit/fixtures.mjs'

test('过吃胡后，未摸牌前同番被拦，立直放炮增加两番后可胡',()=>{
  for (const kind of ['discard','riichi']) {
    const g = firstOffer(false)
    assert.equal(game.activeResponses(g)[0].fan,5)
    game.respond(g,'pass',0)
    assert.equal(g.turn,2)
    game.takeTurn(g,{kind,tile:'east'})
    if (kind==='riichi') {
      assert.equal(game.activeResponses(g)[0].fan,7)
      game.respond(g,'win',0)
      assert.deepEqual(scores(g),[14,0,-14,0])
    } else {
      assert.deepEqual(game.responseOptions(g,0),[])
      assert.equal(g.turn,3)
      assert.deepEqual(scores(g),[0,0,0,0])
    }
    checkTable(g)
  }
})

test('自对局逐步复核，固定牌墙和应答顺序重跑相同', () => {
  const sample = audit(98500,4)
  assert.ok(sample.steps>0)
  assert.deepEqual(audit(98500,4),sample)
  assert.throws(()=>audit(98500,0))
  assert.throws(()=>audit(-1,1))
})
