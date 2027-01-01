import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { act, deal, options, perspective } from '../server/poker/engine.mjs'
import { chooseStyle, STYLES } from '../server/poker/styles.mjs'
import { hands, setSize } from './newyear-fixture.mjs'
import * as challenge from '../server/poker/challenge.mjs'

const { describe } = createRequire(import.meta.url)('../miniprogram/poker/view.js')
const { start, advance, snapshot, tick } = challenge
const open = (stamp = 1000, protocol = 3) => ({ ...start(stamp, protocol), id:'my-game', version:1 })
const copy = value => JSON.parse(JSON.stringify(value))
const sum = values => values.reduce((a, b) => a + b, 0)

function rejected(state, body, stamp = 1000, status) {
  const before = structuredClone(state)
  assert.throws(() => advance(state, body, stamp), e => status ? e.status === status : e.status >= 400 && e.status < 500)
  assert.deepEqual(state, before)
}

function finishHand(state) {
  while (state.phase === 'playing') {
    if (state.hand.actor === 0) advance(state, { step:'act', action:'fold' }, state.deadline - 1)
    else assert.equal(tick(state, state.botAt), true)
  }
}

test('空态与首手沿用单人牌桌，视图仅含本人可见信息且脱离存档', () => {
  assert.deepEqual(snapshot(null), { id:'', version:0, completed:0, score:0, setScore:0, hands, setSize,
    phase:'ready', room:null, standings:null })
  const state = open()
  assert.equal(state.completed, 0)
  assert.equal(state.score, 0)
  assert.deepEqual(state.totals, Array(8).fill(0))
  assert.deepEqual(state.references, Array(19).fill(0))
  state.owner = state.hand.internal = state.hand.history[0].debug = 'private-account'
  state.references[0] = 1234567
  const snap = snapshot(state), { room } = snap
  assert.deepEqual({ ...snap, room:null }, { id:'my-game', version:1, completed:0, score:0, setScore:0, hands, setSize,
    phase:'playing', paused:false, room:null, standings:null })
  assert.doesNotMatch(JSON.stringify(snap), /private-account|1234567|references|runout|actedAt|botAt|remainingMs/)
  assert.equal(room.id, state.id)
  assert.equal(room.version, room.actionVersion)
  assert.equal(room.actionVersion, state.version)
  assert.equal(room.me, 0)
  assert.equal(room.deadline, 13000)
  assert.equal(room.turnSeconds, 12)
  assert.equal(state.botAt, null)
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
  advance(state, { ...move, raiseTo:200 }, 12999)
  assert.equal(state.hand.history[2].to, 200)
  assert.equal(state.hand.history[2].action, 'raise')
  assert.equal(state.hand.history.length, 3)
  assert.equal(state.hand.actor, 1)
  assert.equal(state.botAt, 14499)
  assert.equal(snapshot(state).room.price, 0)
  rejected(state, { step:'act', action:'fold' }, 13000, 409)
  finishHand(state)
  assert.equal(state.phase, 'settled')
  assert.equal(state.completed, 1)
  assert.equal(state.version, 1)
  rejected(state, { step:'act', action:'fold' })
  rejected(state, { step:'reveal' })
  for (const step of ['pause', 'resume']) rejected(state, { step }, 50000, 409)
  rejected(state, { step:'next', action:'fold' })
  rejected(state, { step:'nextSet', action:'fold' })
  assert.equal(snapshot(state).standings, null)
})

test('v2 到点不补收下注或暂停，晚到只超时弃牌一次，后续每个机器人独立等待', () => {
  const state = open(1000, 2)
  for (const stamp of [13000, 13001]) {
    rejected(state, { step:'act', action:'call' }, stamp, 409)
    rejected(state, { step:'pause' }, stamp, 409)
  }
  assert.equal(tick(state, 12999), false)
  assert.equal(tick(state, 65000), true)
  const { room } = snapshot(state)
  assert.deepEqual([room.hand.history.length, room.hand.actor, room.deadline, room.options], [3, 1, null, null])
  assert.deepEqual([room.hand.history[2].action, room.hand.history[2].timeout, room.hand.history[2].paid], ['fold', true, 0])
  assert.equal(state.botAt, 66500)
  assert.doesNotMatch(JSON.stringify(snapshot(state)), /botAt|remainingMs|runout|references/)
  assert.equal(tick(state, 66499), false)
  assert.equal(tick(state, 95000), true)
  assert.equal(tick(state, 95000), false)
  assert.equal(state.hand.history.length, 4)
  assert.equal(state.botAt, 96500)
  assert.equal(state.version, 1)
})

