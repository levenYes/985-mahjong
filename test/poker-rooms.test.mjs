import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createPoker } from '../server/poker/rooms.mjs'

const people = Array.from({ length: 9 }, (_, i) => ({
  id: 'private-' + i, name: '同名牌友', avatar: 'p' + i % 4
}))
const roster = () => Array.from({ length: 7 }, (_, i) => ({ name: '陪练·' + (i + 1), model: 'evo' }))
const fold = async () => ({ action: 'fold', model: 'evo' })
const invalid = e => [400, 403, 404, 409].includes(e.status) && /[\u4e00-\u9fff]/.test(e.message)
const turn = (room, op, data) => ({ op, id: room.id, version: room.version, ...data })
const act = (room, action, raiseTo) => turn(room, 'act', { action, ...(raiseTo == null ? {} : { raiseTo }) })

function setup(t, decide = fold) {
  let clock = 1_000_000, sequence = 0
  const db = new DatabaseSync(':memory:')
  const open = () => createPoker({ db, now: () => clock, bots: { roster, decide } })
  let poker = open()
  t.after(() => { poker.close(); db.close() })
  const send = (i, body) => poker.request({ ...people[i] }, body)
  const state = async i => (await send(i, { op: 'state' })).room
  const write = async (i, body) => (await send(i, { key: 'action-' + ++sequence, ...body })).room
  async function friends(n = 2) {
    const table = await write(0, { op: 'create', mode: 'friends' })
    for (let i = 1; i < n; i++) await write(i, { op: 'join', code: table.code, invite: table.id })
    return write(0, turn(await state(0), 'start'))
  }
  return {
    db, send, state, write, friends, now: () => clock, advance: ms => { clock += ms },
    reopen() { poker.close(); poker = open() }
  }
}

test('同名不同人按微信账号认座，容量、邀请原桌和房主移交均受校验', async t => {
  const { send, state, write } = setup(t)
  await assert.rejects(send(9, { op: 'state' }), { status: 401 })
  assert.deepEqual(await send(0, { op: 'state' }), { room: null, serverTime: 1_000_000 })
  for (const bad of [null, {}, { op: 'create', mode: 'friends' }, { op: 'state', key: [] },
    { op: 'create', mode: 'other', key: 'x' }, { op: 'create', mode: 'friends', key: '' }]) {
    await assert.rejects(send(0, bad), invalid)
  }
  const create = { op: 'create', mode: 'friends', key: 'create' }
  const table = await write(0, create)
  assert.equal(table.phase, 'waiting')
  assert.match(table.code, /^\d{6}$/)
  assert.equal(table.hand, null)
  assert.equal(table.host, table.me)
  assert.deepEqual(await write(0, create), table)
  await assert.rejects(write(0, { op: 'create', mode: 'solo' }), invalid)
  await assert.rejects(write(0, turn(table, 'start')), invalid)
  const join = { op: 'join', code: table.code, invite: table.id }
  await assert.rejects(write(1, { ...join, code: Number(table.code) }), invalid)
  await assert.rejects(write(1, { ...join, invite: 'wrong' }), invalid)
  const guest = await write(1, { ...join, key: 'join' })
  assert.equal(guest.me, 1)
  assert.equal(guest.players[guest.me].avatar, people[1].avatar)
  assert.deepEqual(await write(1, { ...join, key: 'join' }), guest)
  await assert.rejects(write(0, turn(table, 'start')), invalid)
  await assert.rejects(write(1, turn(guest, 'start')), invalid)
  for (let i = 2; i < 8; i++) await write(i, join)
  await assert.rejects(write(8, join), invalid)
  assert.equal(await write(0, turn(await state(0), 'leave')), null)
  const promoted = await state(1)
  assert.equal(promoted.host, promoted.me)
  assert.equal(promoted.players.length, 7)
  const game = await write(1, turn(promoted, 'start'))
  assert.equal(game.phase, 'playing')
  assert.equal(game.players.length, 7)
  await assert.rejects(write(8, join), invalid)
  await assert.rejects(write(0, turn(game, 'leave')), invalid)
  assert.equal(await state(0), null)
})

