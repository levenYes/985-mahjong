import { score } from './hands.mjs'

export const STYLES = Object.freeze(['青松', '飞燕', '算盘', '追风', '伏虎', '雷鸣', '长虹'])
const [VALUE, POSITION, ODDS, DRAW, TRAP, SQUEEZE, CBET] = STYLES.keys()
const bb = 100
const rank = card => '23456789TJQKA'.indexOf(card[0]) + 2
const amount = n => Number.isSafeInteger(n) && n >= 0
const list = (a, n) => Array.isArray(a) && a.length === n

function validate(index, view, moves) {
  if (!Number.isInteger(index) || index < 0 || index >= STYLES.length) throw new RangeError('陪练编号无效')
  const { actor, button, stacks, streetBets, folded, holes, street, board, pot, result, history } = view ?? {}
  const n = stacks?.length
  const seat = i => Number.isInteger(i) && i >= 0 && i < n
  if (!Array.isArray(stacks) || n < 2 || n > 8 || !seat(actor) || !seat(button) || !seat(view.bb) || result !== null ||
      !list(streetBets, n) || !list(folded, n) || !list(holes, n) || !list(holes[actor], 2) ||
      !Number.isInteger(street) || street < 0 || street > 3 || !list(board, street ? street + 2 : 0) ||
      !amount(pot) || !pot || !stacks[actor] || folded[actor] ||
      !Array.isArray(history) || !history.length || Array.from(history).some(h => !seat(h?.seat) ||
        !Number.isInteger(h.street) || h.street < 0 || h.street > street ||
        !['sb', 'bb', 'fold', 'check', 'call', 'raise'].includes(h.action))) {
    throw new TypeError('陪练牌局状态无效')
  }
  for (let i = 0; i < n; i++) {
    if (!amount(stacks[i]) || !amount(streetBets[i]) || typeof folded[i] !== 'boolean') throw new TypeError('座位无效')
  }
  const cards = [...holes[actor], ...board]
  if (new Set(cards).size !== cards.length ||
      cards.some(c => typeof c !== 'string' || !/^[2-9TJQKA][cdhs]$/.test(c))) throw new TypeError('可见牌无效')

  const { legal, toCall, minRaiseTo, maxRaiseTo } = moves ?? {}
  const live = stacks.filter((s, j) => s > 0 && !folded[j]).length
  const target = Math.max(!street && live > 1 ? bb : 0, ...streetBets.filter((_, j) => !folded[j]))
  const raise = Array.isArray(legal) && legal.includes('raise')
  const valid = toCall ? ['fold', 'call'] : ['check']
  if (!toCall && legal?.includes?.('fold')) valid.push('fold')
  if (raise) valid.push('raise')
  if (!amount(toCall) || toCall !== Math.min(stacks[actor], target - streetBets[actor]) ||
      !list(legal, valid.length) || !valid.every(a => legal.includes(a)) ||
      (raise ? !amount(minRaiseTo) || !amount(maxRaiseTo) || live < 2 || maxRaiseTo <= target ||
        minRaiseTo < Math.min(maxRaiseTo, target + bb) ||
        minRaiseTo > maxRaiseTo || maxRaiseTo !== streetBets[actor] + stacks[actor] :
        minRaiseTo !== null || maxRaiseTo !== null)) throw new TypeError('陪练行动范围无效')
}

function preflop({ i, view, hi, lo, suited, price, raises, target, late, raise, stay, pass }) {
  const pair = hi === lo
  const premium = (pair && hi >= 12) || (hi === 14 && lo === 13)
  const strong = premium || (pair && hi >= 10) || (hi === 14 && lo >= 11) || (suited && hi >= 13 && lo >= 11)
  const solid = strong || (pair && hi >= 7) || (hi >= 13 && lo >= 10) ||
    (suited && (hi === 14 || lo >= 9)) || lo >= 11
  const connected = suited && hi - lo <= 2
  const playable = solid || pair || connected || lo >= 10 || (hi === 14 && lo >= 8) || (suited && hi >= 12)
  const callers = view.history.slice(view.history.lastIndexOf(raises.at(-1)) + 1).filter(h => h.action === 'call').length

  if (!raises.length) {
    const steal = i === POSITION && late && !callers && (suited || hi === 14 || lo >= 8)
    if (strong || (solid && i !== VALUE) || (late && playable) || steal) {
      return raise((steal ? 225 : 275) + callers * bb)
    }
    if (pair || (playable && i !== VALUE && (price <= 0.25 || i === DRAW))) return stay()
    return pass()
  }
  // 只对首次开池挤压。再次面对加注时收紧，避免两个主动型陪练循环反加。
  const squeeze = i === SQUEEZE && callers && (strong || (suited && hi === 14))
  if (raises.length === 1 && (premium || (squeeze && target <= 5 * bb))) {
    if (target <= 12 * bb || (pair && hi >= 13)) return raise(target * (3 + callers))
  }
  if (raises.length === 2 && pair && hi >= 13) return raise(Math.round(target * 2.25))
  if (premium || (strong && target <= 14 * bb && price <= 0.42)) return stay()
  if (view.actor === view.bb && target <= 3 * bb && price <= 0.29 && (hi === 14 || lo >= 10)) return stay()
  if (target <= 5 * bb && ((solid && price <= (i === VALUE ? 0.36 : 0.4)) || (pair && price <= 0.33) ||
      (i === ODDS && playable && price <= 0.2) || (i === DRAW && connected && price <= 0.25))) return stay()
  return pass()
}