test('大盲过牌后本人先动，超时自动过且从当前时刻重开 12 秒，机器人先动则留翻牌时间', () => {
  function bigBlind(caller) {
    const state = open()
    state.completed = 1
    state.hand = deal(Array(8).fill(10000), 6, { freeFold:true, wholePoints:true })
    for (let seat = 1; seat <= 7; seat++) act(state.hand, seat, { action:seat === caller ? 'call' : 'fold' })
    return state
  }
  const state = bigBlind(1)
  assert.equal(tick(state, 55000), true)
  const { room } = snapshot(state)
  assert.deepEqual([room.hand.actor, room.hand.street, room.deadline, state.botAt], [0, 1, 67000, null])
  assert.deepEqual([room.hand.history.at(-1).action, room.hand.history.at(-1).timeout], ['check', true])
  assert.ok(room.options.legal.includes('check'))
  assert.equal(tick(state, 55000), false)
  advance(state, { step:'act', action:'check' }, 56000)
  assert.equal(state.botAt, 57500)
  const other = bigBlind(7)
  advance(other, { step:'act', action:'check' }, 3000)
  assert.deepEqual([other.hand.street, other.hand.actor, other.botAt], [1, 7, 5400])
})

test('本人暂停后只恢复剩余毫秒，重复操作、暂停中下注和非法参数均不改存档', () => {
  const state = open()
  rejected(state, { step:'resume' }, 1200, 409)
  rejected(state, { step:'pause', action:'fold' }, 1200, 400)
  advance(state, { step:'pause' }, 12999)
  const { paused, room } = snapshot(state)
  assert.equal(paused, true)
  assert.deepEqual([state.deadline, state.botAt, room.deadline, room.options, room.price], [null, null, null, null, 100])
  assert.doesNotMatch(JSON.stringify(snapshot(state)), /remainingMs|botAt/)
  rejected(state, { step:'pause' }, 13000, 409)
  rejected(state, { step:'act', action:'fold' }, 13000, 409)
  assert.equal(tick(state, 20000), false)
  const saved = copy(state)
  advance(saved, { step:'resume' }, 40000)
  assert.equal(saved.deadline, 40001)
  assert.equal(snapshot(saved).paused, false)
  assert.equal(tick(saved, 40001), true)
  assert.equal(saved.hand.history[2].timeout, true)
  assert.equal(saved.phase, 'settled')
})

test('机器人暂停保留等待时长，到点后仍可暂停，待跟金额始终属于本人', () => {
  const state = open()
  advance(state, { step:'act', action:'call' }, 1800)
  assert.equal(state.botAt, 3300)
  advance(state, { step:'pause' }, 3025)
  assert.deepEqual([state.deadline, state.botAt, snapshot(state).paused], [null, null, true])
  assert.equal(tick(state, 50000), false)
  advance(state, { step:'resume' }, 52000)
  assert.equal(state.botAt, 52275)
  assert.equal(tick(state, 52274), false)
  advance(state, { step:'pause' }, 53000)
  advance(state, { step:'resume' }, 54000)
  assert.equal(state.botAt, 54000)
  assert.equal(tick(state, 54000), true)
  assert.equal(state.hand.history.length, 4)

  state.completed = 1
  state.hand = deal(Array(8).fill(10000), 6, { freeFold:true, wholePoints:true })
  act(state.hand, 1, { action:'raise', raiseTo:300 })
  const { room } = snapshot(state)
  assert.equal(options(state.hand).toCall, 300)
  assert.deepEqual([room.options, room.price], [null, 200])
})

test('无时钟的旧存档只读时默认暂停，恢复后保留牌和进度并首次给足 12 秒', () => {
  const state = open()
  delete state.deadline
  delete state.botAt
  const before = copy(state)
  const { room, paused } = snapshot(state)
  assert.deepEqual([paused, room.deadline, room.options], [true, null, null])
  assert.equal(tick(state, 50000), false)
  rejected(state, { step:'act', action:'call' }, 60000, 409)
  assert.deepEqual(state, before)
  advance(state, { step:'resume' }, 70000)
  assert.deepEqual([state.deadline, state.botAt, snapshot(state).paused], [82000, null, false])
  assert.deepEqual(state.hand, before.hand)
  assert.equal(state.completed, 0)
  finishHand(state)
  delete state.deadline
  delete state.botAt
  assert.equal(snapshot(state).room.deadline, null)
  advance(state, { step:'next' }, 500000)
  assert.equal(state.botAt, 502400)
})

