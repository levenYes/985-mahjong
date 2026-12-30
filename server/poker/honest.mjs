// Port of ishikota/PyPokerEngine HonestPlayer and estimate_hole_card_win_rate.
// https://github.com/ishikota/PyPokerEngine/blob/a52a048a15da276005eca4acae96fb6eeb4dc034/examples/players/honest_player.py
// https://github.com/ishikota/PyPokerEngine/blob/a52a048a15da276005eca4acae96fb6eeb4dc034/pypokerengine/utils/card_utils.py
// Copyright (c) 2016 ishikota, MIT. See PyPokerEngine.LICENSE.md.
import {randomInt} from 'node:crypto'
import {setImmediate} from 'node:timers/promises'
import {score} from './hands.mjs'

const cards = [...'23456789TJQKA'].flatMap(rank => [...'cdhs'].map(suit => rank + suit))
const samples = 1000

// 保持原策略。人数用开局人数，平手计胜；牌型比较沿用本桌标准七选五。
// 实际牌堆和弃牌席的牌均不可见。只能过牌或加注时，原策略两种结果均映射为过牌。
export async function honest({hole, board, stacks, legal}) {
  if (legal.includes('check')) return {model: 'honest', action: 'check'}
  const players = stacks.length
  const pool = cards.filter(c => !hole.includes(c) && !board.includes(c))
  const hand = [...board]
  let wins = 0
  for (let trial = 0; trial < samples; trial++) {
    if (trial && trial % 64 === 0) await setImmediate()
    // 对未知牌作局部 Fisher–Yates 洗牌。每次从整副未知牌中重新无放回抽样。
    const needed = 5 - board.length + 2 * (players - 1)
    for (let i = 0; i < needed; i++) {
      const j = randomInt(i, pool.length)
      const tmp = pool[i]
      pool[i] = pool[j]
      pool[j] = tmp
    }
    let index = 0
    for (let i = board.length; i < 5; i++) hand[i] = pool[index++]
    hand[5] = hole[0]
    hand[6] = hole[1]
    const own = score(hand)
    let win = true
    while (index < needed) {
      hand[5] = pool[index++]
      hand[6] = pool[index++]
      if (score(hand) > own) {
        win = false
        break
      }
    }
    if (win) wins++
  }
  return {model: 'honest', action: wins * players >= samples ? 'call' : 'fold'}
}
