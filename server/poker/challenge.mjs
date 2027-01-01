import { act, deal, options, perspective } from './engine.mjs'
import { chooseStyle, STYLES } from './styles.mjs'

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

export function start() {
  // 首手按钮在 5，盲注在 6、7，本人首先行动。
  return { completed:0, score:0, totals:Array(seats).fill(0), references:Array(entrants - 1).fill(0),
    hand:newHand(5), phase:'playing' }
}

// 只有模拟桌给 0 号席指定打法。主桌每次停在本人行动或本手结算。
function play(hand, style) {
  while (!hand.result) {
    const seat = hand.actor
    if (seat === 0 && style === undefined) return
    const index = seat === 0 ? style : seat - 1
    act(hand, seat, chooseStyle(index, perspective(hand, seat), options(hand)), { bot:true })
  }
}

export function advance(state, body) {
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
      break
    case 'act':
      if (state.phase !== 'playing' || state.completed >= hands) fail('当前不能行动', 409)
      act(state.hand, 0, { action, raiseTo })
      break
    default:
      fail('没有这个操作')
  }

  const { hand } = state
  play(hand)
  if (!hand.result) return
  // 包括全桌弃到本人大盲的情形。每张模拟桌独立洗牌，只保留参赛席的累计净赢。
  state.references = state.references.map((total, i) => {
    const other = newHand(hand.button)
    play(other, i % STYLES.length)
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

function roomView({ id, version, completed, hand, totals }) {
  const moves = hand.result ? null : options(hand)
  return {
    id, version, actionVersion:version, edition:3, code:'', mode:'solo', me:0, host:0,
    number:hand.result ? completed : completed + 1, phase:hand.result ? 'settled' : 'playing',
    deadline:null, wholePoints:true, ante:false, straddle:false, postStraddle:false,
    players:['我', ...STYLES].map((name, place) => ({
      name, place, bot:place !== 0, avatar:'', model:'', total:totals[place],
      departed:false, ready:false, added:0, pending:0, shareStats:false, awayUntil:0, waiting:false,
    })),
    hand:perspective(hand, 0), options:moves, price:moves?.toCall ?? 0,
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
    room:revealed ? null : roomView(state), standings:revealed ? standings(state) : null }
}
