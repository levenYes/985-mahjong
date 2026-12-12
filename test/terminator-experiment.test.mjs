import test from 'node:test'
import assert from 'node:assert/strict'
import game from '../miniprogram/mahjong/engine/table.js'
import {deal, play, paired, summarize} from '../tools/terminator/experiment.mjs'

test('E01 分集固定，同局四次单座替换与独立从头运行相符', () => {
  const initial = deal(38, 'dev')
  assert.deepEqual(initial, deal(38, 'dev'))
  assert.notDeepEqual(initial.wall, deal(38, 'eval').wall)
  assert.throws(() => deal(38, 'typo'))
  const snapshot = structuredClone(initial)
  const rows = paired(38, 'dev', 'terminator')
  const baseline = play(initial)
  assert.equal(rows.length, 4)
  for (let seat = 0; seat < 4; seat++) {
    const alt = play(initial, 'terminator', seat)
    assert.deepEqual(rows[seat].classic, baseline.outcomes[seat])
    assert.deepEqual(rows[seat].selected, alt.outcomes[seat])
  }
  assert.equal(rows[3].change.step, 42)
  assert.equal(rows[3].change.hint.total, 2)
  assert.deepEqual(initial, snapshot)
})

test('E02 无策略字段的 JSON 存档和零改动对照与原 autoStep 逐步相同', () => {
  const initial = JSON.parse(JSON.stringify(deal(62, 'dev')))
  const result = play(initial)
  const actions = []
  while (initial.phase !== 'ended') game.autoStep(initial, game.actor(initial), a => actions.push(a))
  assert.deepEqual(result.actions, actions)
  assert.deepEqual(result.final, initial)
  for (const row of paired(62, 'dev', 'classic')) {
    assert.deepEqual(row.selected, row.classic)
    assert.ok(!row.change)
  }
})

test('E03 置信区间以牌副为单位，四个座次不能当四份独立样本', () => {
  const rows = paired(38, 'dev', 'classic')
  const zero = summarize([rows, rows])
  assert.deepEqual(zero.net.ci95, [0, 0])
  assert.equal(zero.pairs, 8)
  const other = structuredClone(rows)
  other[0].selected.net += 8
  const result = summarize([rows, other])
  assert.equal(result.net.delta, 1)
  assert.deepEqual(result.net.ci95, [-0.96, 2.96])
  assert.equal(summarize([rows]).net.ci95, null)
  assert.throws(() => summarize([]))
  assert.throws(() => summarize([rows.slice(1)]))
})

test('E04 提早立直会锁掉改听机会，开发集保留这副负例', () => {
  const initial = deal(71, 'dev')
  const classic = play(initial, 'classic', 1)
  const alt = play(initial, 'terminator', 1)
  assert.deepEqual(alt.change.selected, {kind:'riichi', tile:'8m'})
  assert.deepEqual(alt.change.hint.cards.map(c => [c.tile, c.remaining]), [['4s', 2]])
  assert.ok(classic.final.results.some(w => w.seat === 1 && w.tile === '7s'))
  assert.equal(alt.final.results.length, 0)
  assert.equal(alt.outcomes[1].net - classic.outcomes[1].net, -176)
  const row = paired(71, 'dev', 'terminator')[1]
  assert.deepEqual(row.classic, classic.outcomes[1])
  assert.deepEqual(row.selected, alt.outcomes[1])
})
