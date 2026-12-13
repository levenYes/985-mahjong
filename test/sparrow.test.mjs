import test from 'node:test'
import assert from 'node:assert/strict'
import game from '../miniprogram/mahjong/engine/table.js'
import fair from '../miniprogram/mahjong/fair/protocol.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'
import { choose, displayName, exchange } from '../tools/sparrow/player.mjs'
import { observe } from '../tools/sparrow/view.mjs'
import { gate } from '../tools/sparrow/report.mjs'

test('研究策略以天降为展示名', () => {
  assert.equal(displayName, '天降')
})

function deal(i) {
  return game.newRound(undefined, 20, { key: fair.hash(['sparrow-test', i]) })
}

test('10% 净分门槛使用整数边界，亏损和跨零单独处理', () => {
  for (const [a, b, pass] of [
    [100, 109, false],
    [100, 110, true],
    [-100, -91, false],
    [-100, -90, true],
    [-101, -91, false],
    [-101, -90, true],
    [-7, 3, true],
    [0, 0, false],
    [0, 1, true],
  ])
    assert.equal(gate(a, b).pass, pass)
})

test('换三张不改手牌，选牌合法且可实际交换', () => {
  for (let i = 0; i < 16; i++) {
    const g = deal(i)
    const before = structuredClone(g)
    const picks = g.players.map((p) => exchange(p.hand))
    assert.deepEqual(g, before)
    assert.ok(picks.every(game.validExchange))
    game.exchangeAll(g, picks)
    assert.equal(g.phase, 'turn')
  }
})

test('未知信息不可读，替换牌墙、随机密钥、暗杠和对手手牌不改变选择', () => {
  const g = deal(22)
  game.exchangeAll(
    g,
    g.players.map((p) => exchange(p.hand)),
  )
  const seat = g.turn
  const other = g.players[(seat + 1) % 4]
  other.melds = [{ kind: 'concealedKan', tile: 'east' }]
  const opts = game.turnOptions(g)
  const original = observe(g, seat)
  const a = choose(g, seat, opts, false)
  g.wall = new Proxy(g.wall, {
    get(t, k) {
      assert.equal(k, 'length')
      return t.length
    },
  })
  for (const [obj, key] of [
    [other, 'hand'],
    [other.melds[0], 'tile'],
    [g, 'wallKey'],
    [g, 'receivedBySeat'],
  ])
    Object.defineProperty(obj, key, {
      get() {
        throw Error('private ' + key)
      },
    })
  assert.deepEqual(observe(g, seat), original)
  assert.deepEqual(choose(g, seat, opts, false), a)
})

test('七对只剩一个有活张的听口，立直后只摸切，胡牌优先', () => {
  const g = deal(33)
  g.phase = 'turn'
  g.turn = 0
  g.indicators = ['north']
  g.players[0].hand = tiles.parseCompactTiles('1122m 3344p 5566s ES')
  g.drawn = 'south'
  g.players[1].river = ['south', 'south', 'south']
  assert.deepEqual(choose(g, 0, game.turnOptions(g), false), { kind: 'riichi', tile: 'south' })
  g.players[0].riichi = true
  assert.deepEqual(choose(g, 0, [], false), { kind: 'discard', tile: 'south' })
  assert.deepEqual(choose(g, 0, [{ kind: 'win' }], true), { kind: 'win' })
})
