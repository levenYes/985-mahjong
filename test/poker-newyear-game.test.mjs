import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { act, deal, options, perspective } from '../server/poker/engine.mjs'
import { chooseStyle, STYLES } from '../server/poker/styles.mjs'
import { start, advance, snapshot } from '../server/poker/challenge.mjs'

const { describe } = createRequire(import.meta.url)('../miniprogram/poker/view.js')
const open = () => ({ ...start(), id:'my-game', version:1 })
const copy = value => JSON.parse(JSON.stringify(value))
const sum = values => values.reduce((a, b) => a + b, 0)

function rejected(state, body) {
  const before = structuredClone(state)
  assert.throws(() => advance(state, body), e => e.status >= 400 && e.status < 500)
  assert.deepEqual(state, before)
}

test('空态与首手沿用单人牌桌，视图仅含本人可见信息且脱离存档', () => {
  assert.deepEqual(snapshot(null), { id:'', version:0, completed:0, score:0, hands:64,
    phase:'ready', room:null, standings:null })
  const state = open()
  assert.equal(state.completed, 0)
  assert.equal(state.score, 0)
  assert.deepEqual(state.totals, Array(8).fill(0))
  assert.deepEqual(state.references, Array(19).fill(0))
  state.owner = state.hand.internal = state.hand.history[0].debug = 'private-account'
  state.references[0] = 1234567
  const snap = snapshot(state), { room } = snap
  assert.deepEqual({ ...snap, room:null }, { id:'my-game', version:1, completed:0, score:0, hands:64,
    phase:'playing', room:null, standings:null })
  assert.doesNotMatch(JSON.stringify(snap), /private-account|1234567|references|runout|actedAt/)
  assert.equal(room.id, state.id)
  assert.equal(room.version, room.actionVersion)
  assert.equal(room.actionVersion, state.version)
  assert.equal(room.me, 0)
  assert.equal(room.deadline, null)
  assert.equal(room.turnSeconds, undefined)
  assert.equal(room.edition, 3)
  assert.equal(room.mode, 'solo')
  assert.deepEqual(room.players.map(p => p.name), ['我', ...STYLES])
  assert.deepEqual(room.players.map(p => p.bot), [false, ...Array(7).fill(true)])
  assert.deepEqual(room.hand.holes, [state.hand.holes[0], ...Array(7).fill([])])
  assert.deepEqual(room.options, { legal:['fold','call','raise'], toCall:100, minRaiseTo:200, maxRaiseTo:10000 })
  const view = describe(room)
  assert.equal(view.stakes, '1/2')
  assert.equal(describe(room,true).stakes, '0.5/1')
  assert.equal(room.wholePoints, true)
  assert.equal(view.self.name, '我')
  assert.deepEqual(view.others.map(p => p.slot), [1,2,3,4,5,6,7])
  assert.equal(view.fallback, false)
  const before = copy(state)
  room.hand.holes[0].pop()
  room.hand.history[0].paid = 99
  room.options.legal.pop()
  room.players[0].total = -1
  assert.deepEqual(before, state)
  assert.deepEqual(snapshot(before), snapshot(state))
})

test('非法行动、越界加注与跨阶段命令不改局面，最小合法加注入账', () => {
  const state = open()
  const move = { step:'act', action:'raise' }
  rejected(null, move)
  for (const body of [null, {}, [], { step:'next' }, { step:'reveal' }, { step:'other' },
    { step:'act', action:'check' }, { step:'act', action:'call', raiseTo:100 },
    ...[undefined, 199, 201, 200.5, '200', 10001].map(raiseTo => ({ ...move, raiseTo }))]) rejected(state, body)
  advance(state, { ...move, raiseTo:200 })
  assert.equal(state.hand.history[2].to, 200)
  assert.equal(state.hand.history[2].action, 'raise')
  if (state.phase === 'playing') advance(state, { step:'act', action:'fold' })
  assert.equal(state.phase, 'settled')
  assert.equal(state.completed, 1)
  assert.equal(state.version, 1)
  rejected(state, { step:'act', action:'fold' })
  rejected(state, { step:'reveal' })
  rejected(state, { step:'next', action:'fold' })
  assert.equal(snapshot(state).standings, null)
})

