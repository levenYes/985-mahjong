import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { act, deal } from '../server/poker/engine.mjs'
import { createStats } from '../server/poker/stats.mjs'

const oldZero = { hands: 0, vpip: 0, pfr: 0, threeBet: 0, threeBetOpp: 0, cbet: 0, cbetOpp: 0 }
const zero = { sawFlop: 0, showdowns: 0, showdownWins: 0, showdownTies: 0, postflopRaises: 0, postflopCalls: 0 }
const flop = { ...zero, sawFlop: 1 }
const lost = { ...flop, showdowns: 1 }
const won = { ...lost, showdownWins: 1 }
const tied = { ...lost, showdownTies: 1 }

function setup(t, seed = '') {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  if (seed) db.exec(seed)
  return { db, ...createStats(db) }
}

function table(stacks = [1000, 1000], cards) {
  const players = stacks.map((_, seat) => ({ person: 'player-' + seat, name: '同名', bot: false }))
  const hand = deal(stacks, 0)
  if (cards) {
    hand.holes = cards.map(line => line.split(' '))
    hand.runout = ['2s', '3d', '7h', '9s', 'Tc']
  }
  return { edition: 3, mode: 'friends', players, hand }
}

function play({ hand }, ...moves) {
  for (const move of moves) {
    act(hand, hand.actor, typeof move === 'number' ? { action: 'raise', raiseTo: move } : { action: move })
  }
  assert.ok(hand.result)
}

function advanced(counts) {
  return Object.fromEntries(Object.keys(zero).map(key => [key, counts[key]]))
}

function check(profile, room, seat, expected) {
  const { table, history } = profile(room, seat, seat)
  assert.deepEqual(advanced(table), expected)
  assert.deepEqual(advanced(history), expected)
}

test('PK-S11 老库和旧桌保留原计数，新统计不倒推旧手，没有结算时不增加样本', t => {
  const { db, settle, profile } = setup(t, `
    CREATE TABLE poker_stats(person TEXT NOT NULL, mode TEXT NOT NULL, hands INTEGER NOT NULL,
      vpip INTEGER NOT NULL, pfr INTEGER NOT NULL, three_bet INTEGER NOT NULL,
      three_bet_opp INTEGER NOT NULL, cbet INTEGER NOT NULL, cbet_opp INTEGER NOT NULL,
      PRIMARY KEY(person,mode)) WITHOUT ROWID;
    INSERT INTO poker_stats VALUES('player-0','friends',20,7,3,2,4,1,2)`)
  const old = table()
  old.edition = 2
  play(old, 'call', 'check', 100, 'fold')
  settle(old)
  const prior = { hands: 21, vpip: 8, pfr: 3, threeBet: 2, threeBetOpp: 4, cbet: 1, cbetOpp: 2 }
  assert.deepEqual(profile(old, 0, 0).history, prior)
  const room = table()
  settle({ ...room, hand: null })
  settle(room)
  assert.deepEqual(profile(room, 0, 0), { table: { ...oldZero, ...zero }, history: { ...prior, ...zero } })
  play(room, 'fold')
  settle(room)
  check(profile, room, 0, zero)
  assert.deepEqual(createStats(db).profile(old, 0, 0).history, { ...prior, hands: 22 })
  assert.equal(db.prepare('PRAGMA table_info(poker_stats)').all().length, 9)
})

test('PK-S12 翻前弃牌和暂离未拿牌都没见翻牌，翻后弃牌和未被跟注的赢家只计见翻牌，AF 按次数', t => {
  const { settle, profile } = setup(t)
  const room = table([1000, 1000, 1000, 0])
  room.players[3].awayUntil = 12345
  play(room, 'fold', 'call', 'check', 100, 200, 'call', 'check', 100, 'call', 100, 'fold')
  assert.equal(room.hand.board.length, 5)
  assert.equal(room.hand.result.showdown, false)
  room.hand.history.unshift({ seat: 0, action: 'ante', street: 0, paid: 50 })
  room.hand.history.push(null, { seat: 1, street: 3, action: 'call', paid: 0 },
    { seat: 1, street: 3, action: 'raise', paid: '1' }, { seat: 2, street: 4, action: 'raise', paid: 50 },
    { seat: 1, street: 1, action: 'call', paid: 1, timeout: true },
    { seat: 1, street: 2, action: 'raise', paid: 1, auto: true })
  settle(room)
  check(profile, room, 0, zero)
  assert.deepEqual(profile(room, 0, 0).table, { ...oldZero, ...zero, hands: 1 })
  check(profile, room, 1, { ...flop, postflopRaises: 2, postflopCalls: 2 })
  check(profile, room, 2, { ...flop, postflopRaises: 2 })
  assert.equal(room.players[3].stats, undefined)
  assert.equal(profile(room, 1, 3).history, null)
  assert.equal(profile(table([1000, 1000, 1000, 1000]), 3, 3).history.hands, 0)
})