test('未送达和回包丢失分开核对，重进仍有自己的牌且相同动作只扣一次', async t => {
  const { send, state, write, friends, reopen } = setup(t)
  const table = await friends()
  assert.equal(table.hand.actor, 0)
  assert.equal(table.options.toCall, 50)
  assert.equal(table.canLeave, false)
  const other = await state(1)
  assert.deepEqual(other.hand.holes.map(cards => cards.length), [0, 2])
  assert.deepEqual(table.hand.holes.map(cards => cards.length), [2, 0])
  assert.equal(other.options, null)
  assert.doesNotMatch(JSON.stringify(table), /private-|deck|seed|token|person|runout|actedAt|assigned|botAt|voteVersion/i)
  await assert.rejects(write(1, { ...act(table, 'call'), seat: 0 }), invalid)
  await assert.rejects(write(2, act(table, 'call')), invalid)
  await assert.rejects(write(0, turn(table, 'leave')), invalid)
  await assert.rejects(write(0, act(table, 'raise', 101)), invalid)
  const charge = { ...act(table, 'call'), key: 'pay' }
  const read = { op: 'state', key: charge.key }
  const missed = await send(0, read)
  assert.equal(missed.accepted, false)
  assert.deepEqual(missed.room, table)
  await send(0, charge)
  reopen()
  const lost = await send(0, read)
  assert.equal(lost.accepted, true)
  assert.equal((await send(1, read)).accepted, false)
  assert.deepEqual(lost.room.hand.holes, table.hand.holes)
  assert.equal(lost.room.hand.stacks[0], 9900)
  assert.equal(lost.room.hand.history.length, 3)
  assert.deepEqual((await send(0, charge)).room, lost.room)
  await assert.rejects(send(0, { ...charge, action: 'fold' }), invalid)
  await assert.rejects(write(0, act(table, 'call')), invalid)
  assert.deepEqual(await state(0), lost.room)
})

test('同手两席并发准备，下一手轮庄带筹码，旧回执和延迟的准备不能越手', async t => {
  const { friends, state, write, send } = setup(t)
  const table = await friends()
  const end = await write(0, { ...act(table, 'fold'), key: 'fold-1' })
  assert.equal(end.phase, 'settled')
  assert.deepEqual(end.players.map(p => p.total), [-50, 50])
  const ready = turn(end, 'next', { key: 'ready' })
  const [a, b] = await Promise.all([write(0, ready), write(1, ready)])
  assert.equal(a.players[0].ready, true)
  assert.equal(b.number, 2)
  assert.equal(b.hand.button, 1)
  assert.deepEqual(b.hand.stacks, [9850, 10000])
  assert.ok(b.players.every(p => !p.ready))
  assert.equal((await send(0, { ...act(table, 'fold'), key: 'fold-1' })).room.version, b.version)
  assert.equal((await state(0)).hand.history.length, 2)
  const second = await write(1, act(b, 'fold'))
  assert.deepEqual(second.players.map(p => p.total), [0, 0])
  await assert.rejects(write(1, turn(end, 'next')), invalid)
  assert.equal((await write(0, ready)).players[0].ready, false)
  assert.deepEqual(await state(1), second)
  await write(0, turn(second, 'next'))
  await write(1, turn(second, 'next'))
  const third = await state(0)
  assert.equal(third.hand.actor, table.hand.actor)
  await assert.rejects(write(0, act(table, 'call')), { status: 409 })
  await assert.rejects(write(0, { ...act(third, 'call'), key: 'fold-1' }), { status: 409 })
  assert.deepEqual(await state(0), third)
})

