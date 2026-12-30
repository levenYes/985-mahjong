import { randomInt, randomUUID } from 'node:crypto'
import { act, deal, options, perspective } from './engine.mjs'

const idleMs = 60 * 60_000
const turnMs = 45_000
const botClaimMs = 10_000
const buyIn = 10_000

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status })
}

function validKey(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 128 &&
    value.trim() === value && value.isWellFormed() && !/[\x00-\x1f\x7f]/.test(value)
}

// Only the actual command fields belong to a receipt. Identity, seat, deck and
// other client-supplied metadata never participate in table decisions.
function command(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('请求格式无效')
  const { op, key, mode, code, invite, id, version, action, raiseTo } = body
  if ((op !== 'state' || key !== undefined) && !validKey(key)) fail('操作编号无效，请核对牌桌')
  switch (op) {
    case 'state':
      if (body.resolve !== undefined && (body.resolve !== true || !validKey(key))) fail('核对编号无效')
      return null
    case 'create':
      if (mode !== 'friends' && mode !== 'solo') fail('请选择好友桌或单人练习')
      return JSON.stringify([op, mode])
    case 'join':
      if (typeof code !== 'string' || !/^\d{6}$/.test(code)) fail('请输入六位数字房号')
      if (invite !== undefined && !validKey(invite)) fail('邀请无效')
      return JSON.stringify([op, code, invite])
    case 'start': case 'act': case 'next': case 'restart': case 'leave':
      if (!validKey(id) || !Number.isSafeInteger(version) || version < 1) fail('牌桌信息无效，请核对牌桌')
      if (op !== 'act') return JSON.stringify([op, id, version])
      if (!['fold', 'check', 'call', 'raise'].includes(action)) fail('请选择合法的行动')
      if (action === 'raise' ? !Number.isSafeInteger(raiseTo) || raiseTo < 1 : raiseTo !== undefined) {
        fail('下注金额无效')
      }
      return JSON.stringify([op, id, version, action, raiseTo])
    default: fail('没有这个操作')
  }
}

function human({ id, name, avatar }) {
  return { person: id, name, avatar: avatar || '', bot: false, model: '', departed: false, ready: false, total: 0 }
}

function seatOf(room, person) {
  const seat = room.players.findIndex(p => !p.departed && p.person === person)
  if (seat < 0) fail('你不在这张牌桌上', 403)
  return seat
}

function canLeave(room, seat) {
  return room.mode === 'solo' || room.phase !== 'playing' || room.hand.folded[seat]
}

function view(room, person) {
  if (!room) return null
  const me = seatOf(room, person)
  const { id, code, mode, version, phase, host, number, hand, deadline } = room
  const players = room.players.map(({ name, avatar, bot, model, departed, ready, total }) =>
    ({ name, avatar, bot, model, departed, ready, total }))
  return {
    id, code, mode, version, phase, me, host, number, players, deadline,
    hand: hand && perspective(hand, me),
    options: hand?.actor === me ? options(hand) : null,
    canLeave: canLeave(room, me)
  }
}

function eligible(room, restart) {
  return room.players.filter((p, seat) => !p.departed && (restart || room.hand.stacks[seat] > 0))
}

function waitForVotes(room) {
  room.phase = room.mode === 'friends' && eligible(room, false).length < 2 ? 'finished' : 'settled'
  room.voteVersion = room.version
  for (const p of room.players) p.ready = false
}

// Called exactly once per deal/action, including a deal settled by the blinds.
function afterMove(room, stamp) {
  const { hand, players } = room
  room.deadline = null
  room.botAt = null
  if (hand.result) {
    players.forEach((p, i) => { p.total += hand.result.net[i] })
    waitForVotes(room)
  } else if (room.mode === 'friends') {
    room.deadline = stamp + turnMs
  } else if (players[hand.actor].bot) {
    room.botAt = stamp + (hand.folded[0] ? 100 : 380)
  }
}