test('PK-S13 翻前全下自动发完也算见翻牌和摊牌，主池边池各计其主，退款不算赢', t => {
  const { settle, profile } = setup(t)
  const room = table([180, 100, 40], ['Qs Qc', 'Ks Kc', 'As Ac'])
  play(room, 180, 'call')
  assert.deepEqual(room.hand.result.payouts, [80, 120, 120])
  settle(room)
  check(profile, room, 0, lost)
  check(profile, room, 1, won)
  check(profile, room, 2, won)
  const forced = table([50, 100])
  assert.equal(forced.hand.result.showdown, true)
  settle(forced)
  assert.equal(profile(forced, 0, 0).history.showdowns, 2)
  assert.equal(profile(forced, 0, 0).history.sawFlop, 2)
})

test('PK-S14 平分有零头仍算平，同一手平分主池又独赢边池只记一胜', t => {
  const { settle, profile } = setup(t)
  const room = table([101, 101, 101], ['Qs Qc', 'As Ac', 'Ad Ah'])
  play(room, 101, 'call', 'call')
  assert.deepEqual(room.hand.result.payouts, [0, 152, 151])
  settle(room)
  check(profile, room, 0, lost)
  check(profile, room, 1, tied)
  check(profile, room, 2, tied)
  room.hand = table([100, 300, 500], ['As Ac', 'Ad Ah', 'Ks Kc']).hand
  play(room, 'call', 300, 'call')
  assert.deepEqual(room.hand.result.pots.map(p => p.winners), [[1, 0], [1]])
  settle(room)
  check(profile, room, 0, { ...tied, sawFlop: 2, showdowns: 2 })
  check(profile, room, 1, { ...won, sawFlop: 2, showdowns: 2, showdownTies: 1 })
  check(profile, room, 2, { ...tied, sawFlop: 2, showdowns: 2 })
})

test('PK-S15 已弃牌玩家不参与他人摊牌，站起后归原人，替补不继承前人统计', t => {
  const { settle, profile } = setup(t)
  const room = table([1000, 1000, 1000])
  play(room, 'call', 'call', 'check', 100, 'call', 'fold', 'check', 'check', 'check', 'check')
  assert.equal(room.hand.result.showdown, true)
  Object.assign(room.players[0], { statPerson: 'player-0', departed: true, person: null, shareStats: true })
  settle(room)
  assert.equal(profile(room, 0, 1).history, null)
  assert.deepEqual(advanced(profile(table(), 0, 0).history), flop)
  const fresh = { person: 'replacement', name: '同名', bot: false }
  room.players[0] = fresh
  room.hand = deal([1000, 1000, 1000], 0)
  play(room, 'fold', 'fold')
  settle(room)
  check(profile, room, 0, zero)
  assert.deepEqual(advanced(profile(table(), 0, 0).history), flop)
})

test('PK-S16 高级历史按模式、本人和分享权限隔离，旁观、陪练与无效座位不能读取', t => {
  const { settle, profile } = setup(t)
  const room = table([200, 200], ['As Ac', 'Ks Kc'])
  play(room, 200, 'call')
  settle(room)
  const solo = table()
  solo.mode = 'solo'
  solo.players[1] = { bot: true, person: 'player-0', shareStats: true }
  play(solo, 'call', 'check', 100, 'fold')
  settle(solo)
  check(profile, solo, 0, flop)
  assert.deepEqual(advanced(profile(solo, 1, 0).table), { ...flop, postflopRaises: 1 })
  assert.equal(profile(solo, 1, 0).history, null)
  const empty = { table: { ...oldZero, ...zero }, history: null }
  assert.deepEqual(profile(solo, 0, 1), empty)
  for (const shared of [false, 'true', true, false]) {
    room.players[0].shareStats = shared
    const result = profile(room, 0, 1)
    assert.deepEqual(advanced(result.table), won)
    assert.deepEqual(result.history && advanced(result.history), shared === true ? won : null)
    result.table.showdownWins = 99
    for (const spectator of [null, undefined, -1, '1', 8]) assert.deepEqual(profile(room, 0, spectator), empty)
  }
  room.players[0].shareStats = true
  room.players[1].awayUntil = 12345
  assert.deepEqual(profile(room, 0, 1), empty)
  room.players[1].awayUntil = 0
  room.hand.holes[1] = []
  assert.deepEqual(profile(room, 0, 1), empty)
})

test('PK-S17 回滚后重试、已结算快照重放只累计一次，跨桌保留 AF 原始次数', t => {
  const { db, settle, profile } = setup(t)
  const room = table([200, 200], ['As Ac', 'Ks Kc'])
  play(room, 'call', 'check', 100, 'call')
  db.exec('BEGIN IMMEDIATE')
  settle(structuredClone(room))
  db.exec('ROLLBACK')
  check(profile, room, 0, zero)
  db.exec('BEGIN IMMEDIATE')
  settle(room)
  db.exec('COMMIT')
  const restored = JSON.parse(JSON.stringify(room))
  createStats(db).settle(restored)
  check(profile, restored, 0, { ...won, postflopCalls: 1 })
  check(profile, restored, 1, { ...lost, postflopRaises: 1 })
  const fresh = profile(table(), 0, 0)
  assert.deepEqual(advanced(fresh.table), zero)
  assert.deepEqual(advanced(fresh.history), { ...won, postflopCalls: 1 })
})
