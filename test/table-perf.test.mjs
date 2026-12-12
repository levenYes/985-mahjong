import test from 'node:test'
import assert from 'node:assert/strict'
import {benchmark, distribution} from '../tools/table-perf/run.mjs'

test('nearest-rank percentiles include the tail and never mutate the sample',()=>{
  const values=Array.from({length:100},(_,i)=>100-i)
  assert.deepEqual(distribution(values),{n:100,p50:50,p95:95,p99:99,max:100})
  assert.equal(values[0],100)
  assert.throws(()=>distribution([]))
  assert.throws(()=>distribution([NaN]))
})

test('local benchmark checks real offers, version delivery and concurrent snapshots',async()=>{
  const report=await benchmark({samples:2,warmup:1})
  assert.equal(report.runtime.mode,'shared')
  assert.equal(report.runtime.separateProcess,false)
  for (const name of ['discard','pon','openKan','win','poll','update','reconnect','discardWithWaiters','waiter','discardWithReconnect','parallelReconnect']) {
    const stage=report.http[name]
    const n=['waiter','parallelReconnect'].includes(name)?6:2
    for(const key of ['serverMs','toEndMs','httpMs','parseMs','requestBytes','responseBytes']) {
      assert.equal(stage[key].n,n,name+'/'+key)
      assert.ok(stage[key].max>=stage[key].p95 && stage[key].p95>=stage[key].p50)
    }
    assert.ok(stage.responseBytes.p50>0)
  }
  assert.ok(report.http.poll.responseBytes.max < report.http.update.responseBytes.p50)
  assert.equal(report.delivery.allThreeMs.n,2)
  assert.equal(report.delivery.oneSeatMs.n,6)
  assert.ok(report.delivery.allThreeMs.max <= report.http.waiter.httpMs.max)
  assert.equal(report.simulation.restoreMs.n,2)
  assert.doesNotMatch(JSON.stringify(report),/token|session|secret|ticket|[0-9a-f]{8}-[0-9a-f]{4}-/i)
})

test('invalid run sizes fail before opening a room',async()=>{
  for(const samples of [0,1.5,Infinity,1001]) await assert.rejects(benchmark({samples}),RangeError)
})