function begin(room, stamp) {
  const reset = room.mode === 'solo' || !room.hand || room.phase === 'finished'
  const stacks = room.players.map((p, i) => p.departed ? 0 : reset ? buyIn : room.hand.stacks[i])
  let button = room.hand ? room.hand.button : room.mode === 'solo' ? 4 : -1
  do { button = (button + 1) % stacks.length } while (!stacks[button])
  if (!reset) {
    // Advance the big blind to the next live seat even after eliminations.
    // Count back to the button, which is also the small blind heads-up.
    const live = stacks.flatMap((chips, i) => chips ? [i] : [])
    const next = live.findIndex(i => i > room.hand.bb)
    const offset = live.length === 2 ? 1 : 2
    button = live[((next < 0 ? 0 : next) + live.length - offset) % live.length]
  }
  room.hand = deal(stacks, button)
  room.number++
  room.phase = 'playing'
  room.voteVersion = null
  for (const player of room.players) {
    player.ready = false
    if (player.bot) player.model = player.assigned
  }
  afterMove(room, stamp)
}

function advanceVotes(room, stamp) {
  const voters = eligible(room, room.phase === 'finished')
  if (voters.length < 2) waitForVotes(room)
  else if (voters.every(p => p.ready)) begin(room, stamp)
}

function catchUp(room, stamp) {
  // Each clock starts at the actual expiry of the previous one. Closing the
  // app cannot reset a deadline or suspend an entire table for the next poll.
  while (room.deadline !== null && room.deadline <= stamp) {
    const { hand, deadline } = room
    const action = options(hand).legal.includes('check') ? 'check' : 'fold'
    act(hand, hand.actor, { action })
    hand.history.at(-1).timeout = true
    room.version++
    afterMove(room, deadline)
  }
}

function leave(room, seat, stamp) {
  if (!canLeave(room, seat)) fail('本手还有牌，弃牌或结算后才能退出', 409)
  if (room.mode === 'solo') return null
  if (room.phase === 'waiting') room.players.splice(seat, 1)
  else Object.assign(room.players[seat], { person: null, departed: true, ready: false })
  room.host = room.players.findIndex(p => !p.departed)
  if (room.host < 0) return null
  if (room.phase === 'settled' || room.phase === 'finished') advanceVotes(room, stamp)
  return room
}

function change(room, person, body, stamp) {
  if (!room || room.id !== body.id) fail('当前牌桌已改变，请核对牌桌', 409)
  const seat = seatOf(room, person)
  const { op, version } = body
  // Independent votes may have been sent from the same snapshot. The floor
  // moves for every settlement or change from "next" to "restart".
  const vote = op === 'next' || op === 'restart'
  const first = vote && room.voteVersion !== null ? room.voteVersion : room.version
  if (version < first || version > room.version) fail('牌桌已更新，请核对牌桌', 409)
  room.version++
  if (op === 'leave') return leave(room, seat, stamp)
  if (op === 'start') {
    if (seat !== room.host) fail('请等房主开局', 403)
    if (room.phase !== 'waiting') fail('已经开局', 409)
    if (room.players.length < 2) fail('等待至少一位朋友入座', 409)
    begin(room, stamp)
  } else if (op === 'act') {
    if (room.phase !== 'playing' || room.hand.actor !== seat) fail('还没轮到你行动，请核对牌桌', 409)
    act(room.hand, seat, { action: body.action, raiseTo: body.raiseTo })
    afterMove(room, stamp)
  } else {
    const restart = op === 'restart'
    if (room.phase !== (restart ? 'finished' : 'settled')) fail('本桌暂时不能这样开局', 409)
    if (room.mode === 'solo') begin(room, stamp)
    else {
      const player = room.players[seat]
      if (restart && eligible(room, true).length < 2) fail('不足两人，请退出后重新开桌', 409)
      if (!restart && !room.hand.stacks[seat]) fail('筹码用完，可退出或等本场结束', 409)
      if (player.ready) fail('你已准备，请等待其他玩家', 409)
      player.ready = true
      advanceVotes(room, stamp)
    }
  }
  return room
}

