import test from 'node:test'
import assert from 'node:assert/strict'
import scoring from '../miniprogram/mahjong/engine/scoring.js'

const hand = ['3m','3m','3m', '2s','2s', '3s','3s','3s', 'north','north','north', 'red','red','red']

function score({winTile = 'north', concealedTiles = hand, melds = [], context = {}} = {}) {
  return scoring.scoreWinningHand({
    concealedTiles, melds, winTile, doraIndicators: ['7s', 'white', '9p'],
    context: {winMethod: 'ron', ...context},
  })
}
const isFourConcealed = result => result.qualifications.some(q => q.code === 'tycoon' && q.fan === 10)

test('第七局双碰吃胡北风：四暗刻吸收对对胡及门清，保留立直和初炮', () => {
  const result = score({context: {riichi: true, firstRon: true}})
  assert.ok(isFourConcealed(result))
  assert.deepEqual(result.bonuses.map(b => b.code), ['riichi', 'first-ron'])
  assert.deepEqual(result.absorbed.sort(), ['对对胡', '门清'].sort())
  assert.equal(result.totalFan, 14)
  assert.equal(result.pointsPerPayer, 28)
})

test('单骑吃胡、自摸与暗杠都能成立四暗刻', () => {
  assert.ok(isFourConcealed(score({winTile: '2s'})))
  assert.ok(isFourConcealed(score({context: {winMethod: 'tsumo'}})))
  assert.ok(isFourConcealed(score({concealedTiles: hand.slice(3), melds: [{kind: 'concealedKan', tile: '3m'}]})))
})

test('碰、明杠、公杠或顺子均不算四暗刻', () => {
  for (const kind of ['pon', 'openKan', 'addedKan']) {
    const result = score({concealedTiles: hand.slice(3), melds: [{kind, tile: '3m'}]})
    assert.equal(isFourConcealed(result), false, kind)
    assert.ok(result.qualifications.some(q => q.code === 'all-triplets'), kind)
  }
  assert.equal(isFourConcealed(score({concealedTiles: ['1m','2m','3m', ...hand.slice(3)]})), false)
})
