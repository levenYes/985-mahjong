import test from 'node:test'
import assert from 'node:assert/strict'
import game from '../miniprogram/mahjong/engine/table.js'
import bot from '../miniprogram/mahjong/engine/bot.js'
import fair from '../miniprogram/mahjong/fair/protocol.js'
import { chooseAction, strategyName } from '../tools/terminator/strategy.mjs'

function sample() {
  const g = game.newRound(undefined, 20, { key: fair.hash(['985-terminator-v1', 'dev', 38]) })
  game.exchangeAll(g, g.players.map(p => game.suggestExchange(p.hand)))
  for (let n = 0; n < 41; n++) game.autoStep(g)
  assert.equal(game.actor(g), 3)
  return g
}

test('T01 四参数和 classic 保持默听，麻将终结者打同一张南立直', () => {
  const g = sample()
  const args = [g, 3, game.turnOptions(g), false]
  const before = structuredClone(g)
  assert.equal(strategyName(), '经典')
  assert.equal(strategyName('terminator'), '麻将终结者')
  assert.throws(() => strategyName('typo'), /策略/)
  assert.deepEqual(bot.chooseAction(...args), {kind:'discard', tile:'south'})
  assert.deepEqual(chooseAction(...args), bot.chooseAction(...args))
  assert.deepEqual(chooseAction(...args, 'classic'), bot.chooseAction(...args))
  assert.deepEqual(chooseAction(...args, 'terminator'), {kind:'riichi', tile:'south'})
  assert.deepEqual(g, before)
})

test('T02 新策略只改合法且有未见张的先制立直', () => {
  const g = sample()
  const opts = game.turnOptions(g)
  const choose = (options = opts) => chooseAction(g, 3, options, false, 'terminator')
  assert.equal(choose([]).kind, 'discard')
  assert.deepEqual(choose([{kind:'win'}, ...opts]), {kind:'win'})
  g.wall.length = 23
  assert.deepEqual(choose(), bot.chooseAction(g, 3, opts, false))
  g.wall.length = 24
  assert.equal(choose().kind, 'riichi')
  g.players[2].riichi = true
  assert.deepEqual(choose(), bot.chooseAction(g, 3, opts, false))
  g.players[2].riichi = false
  g.players[1].river.push('3m', '3m', 'south', 'south')
  assert.equal(choose().kind, 'discard')
})

function forbid(obj, ...keys) {
  for (const key of keys) Object.defineProperty(obj, key, {get() {throw Error('读取不可见字段 ' + key)}})
}

test('T03 交换其他暗手与牌序，禁止取牌墙内容、种子、暗手与私有记录', () => {
  const g = sample()
  const opts = game.turnOptions(g)
  const decide = id => chooseAction(g, 3, opts, false, id)
  const ids = ['classic', 'terminator']
  const expected = ids.map(decide)
  g.wall.reverse()
  ;[g.players[0].hand, g.players[1].hand] = [g.players[1].hand, g.players[0].hand]
  assert.deepEqual(ids.map(decide), expected)
  forbid(g, 'wallKey', 'receivedBySeat', 'results', 'pending')
  g.wall = new Proxy(g.wall, {get(w, k) {
    assert.equal(k, 'length')
    return w.length
  }})
  for (const p of g.players.slice(0, 3)) forbid(p, 'hand', 'missedFan', 'missedPon')
  assert.deepEqual(ids.map(decide), expected)
})

test('T04 响应只看允许动作，不能读取对方摸牌或其他人响应', () => {
  const g = sample()
  g.phase = 'response'
  g.players[3].hand.pop()
  g.pending = {tile:'west'}
  g.players[1].river.push('west')
  forbid(g.pending, 'seats', 'answers')
  forbid(g, 'drawn', 'wallKey')
  for (const p of g.players.slice(0, 3)) forbid(p, 'hand')
  for (const opts of [[], [{kind:'win'}], [{kind:'pon'}]]) {
    for (const id of ['classic', 'terminator']) {
      assert.deepEqual(chooseAction(g, 3, opts, true, id), bot.chooseAction(g, 3, opts, true))
    }
  }
})

test('T05 老存档缺少牌墙密钥和过牌记录，默认策略仍与原机器人一致', () => {
  const g = JSON.parse(JSON.stringify(sample()))
  delete g.wallKey
  delete g.receivedBySeat
  for (const p of g.players) delete p.passedDiscards
  const args = [g, 3, game.turnOptions(g), false]
  assert.deepEqual(chooseAction(...args), bot.chooseAction(...args))
  assert.deepEqual(chooseAction(...args, 'classic'), bot.chooseAction(...args))
  assert.deepEqual(chooseAction(...args, 'terminator'), {kind:'riichi', tile:'3m'})
  assert.throws(() => chooseAction(...args, 'unknown'), /策略/)
})