test('七家弃到大盲，开牌即结算一次，19 桌各自洗牌并按同一按钮和指定风格计分', t => {
  const state = open()
  advance(state, { step:'act', action:'fold' })
  const previous = state.references.slice()
  // 只在本例替换洗牌源。用同一序列独立发 20 副牌，复算各模拟席的真实净赢。
  let seed = 18, draws = 0
  const random = t.mock.method(crypto, 'randomInt', n => {
    draws++
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor(seed * n / 2 ** 32)
  })
  syncBuiltinESMExports()
  try {
    advance(state, { step:'next' })
    assert.equal(draws, 20 * 51)
    assert.equal(state.completed, 2)
    assert.equal(state.phase, 'settled')
    assert.equal(state.score, 50)
    assert.equal(state.hand.bb, 0)
    assert.deepEqual(state.hand.history.slice(2).map(m => m.action), Array(7).fill('fold'))
    const { room } = snapshot(state)
    assert.equal(room.number, 2)
    assert.equal(room.options, null)
    assert.deepEqual(room.hand.holes.slice(1), Array(7).fill([]))
    assert.equal(room.canPeek, false)
    assert.equal(describe(room).mayNext, true)
    seed = 18
    const redeal = () => deal(Array(8).fill(10000), 6, { freeFold:true, wholePoints:true })
    assert.deepEqual(redeal().holes, state.hand.holes)
    const net = (h, style) => {
      while (!h.result) {
        const seat = h.actor
        act(h, seat, chooseStyle(seat ? seat - 1 : style, perspective(h, seat), options(h)), { bot:true })
      }
      assert.equal(sum(h.result.net), 0)
      return h.result.net[0]
    }
    const expected = previous.map((total, i) => {
      const h = redeal()
      const result = net(copy(h), i % 7)
      // 这副牌能识别全部用第一种打法和模拟选手编号错一位两类错误。
      if (i === 2) {
        assert.notEqual(result, net(copy(h), 0))
        assert.notEqual(result, net(copy(h), 3))
      }
      return total + result
    })
    assert.deepEqual(state.references, expected)
  } finally {
    random.mock.restore()
    syncBuiltinESMExports()
  }
  advance(state, { step:'next' })
  assert.equal(snapshot(state).room.number, 3)
})

