import { randomUUID } from 'node:crypto'

// Keep the precise kind for signing, throttling and deduplication. Older
// clients only know the six original event kinds. A prop never adds a like.
const fallback = {
  fox:'clap', actor:'clap', oracle:'gg', magnet:'nice', ice:'gg', pepper:'clap',
  popcorn:'clap', turtle:'heart', tea:'heart', clover:'nice', rocket:'gg', rose:'heart'
}
const kinds = ['like','heart','clap','nice','gg','again',...Object.keys(fallback)]
const fields = ['op','key','id','version','edition','number','seat']
const eventMs = 4000
const cooldownMs = 1000
const perHand = 6

function fail(message, status = 400) {
  throw Object.assign(new Error(message), {status})
}

export function socialSignature(body) {
  if (!['react','mute','report'].includes(body?.op)) return undefined
  const {op, id, version, number, seat, kind, enabled} = body
  const extra = op === 'react' ? 'kind' : op === 'mute' ? 'enabled' : null
  if (!Number.isSafeInteger(number) || number < 1 || !Number.isInteger(seat) || seat < 0 || seat > 7 ||
      Object.keys(body).some(key => !fields.includes(key) && key !== extra)) fail('请核对手数和互动对象')
  const command = [op,id,version,number,seat]
  if (op === 'react') {
    if (!kinds.includes(kind)) fail('请选择预设回应')
    command.push(kind)
  } else if (op === 'mute') {
    if (typeof enabled !== 'boolean') fail('请选择屏蔽或取消屏蔽')
    command.push(enabled)
  }
  return JSON.stringify(command)
}

// The server's actual deal and current account determine eligibility. A vacated
// seat can still have hole cards in the ledger, and a returning player can have none.
function participants(room) {
  if (room?.mode !== 'friends' || room.edition !== 3 || !room.hand ||
      !['playing','settled','finished'].includes(room.phase) || !Array.isArray(room.players)) return []
  return room.players.map((p,i) => {
    const cards = room.hand.holes?.[i]
    if (!p || p.bot || p.departed || p.awayUntil || !Array.isArray(cards) || cards.length !== 2) return null
    return typeof p.person === 'string' && p.person ? p.person : null
  })
}

function settled(room) {
  return (room.phase === 'settled' || room.phase === 'finished') && !!room.hand.result
}

export function createSocial(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS poker_mutes(
      viewer TEXT NOT NULL, target TEXT NOT NULL, PRIMARY KEY(viewer,target)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS poker_reports(
      room TEXT NOT NULL, number INTEGER NOT NULL, reporter TEXT NOT NULL,
      target TEXT NOT NULL, stamp INTEGER NOT NULL,
      PRIMARY KEY(room,number,reporter,target)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS poker_reaction_cooldowns(
      person TEXT PRIMARY KEY, stamp INTEGER NOT NULL
    ) WITHOUT ROWID;
  `)
  const mute = db.prepare('INSERT OR IGNORE INTO poker_mutes VALUES(?,?)')
  const unmute = db.prepare('DELETE FROM poker_mutes WHERE viewer=? AND target=?')
  const report = db.prepare('INSERT OR IGNORE INTO poker_reports VALUES(?,?,?,?,?)')
  const muted = db.prepare('SELECT target FROM poker_mutes WHERE viewer=? AND target IN (?,?,?,?,?,?,?,?)')
  const reported = db.prepare('SELECT target FROM poker_reports WHERE room=? AND number=? AND reporter=?')
  const expire = db.prepare('DELETE FROM poker_reaction_cooldowns WHERE stamp<=?')
  const claim = db.prepare('INSERT OR IGNORE INTO poker_reaction_cooldowns VALUES(?,?)')

  // Runs in the same transaction as room persistence and the caller's receipt.
  // Reports survive table expiry and contain no chat text, profile or card data.
  function apply(room, person, body, stamp) {
    if (!socialSignature(body)) fail('请选择互动操作')
    if (!room || body.id !== room.id || body.version !== room.version || body.number !== room.number) {
      fail('牌桌已更新，请重新选择玩家',409)
    }
    const seats = participants(room)
    if (!person || !seats.includes(person)) fail('仅本手在座玩家能互动',403)
    const target = seats[body.seat]
    if (!target || target === person) fail('请选择本手在座的其他玩家',409)
    if (body.op === 'mute') {
      const change = body.enabled ? mute : unmute
      change.run(person,target)
      return
    }
    if (body.op === 'report') {
      if (!report.run(room.id,room.number,person,target,stamp).changes) fail('本手已举报过该玩家',409)
      return
    }
    if (!settled(room)) fail('请在本手结算后回应',409)
    // Private, bounded to 8 seats x 6 sends. Replacing the hand removes the
    // ledger. Public views project only current seats and short-lived events.
    const events = room.hand.reactions || []
    const sent = events.filter(e => e.sender === person)
    if (sent.some(e => e.target === target && e.kind === body.kind)) fail('本手已向该玩家发过这个回应',409)
    if (sent.length >= perHand || events.length >= 8 * perHand) fail('本手回应次数已用完',429)
    // The one-second limit follows the account, including a fast redeal.
    expire.run(stamp - cooldownMs)
    if (!claim.run(person,stamp).changes) fail('回应太快，请稍后再试',429)
    events.push({id:randomUUID(),sender:person,target,kind:body.kind,at:stamp})
    room.hand.reactions = events
  }

  function view(room, person, stamp) {
    const seats = participants(room)
    if (!person || !seats.includes(person)) return undefined
    const hidden = new Set(muted.all(person,...Array.from({length:8},(_,i) => seats[i] ?? null)).map(r => r.target))
    const reports = new Set(reported.all(room.id,room.number,person).map(r => r.target))
    const indexes = set => seats.flatMap((id,i) => set.has(id) ? [i] : [])
    const result = {reactionSet:2, muted:indexes(hidden), reported:indexes(reports), liked:[], likes:seats.map(() => 0), events:[]}
    if (!settled(room)) return result
    for (const e of room.hand.reactions || []) {
      if (hidden.has(e.sender) || hidden.has(e.target)) continue
      const seat = seats.indexOf(e.sender), target = seats.indexOf(e.target)
      if (seat < 0 || target < 0) continue
      if (e.kind === 'like') {
        result.likes[target]++
        if (e.sender === person) result.liked.push(target)
      }
      if (stamp >= e.at && stamp - e.at < eventMs) {
        const kind = fallback[e.kind]
        result.events.push({id:e.id,seat,target,kind:kind || e.kind,at:e.at,...(kind ? {prop:e.kind} : {})})
      }
    }
    return result
  }

  return {apply,view}
}
