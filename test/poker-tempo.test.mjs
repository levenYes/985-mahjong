import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createPoker } from '../server/poker/rooms.mjs'

const timed = { edition:3, turnSeconds:12 }
const create = (mode, rules = timed) => ({ op:'create', mode, ...rules })
const act = (room, action, raiseTo) => ({ op:'act', id:room.id, version:room.version, action, raiseTo })

function fixture(t, decide = () => ({ action:'fold', model:'honest' })) {
  const db = new DatabaseSync(':memory:')
  let clock = 1_800_000_000_000, serial = 0, calls = 0
  const bots = {
    roster: () => Array.from({ length:7 }, (_,i) => ({ name:'陪练'+i, model:'evo' })),
    decide(...args) { calls++; return decide(...args) }
  }
  const open = () => createPoker({ db, bots, now:() => clock })
  let poker = open()
  t.after(() => { poker.close(); db.close() })
  const send = (i, body) => poker.request({ id:'player-'+i, name:'玩家'+i }, body)
  const state = async (i=0) => (await send(i, { op:'state' })).room
  const write = async (i, body) => (await send(i, { key:'k'+ ++serial, ...body })).room
  const join = (i, table, extra) => write(i, { op:'join', code:table.code, edition:3, ...extra })
  const start = async () => {
    const { id, version } = await state()
    return write(0, { op:'start', id, version })
  }
  return {
    db, send, state, write, join, start, calls:() => calls, now:() => clock, at:time => { clock = time },
    botAt:r => {
      assert.equal('botAt' in r, false, 'internal scheduling stays private')
      return JSON.parse(db.prepare('SELECT data FROM poker_rooms WHERE id=?').get(r.id).data).botAt
    },
    saved:id => JSON.parse(db.prepare('SELECT data FROM poker_rooms WHERE id=?').get(id).data),
    reopen() { poker.close(); poker = open() }
  }
}

test('12 秒标记只允许新版建桌，重发绑定原规则，旧版加入后不能修改时间', async t => {
  const x = fixture(t)
  for (const turnSeconds of [null, false, 0, 11, 13, 45, '12', [], {}]) {
    await assert.rejects(x.write(0, { ...create('solo'), turnSeconds }), { status:400 })
  }
  for (const edition of [undefined, 2]) {
    await assert.rejects(x.write(0, { ...create('friends'), edition }), { status:400 })
  }
  assert.equal(await x.state(), null)
  const request = { ...create('friends'), key:'first' }
  const table = await x.write(0, request)
  assert.deepEqual([table.turnSeconds, table.deadline, x.botAt(table)], [12, null, null])
  await assert.rejects(x.write(0, { ...create('friends', { edition:3 }), key:'first' }), { status:409 })
  await assert.rejects(x.join(1, table, { edition:2 }), { status:409 })
  assert.equal((await x.join(1, table)).turnSeconds, 12)
  const game = await x.start()
  assert.equal(game.deadline, x.now()+12_000)
  assert.deepEqual(await x.write(0, request), game)
  const queued = await x.join(2, table, { turnSeconds:999 })
  assert.deepEqual([queued.phase, queued.turnSeconds, queued.deadline, queued.hand],
    ['queued', 12, null, null])
  await assert.rejects(x.write(1, act(game, 'fold')), { status:409 })
  await assert.rejects(x.write(2, act(game, 'fold')), { status:409 })
  assert.equal((await x.state(1)).deadline, game.deadline)
  x.at(game.deadline-1)
  const paid = { ...act(game, 'call'), turnSeconds:999, deadline:0, botAt:0, key:'charge' }
  const called = await x.write(0, paid)
  assert.deepEqual([called.turnSeconds, called.deadline, x.botAt(called)], [12, x.now()+12_000, null])
  x.reopen()
  assert.deepEqual(await x.write(0, paid), called)
  assert.equal(called.hand.history.filter(h => h.action === 'call').length, 1)
})