test('v2 七家逐个弃到大盲，仅最后一家触发结算，19 桌各自洗牌并按同一按钮和指定风格计分', t => {
  const state = open(1000, 2)
  advance(state, { step:'act', action:'fold' }, 1100)
  assert.deepEqual([state.phase, state.hand.actor, state.botAt], ['playing', 1, 2600])
  finishHand(state)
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
    advance(state, { step:'next' }, 100000)
    for (let i = 1; i <= 7; i++) {
      assert.equal(draws, 51)
      assert.equal(state.completed, 1)
      assert.deepEqual(state.references, previous)
      assert.equal(state.hand.actor, i)
      assert.equal(state.botAt, 102400 + (i - 1) * 1500)
      assert.equal(tick(state, state.botAt - 1), false)
      assert.equal(tick(state, state.botAt), true)
      assert.equal(state.hand.history.length, 2 + i)
    }
    assert.equal(tick(state, 999999), false)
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
  advance(state, { step:'next' }, 1000000)
  assert.equal(snapshot(state).room.number, 3)
})

test('全赛每场 8 手逐步存取，位置均等，场分重计、累计净赢守恒，末手手动揭榜', t => {
  let stamp = 1000, state = open(stamp)
  const totals = Array(8).fill(0), positions = Array(8).fill(0), times = []
  function send(body) {
    const begin = performance.now()
    if (body) advance(state, body, ++stamp)
    else {
      stamp = state.botAt
      const count = state.hand.history.length
      assert.equal(tick(state, stamp), true)
      assert.equal(state.hand.history.length, count + 1)
    }
    times.push(performance.now() - begin)
    state.version++
    const stored = copy(state)
    assert.deepEqual(snapshot(stored), snapshot(state))
    state = stored
  }
  let base = 0
  for (let i = 0; i < hands; i++) {
    const opening = i % setSize ? state.hand.stacks.map(n => n || 10000) : Array(8).fill(10000)
    if (i) {
      rejected(state, { step:'reveal' }, stamp, 409)
      rejected(state, { step:i % setSize ? 'nextSet' : 'next' }, stamp, 409)
      send({ step:i % setSize ? 'next' : 'nextSet' })
    }
    if (i % setSize === 0) base = totals[0]
    assert.equal(snapshot(state).hands, hands)
    assert.equal(snapshot(state).setSize, setSize)
    assert.equal(snapshot(state).setScore, totals[0] - base)
    assert.equal(state.hand.button, (5 + i) % 8)
    positions[state.hand.button]++
    assert.equal(state.hand.freeFold, true)
    assert.equal(state.hand.wholePoints, true)
    assert.deepEqual(state.hand.history.slice(0, 2).map(m => [m.action, m.paid]),
      [['sb',50],['bb',Math.min(100,opening[state.hand.bb])]])
    assert.ok(!state.hand.history.some(m => ['ante','post','straddle'].includes(m.action)))
    while (state.phase === 'playing') {
      const { room, standings } = snapshot(state)
      assert.equal(standings, null)
      assert.equal(room.number, i + 1)
      assert.equal(room.actionVersion, state.version)
      assert.deepEqual(room.hand.holes.slice(1), Array(7).fill([]))
      assert.deepEqual(room.hand.stacks.map((n, j) => n + room.hand.committed[j]), opening)
      assert.equal(room.turnSeconds, 12)
      if (room.hand.actor !== 0) {
        const dealing = room.hand.history.length === 2 || room.hand.history.at(-1).street !== room.hand.street
        assert.deepEqual([state.botAt, room.deadline, room.options], [stamp + (dealing ? 2400 : 1500), null, null])
        send()
        continue
      }
      assert.deepEqual([room.deadline, state.botAt], [stamp + 12000, null])
      const { legal, maxRaiseTo, toCall } = room.options
      if (!toCall) assert.ok(legal.includes('fold'))
      if (i % 4 === 0 && legal.includes('raise')) send({ step:'act', action:'raise', raiseTo:maxRaiseTo })
      else send({ step:'act', action:i % 4 === 1 ? 'fold' : toCall ? 'call' : 'check' })
    }
    const { room, standings } = snapshot(state)
    assert.equal(standings, null)
    assert.equal(state.phase, i === hands - 1 ? 'complete' : 'settled')
    assert.equal(room.phase, 'settled')
    assert.equal(room.number, i + 1)
    assert.equal(room.options, null)
    assert.deepEqual([state.deadline, state.botAt, room.deadline], [null, null, null])
    assert.equal(tick(state, stamp + 999999), false)
    assert.equal(state.completed, i + 1)
    assert.equal(sum(room.hand.stacks), sum(opening))
    assert.ok(room.hand.stacks.every(n => n%50===0))
    assert.ok(state.references.every(n => n%50===0))
    const { net, showdown } = room.hand.result
    assert.equal(sum(net), 0)
    net.forEach((n, j) => {
      assert.equal(room.hand.stacks[j], opening[j] + n)
      totals[j] += n
      assert.equal(room.players[j].total, totals[j])
      assert.equal(room.hand.holes[j].length, j === 0 || (showdown && !room.hand.folded[j]) ? 2 : 0)
    })
    assert.deepEqual(totals, state.totals)
    assert.equal(state.score, totals[0])
    assert.equal(snapshot(state).setScore, totals[0] - base)
    assert.equal(state.references.length, 19)
    assert.ok([...state.totals, ...state.references].every(Number.isSafeInteger))
  }
  assert.deepEqual(positions, Array(8).fill(hands / 8))
  rejected(state, { step:'nextSet' }, stamp, 409)
  rejected(state, { step:'next' })
  rejected(state, { step:'act', action:'fold' })
  send({ step:'reveal' })
  const board = snapshot(state)
  assert.equal(board.phase, 'revealed')
  assert.equal(board.hands, hands)
  assert.equal(board.setScore, totals[0] - base)
  assert.equal(board.room, null)
  assert.equal(board.standings.length, 20)
  assert.deepEqual(board.standings.map(p => p.score), [state.score, ...state.references].sort((a, b) => b - a))
  assert.deepEqual(board.standings.filter(p => p.me).map(p => p.name), ['我'])
  assert.deepEqual(board.standings.filter(p => !p.me).map(p => p.name).sort(),
    state.references.map((_, i) => '模拟 ' + String(i + 1).padStart(2, '0')))
  board.standings[0].prize.n = 999
  assert.notEqual(snapshot(state).standings[0].prize.n, 999)
  for (const step of ['next','nextSet','act','reveal','pause','resume']) rejected(state, { step })
  times.sort((a, b) => a - b)
  t.diagnostic(JSON.stringify({ hands, referenceHands:hands*19, commands:times.length,
    totalMs:Math.round(sum(times)), p95Ms:times[Math.floor(times.length * 0.95)], maxMs:times.at(-1) }))
})

