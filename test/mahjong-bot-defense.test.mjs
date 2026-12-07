import test from 'node:test'
import assert from 'node:assert/strict'
import game from '../miniprogram/mahjong/engine/table.js'
import bot from '../miniprogram/mahjong/engine/bot.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'

function board(hand) {
  const g = game.newRound()
  Object.assign(g, {
    phase: 'turn',
    turn: 0,
    dealer: 1,
    discards: 36,
    dice: [2, 4],
    indicators: ['north'],
  })
  g.players[0].hand = tiles.parseCompactTiles(hand)
  g.drawn = g.players[0].hand.at(-1)
  return g
}

function action(g) {
  return bot.chooseAction(g, 0, game.turnOptions(g), false)
}

test('手慢遇立直：可以拆东风对子避铳，两张其余东风都已公开', () => {
  const g = board('245578m 147p 258s EE')
  g.players[1].riichi = true
  g.players[2].river = ['east', 'east']
  assert.equal(action(g).tile, 'east')
  const choice = action(g)
  g.players[1].hand = ['red', 'green', 'white']
  g.players[1].missedFan = 30
  g.wall.reverse()
  assert.deepEqual(action(g), choice)
})

test('三色同顺有活听，对手立直仍能进攻', () => {
  const g = board('123678m 123p 23s EE P')
  g.players[1].riichi = true
  const { kind, tile } = action(g)
  assert.equal(kind, 'riichi')
  assert.equal(tile, 'white')
})

test('过牌记录只取公开结果，普通手在摸牌后清空，立直锁手则保留', () => {
  const g = board('245578m 147p 258s EE')
  g.players[1].riichi = true
  g.players[0].river.push('west')
  g.pending = {
    source: 0,
    tile: 'west',
    kind: 'discard',
    seats: [{ seat: 2, options: ['pon'] }],
    answers: [],
  }
  g.phase = 'response'
  game.respond(g, 'pass')
  assert.deepEqual(g.players[1].passedDiscards, ['west'])
  assert.deepEqual(g.players[2].passedDiscards, ['west'])
  g.phase = 'response'
  g.pending = {
    source: 1,
    tile: 'red',
    kind: 'discard',
    seats: [{ seat: 3, options: ['pon'] }],
    answers: [],
  }
  game.respond(g, 'pass')
  assert.deepEqual(g.players[2].passedDiscards, [])
  assert.deepEqual(g.players[1].passedDiscards, ['west'])
})

test('杠翻新指示会使先前的过牌证据失效，旧房缺少过牌记录也能继续', () => {
  const g = board('1111m 345p 678s 234s E')
  g.players[1].passedDiscards = ['green']
  g.players[1].riichi = true
  g.phase = 'rob'
  g.pending = {
    source: 0,
    tile: '1m',
    kind: 'concealedKan',
    seats: [{ seat: 2, options: ['win'] }],
    answers: [],
  }
  game.respond(g, 'pass')
  assert.equal(g.indicators.length, 2)
  assert.ok(g.players.every((p) => p.passedDiscards.length === 0))
})

test('决策只读公开信息，暗杠牌面已公开，不读对手手牌和牌山顺序', () => {
  const g = board('245578m 147p 258s EE')
  g.players[1].riichi = true
  g.players[2].river = ['east', 'east']
  const options = game.turnOptions(g)
  const hidden = () => {
    throw Error('读取了非公开牌')
  }
  for (const p of g.players.slice(1)) {
    Object.defineProperty(p, 'hand', { get: hidden })
    Object.defineProperty(p, 'missedFan', { get: hidden })
  }
  g.players[2].melds.push({
    kind: 'concealedKan',
    tile: 'red',
  })
  g.wall = new Proxy(g.wall, {
    get: (wall, k) => (k === 'length' ? wall.length : hidden()),
  })
  assert.equal(bot.chooseAction(g, 0, options, false).tile, 'east')
})