test('到点拒收旧操作时，自动过牌已落盘。下一街同一人重新计时，超时弃牌只结算一次', async t => {
  const x = fixture(t)
  const table = await x.write(0, create('friends'))
  await x.join(1, table)
  const called = await x.write(0, act(await x.start(), 'call'))
  x.at(called.deadline)
  const late = { ...act(called, 'raise', 400), key:'late' }
  await assert.rejects(x.write(1, late), { status:409 })
  const saved = x.saved(table.id)
  assert.equal(saved.hand.history.at(-1).timeout, true)
  assert.equal(saved.hand.history.at(-1).action, 'check')
  assert.equal(saved.deadline, called.deadline+12_000)
  x.reopen()
  const { accepted, room } = await x.send(1, { op:'state', key:'late', resolve:true })
  assert.equal(accepted, false)
  assert.deepEqual([room.hand.actor, room.hand.street, room.actionVersion], [1, 1, called.version+1])
  await assert.rejects(x.write(1, { ...late, version:room.version }), { status:409 })
  const bet = await x.write(1, act(room, 'raise', 300))
  x.at(bet.deadline+2000)
  const [end, other] = await Promise.all([x.state(), x.state(1)])
  assert.deepEqual([end.phase, x.botAt(end), end.deadline], ['settled', null, null])
  assert.deepEqual(end.hand.history.filter(h => h.timeout).map(h => h.action), ['check','fold'])
  assert.deepEqual(other.hand.history, end.hand.history)
  assert.equal(end.version, bet.version+1)
  assert.deepEqual(end.players.map(p => p.total), [-150, 150])
  assert.equal(x.db.prepare('SELECT sum(hands) AS n FROM poker_stats').get().n, 2)
})

test('好友桌离线按原截止点连续结算，重新打开和查询不会重置 12 秒', async t => {
  const x = fixture(t)
  const table = await x.write(0, create('friends'))
  for (let i=1; i<4; i++) await x.join(i, table)
  const game = await x.start()
  x.at(game.deadline+17_000)
  x.reopen()
  const after = await x.state()
  assert.equal(after.deadline, game.deadline+24_000)
  assert.equal(after.version, game.version+2)
  assert.equal(after.hand.history.filter(h => h.timeout).length, 2)
  x.at(after.deadline)
  assert.equal((await x.state()).phase, 'settled')
})

test('超时写盘故障不留下半步，首个晚到的已封键请求仍触发超时且不能补扣筹码', async t => {
  const x = fixture(t)
  const game = await x.write(0, create('solo'))
  const charge = { ...act(game, 'call'), key:'closed' }
  const lookup = { op:'state', key:charge.key, resolve:true }
  assert.equal((await x.send(0, lookup)).accepted, false)
  x.at(game.deadline)
  x.db.exec(`CREATE TEMP TRIGGER fail_timeout BEFORE UPDATE OF data ON poker_rooms
    BEGIN SELECT RAISE(ABORT, 'write error'); END`)
  await assert.rejects(x.state(), { status:503 })
  x.db.exec('DROP TRIGGER fail_timeout')
  assert.equal(x.saved(game.id).version, game.version)
  assert.equal(x.saved(game.id).deadline, game.deadline)
  await assert.rejects(x.write(0, charge), { status:409 })
  const saved = x.saved(game.id)
  assert.equal(saved.version, game.version+1)
  assert.equal(saved.hand.history.at(-1).action, 'fold')
  assert.deepEqual(saved.hand.stacks, game.hand.stacks)
  x.reopen()
  const { room, accepted } = await x.send(0, lookup)
  assert.equal(accepted, false)
  assert.equal(room.version, saved.version)
  assert.equal(x.botAt(room), x.now()+1500)
})

test('练习切后台超时先显示弃牌，重新打开不重复计入，连点不让机器人加速，下一手留发牌时间', async t => {
  const x = fixture(t)
  const game = await x.write(0, create('solo'))
  assert.deepEqual([game.turnSeconds, game.deadline, x.botAt(game)], [12, x.now()+12_000, null])
  x.at(game.deadline+30_000)
  x.reopen()
  let room = await x.state()
  assert.deepEqual([room.version, room.hand.history.at(-1).action, room.hand.history.at(-1).timeout],
    [game.version+1, 'fold', true])
  assert.deepEqual([room.deadline, x.botAt(room), x.calls()], [null, x.now()+1500, 0])
  assert.equal(room.turnSeconds, 12)
  x.reopen()
  assert.deepEqual(await x.state(), room)
  await assert.rejects(x.write(0, act(game,'call')), { status:409 })
  for (let count=1; count<=6; count++) {
    x.at(x.botAt(room)-1)
    assert.deepEqual(await x.state(), room)
    x.at(x.botAt(room))
    const [a,b,c] = await Promise.all([x.state(), x.state(), x.state()])
    assert.deepEqual(a,b)
    assert.deepEqual(b,c)
    assert.equal(x.calls(), count)
    assert.equal(a.version, room.version+1)
    assert.equal(a.deadline, null)
    if (count<6) assert.equal(x.botAt(a), x.now()+1500)
    room = a
  }
  assert.equal(room.phase, 'settled')
  assert.equal(x.botAt(room), null)
  const next = await x.write(0, { op:'next', id:room.id, version:room.version })
  assert.deepEqual([next.number, next.hand.actor, x.botAt(next), next.deadline], [2, 1, x.now()+2400, null])
})

