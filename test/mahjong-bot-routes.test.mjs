import test from 'node:test'
import assert from 'node:assert/strict'
import routes from '../miniprogram/mahjong/engine/routes.js'
import shanten from '../miniprogram/mahjong/engine/shanten.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'
import game from '../miniprogram/mahjong/engine/table.js'
import bot from '../miniprogram/mahjong/engine/bot.js'

function distance(shape, dead, treasures = 0) {
  const counts = tiles.countsFromTiles(tiles.parseCompactTiles(shape))
  const seen = counts.slice()
  if (dead) seen[tiles.tileIndex(dead)] = 4
  return routes.routeDistance(counts, 0, 0, seen, treasures, shanten.calculateShanten(counts))
}

test('普通听形还要有起胡资格，三宝牌能提供资格', () => {
  const hand = '123m 45p 789s 456s EE'
  assert.ok(distance(hand) > 0)
  assert.equal(distance(hand, null, 3), 0)
})

test('三色同顺还缺的三筒已全部可见时，不能继续当作活听', () => {
  const hand = '123m 12p 123s 678p EE'
  assert.equal(distance(hand), 0)
  assert.ok(distance(hand, '3p') > 0)
  assert.equal(distance('19m 19p 19s ESWNCFP'), 0)
})

test('机器人保留跨花色的五六七候选，不读取牌山和他家手牌', () => {
  const g = game.newRound()
  g.dice = [6,3]
  g.indicators = ['2s']
  g.players[0].hand = tiles.parseCompactTiles('356678889m 7p 5677s')
  g.wall = {length:82}
  for (const p of g.players.slice(1)) Object.defineProperty(p,'hand',{get(){throw Error('读取了他家手牌')}})
  assert.deepEqual(bot.chooseAction(g,0,[],false), {kind:'discard',tile:'3m'})
})
