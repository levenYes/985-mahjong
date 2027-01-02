import { randomInt, randomUUID } from 'node:crypto'
import { act, callPrice, deal, options, perspective, point, spectator } from './engine.mjs'
import { createSocial, socialSignature } from './social.mjs'
import { arrangeSeats, canPause, canPauseNext, canWatch, chips, participated, vacantPlace, waitingForCards } from './seating.mjs'
import { createStats } from './stats.mjs'
import { botDelay, timeout, turnSeconds } from './turn.mjs'

const idleMs = 60 * 60_000
const legacyTurnMs = 45_000
const awayMs = 60_000
const betweenHandsMs = 4000
// Both the new one-digit tables and timed, whole-point six-digit tables.
// Keep the old clock and vote contract for earlier editions.
function automatic(room) {
  return room.mode === 'friends' && room.edition === 3 && room.wholePoints && room.turnSeconds === turnSeconds
}

function noteParticipation(hand,seat,p,stamp) {
  if (p.departed || p.awayUntil || !hand.holes[seat].length) return
  const decisions = hand.history.filter(a => a.seat === seat && ['check','call','raise','fold'].includes(a.action))
  // Forced posts and a walk are not opportunities to act. A whole hand of
  // timeouts counts once, even if the player checked through several streets.
  if (!decisions.length) return
  p.missedHands = decisions.some(a => !a.timeout) ? 0 : (p.missedHands || 0) + 1
  if (p.missedHands >= 2) {
    p.awayUntil = stamp + awayMs
    p.autoAway = true
  }
}

function closing(room,stamp) {
  return !!room.endsAt && (stamp >= room.endsAt || room.nextDealAt >= room.endsAt)
}

function scheduleDeal(room,stamp) {
  if (room.phase !== 'settled') {
    delete room.nextDealAt
    return
  }
  // A locked all-in shows the unrevealed board before paying the pot.
  if (room.nextDealAt == null) {
    const runout = room.hand.result.showdown && room.hand.history.at(-1)?.street < 3
    room.nextDealAt = stamp + betweenHandsMs + (runout ? 5500 : 0)
  }
}
const botClaimMs = 10_000
const buyIn = 200 * point
const topUpLimit = 400 * point
const lot = 1000 * point
const cashLimit = 10 * lot
const botBuyIn = (limit = cashLimit) => randomInt(1, limit / lot + 1) * lot

// Earlier cash tables stored net and top-ups but not the first buy-in.
// In a live hand the committed chips still belong in the starting stack.
function cashInvested(room, seat) {
  const p = room.players[seat], h = room.hand
  return p.invested ?? (h ? h.stacks[seat] + (h.result ? 0 : h.committed[seat]) - p.total : p.balance)
}

function cashRoomLeft(room, seat) {
  if ((!room.funded && room.phase === 'finished') || room.players[seat].pending) return 0
  return Math.max(0, Math.floor((cashLimit - cashInvested(room,seat)) / lot) * lot)
}

function cashContender(room, seat) {
  return chips(room,seat) > 0 || room.players[seat].pending > 0 || cashRoomLeft(room,seat) > 0
}

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status })
}

function validKey(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 128 &&
    value.trim() === value && value.isWellFormed() && !/[\x00-\x1f\x7f]/.test(value)
}

// Only the actual command fields belong to a receipt. Identity, seat, deck and
// other client-supplied metadata never participate in table decisions.
function friendAmount(amount) {
  if (!Number.isSafeInteger(amount) || amount < lot || amount > cashLimit || amount % lot)
    fail('好友桌每手 1000 积分，可买入 1 至 10 手')
  return amount
}

