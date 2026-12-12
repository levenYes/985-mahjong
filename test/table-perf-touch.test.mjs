import assert from 'node:assert/strict'
import test from 'node:test'
import {touchBenchmark} from '../tools/table-perf/touch.mjs'

test('上滑松手经真实房间到三席牌河与飞牌，回前台缺口单独观测',async()=>{
  const report=await touchBenchmark({samples:1,warmup:0})
  assert.equal(report.separateProcess,true)
  for(const name of ['subscribed','prior','current','priorOutstanding','currentOutstanding']) {
    const m=report.scenarios[name]
    assert.equal(m.peerRiverMs.n,3)
    assert.equal(m.allRiversMs.n,1)
    assert.equal(m.allRiversMs.max,m.peerRiverMs.max)
    assert.equal(m.allFlightsMs.max,m.peerFlightMs.max)
    assert.ok(m.previewMs.max<=m.sendMs.max)
    assert.ok(m.sendMs.max<=m.selfRiverMs.max)
    assert.ok(m.selfRiverMs.max<=m.landTargetMs.max)
    assert.ok(m.allRiversMs.max<=m.allFlightsMs.max)
    assert.ok(m.serverHandlerMs.max>0)
    assert.equal(m.peerUpdates.n,1)
    assert.equal(m.peerUpdates.max,3)
  }
  for(const arm of ['prior','current','priorOutstanding','currentOutstanding']) {
    const row=report.scenarios[arm]
    assert.ok(row.nextRequestMs.p50<row.seatZeroRiverMs.p50)
    assert.ok(row.snapshotToReleaseMs.p50>0)
  }
  for (const name of ['current','currentOutstanding']) {
    assert.ok(report.scenarios[name].nextRequestMs.p50<=0)
  }
  assert.equal(report.scenarios.current.renewals.max,1)
  assert.equal(report.scenarios.subscribed.selfUpdates.max,1)
  assert.equal(report.scenarios.subscribed.repeatedBoardBytes.max,0)
  assert.doesNotMatch(JSON.stringify(report),/token|session|secret|ticket|[0-9a-f]{8}-[0-9a-f]{4}-/i)
})

test('限制本地测量轮数',async()=>{
  await assert.rejects(touchBenchmark({samples:0}),RangeError)
  await assert.rejects(touchBenchmark({samples:500}),RangeError)
})
