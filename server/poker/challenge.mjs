import { act, callPrice, deal, options, perspective } from './engine.mjs'
import { chooseStyle, STYLES } from './styles.mjs'
import { botDelay, timeout, turnSeconds } from './turn.mjs'

const hands = 64
const seats = 8
const entrants = 20
const awards = [5, 3, 2]
const pool = awards.reduce((a,b) => a+b, 0)

function verifyScores({ score, references }) {
  if (!Array.isArray(references) || references.length !== entrants - 1 ||
      ![score, ...references].every(Number.isSafeInteger)) {
    throw new Error('比赛成绩不完整')
  }
}

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status })
}

function newHand(button) {
  return deal(Array(seats).fill(10000), button, { freeFold:true, wholePoints:true })
}

// 旧存档在本人轮次停下，没有时钟。和主动暂停一样，等本人恢复才开始计时。
function turnAt({ hand, deadline, botAt }) {
  const at = hand.actor === 0 ? deadline : botAt
  return Number.isFinite(at) ? at : null
}

function schedule(state, stamp, dealing = false) {
  const human = state.hand.actor === 0
  const delay = state.remainingMs ?? (human ? turnSeconds * 1000 : botDelay(state.hand, dealing))
  state.deadline = human ? stamp + delay : null
  state.botAt = human ? null : stamp + delay
  delete state.remainingMs
}

export function start(stamp = Date.now()) {
  // 首手按钮在 5，盲注在 6、7，本人首先行动。
  const state = { completed:0, score:0, totals:Array(seats).fill(0), references:Array(entrants - 1).fill(0),
    hand:newHand(5), phase:'playing' }
  schedule(state, stamp, true)
  return state
}

function botMove(hand, style) {
  const seat = hand.actor
  const index = seat === 0 ? style : seat - 1
  act(hand, seat, chooseStyle(index, perspective(hand, seat), options(hand)), { bot:true })
}

// 主桌一次只展示一个动作。迟到也从本次落子起算下一轮，不追赶后续轮次。
export function tick(state, stamp = Date.now()) {
  if (state?.phase !== 'playing') return false
  const at = turnAt(state)
  if (at === null || stamp < at) return false
  verifyScores(state)
  if (state.hand.actor === 0) timeout(state.hand)
  else botMove(state.hand)
  afterAction(state, stamp)
  return true
}

export function advance(state, body, stamp = Date.now()) {
  if (!state) fail('请先开始挑战', 409)
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('请求格式无效')
  verifyScores(state)
  const { step, action, raiseTo } = body
  if (step !== 'act' && (action !== undefined || raiseTo !== undefined)) fail('此操作不能指定下注')
  switch (step) {
    case 'reveal':
      if (state.phase !== 'complete' || state.completed !== hands) fail('当前不能揭榜', 409)
      state.phase = 'revealed'
      return
    case 'next':
      if (state.phase !== 'settled' || state.completed >= hands) fail('当前不能发下一手', 409)
      state.hand = newHand((5 + state.completed) % seats)
      state.phase = 'playing'
      return schedule(state, stamp, true)
    case 'pause': {
      if (state.phase !== 'playing') fail('当前不能暂停', 409)
      const at = turnAt(state)
      if (at === null) fail('已暂停', 409)
      if (state.hand.actor === 0 && stamp >= at) fail('行动已超时，请核对赛程', 409)
      // botAt 是最早展示时间。尚未展示的机器人即使到点，仍可暂停。
      state.remainingMs = Math.max(0, at - stamp)
      state.deadline = state.botAt = null
      return
    }
    case 'resume':
      if (state.phase !== 'playing' || turnAt(state) !== null) fail('当前不能恢复', 409)
      return schedule(state, stamp)
    case 'act':
      if (state.phase !== 'playing' || state.completed >= hands ||
          state.hand.actor !== 0 || turnAt(state) === null) fail('当前不能行动', 409)
      if (stamp >= state.deadline) fail('行动已超时，请核对赛程', 409)
      act(state.hand, 0, { action, raiseTo })
      return afterAction(state, stamp)
    default:
      fail('没有这个操作')
  }
}

function afterAction(state, stamp) {
  const { hand } = state
  if (!hand.result) return schedule(state, stamp)
  state.deadline = state.botAt = null
  // 包括全桌弃到本人大盲的情形。每张模拟桌独立洗牌，只保留参赛席的累计净赢。
  state.references = state.references.map((total, i) => {
    const other = newHand(hand.button)
    while (!other.result) botMove(other, i % STYLES.length)
    return total + other.result.net[0]
  })
  state.totals = state.totals.map((total, i) => total + hand.result.net[i])
  state.score = state.totals[0]
  state.completed++
  state.phase = state.completed === hands ? 'complete' : 'settled'
}

function fraction(n, d) {
  if (!n) return null
  let a = n, b = d
  while (b) [a, b] = [b, a % b]
  return { n:n / a, d:d / a }
}

function standings({ score, references }) {
  const rows = [score, ...references].map((value, i) => ({
    name:i === 0 ? '我' : '模拟 ' + String(i).padStart(2, '0'), me:i === 0, score:value,
  })).sort((a, b) => b.score - a.score)
  for (let i = 0; i < rows.length;) {
    let end = i + 1
    while (end < rows.length && rows[end].score === rows[i].score) end++
    // 只合并占据的获奖名额，跨过前三的并列者也参与平分。
    const total = awards.slice(i, end).reduce((a, b) => a + b, 0)
    for (let j = i; j < end; j++) {
      rows[j].rank = i + 1
      rows[j].prize = fraction(total, pool * (end - i))
    }
    i = end
  }
  return rows
}

function roomView(state) {
  const { id, version, completed, hand, totals } = state
  const deadline = hand.actor === 0 ? turnAt(state) : null
  return {
    id, version, actionVersion:version, edition:3, code:'', mode:'solo', me:0, host:0,
    number:hand.result ? completed : completed + 1, phase:hand.result ? 'settled' : 'playing',
    deadline, turnSeconds, wholePoints:true, ante:false, straddle:false, postStraddle:false,
    players:['我', ...STYLES].map((name, place) => ({
      name, place, bot:place !== 0, avatar:'', model:'', total:totals[place],
      departed:false, ready:false, added:0, pending:0, shareStats:false, awayUntil:0, waiting:false,
    })),
    hand:perspective(hand, 0), options:deadline === null ? null : options(hand), price:callPrice(hand, 0),
    queue:[], canLeave:true, canShow:false, canPeek:false, watching:false, canSit:false,
    waitingSeat:false, canAway:false, canAwayNext:false, awayNext:false, canWatch:false, canRestart:false,
  }
}

export function snapshot(state) {
  if (!state) return { id:'', version:0, completed:0, score:0, hands, phase:'ready', room:null, standings:null }
  const { id, version, completed, score, phase } = state
  const revealed = phase === 'revealed'
  verifyScores(state)
  return { id, version, completed, score, hands, phase,
    ...(phase === 'playing' ? { paused:turnAt(state) === null } : {}),
    room:revealed ? null : roomView(state), standings:revealed ? standings(state) : null }
}