test('64 手逐步存取，位置各八次，筹码重置且累计净赢守恒，末手手动揭榜', t => {
  let state = open()
  const totals = Array(8).fill(0), positions = Array(8).fill(0), times = []
  function send(body) {
    const begin = performance.now()
    advance(state, body)
    times.push(performance.now() - begin)
    state.version++
    const stored = copy(state)
    assert.deepEqual(snapshot(stored), snapshot(state))
    state = stored
  }
  for (let i = 0; i < 64; i++) {
    if (i) send({ step:'next' })
    assert.equal(state.hand.button, (5 + i) % 8)
    positions[state.hand.button]++
    assert.equal(state.hand.freeFold, true)
    assert.equal(state.hand.wholePoints, true)
    assert.deepEqual(state.hand.history.slice(0, 2).map(m => [m.action, m.paid]), [['sb',50],['bb',100]])
    assert.ok(!state.hand.history.some(m => ['ante','post','straddle'].includes(m.action)))
    while (state.phase === 'playing') {
      const { room, standings } = snapshot(state)
      assert.equal(standings, null)
      assert.equal(room.number, i + 1)
      assert.equal(room.hand.actor, 0)
      assert.equal(room.actionVersion, state.version)
      assert.deepEqual(room.hand.holes.slice(1), Array(7).fill([]))
      assert.deepEqual(room.hand.stacks.map((n, j) => n + room.hand.committed[j]), Array(8).fill(10000))
      const { legal, maxRaiseTo, toCall } = room.options
      if (!toCall) assert.ok(legal.includes('fold'))
      if (i % 4 === 0 && legal.includes('raise')) send({ step:'act', action:'raise', raiseTo:maxRaiseTo })
      else send({ step:'act', action:i % 4 === 1 ? 'fold' : toCall ? 'call' : 'check' })
    }
    const { room, standings } = snapshot(state)
    assert.equal(standings, null)
    assert.equal(state.phase, i === 63 ? 'complete' : 'settled')
    assert.equal(room.phase, 'settled')
    assert.equal(room.number, i + 1)
    assert.equal(room.options, null)
    assert.equal(state.completed, i + 1)
    assert.equal(sum(room.hand.stacks), 80000)
    assert.ok(room.hand.stacks.every(n => n%50===0))
    assert.ok(state.references.every(n => n%50===0))
    const { net, showdown } = room.hand.result
    assert.equal(sum(net), 0)
    net.forEach((n, j) => {
      assert.equal(room.hand.stacks[j], 10000 + n)
      totals[j] += n
      assert.equal(room.players[j].total, totals[j])
      assert.equal(room.hand.holes[j].length, j === 0 || (showdown && !room.hand.folded[j]) ? 2 : 0)
    })
    assert.deepEqual(totals, state.totals)
    assert.equal(state.score, totals[0])
    assert.equal(state.references.length, 19)
    assert.ok([...state.totals, ...state.references].every(Number.isSafeInteger))
  }
  assert.deepEqual(positions, Array(8).fill(8))
  rejected(state, { step:'next' })
  rejected(state, { step:'act', action:'fold' })
  send({ step:'reveal' })
  const board = snapshot(state)
  assert.equal(board.phase, 'revealed')
  assert.equal(board.room, null)
  assert.equal(board.standings.length, 20)
  assert.deepEqual(board.standings.map(p => p.score), [state.score, ...state.references].sort((a, b) => b - a))
  assert.deepEqual(board.standings.filter(p => p.me).map(p => p.name), ['我'])
  assert.deepEqual(board.standings.filter(p => !p.me).map(p => p.name).sort(),
    state.references.map((_, i) => '模拟 ' + String(i + 1).padStart(2, '0')))
  board.standings[0].prize.n = 999
  assert.notEqual(snapshot(state).standings[0].prize.n, 999)
  for (const step of ['next','act','reveal']) rejected(state, { step })
  times.sort((a, b) => a - b)
  t.diagnostic(JSON.stringify({ hands:64, referenceHands:64*19, commands:times.length,
    totalMs:Math.round(sum(times)), p95Ms:times[Math.floor(times.length * 0.95)], maxMs:times.at(-1) }))
})

test('负分也排名，并列跳名，共分占据的名额，跨第三名也精确约分', () => {
  function podium(...scores) {
    const all = [...scores, ...Array.from({ length:20 - scores.length }, (_, i) => -100 - i)]
    const state = { phase:'complete', completed:64, score:all[0], references:all.slice(1) }
    advance(state, { step:'reveal' })
    return snapshot(state).standings.slice(0, scores.length).map(({ rank, prize }) => [rank, prize])
  }
  assert.deepEqual(podium(-4,-1,-3,-2), [[1,{n:1,d:2}], [2,{n:3,d:10}], [3,{n:1,d:5}], [4,null]])
  assert.deepEqual(podium(5,5,4,3), [[1,{n:2,d:5}], [1,{n:2,d:5}], [3,{n:1,d:5}], [4,null]])
  assert.deepEqual(podium(5,4,4,3), [[1,{n:1,d:2}], [2,{n:1,d:4}], [2,{n:1,d:4}], [4,null]])
  assert.deepEqual(podium(5,4,3,3,3,2), [[1,{n:1,d:2}], [2,{n:3,d:10}], ...Array(3).fill([3,{n:1,d:15}]), [6,null]])
  assert.deepEqual(podium(5,4,4,4,3), [[1,{n:1,d:2}], ...Array(3).fill([2,{n:1,d:6}]), [5,null]])
  assert.deepEqual(podium(0,0,0,-1), [...Array(3).fill([1,{n:1,d:3}]), [4,null]])
  assert.deepEqual(podium(...Array(20).fill(-1)), Array(20).fill([1,{n:1,d:20}]))
})

test('缺少模拟成绩或分数损坏时，保留原存档，禁止揭榜及错误回读',()=>{
  for(const refs of [[],Array(19).fill(null),Array(19).fill(0.5),Array(20).fill(1)]) {
    const game={phase:'complete',completed:64,score:0,references:refs}
    assert.throws(()=>advance(game,{step:'reveal'}))
    assert.equal(game.phase,'complete')
    assert.throws(()=>snapshot({...game,phase:'revealed'}))
  }
})