test('负分也排名，并列跳名，共分占据的名额，跨第三名也精确约分', () => {
  function podium(...scores) {
    const all = [...scores, ...Array.from({ length:20 - scores.length }, (_, i) => -100 - i)]
    const state = { phase:'complete', hands, completed:hands, score:all[0], references:all.slice(1) }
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
    const game={phase:'complete',hands,completed:hands,score:0,references:refs}
    assert.throws(()=>advance(game,{step:'reveal'}))
    assert.equal(game.phase,'complete')
    assert.throws(()=>snapshot({...game,phase:'revealed'}))
  }
})

test('主动和超时弃牌均在当次操作按原策略打完，留全量明细，不再推进', () => {
  for (const expired of [false, true]) {
    const state = open()
    const expected = copy(state.hand)
    act(expected, 0, { action:'fold' })
    if (expired) expected.history[2].timeout = true
    while (!expected.result) {
      const seat = expected.actor
      act(expected, seat, chooseStyle(seat - 1, perspective(expected, seat), options(expected)), { bot:true })
    }
    if (expired) assert.equal(tick(state, 13000), true)
    else advance(state, { step:'act', action:'fold' }, 12999)
    assert.deepEqual(state.hand, expected)
    const { room, phase, completed } = snapshot(state)
    const view = describe(room)
    assert.deepEqual([phase, completed, view.done, view.self.folded], ['settled', 1, true, true])
    assert.deepEqual(room.hand.history, perspective(expected, 0).history)
    assert.equal(tick(state, 999999), false)
    rejected(state, { step:'act', action:'fold' })
  }
})

test('输光者下手补 200 积分，短码照带不补，补入筹码不抹去成本，全下仍逐席行动', () => {
  for (const left of [0, 50]) {
    const state = open()
    // 第 1 席持 AA，跟全下或反加，公共牌补成四条。本人全下或只剩 1 积分后弃牌。
    state.hand.holes = [['2d','2s'],['As','Ad'],['4h','5c'],['5h','6c'],['6h','7c'],['8h','9c'],['Th','Jc'],['Qh','Kc']]
    state.hand.runout = ['Ah','Ac','3s','7h','Ts']
    advance(state, { step:'act', action:'raise', raiseTo:10000 - left }, 1500)
    assert.deepEqual([state.hand.actor, state.phase, state.botAt], [1, 'playing', 3000])
    tick(state, 3000)
    assert.equal(state.hand.history.length, 4)
    finishHand(state)
    assert.equal(state.hand.stacks[0], left)
    assert.equal(state.score, left - 10000)
    const opening = state.hand.stacks.map(n => n || 10000)
    advance(state, { step:'next' }, 500000)
    assert.deepEqual(state.hand.stacks.map((n, i) => n + state.hand.committed[i]), opening)
    assert.equal(state.hand.committed[0], left || 100)
    assert.equal(snapshot(state).setScore, left - 10000)
    finishHand(state)
    assert.equal(state.score, state.hand.stacks[0] - (left ? 10000 : 20000))
    assert.equal(snapshot(state).setScore, state.score)
  }
})

