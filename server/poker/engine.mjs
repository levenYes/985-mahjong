import { randomInt } from 'node:crypto'
import { rankName, score } from './hands.mjs'

// 协议沿用既有编码。整分桌的筹码、下注和派彩都以 1 积分为最小单位。
export const point = 50
const blind = hand => (hand.cash ? 10 : 2) * point

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status })
}

function shuffledDeck() {
  const deck = []
  for (const suit of 'cdhs') for (const rank of '23456789TJQKA') deck.push(rank + suit)
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    const card = deck[i]
    deck[i] = deck[j]
    deck[j] = card
  }
  return deck
}

function clockwise(hand, after) {
  const n = hand.stacks.length
  return Array.from({length:n}, (_, i) => (after + 1 + i) % n)
}

export function deal(stacks, button, rules = {}) {
  if (!Array.isArray(stacks) || stacks.length < 2 || stacks.length > 8 ||
      Array.from(stacks).some(n => !Number.isSafeInteger(n) || n < 0) ||
      !Number.isSafeInteger(stacks.reduce((a, b) => a + b, 0))) fail('座位数量或筹码有误')
  if (!Number.isInteger(button) || !stacks[button]) fail('庄位无效')
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) fail('牌局规则有误')
  const { cash = false, straddle = false, posts = [], freeFold = false, ante = false, postStraddle = false, wholePoints = false } = rules
  if ([cash, straddle, freeFold, ante, postStraddle, wholePoints].some(value => typeof value !== 'boolean') || !Array.isArray(posts) ||
      Array.from(posts).some(i => !Number.isInteger(i) || i < 0 || i >= stacks.length)) fail('牌局规则有误')
  if (wholePoints && stacks.some(n => n % point)) fail('开局积分必须是整数')

  const bigBlind = blind({cash}), smallBlind = bigBlind / 2
  const hand = {
    ...(cash ? {cash:true} : {}),
    button, actor:null, street:0, board:[], pot:0, stacks:stacks.slice(),
    streetBets:stacks.map(() => 0), committed:stacks.map(() => 0), folded:stacks.map(n => !n),
    history:[], result:null, holes:stacks.map(() => []),
    actedAt:stacks.map(() => null), lastRaise:bigBlind,
  }
  const seats = clockwise(hand, button).filter(i => stacks[i] > 0)
  if (seats.length < 2) fail('至少两位玩家有筹码才能开局')
  if (freeFold) hand.freeFold = true
  if (wholePoints) hand.wholePoints = true
  hand.sb = seats.length === 2 ? button : seats[0]
  hand.bb = seats.length === 2 ? seats[0] : seats[1]

  const deck = shuffledDeck()
  for (let round = 0; round < 2; round++) {
    for (const seat of seats) hand.holes[seat].push(deck.pop())
  }
  // 每街先烧一张牌。持久化只留尚未发出的公共牌，视图中始终排除。
  deck.pop()
  hand.runout = [deck.pop(), deck.pop(), deck.pop()]
  deck.pop()
  hand.runout.push(deck.pop())
  deck.pop()
  hand.runout.push(deck.pop())

  // 盲位在收前注前确定。前注全下仍有比牌资格，盲位不顺延。
  if (ante) {
    for (const seat of seats) record(hand, seat, 'ante', Math.min(smallBlind, hand.stacks[seat]))
  }
  if (hand.stacks[hand.sb]) record(hand, hand.sb, 'sb', Math.min(smallBlind, hand.stacks[hand.sb]))
  if (hand.stacks[hand.bb]) record(hand, hand.bb, 'bb', Math.min(bigBlind, hand.stacks[hand.bb]))
  // 练习桌第三盲不足时按余量全下，其他桌沿用足额才收的规则。
  let lastBlind = hand.bb
  if (seats.length >= 3 && (cash || straddle && hand.stacks[seats[2]] >= 2 * bigBlind)) {
    lastBlind = seats[2]
    hand.lastRaise = 2 * bigBlind
    record(hand, lastBlind, 'straddle', Math.min(hand.stacks[lastBlind], hand.lastRaise))
  }
  const postTarget = postStraddle && lastBlind !== hand.bb ? 2 * bigBlind : bigBlind
  for (const seat of seats) {
    if (!posts.includes(seat)) continue
    const due = Math.min(hand.stacks[seat], postTarget - hand.streetBets[seat])
    if (due > 0) record(hand, seat, 'post', due)
  }
  advance(hand, lastBlind)
  return hand
}

