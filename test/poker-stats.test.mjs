import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { act, deal, options } from '../server/poker/engine.mjs'
import { createStats } from '../server/poker/stats.mjs'

const zero = { hands: 0, vpip: 0, pfr: 0, threeBet: 0, threeBetOpp: 0, cbet: 0, cbetOpp: 0 }
const one = { ...zero, hands: 1 }
const raised = { ...one, vpip: 1, pfr: 1 }

function setup(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  return { db, ...createStats(db) }
}

function table(stacks = [1000, 1000], button = 0) {
  const players = stacks.map((_, i) => ({ name: '同名', person: 'private-' + i, bot: false }))
  return { players, mode: 'friends', hand: deal(stacks, button) }
}

function play({ hand }, ...moves) {
  for (const move of moves) {
    const input = typeof move === 'number' ? { action: 'raise', raiseTo: move } : { action: move }
    act(hand, hand.actor, input)
  }
  assert.ok(hand.result)
}

test('PK-S1 只累计已结算、发到两张牌的席位，盲注、补盲、第三盲和过牌不算主动投入', t => {
  const { settle, profile } = setup(t)
  const room = table([1000, 1000, 0, 0])
  settle(room)
  assert.deepEqual(profile(room, 0, 0), { table: zero, history: zero })
  play(room, 'fold')
  room.hand.holes[3] = ['As']
  room.hand.history.push(
    { seat: 0, street: 0, action: 'straddle', paid: 200 },
    { seat: 1, street: 0, action: 'post', paid: 100 },
    { seat: 1, street: 0, action: 'check', paid: 0, timeout: true },
    { seat: 2, street: 0, action: 'raise', paid: 300 },
    { seat: 3, street: 0, action: 'call', paid: 300 },
    null, { seat: -1, street: 0, action: 'raise' }, { seat: 0, street: 0, action: 'unknown' }
  )
  settle(room)
  for (const seat of [0, 1]) assert.deepEqual(profile(room, seat, seat), { table: one, history: one })
  for (const seat of [2, 3]) assert.deepEqual(profile(room, seat, seat), { table: zero, history: zero })
})

test('PK-S2 首加注后有人跟注仍可再加注，4-bet 不重复算，翻前最后加注者才有持续下注机会', t => {
  const { settle, profile } = setup(t)
  const room = table([1000, 1000, 1000, 1000], 1)
  play(room, 200, 'call', 400, 'fold', 700, 'fold', 'call', 'check', 250, 'fold')
  settle(room)
  const expected = [
    { ...raised, cbet: 1, cbetOpp: 1 },
    { ...one, vpip: 1, threeBetOpp: 1 },
    { ...raised, threeBet: 1, threeBetOpp: 1 },
    one,
  ]
  expected.forEach((counts, seat) => assert.deepEqual(profile(room, seat, seat), { table: counts, history: counts }))
})

test('PK-S3 对手全下、己方太短或短全下未重开加注权都不算再加注机会', t => {
  const { settle, profile } = setup(t)
  const headsUp = table()
  play(headsUp, 1000, 'call')
  settle(headsUp)
  assert.deepEqual(profile(headsUp, 0, 0).table, raised)
  assert.deepEqual(profile(headsUp, 1, 1).table, { ...one, vpip: 1 })

  const short = table([500, 180, 500])
  play(short, 200, 'fold', 'fold')
  short.hand.history.at(-1).timeout = true
  settle(short)
  assert.deepEqual(profile(short, 1, 1).table, one)
  assert.deepEqual(profile(short, 2, 2).table, { ...one, threeBetOpp: 1 })

  const closed = table([500, 500, 160])
  act(closed.hand, 0, { action: 'call' })
  act(closed.hand, 1, { action: 'call' })
  act(closed.hand, 2, { action: 'raise', raiseTo: 160 })
  assert.ok(!options(closed.hand).legal.includes('raise'))
  play(closed, 'fold', 'call')
  settle(closed)
  for (const seat of [0, 1]) assert.deepEqual(profile(closed, seat, seat).table, { ...one, vpip: 1 })
})

test('PK-S4 对手抢先下注时无机会，先过牌再加注或转牌才下注都不算翻牌持续下注', t => {
  const { settle, profile } = setup(t)
  const lead = table()
  play(lead, 200, 'call', 200, 400, 'fold')
  settle(lead)
  assert.deepEqual(profile(lead, 0, 0).table, raised)

  const delayed = table()
  play(delayed, 200, 'call', 'check', 'check', 'check', 200, 'fold')
  delayed.hand.history.find(h => h.street === 1 && h.seat === 0).timeout = true
  settle(delayed)
  assert.deepEqual(profile(delayed, 0, 0).table, { ...raised, cbetOpp: 1 })

  const checkRaise = table([1000, 1000, 1000])
  play(checkRaise, 'call', 200, 'call', 'call', 'check', 200, 'fold', 400, 'fold')
  settle(checkRaise)
  assert.deepEqual(profile(checkRaise, 1, 1).table, { ...raised, cbetOpp: 1 })
})