test('模拟 19 桌独立续筹、按桌重购，换场全桌重置，结算与逐桌重发一致', t => {
  let seed = 42
  const random = t.mock.method(crypto, 'randomInt', n => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor(seed * n / 2 ** 32)
  })
  syncBuiltinESMExports()
  try {
    let state = open(), prior = [], rebuys = 0
    const totals = Array(19).fill(0)
    for (let i = 0; i < hands; i++) {
      if (i) advance(state, { step:i % setSize ? 'next' : 'nextSet' }, i * 1000000)
      const before = seed
      finishHand(state)
      const after = seed
      seed = before
      prior = totals.map((_, table) => {
        const stacks = i % setSize ? prior[table].map(n => {
          if (!n) rebuys++
          return n || 10000
        }) : Array(8).fill(10000)
        const h = deal(stacks, (5 + i) % 8, { freeFold:true, wholePoints:true })
        while (!h.result) {
          const seat = h.actor
          const style = seat ? seat - 1 : table % STYLES.length
          act(h, seat, chooseStyle(style, perspective(h, seat), options(h)), { bot:true })
        }
        totals[table] += h.result.net[0]
        return h.stacks
      })
      assert.equal(seed, after)
      assert.deepEqual(state.references, totals)
      assert.deepEqual(state.referenceStacks, prior)
      assert.doesNotMatch(JSON.stringify(snapshot(state)), /referenceStacks/)
      state = copy(state)
    }
    assert.ok(rebuys > 0)
    t.diagnostic(JSON.stringify({ simulatedTables:totals.length, replayedHands:totals.length * hands, rebuys }))
  } finally {
    random.mock.restore()
    syncBuiltinESMExports()
  }
})

test('旧档按已有记录还原场分，未知时留空，原 64 手完赛也可直接开第 9 场', () => {
  const live = open(1000, 2), settled = copy(live)
  advance(settled, { step:'act', action:'call' }, 1200)
  finishHand(settled)
  assert.notEqual(settled.hand.result.net[0], 0)
  for (const game of [live, settled]) {
    delete game.hands
    delete game.setScore
    game.totals[0] = game.score = -2700
  }
  for (const [state, completed, net] of [
    [settled, 3, -2700], [settled, 8, -2700], [live, 8, 0],
    [settled, 9, settled.hand.result.net[0]], [live, 9, null], [settled, 16, null],
  ]) {
    const raw = { ...state, completed }
    const view = snapshot(raw)
    assert.deepEqual([view.hands, view.setSize, view.setScore], [hands, setSize, net])
    assert.equal(challenge.restore(copy(raw), 3).setScore, net)
    assert.equal(raw.hands, undefined)
  }
  const old = { ...settled, phase:'complete', completed:64 }
  rejected(old, { step:'next' }, 20000, 409)
  const game = challenge.restore(copy(old), 3)
  assert.equal(snapshot(game).hands, 64)
  advance(game, { step:'nextSet' }, 20000)
  const v = snapshot(game)
  assert.deepEqual([v.hands, v.completed, v.score, v.setScore, v.room.number], [hands, 64, -2700, 0, 65])
  assert.deepEqual(game.references, old.references)
})

test('新版进行中的存档损坏时拒绝展示和推进，不能把丢失的模拟桌余额重置为初值', () => {
  for (const change of [
    game => { delete game.referenceStacks },
    game => { game.referenceStacks.pop() },
    game => { game.referenceStacks[4].pop() },
    game => { game.referenceStacks[8][2] = -50 },
    game => { game.referenceStacks[0][0] = 10 },
    game => { game.setScore = '0' },
  ]) {
    const game = open()
    change(game)
    const before = copy(game)
    assert.throws(() => snapshot(game))
    assert.throws(() => tick(game, 13000))
    assert.throws(() => advance(game, { step:'act', action:'fold' }, 1100))
    assert.deepEqual(game, before)
  }
})
