import assert from 'node:assert/strict'
import test from 'node:test'
import {renderProbe} from '../tools/table-perf/render.mjs'

test('真实页面重放中局入桌、快慢回包与重复快照，记录渲染次数和动画关键点',async()=>{
  const report=await renderProbe()
  for(const [i,delay] of [60,270].entries()) {
    const row=report[i]
    assert.equal(row.replyMs,delay)
    assert.equal(row.timeline.preview,0)
    assert.equal(row.timeline.confirmed,delay)
    assert.equal(row.timeline.target,Math.max(180,delay))
    assert.equal(row.timeline.cleared,row.timeline.target+340)
    assert.equal(row.join.renders,1)
    assert.equal(row.join.boardBytes.length,1)
    assert.ok(row.join.bytes>=row.join.unchangedBytes)
    assert.ok(row.confirm.renders>=1)
    assert.equal(row.repeat.animations,0)
    assert.ok(row.preference.bytes>row.preference.unchangedBytes)
    assert.equal(row.stale.bytes,0)
  }
  assert.doesNotMatch(JSON.stringify(report),/token|secret|ticket|[0-9a-f]{8}-[0-9a-f]{4}-/i)
})
