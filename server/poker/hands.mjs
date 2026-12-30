const names = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺']
const category = 16 ** 5
const highest = mask => 31 - Math.clz32(mask)

function best(mask, count) {
  let points = 0
  for (let i = 0; i < count; i++) {
    const rank = highest(mask)
    points = points * 16 + rank
    mask ^= 1 << rank
  }
  return points
}

function straight(mask) {
  if (mask & (1 << 14)) mask |= 1 << 1 // A 也可以在 2 前面
  const ends = mask & (mask << 1) & (mask << 2) & (mask << 3) & (mask << 4)
  return ends ? highest(ends) : 0
}

// 5–7 张不重复的牌。最高位为牌型，后五个十六进制位足以按顺序比较有效点数。
export function score(cards) {
  const suits = [0, 0, 0, 0], counts = [0, 0, 0, 0]
  let ranks = 0, pairs = 0, trips = 0, quads = 0
  for (const card of cards) {
    const bit = 1 << ('23456789TJQKA'.indexOf(card[0]) + 2)
    const suit = 'cdhs'.indexOf(card[1])
    suits[suit] |= bit
    counts[suit]++
    // 每层表示该点数至少出现这么多次，第二组三条也能用作葫芦的对子。
    quads |= trips & bit
    trips |= pairs & bit
    pairs |= ranks & bit
    ranks |= bit
  }
  for (let i = 0; i < 4; i++) {
    if (counts[i] < 5) continue
    // 七张中出现同花，余下两张不可能再构成四条或葫芦。
    const high = straight(suits[i])
    return high ? 8 * category + high : 5 * category + best(suits[i], 5)
  }
  if (quads) return 7 * category + highest(quads) * 16 + highest(ranks ^ quads)
  const three = highest(trips)
  if (trips && (pairs ^ (1 << three))) {
    return 6 * category + three * 16 + highest(pairs ^ (1 << three))
  }
  const high = straight(ranks)
  if (high) return 4 * category + high
  if (trips) return 3 * category + three * 16 ** 2 + best(ranks ^ trips, 2)
  if (pairs) {
    const first = highest(pairs), others = pairs ^ (1 << first)
    if (others) {
      const second = highest(others)
      return 2 * category + (first * 16 + second) * 16 + highest(ranks ^ (1 << first) ^ (1 << second))
    }
    return category + first * 16 ** 3 + best(ranks ^ pairs, 3)
  }
  return best(ranks, 5)
}

export function rankName(value) {
  return value === 8 * category + 14 ? '皇家同花顺' : names[Math.floor(value / category)]
}
