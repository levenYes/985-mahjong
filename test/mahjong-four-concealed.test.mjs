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

test('大四喜遇四暗刻只收三十番，明碰大四喜仍计对对胡', () => {
  const winds = ['east', 'south', 'west', 'north'].flatMap(tile => Array(3).fill(tile))
  const hand = [...winds, '5m', '5m']
  for (const [concealedTiles, melds, fan] of [
    [hand, [], 30],
    [hand.slice(3), [{kind:'pon', tile:'east'}], 23],
  ]) {
    const result = scoring.scoreWinningHand({concealedTiles, melds, winTile:'5m', context:{winMethod:'tsumo'}})
    assert.equal(result.totalFan, fan)
    assert.equal(result.pointsPerPayer, fan * 2)
    assert.equal(result.totalIncome, fan * 6)
    assert.ok(result.qualifications.every(q => !result.absorbed.includes(q.label)))
  }
})

test('小四喜自摸西风，混一色已包含，明碰的对对胡仍加三番', () => {
  const result = scoring.scoreWinningHand({
    concealedTiles: ['east','east','east','west','west','west','south','south'],
    melds: [{kind:'pon',tile:'north'},{kind:'pon',tile:'4p'}],
    winTile: 'west', doraIndicators: ['6p'], context: {winMethod:'tsumo'}
  })
  assert.equal(result.totalFan, 18)
  assert.deepEqual(result.qualifications.map(q=>q.code), ['all-triplets','small-four-winds'])
  assert.deepEqual(result.absorbed, ['混一色'])
  assert.equal(result.pointsPerPayer, 36)
})

test('小四喜余一顺只计十五番，字一色与普通混一色独立判断', () => {
  function winds(last, pair='north') {
    return scoring.scoreWinningHand({
      concealedTiles: ['west','west','west', ...last, pair,pair],
      melds: [{kind:'pon',tile:'east'},{kind:'openKan',tile:'south'}],
      winTile:'west',context:{winMethod:'ron'}
    })
  }
  const run = winds(['4p','5p','6p'])
  assert.equal(run.totalFan, 15)
  assert.deepEqual(run.absorbed, ['混一色'])
  const honors = winds(['red','red','red'])
  assert.deepEqual(honors.qualifications.map(q=>q.code), ['all-honors','small-four-winds'])
  assert.equal(honors.totalFan, 35)
  const ordinary = winds(['4p','5p','6p'],'3p')
  assert.deepEqual(ordinary.qualifications.map(q=>q.code), ['half-flush'])
  assert.equal(ordinary.totalFan, 3)
})