test('PK-S5 本桌与跨桌、练习与好友分开累计，陪练仅记本桌，历史表只存键和整数计数', t => {
  const { db, settle, profile } = setup(t)
  const room = table()
  play(room, 200, 'fold')
  settle(room)
  room.hand = deal([1000, 1000], 0)
  play(room, 'fold')
  settle(room)
  assert.deepEqual(profile(room, 0, 0).table, { ...raised, hands: 2 })

  const solo = table()
  solo.mode = 'solo'
  solo.players[1] = { bot: true, person: 'private-0', shareStats: true }
  play(solo, 'call', 200, 'fold')
  settle(solo)
  assert.deepEqual(profile(solo, 1, 0), { table: raised, history: null })
  assert.deepEqual(profile(solo, 0, 0).history, { ...one, vpip: 1, threeBetOpp: 1 })
  assert.deepEqual(createStats(db).profile(table(), 0, 0), { table: zero, history: { ...raised, hands: 2 } })
  const rows = db.prepare('SELECT * FROM poker_stats').all()
  assert.equal(rows.length, 3)
  for (const row of rows) {
    const { person, mode, ...counts } = row
    assert.equal(Object.keys(counts).length, 7)
    assert.ok(Object.values(counts).every(Number.isSafeInteger))
  }
})

test('PK-S6 默认只读对手本桌，分享可撤回，游客、无效座位、离桌者和陪练不获授权', t => {
  const { settle, profile } = setup(t)
  const room = table([1000, 1000, 0, 0, 0])
  play(room, 'fold')
  settle(room)
  room.players[2].departed = true
  room.players[3].person = null
  room.players[4].bot = true
  assert.deepEqual(room.players[0].stats, one)
  room.players[0].stats.extra = 'private'
  for (const value of [undefined, false, 'true', 1, true, false]) {
    room.players[0].shareStats = value
    const answer = profile(room, 0, 1)
    assert.deepEqual(answer, { table: one, history: value === true ? one : null })
    answer.table.hands = 999
    assert.equal(room.players[0].stats.hands, 1)
    for (const visitor of [null, undefined, '0', -1, 2, 3, 4, 5]) {
      assert.deepEqual(profile(room, 0, visitor), { table: zero, history: null })
    }
  }
})

test('PK-S7 弃牌后离桌仍按原账号计入本手，未授权的同桌不能用旧席查看本人历史', t => {
  const { settle, profile } = setup(t)
  const room = table([1000, 1000, 1000])
  act(room.hand, 0, { action: 'fold' })
  Object.assign(room.players[0], { departed: true, person: null, statPerson: 'private-0', shareStats: true })
  play(room, 'fold')
  settle(room)
  assert.equal(profile(room, 0, 1).history, null)
  assert.deepEqual(profile(table(), 0, 0), { table: zero, history: one })
})

test('PK-S8 沿用牌桌事务，回滚后从上个快照重试，结算快照重读也不能多记', t => {
  const { db, settle, profile } = setup(t)
  const room = table()
  play(room, 200, 'fold')
  db.exec('BEGIN IMMEDIATE')
  settle(structuredClone(room))
  db.exec('ROLLBACK')
  assert.deepEqual(profile(room, 0, 0), { table: zero, history: zero })
  db.exec('BEGIN IMMEDIATE')
  settle(room)
  db.exec('COMMIT')
  settle(room)
  const restored = JSON.parse(JSON.stringify(room))
  createStats(db).settle(restored)
  assert.deepEqual(profile(restored, 0, 0), { table: raised, history: raised })
})

test('PK-S9 第三盲和补盲实局只算强制投入，首加注后第三盲仍有真实再加注机会', t => {
  const { settle, profile } = setup(t)
  const room = table([1000, 1000, 1000, 1000, 1000])
  room.hand = deal([1000, 1000, 1000, 1000, 1000], 0, { straddle: true, posts: [4] })
  assert.deepEqual(room.hand.history.map(h => h.action), ['sb', 'bb', 'straddle', 'post'])
  play(room, 'fold', 400, 'fold', 'fold', 'fold')
  settle(room)
  assert.deepEqual(profile(room, 4, 4).table, one)
  assert.deepEqual(profile(room, 0, 0).table, raised)
  assert.deepEqual(profile(room, 3, 3).table, { ...one, threeBetOpp: 1 })
})

test('PK-S10 旧手无加注权记录时不猜机会，损坏金额和伪自动投入不污染统计', t => {
  const { settle, profile } = setup(t)
  const room = table()
  play(room, 200, 'fold')
  for (const row of room.hand.history) delete row.canRaise
  room.hand.history.unshift(
    { seat: 1, street: 0, action: 'raise', paid: '200', canRaise: true },
    { seat: 1, street: 0, action: 'raise', paid: 0, canRaise: true },
    { seat: 1, street: 0, action: 'call', paid: 100, timeout: true },
    { seat: 1, street: 0, action: 'raise', paid: 200, auto: true }
  )
  settle(room)
  assert.deepEqual(profile(room, 0, 0).table, raised)
  assert.deepEqual(profile(room, 1, 1).table, one)
})