function command(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail('请求格式无效')
  const { op, key, mode, code, invite, id, version, action, raiseTo, edition } = body
  if (op === 'join' || op === 'entry') {
    if (typeof code !== 'string' || !/^(?:[1-9]|\d{6})$/.test(code)) fail('请选择 1 至 9 的房号或输入旧版六位房号')
    if (invite !== undefined && !validKey(invite)) fail('邀请无效')
    if (op === 'entry') return null
  }
  if (op === 'peek' || op === 'stats') {
    if (!validKey(id) || !Number.isSafeInteger(body.number) || body.number < 1 ||
        op === 'stats' && (!Number.isInteger(body.seat) || body.seat < 0 || body.seat > 7)) fail('牌桌信息无效')
    return null
  }
  if (edition !== undefined && edition !== 2 && edition !== 3) fail('请更新后重新进入牌桌')
  if ((op !== 'state' || key !== undefined) && !validKey(key)) fail('操作编号无效，请核对牌桌')
  switch (op) {
    case 'state':
      if (body.resolve !== undefined && (body.resolve !== true || !validKey(key))) fail('核对编号无效')
      return null
    case 'create':
      if (mode !== 'friends' && mode !== 'solo') fail('请选择好友桌或单人练习')
      if (body.endsAt !== undefined && (!Number.isSafeInteger(body.endsAt) || body.friendBuyIn === undefined))
        fail('好友桌结束时间无效')
      if (body.friendBuyIn !== undefined) {
        if (mode !== 'friends' || edition !== 3 || body.turnSeconds !== turnSeconds || body.buyIn !== undefined)
          fail('请更新后重新进入好友桌')
        return JSON.stringify([op,mode,edition,turnSeconds,friendAmount(body.friendBuyIn),
          ...(body.endsAt === undefined ? [] : [body.endsAt])])
      }
      if (body.buyIn !== undefined) {
        if (mode !== 'solo' || edition !== 3 || body.turnSeconds !== turnSeconds ||
            !Number.isSafeInteger(body.buyIn) || body.buyIn < lot || body.buyIn > cashLimit || body.buyIn % lot)
          fail('单人练习每手 1000 积分，可买入 1 至 10 手')
        return JSON.stringify([op,mode,edition,turnSeconds,body.buyIn])
      }
      // This is a fixed ruleset marker, not a user-configurable clock.
      if (body.turnSeconds !== undefined) {
        if (edition !== 3 || body.turnSeconds !== turnSeconds) fail('请更新后重新进入牌桌')
        return JSON.stringify([op, mode, edition, turnSeconds])
      }
      return JSON.stringify(edition ? [op, mode, edition] : [op, mode])
    case 'join':
      if (code.length === 1 && (!invite || edition !== 3)) fail('请重新选择好友桌',409)
      if (body.friendBuyIn !== undefined)
        return JSON.stringify([op,code,invite,edition,friendAmount(body.friendBuyIn)])
      return JSON.stringify(edition ? [op, code, invite, edition] : [op, code, invite])
    case 'ante': case 'postStraddle': case 'away': case 'awayNext': case 'watch': case 'sit':
    case 'react': case 'report': case 'mute':
    case 'straddle': case 'shareStats': case 'topup': case 'show':
    case 'fastNext': case 'start': case 'act': case 'next': case 'restart': case 'leave':
      if (!validKey(id) || !Number.isSafeInteger(version) || version < 1) fail('牌桌信息无效，请核对牌桌')
      if (['react','report','mute'].includes(op)) return socialSignature(body)
      if (['straddle','ante','postStraddle','away','awayNext','shareStats'].includes(op)) {
        if (typeof body.enabled !== 'boolean') fail('请选择开启或关闭')
        if (op === 'awayNext' && body.number !== undefined) {
          if (!Number.isSafeInteger(body.number) || body.number < 1) fail('手数无效，请核对牌桌')
          return JSON.stringify([op,id,version,body.enabled,body.number])
        }
        return JSON.stringify([op, id, version, body.enabled])
      }
      if (op === 'fastNext') {
        if (!Number.isSafeInteger(body.number) || body.number < 1) fail('手数无效')
        return JSON.stringify([op,id,version,body.number])
      }
      if (op === 'topup') {
        if (!Number.isSafeInteger(body.amount) || body.amount <= 0 || body.amount > cashLimit) fail('补入金额无效')
        return JSON.stringify([op, id, version, body.amount])
      }
      if (op === 'sit' && body.friendBuyIn !== undefined)
        return JSON.stringify([op,id,version,friendAmount(body.friendBuyIn)])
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

function signedIn(p, person) {
  return !p.departed && p.person === person
}

function seatOf(room, person) {
  const seat = room.players.findIndex(p => signedIn(p, person))
  if (seat < 0) fail('你不在本手座位上', 403)
  return seat
}

function canLeave(room, seat) {
  return room.mode === 'solo' || room.phase !== 'playing' || room.hand.folded[seat]
}

function canShow(room, seat) {
  const h = room.hand
  return !!(h?.result && !h.result.showdown && room.shown == null && h.holes[seat].length === 2 &&
    !h.folded[seat] && h.result.pots.some(p => !p.refund && p.winners.includes(seat)))
}

function canPeek(room, seat) {
  const h = room.hand
  return !!(h?.result && !h.result.showdown && h.board.length < 5 && h.holes[seat].length === 2)
}

function friendInvested(p) {
  // Six-digit tables store credited top-ups separately from the initial 200.
  return p.invested ?? buyIn + (p.added || 0)
}

function publicSeat(p, edition) {
  const { name, avatar, bot, model, departed, ready, total } = p
  const base = { name, avatar, bot, model, departed, ready, total }
  if (edition >= 2) Object.assign(base, { added:p.added || 0, pending:p.pending || 0,
    shareStats:p.shareStats === true, ...(p.balance != null ? { balance:p.balance } : {}) })
  if (p.invested != null) base.invested = p.invested
  if (edition === 3) Object.assign(base, {place:p.place, awayUntil:p.awayUntil || 0})
  return base
}

function view(room, person, stamp, social, seatBlock) {
  if (!room) return null
  const { id, code, mode, version, phase, host, number, hand, deadline, edition, straddle } = room
  const base = { id, code, mode, version, number }
  const v3 = edition === 3
  if (room.cash) base.cash = true
  if (room.funded) base.funded = true
  if (automatic(room)) Object.assign(base,{autoDeal:true, nextDealAt:room.nextDealAt ?? null})
  if (room.endsAt) {
    base.endsAt = room.endsAt
    base.closing = closing(room,stamp)
    if (base.closing) base.nextDealAt = null
  }
  if (room.wholePoints === true) base.wholePoints = true
  if (room.turnSeconds === turnSeconds) base.turnSeconds = turnSeconds
  if (v3) Object.assign(base,{ante:room.ante, postStraddle:room.postStraddle, canAwayNext:false, awayNext:false})
  const queued = room.queue?.findIndex(p => p.person === person) ?? -1
  if (phase === 'ended') {
    const roster = [...room.players.filter(p=>!p.departed),...room.queue]
    const players = roster.map(p=>{
      const invested = friendInvested(p)
      return {...publicSeat(p,edition),invested,balance:invested+p.total}
    })
    const cards=hand?spectator(hand).holes:[]
    return {...base,edition,phase,players,watching:room.watchers.includes(person),me:roster.findIndex(p=>p.person===person),
      hand:null,options:null,deadline:null,canLeave:true,finalBoard:hand?.board ?? [],
      finalCards:roster.map(p=>p.person===person?hand?.holes[room.players.indexOf(p)] ?? []:cards[room.players.indexOf(p)] ?? []),
      finalChanges:roster.map(p=>hand?.result?.net[room.players.indexOf(p)] ?? 0)}
  }
  if (queued >= 0) {
    // Reservations never borrow an occupied seat, even after its owner folds
    // and leaves. No perspective, private cards or current actions go to them.
    const active = room.players.filter(p => !p.departed)
    const roster = [...active, ...room.queue].map((p,i) => ({...publicSeat(p,edition), waiting:i >= active.length}))
    return { ...base, edition, straddle, phase:'queued', me:active.length+queued, host:active.indexOf(room.players[host]),
      players:roster, hand:null, canLeave:true, deadline:null, options:null }
  }
  const watching = v3 && room.watchers.includes(person)
  const me = watching ? -1 : seatOf(room, person)
  const players = room.players.map((p,i) => {
    const seat = publicSeat(p,edition)
    if (base.autoDeal) Object.assign(seat,{missedHands:p.missedHands || 0,autoAway:!!p.autoAway,
      invested:friendInvested(p)})
    if (room.cash) seat.invested = cashInvested(room,i)
    if (v3) seat.waiting = waitingForCards(room,i)
    return seat
  })
  const dealt = !v3 || participated(room,me)
  const result = { ...base, phase, me, host, players, deadline,
    hand:hand && (dealt ? perspective(hand, me) : spectator(hand)),
    options:dealt && hand?.actor === me ? options(hand) : null,
    canLeave:watching || canLeave(room, me) }
  if (edition >= 2) {
    Object.assign(result, { edition, straddle, canShow:dealt && canShow(room,me), canPeek:dealt && canPeek(room,me),
      queue:room.queue.map(p => ({name:p.name, avatar:p.avatar, balance:p.balance, ...(v3 ? {place:p.place} : {})})) })
    if (result.options) result.actionVersion = room.actionVersion ?? version
    const mine = players[me]
    if (v3) {
      result.canAwayNext = !base.closing && canPauseNext(room,me)
      result.awayNext = result.canAwayNext && room.players[me].pauseHand === number
    }
    if (room.cash) result.topUpMax = cashRoomLeft(room,me)
    if (room.funded) result.topUpMax = 0
    if (!base.closing && hand && mode === 'friends' && mine && !mine.awayUntil && !mine.pending && !mine.ready && !result.awayNext) {
      result.topUpMax = room.funded ? cashRoomLeft(room,me) : Math.max(0,topUpLimit-chips(room,me))
    }
    if (hand?.result && room.shown != null) {
      result.hand.shown = room.shown
      result.hand.holes[room.shown] = hand.holes[room.shown].slice()
    }
    if (v3) {
      if (watching) result.sitBlocked = base.closing ? '本桌即将结束' : seatBlock(room,person) || ''
      Object.assign(result, {
        watching, canSit:watching && !base.closing && !result.sitBlocked, waitingSeat:waitingForCards(room,me),
        canAway:!watching && canPause(room,me), canWatch:!watching && canWatch(room,me),
        canRestart:!base.autoDeal && !room.funded && !room.cash && phase === 'finished' && !!mine && !mine.awayUntil && eligible(room,true).length >= 2,
        price:dealt ? callPrice(hand,me) : 0
      })
      if (dealt && mode === 'friends') result.social = social.view(room,person,stamp)
    }
  }
  return result
}

function inspect(room, person, body, stats) {
  if (!room || !(room.edition >= 2) || !room.hand || room.id !== body.id || room.number !== body.number) {
    fail('牌局已更新，请查看当前手牌',409)
  }
  const me = seatOf(room,person)
  if (room.edition === 3 && !participated(room,me)) fail('本手未在座，无法查看',403)
  if (body.op === 'peek') {
    if (!canPeek(room,me)) fail('这手不能发发看',403)
    // Only the next street of the original deck is requested. No room
    // mutation, public event, action entry or bot input is produced.
    return {peek:room.hand.runout.slice(0,room.hand.board.length ? 1 : 3)}
  }
  if (!room.players[body.seat] || room.players[body.seat].departed) fail('玩家已离桌',409)
  if (room.edition === 3 && !participated(room,body.seat)) fail('该玩家本手未在座',409)
  return {profile:stats.profile(room,body.seat,me)}
}

function eligible(room, restart) {
  return room.players.filter((p, seat) => !p.departed && !p.awayUntil && (restart || chips(room,seat) > 0 || p.pending > 0))
}

function activeCount(room) {
  return eligible(room,false).length + (room.queue?.length || 0)
}

function waitForVotes(room) {
  room.phase = room.mode === 'friends' && activeCount(room) < 2 ? 'finished' : 'settled'
  room.voteVersion = room.version
  for (const p of room.players) p.ready = false
}

// Called exactly once per deal/action, including a deal settled by the blinds.
function afterMove(room, stamp, { dealing = false, visibleAt = stamp } = {}) {
  const { hand, players } = room
  room.deadline = null
  room.botAt = null
  if (room.edition >= 2) room.actionVersion = room.version
  if (hand.result) {
    players.forEach((p, i) => {
      p.total += hand.result.net[i]
      if (automatic(room)) noteParticipation(hand,i,p,stamp)
      // When catching up, stamp is the actual timeout that settled the hand.
      // Losing the last chip leaves the player present for a top-up or restart.
      if (p.pauseHand === room.number && !p.departed && hand.stacks[i] > 0) p.awayUntil = stamp + awayMs
      delete p.pauseHand
    })
    waitForVotes(room)
    if (room.cash && players.filter((_,i) => cashContender(room,i)).length < 2) {
      room.phase = 'finished'
    }
  } else if (room.turnSeconds === turnSeconds) {
    if (players[hand.actor].bot) {
      room.botAt = visibleAt + botDelay(hand, dealing)
    } else room.deadline = stamp + turnSeconds * 1000
  } else if (room.mode === 'friends') {
    room.deadline = stamp + legacyTurnMs
  } else if (players[hand.actor].bot) {
    room.botAt = stamp + (hand.folded[0] ? 100 : 380)
  }
}

function begin(room, stamp) {
  delete room.nextDealAt
  const reset = (room.mode === 'solo' && !room.cash) || !room.hand || room.phase === 'finished'
  const v3 = room.edition === 3
  if (room.cash) room.players.forEach((p,i) => { p.invested = cashInvested(room,i) })
  const {previousBig, previousButton, posts} = v3 ? arrangeSeats(room,reset) : {
    previousBig:room.hand?.bb, previousButton:room.hand?.button ?? (room.mode === 'solo' ? 4 : -1), posts:[]
  }
  if (!v3) {
    // Older rooms use the array index as the permanent place.
    for (const newcomer of room.queue || []) {
      const vacant = room.players.findIndex(p => p.departed)
      const seat = vacant < 0 ? room.players.length : vacant
      room.players[seat] = newcomer
      posts.push(seat)
    }
  }
  if (room.edition >= 2) {
    room.queue = []
    delete room.shown
  }
  const stacks = room.players.map((p,i) => {
    if (p.departed || p.awayUntil) return 0
    const base = p.balance ?? (reset ? buyIn : room.hand.stacks[i])
    const available = room.cash && p.bot && !base ? cashRoomLeft(room,i) : 0
    const extra = available ? botBuyIn(available) : p.pending || 0
    if (p.balance != null) delete p.balance
    if (extra) {
      if (room.cash || room.funded) p.invested += extra
      p.added = (p.added || 0) + extra
      p.pending = 0
    }
    return base + extra
  })
  // Move the big blind clockwise from its previous physical place. A
  // heads-up button is also the small blind. Restarts advance the button.
  const live = stacks.flatMap((amount,i) => amount ? [i] : [])
  if (live.length < 2) fail('等待至少一位朋友入座',409)
  const anchor = reset ? previousButton : previousBig
  const next = live.findIndex(i => (v3 ? room.players[i].place : i) > anchor)
  const offset = reset ? 0 : live.length === 2 ? 1 : 2
  const button = live[((next < 0 ? 0 : next) + live.length - offset) % live.length]
  room.hand = deal(stacks, button, {
    cash:room.cash === true,
    straddle:room.straddle === true, posts, freeFold:room.edition >= 2,
    ante:v3 && room.ante, postStraddle:v3 && room.postStraddle, wholePoints:room.wholePoints === true
  })
  room.number++
  room.phase = 'playing'
  room.voteVersion = null
  for (const player of room.players) {
    player.ready = false
    delete player.pauseHand
    if (player.bot) player.model = player.assigned
  }
  afterMove(room, stamp, { dealing:true })
}

function advanceVotes(room, stamp) {
  if (room.edition === 3) {
    if (!room.hand?.result) return
    // Swapping between a normal continuation and a reset changes what the
    // vote means. Revoke those votes, but keep votes across unrelated updates.
    if ((activeCount(room) < 2) !== (room.phase === 'finished')) waitForVotes(room)
    if (automatic(room)) return
    if (room.phase === 'finished' && (room.funded || eligible(room,true).length < 2)) return
  }
  const voters = eligible(room, room.phase === 'finished')
  if (voters.length + (room.queue?.length || 0) < 2) waitForVotes(room)
  else if (voters.every(p => p.ready)) begin(room, stamp)
}

function catchUp(room, stamp, persist) {
  // Each clock starts at the actual expiry of the previous one. Closing the
  // app cannot reset a deadline or suspend an entire table for the next poll.
  while (room.deadline !== null && room.deadline <= stamp) {
    const { hand, deadline } = room
    timeout(hand)
    room.version++
    afterMove(room, deadline, { visibleAt:stamp })
    // Recording the settlement can deal a new hand to waiting players.
    // Start that clock at the settlement as well and catch up any missed turns.
    if (room.deadline === null || room.deadline > stamp) persist(room,deadline)
  }
}

function leave(room, seat, stamp) {
  if (!canLeave(room, seat)) fail('本手还有牌，弃牌或结算后才能退出', 409)
  if (room.mode === 'solo') return null
  const host = room.players[room.host]
  if (room.phase === 'waiting') room.players.splice(seat, 1)
  else {
    const p = room.players[seat]
    if (room.edition >= 2) Object.assign(p, {statPerson:p.person, pending:0, shareStats:false})
    if (room.edition === 3) {
      delete p.awayUntil
      delete p.pauseHand
    }
    Object.assign(p, { person:null, departed:true, ready:false })
  }
  room.host = host.departed ? -1 : room.players.indexOf(host)
  if (room.host < 0) room.host = room.players.findIndex(p => !p.departed)
  if (room.host < 0) {
    if (!room.queue?.length) return null
    room.players = room.queue
    room.queue = []
    room.host = 0
    room.phase = 'waiting'
    room.hand = null
    room.voteVersion = null
    return room
  }
  if (room.phase === 'settled' || room.phase === 'finished') advanceVotes(room, stamp)
  return room
}

function change(room, person, body, stamp, social) {
  if (!room || room.id !== body.id) fail('当前牌桌已改变，请核对牌桌', 409)
  const { op, version } = body
  if (closing(room,stamp) && ['start','topup','awayNext'].includes(op)) fail('本桌即将结束，不能再申请下一手操作',409)
  const queued = room.queue?.findIndex(p => p.person === person) ?? -1
  if (queued >= 0) {
    if (op !== 'leave' || version !== room.version) fail('还在等下一手，请核对牌桌',409)
    room.queue.splice(queued,1)
    room.version++
    if (room.phase === 'settled') advanceVotes(room,stamp)
    return room
  }
  const seat = seatOf(room, person)
  const player = room.players[seat]
  // Independent votes may have been sent from the same snapshot. The floor
  // moves for every settlement or change from "next" to "restart".
  const vote = op === 'next' || op === 'restart'
  // Lobby changes, queued chips and sharing preferences cannot invalidate a
  // live decision in the last millisecond. Every actual move advances the floor.
  const first = vote && room.voteVersion !== null ? Math.max(room.voteVersion,player.voteSince || 0) :
    op === 'act' && room.edition >= 2 ? room.actionVersion ?? room.version : room.version
  if (version < first || version > room.version) fail('牌桌已更新，请核对牌桌', 409)
  // An older client may still send its ready message. It cannot move the timer.
  if (automatic(room) && vote) {
    if (op === 'next' && room.phase === 'settled') return room
    fail('本桌自动发牌，请等至少两人有筹码在座',409)
  }
  if (player.awayUntil && !['leave','watch','away'].includes(op)) fail('请先回到牌桌',409)
  if (['react','report','mute'].includes(op)) {
    if (room.edition !== 3 || room.mode !== 'friends' || !participated(room,seat)) fail('只有本手在座玩家可以互动',403)
    social.apply(room,person,body,stamp)
    room.version++
    return room
  }
  room.version++
  if (op === 'leave') return leave(room, seat, stamp)
  if (['straddle','topup','show','shareStats'].includes(op) && !(room.edition >= 2)) fail('此桌沿用原规则，请新开一桌',409)
  if (['ante','postStraddle','away','awayNext','watch','sit'].includes(op) && room.edition !== 3) fail('此桌沿用原规则，请新开一桌',409)
  if (op === 'sit') fail('仅围观者可重新入座',403)
  if (op === 'watch') {
    if (!canWatch(room,seat)) fail('弃牌或结算后，桌上还有朋友才能站起围观',409)
    room.watchers.push(person)
    return leave(room,seat,stamp)
  }
  if (op === 'awayNext') {
    if (!canPauseNext(room,seat) || body.enabled === (player.pauseHand === room.number) ||
        (body.number !== undefined && body.number !== room.number)) fail('本手已更新，请核对暂离设置',409)
    if (body.enabled) player.pauseHand = room.number
    else delete player.pauseHand
  } else if (op === 'away') {
    if (body.enabled ? !canPause(room,seat) : !player.awayUntil) fail('当前不能暂离或回桌，请核对牌桌',409)
    player.awayUntil = body.enabled ? stamp + awayMs : 0
    if (!body.enabled && automatic(room)) {
      player.missedHands = 0
      delete player.autoAway
    }
    player.ready = false
    player.voteSince = room.version
    advanceVotes(room,stamp)
  } else if (['straddle','ante','postStraddle'].includes(op)) {
    if (seat !== room.host || room.mode === 'friends' && room.phase !== 'waiting') fail('只有房主能在开局前设置盲注或前注',403)
    if (room.cash && op !== 'ante') fail('单人练习固定为 5/10/20 三盲')
    room[op] = body.enabled
  } else if (op === 'topup' && (room.cash || room.funded)) {
    if (room.funded && (!room.hand || player.ready || player.pauseHand === room.number)) fail('当前不能再补入',409)
    if (body.amount % lot) fail('按每手 1000 积分补入')
    if (body.amount > cashRoomLeft(room,seat)) fail('本手只能申请一次，本桌含首次买入累计最多 10000 积分',409)
    player.pending = body.amount
    if (room.funded) {
      player.voteSince = room.version
      if (room.phase === 'finished' && activeCount(room) >= 2) waitForVotes(room)
    } else room.voteVersion = room.version
  } else if (op === 'topup') {
    if (!room.hand || room.mode !== 'friends' || player.ready || player.pending || player.pauseHand === room.number) fail('当前不能再补入',409)
    if (chips(room,seat)+body.amount > topUpLimit) fail('按当前余量最多补到 200 BB')
    player.pending = body.amount
    if (room.phase === 'finished' && activeCount(room) >= 2) waitForVotes(room)
  } else if (op === 'shareStats') {
    if (!room.hand || room.mode !== 'friends') fail('请在好友牌桌内设置',409)
    player.shareStats = body.enabled
  } else if (op === 'show') {
    if (!canShow(room,seat)) fail('只有本手未被跟注的赢家可以亮牌',403)
    room.shown = seat
  } else if (op === 'start') {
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
    if (room.funded && restart) fail('请补入筹码或邀请朋友加入',409)
    if (room.cash && restart) fail('本桌已结束，请离桌后重新买入',409)
    if (room.cash && !chips(room,seat) && !player.pending && cashRoomLeft(room,seat)) fail('筹码已用完，请先买入',409)
    if (room.mode === 'solo') begin(room, stamp)
    else {
      if (restart && eligible(room, true).length < 2) fail('等待至少一位朋友入座', 409)
      if (!restart && !chips(room,seat) && !player.pending) fail('筹码用完，可退出或等本场结束', 409)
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
    CREATE TABLE IF NOT EXISTS poker_balances(
      room TEXT NOT NULL REFERENCES poker_rooms(id) ON DELETE CASCADE,
      person TEXT NOT NULL, chips INTEGER NOT NULL, net INTEGER NOT NULL,
      added INTEGER NOT NULL, counts TEXT NOT NULL, PRIMARY KEY(room,person)
    ) WITHOUT ROWID;
  `)
  const stats = createStats(db)
  const social = createSocial(db)
  const balance = db.prepare('SELECT chips,net,added,counts FROM poker_balances WHERE room=? AND person=?')
  const remember = db.prepare('INSERT OR REPLACE INTO poker_balances VALUES(?,?,?,?,?,?)')
  const current = db.prepare('SELECT data FROM poker_seats JOIN poker_rooms ON room=id WHERE person=?')
  const invitation = db.prepare('SELECT data FROM poker_rooms WHERE code=?')
  const save = db.prepare(`INSERT INTO poker_rooms(id,code,touched,data) VALUES(?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET code=excluded.code,touched=excluded.touched,data=excluded.data,bot_key=NULL,bot_until=NULL`)
  const touch = db.prepare('UPDATE poker_rooms SET touched=? WHERE id=? AND touched<>?')
  const sit = db.prepare('INSERT INTO poker_seats VALUES(?,?)')
  const remove = db.prepare('DELETE FROM poker_seats WHERE person=? AND room=?')
  const closeTable = db.prepare('DELETE FROM poker_rooms WHERE id=?')
  const expire = db.prepare(`DELETE FROM poker_rooms WHERE touched<=?
    AND coalesce(json_extract(data,'$.endsAt'),0)<=?`)
  const hasMembers = db.prepare('SELECT 1 FROM poker_seats WHERE room=? LIMIT 1')
  const releaseNumbers = db.prepare(`UPDATE poker_rooms SET code=NULL WHERE code IS NOT NULL
    AND json_extract(data,'$.endsAt')<=? AND json_extract(data,'$.phase')!='playing'`)
  // Never send account identifiers. Include departed players in the table total
  // without double-counting anyone who has returned or reserved a seat.
  const former = db.prepare(`SELECT coalesce(sum(chips-net),0) AS invested,coalesce(sum(net),0) AS net
    FROM poker_balances WHERE room=? AND person NOT IN (SELECT value FROM json_each(?))`)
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
    const settled = room.edition >= 2 && room.hand?.result && !room.hand.statsSettled
    if (settled) stats.settle(room)
    if (room.endsAt && stamp >= room.endsAt && room.phase !== 'playing') {
      room.phase = 'ended'
      for (const player of room.players) {
        player.pending = 0
        player.awayUntil = 0
        delete player.pauseHand
      }
    }
    if (automatic(room)) scheduleDeal(room,stamp)
    save.run(room.id, room.phase === 'ended' ? null : room.code || null, stamp, JSON.stringify(room))
    if (settled && room.mode === 'friends') {
      room.players.forEach((p,i) => {
        if (!room.hand.holes[i].length) return
        remember.run(room.id,p.statPerson ?? p.person,room.hand.stacks[i],p.total,p.added || 0,JSON.stringify(p.stats))
      })
      // Everyone can opt out of the same hand. Two reservations already
      // suffice for the next deal once the old ledger is recorded in this
      // transaction. begin consumes the entire queue, so this runs at most once.
      if (!automatic(room) && room.edition === 3 && room.queue.length >= 2 && !eligible(room,false).length) {
        begin(room,stamp)
        persist(room,stamp)
      }
    }
  }

  function create(me, body, stamp) {
    const { mode, edition } = body
    // 新桌统一按整分，不依赖客户端声明的版本。已存桌仍沿用建桌规则。
    const room = {
      wholePoints: true,
      id: randomUUID(), code: '', mode, version: 1, phase: 'waiting', host: 0, number: 0,
      players: [human(me)], hand: null, deadline: null, botAt: null, voteVersion: null
    }
    if (edition >= 2) Object.assign(room, {edition, straddle:mode === 'friends', queue:[]})
    if (edition === 3) {
      Object.assign(room,{ante:mode === 'friends', postStraddle:true, watchers:[]})
      if (body.turnSeconds === turnSeconds) room.turnSeconds = turnSeconds
      room.players[0].place = 0
    }
    if (mode === 'friends') {
      if (body.endsAt !== undefined && (!Number.isSafeInteger(body.endsAt) || body.friendBuyIn === undefined))
        fail('好友桌结束时间无效')
      if (body.friendBuyIn !== undefined) {
        if (body.endsAt !== undefined) {
          if (body.endsAt <= stamp) fail('结束时间已过，请重新选择')
          room.endsAt = body.endsAt
        }
        releaseNumbers.run(stamp)
        const free = [...'123456789'].filter(code => !invitation.get(code))
        if (!free.length) fail('1 到 9 房号已满，请稍后再试',409)
        room.code = free[randomInt(free.length)]
        room.funded = true
        Object.assign(room.players[0], {balance:body.friendBuyIn,invested:body.friendBuyIn})
        return room
      }
      for (let i = 0; i < 32; i++) {
        room.code = String(randomInt(100000, 1000000))
        if (!invitation.get(room.code)) return room
      }
      fail('暂时没有空房号，请稍后再试', 503)
    }
    if (body.buyIn !== undefined) {
      room.cash = true
      room.straddle = true
      room.players[0].balance = body.buyIn
    }
    if (!room.cash && bots.cashOnly) fail('请更新小程序后选择买入手数',409)
    const roster = bots.roster(!!room.cash)
    if (roster.length !== 7 || room.cash && roster.some(p=>p.model !== 'z4t')) fail('陪练暂时不可用', 503)
    for (const { name, model } of roster) {
      room.players.push({ name, avatar: '', bot: true, assigned: model, model, departed: false, ready: false,
        total: 0, ...(room.cash ? {balance:botBuyIn()} : {}), ...(edition === 3 ? {place:room.players.length} : {}) })
    }
    begin(room, stamp)
    return room
  }

  // A poll, a join or a returning player can be the first caller after a
  // timeout. Finish the ledger before admitting anyone or discarding a seat.
  function refresh(room, stamp, viewer) {
    catchUp(room,stamp,persist)
    // No new cards after the deadline. An in-flight decision still gets its
    // original clock and is settled by the ordinary action/timeout path.
    if (room.endsAt && stamp >= room.endsAt && room.phase !== 'playing') {
      if (room.phase !== 'ended') {
        room.version++
        persist(room,stamp)
      }
      return room
    }
    const expired = room.players.filter(p => p.awayUntil && p.awayUntil <= stamp).map(p => p.person)
    if (expired.length) {
      for (const person of expired) {
        remove.run(person,room.id)
        room.version++
        if (!leave(room,seatOf(room,person),stamp)) {
          closeTable.run(room.id)
          return null
        }
      }
      persist(room,stamp)
      if (expired.includes(viewer)) return null
    }
    if (automatic(room) && room.phase === 'settled') {
      if (room.nextDealAt == null) {
        // Resume a previously saved vote-based table with a full intermission.
        room.version++
        for (const player of room.players) player.ready = false
        persist(room,stamp)
      } else if (stamp >= room.nextDealAt) {
        // Refresh runs inside BEGIN IMMEDIATE. The first observer deals once,
        // with a full turn clock, even if nobody polled during the break.
        room.version++
        begin(room,stamp)
        persist(room,stamp)
      }
    }
    if (viewer) touch.run(stamp,room.id,stamp)
    return room
  }

  function seatBlock(room,person,saved = balance.get(room.id,person)) {
    if (room.phase === 'playing' && room.players.some((p,i) =>
      p.statPerson === person && room.hand.holes[i].length)) return '请等本手结算后再回桌'
    if (saved && !saved.chips && (!room.funded || -saved.net >= cashLimit)) return '本桌筹码已用完，请另开一桌'
    const occupied = room.players.filter(p => !p.departed).length + (room.queue?.length || 0)
    if (occupied >= 8) return '这桌已经坐满'
    return null
  }

  // Settled chips minus net is the total actually brought to this table.
  // Reserve the first buy-in before a first hand, too, so cancelling a
  // reservation and returning cannot give the same account a second budget.
  function reserve(room,p) {
    remember.run(room.id,p.person,p.balance,p.total,p.added || 0,JSON.stringify(p.stats ?? null))
  }

  function admit(room,me,stamp,amount) {
    const saved = balance.get(room.id,me.id) ?? null
    if (closing(room,stamp)) fail('本桌即将结束，不能再加入',409)
    const reason = seatBlock(room,me.id,saved)
    if (reason) fail(reason,409)
    const guest = human(me)
    if (room.edition === 3) {
      guest.place = vacantPlace(room)
      if (room.number > 0) guest.post = true
    }
    if (amount !== undefined && !room.funded) fail('此桌沿用原规则，请重新加入',409)
    if (room.edition >= 2 && (room.number > 0 || room.funded)) {
      Object.assign(guest,{balance:saved?.chips ?? buyIn, total:saved?.net ?? 0,
        added:saved?.added ?? 0, stats:saved ? JSON.parse(saved.counts) : undefined})
    }
    if (room.funded) {
      const invested = saved ? saved.chips - saved.net : 0
      if (saved?.chips) {
        if (amount !== undefined) fail('请按原余额回桌',409)
      } else {
        if (invested + friendAmount(amount) > cashLimit) fail('本桌含首次买入累计最多 10000 积分',409)
        guest.balance = amount
        if (saved) guest.added += amount
        reserve(room,guest)
      }
      guest.invested = guest.balance - guest.total
    }
    room.version++
    if (room.phase === 'waiting') room.players.push(guest)
    else {
      room.queue.push(guest)
      if (room.edition === 3) advanceVotes(room,stamp)
      else if (room.phase === 'finished' && activeCount(room) >= 2) waitForVotes(room)
    }
  }

  function requireEdition(room, edition) {
    if (room.edition >= 2 && !(edition >= room.edition)) fail('请更新微信小程序后加入这张桌',409)
  }

  function write(me, body, room, stamp) {
    const { op, code, invite } = body
    if (room?.phase === 'ended') {
      if (op !== 'leave' || body.id !== room.id || body.version !== room.version) fail('本桌已结束，请查看结算',409)
      remove.run(me.id,room.id)
      if (!hasMembers.get(room.id)) closeTable.run(room.id)
      return null
    }
    if (op === 'create' || op === 'join') {
      if (room) {
        if (op === 'join' && room.code === code && (!invite || invite === room.id)) {
          requireEdition(room,body.edition)
          return room
        }
        fail('你已入座，请先退出当前牌桌', 409)
      }
      if (op === 'create') room = create(me, body, stamp)
      else {
        const found = invitation.get(code)
        if (!found) fail('房间不存在或已过期', 404)
        room = JSON.parse(found.data)
        if (invite && room.id !== invite) fail('原邀请已失效，请找房主重新邀请', 409)
        requireEdition(room,body.edition)
        if (!room.edition && room.phase !== 'waiting') fail('已经开局，不能再加入',409)
        room = refresh(room,stamp)
        if (!room) fail('房间不存在或已过期',404)
        admit(room,me,stamp,body.friendBuyIn)
      }
      persist(room, stamp)
      if (op === 'create' && room.funded) reserve(room,room.players[0])
      sit.run(me.id, room.id)
    } else if (room?.watchers?.includes(me.id)) {
      if (body.id !== room.id || body.version !== room.version) fail('牌桌已更新，请核对牌桌',409)
      if (op !== 'sit' && op !== 'leave') fail('围观时不能操作牌局',403)
      room.watchers.splice(room.watchers.indexOf(me.id),1)
      if (op === 'sit') admit(room,me,stamp,body.friendBuyIn)
      else {
        remove.run(me.id,room.id)
        room.version++
      }
      persist(room,stamp)
    } else {
      const changed = change(room, me.id, body, stamp, social)
      if (op === 'leave') remove.run(me.id,room.id)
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
        expire.run(stamp - idleMs,stamp - idleMs)
        const row = claimed.get(id, token, stamp)
        if (!row) return
        const fresh = JSON.parse(row.data)
        if (fresh.version !== version || fresh.hand.actor !== seat) return
        if (!move || (move.model !== model && (fresh.cash || move.model !== 'honest'))) fail('陪练暂时不可用', 503)
        act(fresh.hand, seat, { action: move.action, raiseTo: move.raiseTo }, { bot:true })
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
    // A normal poll advances at most one seat. Fast-forward uses the same
    // claim and commits each decision, without holding the DB during inference.
    function takeTurn(room,stamp) {
      const active = pending.get(room.id)
      if (active && active.until > stamp && active.version === room.version) return { active }
      const token = randomUUID(), until = stamp + botClaimMs
      if (claim.run(token, until, room.id, stamp).changes) return { job: room, token, until }
    }
    const read = allowStep => transact(() => {
      const stamp = now()
      expire.run(stamp - idleMs,stamp - idleMs)
      if (op === 'entry') {
        const found = invitation.get(body.code)
        if (!found) fail('房间不存在或已过期',404)
        const target = JSON.parse(found.data)
        if (!target.funded || body.invite && body.invite !== target.id) fail('原邀请已失效，请找房主重新邀请',409)
        if (closing(target,stamp)) fail('本桌即将结束，不能再加入',409)
        const saved = balance.get(target.id,me.id)
        const reason = seatBlock(target,me.id,saved)
        if (reason) fail(reason,409)
        return {reply:{entry:{id:target.id,code:target.code,...(target.endsAt?{endsAt:target.endsAt}:{}),balance:saved?.chips ?? 0,
          invested:saved ? saved.chips-saved.net : 0}}}
      }
      const row = current.get(me.id)
      let room = row ? JSON.parse(row.data) : null
      if (room?.cash && op === 'state' && body.cashVersion !== 1) fail('请更新小程序后继续三盲练习',409)
      // 和非整数编码一样，非法金额不触发刷新或推进。跨桌旧回执仍按原签名核对。
      if (room?.wholePoints === true && room.id === body.id) {
        if (op === 'topup' && body.amount % point) fail('补入积分必须是整数')
        if (op === 'act' && body.action === 'raise' && body.raiseTo % point) fail('下注积分必须是整数')
      }
      const late = op === 'act' && room?.id === body.id && room.deadline !== null && room.deadline <= stamp
      if (room) room = refresh(room,stamp,me.id)
      if (op === 'peek' || op === 'stats') return {reply:inspect(room,me.id,body,stats)}
      const prior = key && receipt.get(me.id, key)
      if (op !== 'state') {
        // Commit the server's timeout before rejecting a closed key or late
        // action. A retry of an accepted command still returns current state.
        if (prior) {
          if (prior.command !== signature) return { conflict:'操作编号已使用，请核对牌桌' }
        } else if (late) {
          return { conflict:'行动已超时，请核对牌桌' }
        } else {
          if (op === 'fastNext') {
            // Bot moves may have raced the tap. Never follow them past this
            // particular folded hand, even when the receipt is retried.
            if (!room?.cash || room.mode !== 'solo' || room.id !== body.id || room.number !== body.number ||
                body.version > room.version || !signedIn(room.players[0],me.id) ||
                !participated(room,0) || !room.hand.folded[0]) return { conflict:'只能在本手弃牌后快进' }
            if (room.phase === 'playing') {
              if (!room.players[room.hand.actor]?.bot) return { conflict:'请核对当前行动座位' }
              return takeTurn(room,stamp) || { conflict:'陪练正在行动，请稍后再试' }
            }
            if (room.phase === 'settled') room = write(me,{op:'next',id:room.id,version:room.version},room,stamp)
          } else room = write(me, body, room, stamp)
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
        const turn = takeTurn(room,stamp)
        if (turn) return turn
      }
      const reply = { room: view(room,me.id,stamp,social,seatBlock), serverTime: stamp }
      if (reply.room?.autoDeal) {
        const roster = [...room.players.filter(p=>!p.departed),...room.queue]
        const past = former.get(room.id,JSON.stringify(roster.map(p=>p.person)))
        reply.room.tableBuyIn = roster.reduce((n,p)=>n+friendInvested(p),past.invested)
        reply.room.formerNet = past.net
      }
      if (op === 'state' && key !== undefined) reply.accepted = Boolean(prior?.command)
      return { reply }
    })

    for (;;) {
      const result = read(true)
      if (result.conflict) fail(result.conflict, 409)
      if (result.reply) return result.reply
      const { job, token, until } = result
      if (job) {
        const promise = step(job, token).finally(() => {
          if (pending.get(job.id)?.token === token) pending.delete(job.id)
        })
        pending.set(job.id, { token, until, version: job.version, promise })
        await promise
      } else await result.active.promise
      if (op !== 'fastNext') return read(false).reply
      if (closed) fail('牌桌已关闭',503)
    }
  }

  function close() {
    if (closed) return
    closed = true
    for (const [id, { token }] of pending) release.run(id, token)
    pending.clear()
  }

  return { request, close }
}