function record(hand, seat, action, paid) {
  const potBefore = hand.pot
  hand.stacks[seat] -= paid
  hand.pot += paid
  hand.committed[seat] += paid
  if (action !== 'ante') hand.streetBets[seat] += paid
  hand.history.push({
    seat, street:hand.street, action, paid, to:hand.streetBets[seat],
    potBefore, allIn:hand.stacks[seat] === 0,
  })
}

// 两人以上仍能下注时必须按完整大盲入池。只剩一人可行动时只需补实际差额。
function betting(hand, after) {
  const alive = clockwise(hand, after).filter(i => !hand.folded[i])
  const active = alive.filter(i => hand.stacks[i] > 0)
  const canBet = active.length > 1
  const target = Math.max(...alive.map(i => hand.streetBets[i]), hand.street === 0 && canBet ? blind(hand) * (hand.cash && hand.history.some(a => a.action === 'straddle') ? 2 : 1) : 0)
  return { alive, active, canBet, target }
}

function priceAt(hand, seat, target) {
  return Math.min(hand.stacks[seat], target - hand.streetBets[seat])
}

export function callPrice(hand, seat) {
  if (!Number.isInteger(seat) || !hand?.stacks?.[seat] || hand.result || hand.folded[seat]) return 0
  return priceAt(hand, seat, betting(hand, seat).target)
}

export function options(hand) {
  if (hand.result) return null
  const seat = hand.actor
  const { canBet, target } = betting(hand, seat)
  const toCall = priceAt(hand, seat, target)
  const legal = toCall ? ['fold', 'call'] : ['check']
  if (!toCall && hand.freeFold) legal.push('fold')
  const limit = hand.streetBets[seat] + hand.stacks[seat]
  // 加注权按每席上次行动时的金额判断。数次短全下可能只重开一部分人的加注权。
  const previous = hand.actedAt[seat]
  const reopened = previous === null || target - previous >= hand.lastRaise
  if (!canBet || !reopened || limit <= target) {
    return { legal, toCall, minRaiseTo:null, maxRaiseTo:null }
  }
  legal.push('raise')
  return { legal, toCall, minRaiseTo:Math.min(limit, target + hand.lastRaise), maxRaiseTo:limit }
}

export function act(hand, seat, input, { bot = false } = {}) {
  if (hand.result) fail('本手已结束', 409)
  if (seat !== hand.actor) fail('还没轮到你行动', 409)
  let { action, raiseTo } = input ?? {}
  const { legal, toCall, minRaiseTo, maxRaiseTo } = options(hand)
  if (!legal.includes(action)) fail('当前不能这样操作')
  let paid = 0
  if (action === 'raise') {
    if (!Number.isSafeInteger(raiseTo) || raiseTo < minRaiseTo || raiseTo > maxRaiseTo) {
      fail('加注金额不在可选范围内')
    }
    if (hand.wholePoints && raiseTo % point) {
      if (!bot) fail('下注积分必须是整数')
      // 仅适配通过原规则校验的陪练加注。上下限均为整分，明确全下无需调整。
      raiseTo = Math.min(Math.round(raiseTo / point) * point, maxRaiseTo - point)
    }
    const increase = raiseTo - (hand.streetBets[seat] + toCall)
    hand.lastRaise = Math.max(hand.lastRaise, increase)
    paid = raiseTo - hand.streetBets[seat]
  } else {
    if (raiseTo !== undefined) fail('只有加注才能指定金额')
    if (action === 'fold') hand.folded[seat] = true
    if (action === 'call') paid = toCall
  }
  record(hand, seat, action, paid)
  hand.history.at(-1).canRaise = legal.includes('raise')
  hand.actedAt[seat] = hand.streetBets[seat]
  advance(hand, seat)
}

