import test from 'node:test'
import assert from 'node:assert/strict'
import bot from '../miniprogram/mahjong/engine/bot.js'

test('中盘有东风明刻时兼顾进张和放铳风险，只依赖可见牌', () => {
  const rivers = [
    '2p 4m 2m 7p 3p 8p 6m 2p',
    '6p 4p 8p 1s 5s north',
    '3m 8m 5s 9m north white 8m 5p',
    '9m 4m 1s 2m 3m 1m 1m 6m',
  ]
  const players = rivers.map((river) => ({
    river: river.split(' '), melds: [], riichi: false, passedDiscards: [],
  }))
  players[1].hand = '1m 1m 2m 9m 9m 6p 9p 7s 7s 8s 9s red red 3m'.split(' ')
  players[2].melds.push({tile: 'east', kind: 'pon'})
  players[2].passedDiscards.push('6m', '2p')
  players[3].passedDiscards.push('2p')
  for (const seat of [0, 2, 3]) {
    Object.defineProperty(players[seat], 'hand', {
      get() { throw new Error('读取对手暗手') },
    })
  }
  const wall = new Proxy({ length: 52 }, {
    get(target, key) {
      assert.equal(key, 'length', '只能读取牌山张数')
      return target.length
    },
  })
  const game = {
    wall, players, dealer: 2, turn: 1, dice: [4, 3], drawn: '3m',
    discards: 31, indicators: ['6m'], phase: 'turn',
  }
  const initial = JSON.stringify(players)
  for (let repeat = 0; repeat < 2; repeat++) {
    const action = bot.chooseAction(game, 1, [], false)
    assert.equal(action.kind, 'discard')
    assert.equal(action.tile, '3m')
    assert.equal(JSON.stringify(players), initial)
  }
})
