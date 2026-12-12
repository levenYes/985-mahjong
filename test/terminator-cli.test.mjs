import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

function run(...args) {
  const cli = fileURLToPath(new URL('../tools/terminator/run.mjs', import.meta.url))
  return spawnSync(process.execPath, [cli, ...args], {encoding:'utf8'})
}

test('C01 无参数仍是经典，显式选择研究档才立直', () => {
  const original = JSON.parse(run().stdout)
  const explicit = JSON.parse(run('play', 'classic', 'dev', '38', '3').stdout)
  assert.equal(original.id, 'classic')
  assert.deepEqual(original, explicit)
  const next = JSON.parse(run('play', 'terminator').stdout)
  assert.equal(next.strategy, '麻将终结者')
  assert.equal(next.change.classic.kind, 'discard')
  assert.equal(next.change.selected.kind, 'riichi')
  assert.equal(next.change.hint.total, 2)
  assert.equal(next.outcomes[3].riichi, 1)
  assert.equal(original.outcomes[3].riichi, 0)
})

test('C02 拒绝拼错的分档、分集、非法座位和样本数', () => {
  for (const args of [['play', 'typo'], ['play', 'classic', 'unknown'],
    ['play', 'classic', 'dev', '0', '4'], ['compare', 'terminator', 'eval', '0'],
    ['compare', 'classic', 'dev', '1.5']]) {
    const result = run(...args)
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /classic\|terminator/)
  }
})
