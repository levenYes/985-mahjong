import test from 'node:test'
import assert from 'node:assert/strict'
import game from '../miniprogram/mahjong/engine/table.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'

function turn(hand, indicators) {
  const g = game.newRound()
  Object.assign(g, { phase: 'turn', turn: 0, dealer: 0, dice: [2, 4], indicators })
  g.players[0].hand = tiles.parseCompactTiles(hand)
  g.drawn = g.players[0].hand.at(-1)
  return g
}

function riichiDiscards(g) {
  return game.turnOptions(g).filter(o => o.kind === 'riichi').map(o => o.tile)
}

test('嵌五万只有完成形，不能提示或宣告立直', () => {
  const g = turn('12346m 456p 789s EEP', ['south'])
  assert.deepEqual(riichiDiscards(g), [])
  assert.throws(() => game.takeTurn(g, { kind: 'riichi', tile: 'white' }), /当前不可执行/)
})

test('同一手牌听五万，进张凑足三张明宝才允许打白板立直', () => {
  const g = turn('12346m 456p 789s EEP', ['white'])
  assert.deepEqual(riichiDiscards(g), [])
  g.indicators.push('4m')
  assert.deepEqual(riichiDiscards(g), ['white'])
})

test('两面听只有一端成三色同顺也可立直，只提供有资格的弃牌', () => {
  const g = turn('123678m 123p 234s EE', ['south'])
  // 打四索听一、四索，其中一索完成三色同顺。
  assert.deepEqual(riichiDiscards(g), ['4s'])
})

test('立直只横摆宣言位置，被碰走后由下一张弃牌补位', () => {
  const g = turn('12346m 456p 789s EEP', ['white','4m'])
  const [me, next, opposite, previous] = g.players
  me.river = ['white', '4s']
  next.hand = ['white','white','3m']
  opposite.hand = ['2s']
  previous.hand = ['8s']
  game.takeTurn(g, {kind:'riichi',tile:'white'})
  assert.equal(me.riichiRiverIndex, 2)
  assert.deepEqual(me.river, ['white','4s','white'])
  game.respond(g, 'pon')
  assert.deepEqual(me.river, ['white','4s'])
  g.turn = 0
  for (const tile of ['north','south']) {
    me.hand.push(tile)
    g.drawn = tile
    game.takeTurn(g, {kind:'discard',tile})
    g.turn = 0
  }
  assert.deepEqual(me.river,['white','4s','north','south'])
  assert.equal(me.riichiRiverIndex, 2)
  assert.equal(game.newRound(g).players[0].riichiRiverIndex, undefined)
})

test('四家立直自摸额外翻两张，按牌山余量截断；三家立直自摸仍翻一张', () => {
  for (const [ready, left, expected] of [
    [4, 3, ['red','green']], [4, 2, ['green','white']], [4, 1, ['white']], [4, 0, []], [3, 3, ['red']],
  ]) {
    const g = turn('222m 555p 888s EEE PP', ['south'])
    g.players.forEach((p, seat) => { p.riichi = seat < ready })
    g.discards = 20
    g.wall = ['white','green','red'].slice(0, left)
    game.takeTurn(g, {kind:'win'})
    assert.deepEqual(g.results[0].extra, expected)
  }
})