test('断线按原截止点连续计时，过期操作不能覆盖超时弃牌，可过牌时自动过牌', async t => {
  const { now, advance, state, friends, write, reopen } = setup(t)
  const table = await friends()
  assert.equal(table.deadline, now() + 45_000)
  const called = await write(0, act(table, 'call'))
  advance(44_999)
  reopen()
  assert.equal((await state(1)).version, called.version)
  advance(1)
  await assert.rejects(write(1, act(called, 'raise', 200)), invalid)
  const flop = await state(1)
  assert.equal(flop.hand.street, 1)
  assert.equal(flop.hand.history.at(-1).action, 'check')
  assert.equal(flop.hand.history.at(-1).timeout, true)
  assert.equal(flop.deadline, now() + 45_000)
  const bet = await write(1, act(flop, 'raise', 100))
  advance(45_001)
  const end = await state(0)
  assert.equal(end.phase, 'settled')
  assert.equal(end.deadline, null)
  assert.equal(end.hand.history.at(-1).action, 'fold')
  assert.equal(end.hand.history.at(-1).timeout, true)
  assert.equal(end.hand.history.length, bet.hand.history.length + 1)
})

test('无人轮询的多个回合会补齐，桌上最后一次访问后满一小时才过期', async t => {
  const { advance, friends, state, write } = setup(t)
  const table = await friends(4)
  advance(135_000)
  const settled = await state(3)
  assert.equal(settled.phase, 'settled')
  assert.deepEqual(settled.hand.history.filter(h => h.timeout).map(h => h.seat), [3, 0, 1])
  advance(3_599_999)
  assert.equal((await state(1)).id, table.id)
  advance(3_600_000)
  assert.equal(await state(1), null)
  assert.equal(await state(0), null)
  await assert.rejects(write(8, { op: 'join', code: table.code, invite: table.id }), invalid)
})

test('房主弃牌可离开，不改正在玩的座序或倒计时，剩一人时能真正退桌', async t => {
  const { advance, friends, state, write, send } = setup(t)
  const table = await friends(3)
  const folded = await write(0, act(table, 'fold'))
  assert.equal(folded.canLeave, true)
  advance(8_000)
  const leave = turn(folded, 'leave', { key: 'bye' })
  assert.equal(await write(0, leave), null)
  const next = await state(1)
  assert.equal(next.host, 1)
  assert.equal(next.players[0].departed, true)
  assert.equal(next.deadline, folded.deadline)
  assert.equal(next.hand.actor, 1)
  const other = await write(0, { op: 'create', mode: 'friends' })
  assert.deepEqual(await write(0, leave), other)
  assert.equal((await send(0, { op: 'state', key: 'bye' })).accepted, true)
  await assert.rejects(write(0, act(next, 'fold')), invalid)
  const end = await write(1, act(next, 'fold'))
  await write(1, turn(end, 'next'))
  const continued = await write(2, turn(end, 'next'))
  assert.equal(continued.hand.button, 2, '多人转单挑，上手大盲仍在时改坐庄')
  assert.equal(continued.hand.bb, 1)
  assert.equal(continued.hand.stacks[0], 0)
  assert.deepEqual(continued.hand.holes[0], [])
  const done = await write(2, act(continued, 'fold'))
  assert.equal(await write(2, turn(done, 'leave')), null)
  const last = await state(1)
  assert.equal(last.phase, 'finished')
  assert.equal(last.canLeave, true)
  await assert.rejects(write(1, turn(last, 'restart')), invalid)
  assert.equal(await write(1, turn(last, 'leave')), null)
})