test('模型耗时从机器人行动前扣除，翻牌动画及随后真人的 12 秒都从实际落子起算', async t => {
  const x = fixture(t, (model, hand, options) => {
    assert.equal(hand.holes.filter(h => h.length).length, 1)
    assert.equal(hand.holes[hand.actor].length, 2)
    assert.doesNotMatch(JSON.stringify(hand), /botAt|deadline|turnSeconds|runout|assigned|player-/)
    x.at(x.now()+3500)
    return { model, action:options.toCall ? 'call' : 'check' }
  })
  const game = await x.write(0, create('solo'))
  let room = await x.write(0, act(game, 'call'))
  for (let i=1; i<=9; i++) {
    assert.equal(room.deadline, null)
    assert.equal(x.botAt(room), x.now()+(i === 8 ? 2400 : 1500))
    const due=x.botAt(room)
    x.at(due-1)
    assert.equal((await x.state()).version, room.version)
    x.at(due)
    const reply = await x.send(0, { op:'state' })
    assert.equal(reply.serverTime, due+3500)
    room = reply.room
    assert.doesNotMatch(JSON.stringify(room), /runout|assigned|player-|bot_key/)
  }
  assert.deepEqual([room.hand.street, room.hand.actor, room.deadline, x.botAt(room)], [1, 0, x.now()+12_000, null])
  x.at(room.deadline)
  const checked = await x.state()
  assert.deepEqual([checked.hand.history.at(-1).action, checked.hand.history.at(-1).timeout], ['check', true])
  assert.deepEqual([checked.deadline, x.botAt(checked)], [null, x.now()+1500])
})

test('未携带新标记的 v1、v2、v3 旧入口保持原有协议和节奏', async t => {
  for (const rules of [{}, { edition:2 }, { edition:3 }]) {
    const x = fixture(t)
    const game = await x.write(0, create('solo', rules))
    assert.equal('turnSeconds' in game, false)
    assert.equal('botAt' in game, false)
    assert.equal(game.deadline, null)
    x.at(x.now()+60_000)
    x.reopen()
    assert.deepEqual(await x.state(), game)
    const folded = await x.write(0, act(game, 'fold'))
    x.at(x.now()+100)
    assert.equal((await x.state()).version, folded.version+1)
    const table = await x.write(1, create('friends', rules))
    const joined = await x.join(2, table, timed)
    const old = await x.write(1, { op:'start', id:table.id, version:joined.version })
    assert.equal('turnSeconds' in old, false)
    assert.equal('botAt' in old, false)
    assert.equal(old.deadline, x.now()+45_000)
  }
})

test('新旧桌仅差最小单位也不自动跟，按到达时间区分截止前 1 毫秒、正好到点和晚 1 毫秒', async t => {
  for (const unit of [1, 50]) for (const delta of [-1, 0, 1]) {
    const x = fixture(t)
    const table = await x.write(0, create('friends'))
    if (unit === 1) x.db.exec("UPDATE poker_rooms SET data=json_remove(data,'$.wholePoints')")
    await x.join(1, table)
    const opening = await x.start()
    assert.equal(opening.wholePoints, unit === 50 ? true : undefined)
    const max = opening.options.maxRaiseTo
    const raised = await x.write(0, act(opening, 'raise', max-unit))
    await x.write(1, act(raised, 'raise', max))
    const short = await x.state(0)
    assert.deepEqual([short.hand.actor, short.options.toCall, short.hand.stacks[0]], [0, unit, unit])
    x.at(short.deadline+delta)
    const request = { ...act(short, 'call'), key:'last-chip' }
    if (delta < 0) await x.write(0, request)
    else await assert.rejects(x.write(0, request), { status:409 })
    const {room, accepted} = await x.send(0, { op:'state', key:request.key, resolve:true })
    const action = room.hand.history.at(-1)
    assert.equal(accepted, delta < 0)
    assert.equal(room.version, short.version+1)
    assert.equal(room.hand.result.showdown, delta < 0)
    assert.deepEqual([action.action, action.paid, !!action.timeout],
      delta < 0 ? ['call', unit, false] : ['fold', 0, true])
    if (delta >= 0) assert.equal(room.hand.stacks[0], unit)
    assert.equal(room.hand.stacks[0]+room.hand.stacks[1], 20_000)
    assert.equal((await x.state(1)).version, room.version)
  }
})
