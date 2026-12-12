// Separate diagnostic process. Never preload this in the server or use its
// timings as the baseline. Emit only aggregate counters, no SQL or bindings.
import {DatabaseSync} from 'node:sqlite'
import {benchmark} from './run.mjs'

const original=DatabaseSync.prototype.prepare
const stats={all:{count:0,ms:0},expiryDeletes:{count:0,ms:0}}
DatabaseSync.prototype.prepare=function(sql,...args) {
  const t=performance.now()
  const result=original.call(this,sql,...args)
  const elapsed=performance.now()-t
  stats.all.count++
  stats.all.ms+=elapsed
  if(/^DELETE FROM mahjong_(frames AS f WHERE room IN|members WHERE room IN|rooms WHERE number IS NOT NULL AND updated)/.test(sql)) {
    stats.expiryDeletes.count++
    stats.expiryDeletes.ms+=elapsed
  }
  return result
}
try {
  await benchmark({samples:200,warmup:20})
  console.log(JSON.stringify(stats))
} finally {
  DatabaseSync.prototype.prepare=original
}