test('练习首手 UTG、仅用本席信息，多个请求共用一次推理且事务不跨等待，补位结果如实显示', async t => {
  const pending = Promise.withResolvers(), started = Promise.withResolvers()
  let count = 0
  const { now, db, send, state, advance, write } = setup(t, async (...args) => {
    count++
    started.resolve(args)
    return pending.promise
  })
  const solo = await write(0, { op: 'create', mode: 'solo' })
  assert.equal(solo.phase, 'playing')
  assert.equal(solo.me, 0)
  assert.equal(solo.hand.actor, solo.me)
  assert.equal(solo.hand.button, 5)
  assert.equal(solo.options.toCall, 100)
  assert.equal(solo.players.filter(p => p.bot).length, 7)
  assert.equal(solo.canLeave, true)
  assert.equal(solo.deadline, null)
  advance(60_000)
  assert.deepEqual(await state(0), solo)
  const called = await write(0, act(solo, 'call'))
  advance(379)
  assert.equal((await state(0)).version, called.version)
  advance(1)
  const polls = [state(0), state(0), send(0, { op: 'state', key: 'unknown' })]
  const args = await started.promise
  assert.equal(db.isTransaction, false)
  assert.equal(count, 1)
  assert.equal(args.length, 3)
  assert.equal(args[0], 'evo')
  assert.deepEqual(args[1].holes.map(cards => cards.length), [0, 2, 0, 0, 0, 0, 0, 0])
  assert.equal(args[2].toCall, 100)
  assert.doesNotMatch(JSON.stringify(args), /private-|同名牌友|deck|token|seed|runout|actedAt|assigned|botAt|voteVersion/i)
  assert.equal((await write(1, { op: 'create', mode: 'friends' })).phase, 'waiting')
  advance(1_000)
  pending.resolve({ action: 'fold', model: 'honest' })
  const [first, second, last] = await Promise.all(polls)
  assert.equal(count, 1)
  assert.deepEqual(first, second)
  assert.equal(last.serverTime, now())
  assert.equal(last.accepted, false)
  assert.equal(first.players[1].model, 'honest')
  assert.equal(first.hand.actor, 2)
  assert.equal(first.hand.history.length, 4)
  assert.deepEqual(await state(0), first)
})

test('机器人尚在推理时可退桌并重开，新房不接收旧模型返回的动作', async t => {
  const pending = Promise.withResolvers(), started = Promise.withResolvers()
  const { state, advance, write } = setup(t, async () => { started.resolve(); return pending.promise })
  const solo = await write(0, { op: 'create', mode: 'solo' })
  const before = await write(0, act(solo, 'fold'))
  advance(500)
  const late = state(0)
  await started.promise
  assert.equal(await write(0, turn(before, 'leave')), null)
  const fresh = await write(0, { op: 'create', mode: 'solo' })
  pending.resolve({ action: 'fold', model: 'evo' })
  assert.deepEqual(await late, fresh)
  assert.deepEqual(await state(0), fresh)
})

test('练习每次轮询至多一步，结算记净值，下手恢复 100BB 且转庄', async t => {
  const { state, advance, write } = setup(t)
  const solo = await write(0, { op: 'create', mode: 'solo' })
  let table = await write(0, act(solo, 'raise', 200))
  for (let i = 1; i <= 7; i++) {
    advance(1000)
    table = await state(0)
    assert.equal(table.hand.history.length, 3 + i)
  }
  assert.equal(table.phase, 'settled')
  assert.equal(table.players[0].total, 150)
  assert.deepEqual(table.players.map(p => p.total), table.hand.result.net)
  assert.equal(table.players.reduce((sum, p) => sum + p.total, 0), 0)
  const next = await write(0, turn(table, 'next'))
  assert.equal(next.number, 2)
  assert.equal(next.hand.button, 6)
  assert.equal(next.players[0].total, 150)
  assert.ok(next.hand.stacks.every((n, i) => n + next.hand.committed[i] === 10_000))
  assert.equal(next.hand.actor, 1)
  assert.equal(next.options, null)
})

