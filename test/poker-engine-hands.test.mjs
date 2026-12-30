import test from 'node:test'
import assert from 'node:assert/strict'
import { score, rankName } from '../server/poker/hands.mjs'

const points = line => score(line.split(' '))

test('PK-H1 七张取五张，牌型逐级比较，皇家同花顺仍按同花顺比点数', () => {
  const examples = [
    ['高牌', 'As Kd Th 9s 8c 6c 2s'],
    ['一对', '2s 2d 5h 6s 8c Tc Ks'],
    ['两对', '2s 2d 3h 3s 8c Tc Ks'],
    ['三条', '2s 2d 2h 3s 8c Tc Ks'],
    ['顺子', '2s 3d 4h 5s 8c Tc As'],
    ['同花', '2s 3s 4s 8s 9s Tc As'],
    ['葫芦', '2s 2d 2h 3s 3c Tc Ks'],
    ['四条', '2s 2d 2h 2c 8c Tc Ks'],
    ['同花顺', '2s 3s 4s 5s 8c Tc As'],
    ['皇家同花顺', 'As 3s Qs Js 8c Ts Ks'],
  ]
  let previous = 0
  for (const [name, line] of examples) {
    const value = points(line)
    assert.equal(rankName(value), name)
    assert.ok(Number.isSafeInteger(value) && value > previous)
    previous = value
  }
})

test('PK-H2 A可低、同花看第五张、双三条取大葫芦、三对看踢脚，花色不分高下', () => {
  const comparisons = [
    ['2c 3d 4s 5h 6s 8c Ts', '2s 3c 4d 5h As Kc Qs'],
    ['Ah Kh Qh Th 4h 3h 2h', 'Ah Kh Qh Th 3h 2h Ad'],
    ['9s 9c 9d 8s 8c 8d 2h', '8s 8c 8d As Ac 4h 2h'],
    ['9s 9c 9d 8s 8c As Ac', '9s 9c 9d 8s 8c Ks Kc'],
    ['9s 9c 8d 8s 7c 7s Ad', '9s 9c 8d 8s 7c 7s Kd'],
    ['9s 9c 8d 8s 7c 7s 2d', '9s 9c 8d 8s 6c 6s 2d'],
    ['9s 9c 9d 9h 7c 7s Ad', '9s 9c 9d 9h 7c 7s Kd'],
    ['9s 9c 9d 8h Tc 7s Ad', '9s 9c 9d 8h 4c 7s Ad'],
    ['9s 9c 8d 7h Tc 5s Ad', '9s 9c 6d 7h Tc 5s Ad'],
    ['As Kc Qd 7h 6c 5s 3d', 'As Kc Qd 7h 4c 5s 3d'],
    ['2s 3s 4s 5s 6s 8d 9h', '2d 3d 4d 5d Ad 6c 7s'],
  ]
  for (const [better, worse] of comparisons) assert.ok(points(better) > points(worse), better)
  assert.equal(points('As Kc Qd Jh Tc 5s 3d'), points('2d Ah Kd Qh Ts Jd 3s'))
  assert.equal(points('2s 3s 4s 5s As 7d Kd'), points('2h 3h 4h 5h Ah 8c Qc'))
  assert.equal(rankName(points('2s 3s 4s 5s 8s 6c 7h')), '同花')
})
