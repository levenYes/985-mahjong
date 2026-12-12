import test from 'node:test'
import assert from 'node:assert/strict'
import {compareRevisions,report} from '../tools/terminator/study.mjs'

test('逐副同时对齐经典、首版和第二版，净分差和分歧局依据不同',()=>{
  const deals=[38,71].map(i=>compareRevisions(i,'dev'))
  const result=report(deals)
  assert.equal(result.vsClassic.changed,1)
  assert.equal(result.vsClassic.net.delta,152/8)
  assert.equal(result.vsFirst.changed,1)
  assert.equal(result.vsFirst.net.delta,176/8)
  assert.equal(result.byRole.dealer.pairs,2)
  assert.equal(result.byRole.other.pairs,6)
  assert.equal(result.byReason.initiative.pairs,1)
  assert.equal(result.byReason.defend.pairs,0)
  assert.equal(result.vsClassic.net.delta,result.vsClassic.withoutMa.delta+result.vsClassic.ma.delta)
  assert.throws(()=>report([...deals,deals[0]]))
  assert.throws(()=>report([deals[0],{...deals[1],split:'confirm'}]))
  deals[1].v1[0].classic.net++
  assert.throws(()=>report(deals))
})
