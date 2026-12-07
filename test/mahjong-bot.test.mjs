import test from 'node:test'
import assert from 'node:assert/strict'
import game from '../miniprogram/mahjong/engine/table.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'

function board(hand) {
  const g = game.newRound()
  Object.assign(g, {
    phase: 'turn',
    turn: 0,
    dealer: 1,
    discards: 10,
    dice: [2, 4],
    indicators: ['north'],
  })
  g.players[0].hand = tiles.parseCompactTiles(hand)
  g.drawn = g.players[0].hand.at(-1)
  return g
}

test('七对立直选择仍有活张的一边，忽略其他玩家的暗牌', () => {
  const g = board('1122m 3344p 5566s ES')
  g.players[1].river = ['south', 'south', 'south']
  for (const wall of [
    ['east', '1m', '2p', '3p', '4p'],
    ['1m', 'east', '4p', '3p', '2p'],
  ]) {
    const copy = structuredClone(g)
    copy.wall = wall
    copy.players[1].hand = wall
    game.autoStep(copy)
    assert.equal(copy.players[0].riichi, true)
    assert.equal(copy.players[0].river.at(-1), 'south')
  }
})

test('唯一合法听口的四张牌已全部亮出时保留改听机会', () => {
  const g = board('123678m 123p 23s EE P')
  g.players[1].melds = [{ kind: 'openKan', tile: '1s' }]
  game.autoStep(g)
  assert.equal(g.players[0].riichi, false)
})

test('碰后能否保留合法路线会改变响应：五对先不碰，对对胡可碰', () => {
  for (const [hand, tile, expected] of [
    ['1122m 3344p 55679s', '1m', false],
    ['111222m 333p 5567s', '5s', true],
  ]) {
    const g = board(hand)
    g.phase = 'response'
    g.players[1].river.push(tile)
    g.pending = {
      source: 1,
      tile,
      kind: 'discard',
      seats: [{ seat: 0, options: ['pon'] }],
      answers: [],
    }
    game.autoStep(g)
    assert.equal(g.players[0].melds.length > 0, expected)
  }
})