test('输光者不能准备下一手，余下一人有筹码时清空旧同意，全员同意才重开', async t => {
  const { db, friends, state, write } = setup(t)
  const table = await friends(3)
  // Fix a non-split showdown in this test's in-memory database only. There is
  // no deck selection or override in the request protocol.
  db.prepare(`UPDATE poker_rooms SET data=json_set(data,
    '$.hand.holes', json(?), '$.hand.runout', json(?)) WHERE id=?`).run(
    JSON.stringify([['As', 'Ac'], ['Ks', 'Kc'], ['Qs', 'Qc']]),
    JSON.stringify(['2s', '3d', '7h', '9s', 'Tc']), table.id)
  const shoved = await write(0, act(table, 'raise', 10_000))
  const called = await write(1, act(shoved, 'call'))
  const end = await write(2, act(called, 'fold'))
  assert.equal(end.phase, 'settled')
  assert.deepEqual(end.hand.stacks, [20100, 0, 9900])
  assert.deepEqual((await state(1)).hand.holes.map(cards => cards.length), [2, 2, 0])
  await assert.rejects(write(1, turn(end, 'next')), invalid)
  const oldVote = await write(0, turn(end, 'next'))
  assert.equal(oldVote.players[0].ready, true)
  assert.equal(await write(2, turn(oldVote, 'leave')), null)
  const final = await state(1)
  assert.equal(final.phase, 'finished')
  assert.ok(final.players.every(p => !p.ready))
  await assert.rejects(write(1, turn(end, 'restart')), invalid)
  await assert.rejects(write(1, turn(final, 'next')), invalid)
  const first = await write(1, turn(final, 'restart'))
  assert.equal(first.phase, 'finished')
  assert.deepEqual(first.hand.stacks, [20100, 0, 9900])
  const fresh = await write(0, turn(final, 'restart'))
  assert.equal(fresh.number, 2)
  assert.equal(fresh.phase, 'playing')
  assert.equal(fresh.hand.button, 1)
  assert.deepEqual(fresh.hand.stacks, [9900, 9950, 0])
  assert.deepEqual(fresh.players.map(p => p.total), [10100, -10000, -100])
  assert.equal(fresh.players[2].departed, true)
  assert.equal(await state(2), null)
})

test('结算后最后一位未准备者离桌，其余两人可以接着打', async t => {
  const { friends, write, state } = setup(t)
  const table = await friends(3)
  const third = await write(0, act(table, 'fold'))
  const end = await write(1, act(third, 'fold'))
  await write(0, turn(end, 'next'))
  const ready = await write(2, turn(end, 'next'))
  assert.equal(ready.phase, 'settled')
  assert.equal(await write(1, turn(ready, 'leave')), null)
  const next = await state(0)
  assert.equal(next.number, 2)
  assert.equal(next.hand.button, 2)
  assert.equal(next.hand.actor, 2)
  assert.deepEqual(next.hand.stacks, [9900, 0, 10000])
})

test('回执写入故障不留下筹码或行动，故障解除后同一请求能生效一次', async t => {
  const { db, friends, send } = setup(t)
  const table = await friends()
  const charge = { ...act(table, 'call'), key: 'before-commit' }
  const read = { op: 'state', key: charge.key }
  db.exec(`CREATE TEMP TRIGGER reject_receipt BEFORE INSERT ON poker_receipts
    BEGIN SELECT RAISE(ABORT, 'synthetic database fault'); END`)
  await assert.rejects(send(0, charge), e => e.status === 503 && !e.message.includes('synthetic'))
  assert.equal(db.isTransaction, false)
  db.exec('DROP TRIGGER reject_receipt')
  const after = await send(0, read)
  assert.equal(after.accepted, false)
  assert.deepEqual(after.room, table)
  await Promise.all([send(0, charge), send(0, charge)])
  const charged = await send(0, read)
  assert.equal(charged.accepted, true)
  assert.equal(charged.room.hand.stacks[0], 9900)
  assert.equal(charged.room.hand.history.length, 3)
})

test('另一实例轮询不能重复推理，已过有效期的回包不能代为行动', async t => {
  const started = Promise.withResolvers(), pending = Promise.withResolvers()
  let duplicate = 0
  const { db, now, advance, write, state } = setup(t, async () => { started.resolve(); return pending.promise })
  const other = createPoker({ db, now, bots: { roster, async decide() { duplicate++; return fold() } } })
  const solo = await write(0, { op: 'create', mode: 'solo' })
  const before = await write(0, act(solo, 'call'))
  advance(400)
  const late = state(0)
  await started.promise
  const current = () => other.request(people[0], { op: 'state' })
  assert.deepEqual((await current()).room, before)
  assert.equal(duplicate, 0)
  advance(10_001)
  pending.resolve({ action: 'raise', raiseTo: 10_000, model: 'evo' })
  assert.deepEqual(await late, before)
  const recovered = (await current()).room
  assert.equal(duplicate, 1)
  assert.equal(recovered.hand.history.at(-1).action, 'fold')
  assert.equal(recovered.version, before.version + 1)
  other.close()
})