// 计算下一张能补成顺子或同花的牌。听牌必须用到底牌，重叠的补牌只计一次。
function texture(hole, board) {
  const ranks = new Set(board.map(rank))
  const own = hole.map(rank)
  const missing = new Set()
  let flush = false, wet = false
  for (const suit of 'cdhs') {
    const count = board.filter(c => c[1] === suit).length
    if (count >= 2) wet = true
    if (count < 4 && count + hole.filter(c => c[1] === suit).length === 4) flush = true
  }
  for (let high = 5; high <= 14; high++) {
    const run = Array.from({ length:5 }, (_, k) => high - k === 1 ? 14 : high - k)
    const needed = run.filter(r => !ranks.has(r))
    if (needed.length <= 2) wet = true
    const left = needed.filter(r => !own.includes(r))
    if (needed.length >= 2 && left.length === 1) missing.add(left[0])
  }
  const outs = (flush ? 9 : 0) + missing.size * (flush ? 3 : 4)
  return { wet, outs:board.length < 5 ? outs : 0 }
}

export function chooseStyle(index, view, options) {
  validate(index, view, options)
  const { actor, street, board, pot, streetBets, button, stacks, folded, history } = view
  const { toCall, minRaiseTo, maxRaiseTo } = options
  const hole = view.holes[actor]
  const [lo, hi] = hole.map(rank).sort((a, b) => a - b)
  const price = toCall / (pot + toCall)
  const target = streetBets[actor] + toCall
  const stay = () => ({ action:toCall ? 'call' : 'check' })
  const pass = () => ({ action:toCall ? 'fold' : 'check' })
  const raise = to => minRaiseTo === null ? stay() :
    { action:'raise', raiseTo:Math.min(maxRaiseTo, Math.max(minRaiseTo, Math.round(to))) }
  const raises = history.filter(h => h.street === street && h.action === 'raise')
  const late = (button - actor + stacks.length) % stacks.length <= 1
  if (!street) return preflop({ i:index, view, hi, lo, suited:hole[0][1] === hole[1][1],
    price, raises, target, late, raise, stay, pass })

  const bet = fraction => raise(target + (pot + toCall) * fraction)
  const players = folded.filter(f => !f).length
  const hand = score([...hole, ...board])
  const category = Math.floor(hand / 16 ** 5)
  const ranks = board.map(rank)
  // 公共四条只比踢脚。弱踢脚不能当作独占四条连续反加。
  const quads = category === 7 && ranks.find(r => ranks.filter(v => v === r).length === 4)
  if (quads) {
    const best = quads === 14 ? 13 : 14
    if (ranks.includes(best)) return stay()
    if (hi !== best) return price <= (hi >= 11 ? 0.28 : 0.1) ? stay() : pass()
  }
  // 公共牌上的最大顺子且无人可凑同花，或公共皇家同花顺，必定平分。
  if (street === 3 && hand === score(board)) {
    const noFlush = board.every(c => board.filter(b => b[1] === c[1]).length < 3)
    if (hand % 16 === 14 && (category === 8 || (category === 4 && noFlush))) return stay()
    return category >= 4 && price <= 0.18 ? stay() : pass()
  }
  const top = Math.max(...ranks)
  const pair = hi === lo
  const hit = ranks.includes(hi) || ranks.includes(lo)
  const trips = (pair && hit) || [lo, hi].some(r => ranks.filter(v => v === r).length >= 2)
  const twoPair = !pair && ranks.includes(hi) && ranks.includes(lo)
  const { wet, outs } = texture(hole, board)
  if (category >= 4 || trips || twoPair) {
    if (index === TRAP && !toCall && street === 1 && !wet && players <= 3 &&
        stacks.some((s, j) => s && !folded[j] && j !== actor && !history.some(h => h.street === street && h.seat === j))) {
      return stay()
    }
    if (raises.length <= 1 || (category >= 6 && raises.length === 2)) return bet(index === VALUE ? 0.85 : 0.7)
    return stay()
  }
  if ((pair && hi > top) || hi === top || lo === top) {
    if (!toCall) return bet(0.55)
    return price <= (players === 2 ? 0.36 : 0.28) ? stay() : pass()
  }
  if (index === DRAW && outs >= 8 && players <= 3 && !toCall) return bet(0.6)
  if ((pair || hit) && price <= (index === ODDS ? 0.28 : 0.2)) return stay()
  const preflopLead = history.findLast(h => !h.street && h.action === 'raise')?.seat === actor
  if (index === CBET && preflopLead && street === 1 && players === 2 && !wet && !toCall) return bet(0.33)
  if (outs && price <= outs / (52 - board.length - 2) + (index === DRAW && street === 1 ? 0.07 : 0)) return stay()
  if (index === ODDS && hi === 14 && players === 2 && price <= 0.1) return stay()
  return pass()
}
