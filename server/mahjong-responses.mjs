// Absolute seats, server timestamps and accepted decisions. Kept outside player and spectator views.
import game from '../miniprogram/mahjong/engine/table.js'

function optionsBySeat(entries, includePass) {
  return [0, 1, 2, 3].map(seat => {
    const entry = entries.find(item => item.seat === seat)
    if (!entry) return []
    return includePass ? [...entry.options, ...(entry.meldsAfterWin || []), 'pass'] : entry.options
  })
}

function resolution(g, pending, agreedDraw) {
  if (agreedDraw) return {kind:'agreedDraw', seats:[]}
  const winners = g.variant==='sichuan' ? (pending?.answers.filter(a=>a.choice==='win').map(a=>a.seat)||[]) :
    g.kokushi?.winners || g.results.map(result => result.seat)
  if (winners.length) return {kind:'win', seats:winners}
  const claim = pending?.answers.find(a => a.choice === 'pon' || a.choice === 'openKan')
  if (claim) return {kind:claim.choice, seats:[claim.seat]}
  if (pending && pending.kind !== 'discard') return {kind:pending.kind, seats:[pending.source]}
  return {kind:g.phase === 'ended' ? 'wallDraw' : 'nextTurn', seats:[]}
}

export function responseHistory(db,sichuan) {
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_responses(
    room TEXT NOT NULL, number TEXT NOT NULL, round INTEGER NOT NULL, discard INTEGER NOT NULL,
    version INTEGER NOT NULL, offer_version INTEGER NOT NULL, at INTEGER NOT NULL, detail TEXT NOT NULL,
    PRIMARY KEY(room,round,version));
    CREATE INDEX IF NOT EXISTS mahjong_response_number ON mahjong_responses(number,round,discard);
    CREATE INDEX IF NOT EXISTS mahjong_response_time ON mahjong_responses(at)`)
  const insert = db.prepare('INSERT INTO mahjong_responses(room,number,round,discard,version,offer_version,at,detail) VALUES(?,?,?,?,?,?,?,?)')
  const prune = db.prepare('DELETE FROM mahjong_responses WHERE at < ?')
  let nextPrune = 0
  return {
    expire(now) {
      if (now < nextPrune) return
      prune.run(now - 30 * 86400000)
      nextPrune = now + 3600000
    },
    record(row, room, now, before, respondingSeat, action) {
      const g = room.game
      if (!g || g.round !== before.round) return
      const prior = before.pending
      const opened = g.pending && g.pending !== prior
      const closed = prior && g.pending !== prior
      const discarded = g.discards > before.discards
      if (!opened && !closed && !discarded && respondingSeat == null) return
      const pending = prior || g.pending
      const source = pending?.source ?? before.turn
      const detail = {source, kind:pending?.kind || 'discard',
        tile:pending?.tile || g.players[source].river.at(-1),
        offers:optionsBySeat((g.variant==='sichuan'?sichuan:game).activeResponses(g), true)}
      if (opened || discarded) detail.candidates = optionsBySeat(g.pending?.seats || [], false)
      if (respondingSeat != null) {
        // Passing the win stage can leave the same player eligible to meld, without a final answer yet.
        const answer = prior.answers.find(a => a.seat === respondingSeat)
        detail.decision = {seat:respondingSeat, kind:answer?.choice || 'pass',
          by:action==='mjrespond' ? 'human' : room.people[respondingSeat] ? 'automaticPass' : 'robot'}
      }
      if (!g.pending) detail.outcome = resolution(g, prior, g.event.drawReason==='consent')
      insert.run(row.id,row.number,g.round,g.discards,row.version,pending?.sinceVersion ?? row.version,now,JSON.stringify(detail))
    },
  }
}