test('同席本步开源补位、下一街恢复名义模型，两次行动各自保留真实来源', async t => {
  const requested = []
  const { write, advance, state, reopen } = setup(t, async (model, hand, moves) => {
    if (hand.actor === 1) {
      requested.push(model)
      return hand.street ? { action: 'check', model } : { action: 'call', model: 'honest' }
    }
    return { action: moves.legal.includes('check') ? 'check' : 'fold', model }
  })
  const solo = await write(0, { op: 'create', mode: 'solo' })
  let table = await write(0, act(solo, 'call'))
  for (let step = 0; step < 8; step++) {
    advance(500)
    table = await state(0)
  }
  assert.equal(table.hand.street, 1)
  assert.equal(table.hand.actor, 0)
  assert.equal(table.players[1].model, 'honest')
  assert.deepEqual(table.hand.history.slice(0, 3).map(row => row.model), [undefined, undefined, undefined])
  assert.equal(table.hand.history[3].model, 'honest')
  await write(0, act(table, 'check'))
  advance(500)
  await state(0)
  reopen()
  const current = await state(0)
  assert.deepEqual(requested, ['evo', 'evo'])
  assert.equal(current.players[1].model, 'evo')
  assert.deepEqual(current.hand.history.filter(row => row.seat === 1).map(row => row.model), ['honest', 'evo'])
})

test('明确核对未送达会关闭该编号，晚到的建桌或下注不能再生效，普通查看不关闭', async t => {
  const {send, state, friends} = setup(t)
  const quiet = {op:'state', key:'late', resolve:true}
  assert.equal((await send(0,quiet)).accepted,false)
  await assert.rejects(send(0,{op:'create',mode:'solo',key:'late'}),{status:409})
  assert.equal(await state(0),null)
  const table=await friends()
  const charge={...act(table,'call'),key:'old-bet'}
  assert.equal((await send(0,{...quiet,key:charge.key})).accepted,false)
  await assert.rejects(send(0,charge),{status:409})
  assert.equal((await state(0)).hand.stacks[0],9950)
  const key='confirmed'
  assert.equal((await send(0,{op:'state',key})).accepted,false)
  await send(0,{...charge,key})
  assert.equal((await send(0,{...quiet,key})).accepted,true)
  assert.equal((await send(0,{...charge,key})).room.hand.stacks[0],9900)
})

test('四人中小盲退出，下一手大盲由上一手大盲顺时针下一位承担',async t=>{
  const {friends,write,state}=setup(t)
  let r=await friends(4)
  assert.equal(r.hand.bb,2)
  for(const seat of [3,0,1])r=await write(seat,act(r,'fold'))
  await write(1,turn(r,'leave'))
  r=await state(0)
  for(const seat of [0,2,3])r=await write(seat,turn(r,'next'))
  assert.equal(r.hand.bb,3)
  assert.equal(r.hand.sb,2)
  assert.equal(r.hand.actor,0)
})

test('上一手有临时补位，下一手恢复原指派，上一手的行动来源不变',async t=>{
  const {write,state,advance}=setup(t,async()=>({model:'honest',action:'fold'}))
  let room=await write(0,{op:'create',mode:'solo'})
  room=await write(0,act(room,'raise',250))
  for(let n=0;n<7;n++){advance(500);room=await state(0)}
  assert.equal(room.phase,'settled')
  assert.equal(room.players[1].model,'honest')
  const second=await write(0,turn(room,'next'))
  assert.equal(second.players[1].model,'evo')
  assert.equal(room.hand.history.at(-1).model,'honest')
})
