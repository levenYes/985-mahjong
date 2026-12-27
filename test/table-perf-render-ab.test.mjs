import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {compareRenders} from '../tools/table-perf/render-ab.mjs'

test('当前页面与旧换牌方法对照，首次只渲染一次，快慢回包、同版本个人设置和入桌提示均保留',async()=>{
  const report=await compareRenders()
  const current=readFileSync(new URL('../miniprogram/mahjong/pages/table/table.js',import.meta.url))
  assert.equal(report.pageSha256,createHash('sha256').update(current).digest('hex'))
  assert.notEqual(report.baselineSha256,report.pageSha256)
  // Each join includes a single-digit room number. Each board includes a landing coordinate.
  const landingBytes=Buffer.byteLength(',"landing":{"row":2,"column":6}')
  // A scalar changes the raised tile without retransmitting the whole hand.
  // All four human seats in this fixture use the bundled sparrow instead of a seat number.
  const portraitDelta=Buffer.byteLength('sparrow.jpg')-Buffer.byteLength('0.jpg')
  // The retired whole-table lookup was the only reader of this formatted pair.
  // The animated openingRoll still carries both dice during the roll.
  const lookupDiceBytes=Buffer.byteLength(',"dice":"1 · 6"')
  const boardBytes=12883+landingBytes+Buffer.byteLength(',"discardIndex":-1')+4*portraitDelta-lookupDiceBytes
  // One revision per friend table instead of the old host-only switch.
  const joinBytes=869-Buffer.byteLength(',"canDissolve":false')+Buffer.byteLength('{"dissolveConsent":{"revision":0}}')
  assert.deepEqual([report.original.a.bytes,report.original.b.bytes],[joinBytes+2*boardBytes,joinBytes+boardBytes])
  assert.equal(report.afterGlow.savedBytes,boardBytes)
  for (const run of report.discards) {
    assert.deepEqual([run.join.a.renders,run.join.b.renders],[2,1])
    assert.equal(run.join.savedBytes,boardBytes)
    assert.equal(run.join.a.calls-run.join.b.calls,1)
    assert.equal(run.join.a.boardBytes.at(-1),run.join.savedBytes)
    assert.ok(run.preferenceChanged && run.returnNotice)
    assert.equal(run.timeline.confirmed,run.replyMs)
    assert.equal(run.timeline.target,run.replyMs+run.callbackMs)
    assert.equal(run.timeline.cleared,run.timeline.target+280)
    assert.equal(run.flights,1)
  }
  assert.equal(report.discards.length,4)
  const live=report.exchange.find(row=>row.fromSelection)
  assert.deepEqual(live.stages,['dice','flight','flip','hold','land','glow','done'])
  assert.deepEqual(live.pickedA,[3,0])
  assert.deepEqual(live.pickedB,[0])
  assert.equal(live.coachAt,2000)
  assert.equal(report.exchange.length,15)
  assert.ok(report.exchange.some(row=>row.stages[0]==='hold'))
  assert.ok(report.exchange.some(row=>row.stages[0]==='done'))
  for(const row of report.exchange) {
    assert.deepEqual([row.join.a.renders,row.join.b.renders],[2,1])
    assert.ok(row.join.savedBytes>0)
  }
  assert.doesNotMatch(JSON.stringify(report),/token|ticket|secret|[0-9a-f]{8}-[0-9a-f]{4}-/i)
})
