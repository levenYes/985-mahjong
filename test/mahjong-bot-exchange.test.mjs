import assert from 'node:assert/strict'
import test from 'node:test'
import game from '../miniprogram/mahjong/engine/table.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'

test('换牌保住三门四五六，手牌顺序不影响选择', () => {
  for (const shape of ['1245679m 456p 456s', '1245679m 456p 456s E']) {
    const hand = tiles.parseCompactTiles(shape)
    const picks = game.suggestExchange(Object.freeze(hand))
    assert.ok(picks.every(tile => ['1m','2m','7m','9m','east'].includes(tile)))
    assert.deepEqual(game.suggestExchange([...hand].reverse()), picks)
  }
})

test('允许用跨花色的幺九字牌换出，保留三副顺子和将牌', () => {
  const hand = tiles.parseCompactTiles('456m 456p 456s EE 9m 1p W')
  const picks = game.suggestExchange(hand)
  assert.deepEqual(new Set(picks), new Set(['9m','1p','west']))
  assert.equal(game.validExchange(picks), true)
})

test('出现三张相同的弃选牌时，返回的张数与手里的实体牌一致', () => {
  const hand = tiles.parseCompactTiles('456m 456p 456s EE 999m')
  const picks = game.suggestExchange(hand)
  assert.equal(game.validExchange(picks), true)
  const rest = hand.slice()
  for (const tile of picks) {
    const i = rest.indexOf(tile)
    assert.notEqual(i, -1)
    rest.splice(i, 1)
  }
  assert.equal(rest.length, 11)
})