function advance(hand, after) {
  while (true) {
    const { alive, active, canBet, target } = betting(hand, after)
    if (alive.length === 1) return settle(hand, false)
    const next = active.find(i => hand.streetBets[i] < target || (canBet && hand.actedAt[i] === null))
    if (next !== undefined) {
      hand.actor = next
      return
    }
    if (hand.street === 3) return settle(hand, true)
    hand.street++
    hand.board.push(...hand.runout.splice(0, hand.street === 1 ? 3 : 1))
    hand.streetBets.fill(0)
    hand.actedAt.fill(null)
    hand.lastRaise = blind(hand)
    after = hand.button
  }
}

function settle(hand, showdown) {
  const order = clockwise(hand, hand.button)
  const scores = hand.holes.map((cards, i) => showdown && !hand.folded[i] ? score([...cards, ...hand.board]) : 0)
  const ranks = scores.map(value => value ? rankName(value) : '')
  const pots = [], payouts = hand.stacks.map(() => 0)
  const levels = [...new Set(hand.committed)].filter(n => n > 0).sort((a, b) => a - b)
  let previous = 0, eligibleCount = 0
  for (const level of levels) {
    const contributors = order.filter(i => hand.committed[i] >= level)
    const amount = (level - previous) * contributors.length
    previous = level
    const eligible = contributors.filter(i => !hand.folded[i])
    // 多名补盲者都弃牌时，超过所有存活投入的死钱归最后一个可争夺的池。
    if (!eligible.length) {
      pots.at(-1).amount += amount
      continue
    }
    if (contributors.length === 1) {
      pots.push({ amount, winners:contributors, refund:true })
      continue
    }
    // 只有弃牌者的投入到顶时，争夺资格不变。先合并，再分零头。
    if (eligible.length === eligibleCount) {
      pots.at(-1).amount += amount
      continue
    }
    eligibleCount = eligible.length
    const high = Math.max(...eligible.map(i => scores[i]))
    const winners = eligible.filter(i => scores[i] === high)
    pots.push({ amount, winners, refund:false })
  }
  const unit = hand.wholePoints ? point : 1
  for (const {amount, winners} of pots) {
    const units = amount / unit
    const share = Math.floor(units / winners.length), extra = units % winners.length
    // winners 已按庄家左手起顺时针排列。
    winners.forEach((seat, i) => { payouts[seat] += (share + Number(i < extra)) * unit })
  }
  const net = payouts.map((value, i) => value - hand.committed[i])
  hand.stacks = hand.stacks.map((value, i) => value + payouts[i])
  hand.result = { showdown, net, payouts, ranks, pots }
  hand.actor = null
}

export function perspective(hand, seat) {
  if (!Number.isInteger(seat) || seat < 0 || seat >= hand.stacks.length) fail('座位无效')
  return visibleHand(hand, seat)
}

export function spectator(hand) {
  return visibleHand(hand, null)
}

// 仅导出协议白名单，包括嵌套记录。客户端和陪练均不持有服务端状态引用。
function visibleHand(hand, seat) {
  const { button, sb, bb, actor, street, board, pot, stacks, streetBets, committed, folded, result } = hand
  const holes = hand.holes.map((cards, i) => i === seat || (result?.showdown && !folded[i]) ? cards.slice() : [])
  const history = hand.history.map(({seat, street, action, paid, to, potBefore, allIn, timeout, model}) => ({
    seat, street, action, paid, to, potBefore, allIn, ...(timeout === true ? {timeout:true} : {}),
    ...(['evo','zero','honest','z4t'].includes(model) ? {model} : {}),
  }))
  return {
    button, sb, bb, actor, street, board:board.slice(), pot, stacks:stacks.slice(),
    streetBets:streetBets.slice(), committed:committed.slice(), folded:folded.slice(), history, holes,
    result:result && {
      showdown:result.showdown, net:result.net.slice(), payouts:result.payouts.slice(), ranks:result.ranks.slice(),
      pots:result.pots.map(({amount, winners, refund}) => ({amount, winners:winners.slice(), refund})),
    },
  }
}
