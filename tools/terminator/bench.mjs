// Same positions, opposite measurement order on adjacent deals. Recreate each
// deal to clear the engine's shanten cache. Time only observation + decision.
import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import game from '../../miniprogram/mahjong/engine/table.js'
import {compareActions} from './strategy.mjs'
import {deal} from './experiment.mjs'

function replay(index, id, times) {
  const g = deal(index, 'dev')
  const actions = []
  let changes = 0
  while (g.phase !== 'ended') {
    const seat = game.actor(g)
    if (g.phase === 'kokushiRoll' || seat === null) {
      game.autoStep(g)
      continue
    }
    const responding = g.phase !== 'turn'
    const options = responding ? game.responseOptions(g, seat).map(kind => ({kind})) : game.turnOptions(g)
    const start = performance.now()
    const {classic, selected} = compareActions(g, seat, options, responding, id)
    times.push(performance.now() - start)
    if (selected.kind !== classic.kind || selected.tile !== classic.tile) changes++
    // Follow the same classic line regardless of the timed choice.
    actions.push([seat, classic])
    if (responding) game.respond(g, classic.kind, seat)
    else game.takeTurn(g, classic)
  }
  return {actions, changes}
}

function stats(times) {
  times.sort((a, b) => a - b)
  const percentile = p => times[Math.ceil(times.length * p) - 1]
  return {n:times.length, meanMs:times.reduce((s, t) => s + t, 0) / times.length,
    p50Ms:percentile(0.5), p95Ms:percentile(0.95), p99Ms:percentile(0.99)}
}

const id=process.argv[2]??'terminator'
assert.ok(['terminator','terminator-v2','terminator-v3','terminator-v4'].includes(id), '请选择研究策略版本')
const deals = 96
const times = {classic:[], [id]:[]}
let changes = 0
for (let index = 0; index < deals + 4; index++) {
  const warmup = index < 4
  const ids = index % 2 ? ['classic', id] : [id, 'classic']
  const [a, b] = ids.map(id => replay(warmup ? 38 : index - 4, id, warmup ? [] : times[id]))
  assert.deepEqual(a.actions, b.actions)
  if (!warmup) changes += a.changes + b.changes
}
assert.ok(changes > 0)
console.log(JSON.stringify({node:process.version, deals, changes,
  classic:stats(times.classic), [id]:stats(times[id])}, null, 2))
