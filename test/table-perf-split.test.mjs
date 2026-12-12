import test from 'node:test'
import assert from 'node:assert/strict'
import {benchmark} from '../tools/table-perf/run.mjs'

test('独立服务的全部出牌路径按同一批慢请求拆分，长轮询等待另计',async()=>{
  const report=await benchmark({mode:'split',samples:3,warmup:1})
  assert.equal(report.runtime.mode,'split')
  assert.equal(report.runtime.separateProcess,true)
  for(const name of ['discard','discardWithWaiters','discardWithReconnect']) {
    const stage=report.http[name],slow=report.slowestPercent[name]
    assert.equal(slow.n,1)
    assert.equal(slow.httpMs,stage.httpMs.max)
    let sum=0
    for(const key of ['socketMs','outboundMs','bodyMs','handlerMs','inboundMs','drainMs']) {
      assert.equal(stage[key].n,3)
      assert.ok(slow[key]>=0)
      sum+=slow[key]
    }
    assert.ok(Math.abs(slow.httpMs-sum)<.001)
    if(process.threadCpuUsage) assert.ok(slow.handlerCpuMs>=0)
  }
  assert.equal(report.delivery.beforeTriggerMs.n,9)
  assert.equal(report.delivery.allThreeMs.n,3)
  assert.doesNotMatch(JSON.stringify(report),/token|session|secret|ticket|[0-9a-f]{8}-[0-9a-f]{4}-/i)
})

test('拒绝未知模式和远端地址',async()=>{
  await assert.rejects(benchmark({mode:'https://example.invalid',samples:1,warmup:0}),RangeError)
})