export function createPoker({ db, now = Date.now, bots }) {
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS poker_rooms(
      id TEXT PRIMARY KEY, code TEXT UNIQUE, touched INTEGER NOT NULL, data TEXT NOT NULL,
      bot_key TEXT, bot_until INTEGER
    );
    CREATE INDEX IF NOT EXISTS poker_idle ON poker_rooms(touched);
    CREATE TABLE IF NOT EXISTS poker_seats(
      person TEXT PRIMARY KEY, room TEXT NOT NULL REFERENCES poker_rooms(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS poker_members ON poker_seats(room);
    CREATE TABLE IF NOT EXISTS poker_receipts(
      person TEXT NOT NULL, key TEXT NOT NULL, command TEXT NOT NULL, stamp INTEGER NOT NULL,
      PRIMARY KEY(person,key)
    );
    CREATE INDEX IF NOT EXISTS poker_receipt_age ON poker_receipts(stamp);
  `)
  const current = db.prepare('SELECT data FROM poker_seats JOIN poker_rooms ON room=id WHERE person=?')
  const invitation = db.prepare('SELECT data FROM poker_rooms WHERE code=?')
  const save = db.prepare(`INSERT INTO poker_rooms(id,code,touched,data) VALUES(?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET touched=excluded.touched,data=excluded.data,bot_key=NULL,bot_until=NULL`)
  const touch = db.prepare('UPDATE poker_rooms SET touched=? WHERE id=? AND touched<>?')
  const sit = db.prepare('INSERT INTO poker_seats VALUES(?,?)')
  const remove = db.prepare('DELETE FROM poker_seats WHERE person=?')
  const closeTable = db.prepare('DELETE FROM poker_rooms WHERE id=?')
  const expire = db.prepare('DELETE FROM poker_rooms WHERE touched<=?')
  const receipt = db.prepare('SELECT command FROM poker_receipts WHERE person=? AND key=?')
  const record = db.prepare('INSERT INTO poker_receipts VALUES(?,?,?,?)')
  const prune = db.prepare('DELETE FROM poker_receipts WHERE stamp<=?')
  const claim = db.prepare(`UPDATE poker_rooms SET bot_key=?,bot_until=?
    WHERE id=? AND (bot_until IS NULL OR bot_until<=?)`)
  const claimed = db.prepare('SELECT data FROM poker_rooms WHERE id=? AND bot_key=? AND bot_until>?')
  const release = db.prepare('UPDATE poker_rooms SET bot_key=NULL,bot_until=NULL WHERE id=? AND bot_key=?')

  const pending = new Map()
  let closed = false

  function transact(work) {
    if (closed) fail('牌桌服务已关闭', 503)
    let started = false
    try {
      db.exec('BEGIN IMMEDIATE')
      started = true
      const result = work()
      db.exec('COMMIT')
      return result
    } catch (error) {
      if (started && db.isTransaction) db.exec('ROLLBACK')
      if (error.status) throw error
      fail('牌桌暂时不可用，请稍后核对牌桌', 503)
    }
  }

  function persist(room, stamp) {
    save.run(room.id, room.code || null, stamp, JSON.stringify(room))
  }

  function create(me, mode, stamp) {
    const room = {
      id: randomUUID(), code: '', mode, version: 1, phase: 'waiting', host: 0, number: 0,
      players: [human(me)], hand: null, deadline: null, botAt: null, voteVersion: null
    }
    if (mode === 'friends') {
      for (let i = 0; i < 32; i++) {
        room.code = String(randomInt(100000, 1000000))
        if (!invitation.get(room.code)) return room
      }
      fail('暂时没有空房号，请稍后再试', 503)
    }
    const roster = bots.roster()
    if (roster.length !== 7) fail('陪练暂时不可用', 503)
    for (const { name, model } of roster) {
      room.players.push({ name, avatar: '', bot: true, assigned: model, model, departed: false, ready: false, total: 0 })
    }
    begin(room, stamp)
    return room
  }

  function write(me, body, room, stamp) {
    const { op, code, invite } = body
    if (op === 'create' || op === 'join') {
      if (room) {
        if (op === 'join' && room.code === code && (!invite || invite === room.id)) return room
        fail('你已入座，请先退出当前牌桌', 409)
      }
      if (op === 'create') room = create(me, body.mode, stamp)
      else {
        const found = invitation.get(code)
        if (!found) fail('房间不存在或已过期', 404)
        room = JSON.parse(found.data)
        if (invite && room.id !== invite) fail('原邀请已失效，请找房主重新邀请', 409)
        if (room.phase !== 'waiting') fail('已经开局，不能再加入', 409)
        if (room.players.length >= 8) fail('这桌已经坐满', 409)
        room.players.push(human(me))
        room.version++
      }
      persist(room, stamp)
      sit.run(me.id, room.id)
    } else {
      const changed = change(room, me.id, body, stamp)
      if (op === 'leave') remove.run(me.id)
      if (changed) persist(changed, stamp)
      else closeTable.run(room.id)
    }
    return op === 'leave' ? null : room
  }

  // No transaction spans inference. Local pollers share one promise. A short
  // claim also covers a second connection during service replacement.
  async function step(room, token) {
    const { id, hand, version } = room
    const seat = hand.actor, model = room.players[seat].assigned
    try {
      const move = await bots.decide(model, perspective(hand, seat), options(hand))
      if (closed) return
      transact(() => {
        const stamp = now()
        expire.run(stamp - idleMs)
        const row = claimed.get(id, token, stamp)
        if (!row) return
        const fresh = JSON.parse(row.data)
        if (fresh.version !== version || fresh.hand.actor !== seat) return
        if (!move || (move.model !== model && move.model !== 'honest')) fail('陪练暂时不可用', 503)
        act(fresh.hand, seat, { action: move.action, raiseTo: move.raiseTo })
        fresh.hand.history.at(-1).model = move.model
        fresh.players[seat].model = move.model
        fresh.version++
        afterMove(fresh, stamp)
        persist(fresh, stamp)
      })
    } catch {
      if (closed || !transact(() => release.run(id, token).changes)) return
      fail('陪练暂时不可用，请稍后核对牌桌', 503)
    }
  }

  async function request(me, body) {
    if (!validKey(me?.id)) fail('请先登录', 401)
    const signature = command(body)
    const { op, key } = body
    const read = allowStep => transact(() => {
      const stamp = now()
      expire.run(stamp - idleMs)
      const row = current.get(me.id)
      let room = row ? JSON.parse(row.data) : null
      if (room) {
        const version = room.version
        catchUp(room, stamp)
        if (room.version !== version) persist(room, stamp)
        else touch.run(stamp, room.id, stamp)
      }
      const prior = key && receipt.get(me.id, key)
      if (op !== 'state') {
        if (prior) {
          if (prior.command !== signature) fail('操作编号已使用，请核对牌桌', 409)
        } else {
          room = write(me, body, room, stamp)
          // Keep acknowledgements even after the last player leaves. No cards
          // or response snapshots are cached, including on a retry.
          prune.run(stamp - 24 * idleMs)
          record.run(me.id, key, signature, stamp)
        }
      } else if (body.resolve && !prior) {
        // A negative acknowledgement also closes the key in the same transaction.
        // Otherwise a lost request could arrive after the player was told to retry.
        prune.run(stamp - 24 * idleMs)
        record.run(me.id, key, '', stamp)
      } else if (allowStep && room && room.botAt !== null && room.botAt <= stamp) {
        const active = pending.get(room.id)
        if (active && active.until > stamp && active.version === room.version) return { active }
        const token = randomUUID(), until = stamp + botClaimMs
        if (claim.run(token, until, room.id, stamp).changes) return { job: room, token, until }
      }
      const reply = { room: view(room, me.id), serverTime: stamp }
      if (op === 'state' && key !== undefined) reply.accepted = Boolean(prior?.command)
      return { reply }
    })

    const result = read(true)
    if (result.reply) return result.reply
    const { job, token, until } = result
    if (job) {
      const promise = step(job, token).finally(() => {
        if (pending.get(job.id)?.token === token) pending.delete(job.id)
      })
      pending.set(job.id, { token, until, version: job.version, promise })
      await promise
    } else await result.active.promise
    return read(false).reply
  }

  function close() {
    if (closed) return
    closed = true
    for (const [id, { token }] of pending) release.run(id, token)
    pending.clear()
  }

  return { request, close }
}
