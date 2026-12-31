const fields = ['hands', 'vpip', 'pfr', 'threeBet', 'threeBetOpp', 'cbet', 'cbetOpp']

// Copy only aggregate counts. Neither the stored room nor SQLite rows are returned by reference.
function counts(source, change) {
  const result = {}
  for (const field of fields) {
    const value = source?.[field]
    result[field] = (Number.isSafeInteger(value) && value >= 0 ? value : 0) + (change?.[field] ?? 0)
  }
  return result
}

function handCounts(hand) {
  const deltas = hand.holes.map(cards =>
    Array.isArray(cards) && cards.length === 2 ? counts({ hands: 1 }) : null)
  let raises = 0, aggressor = null
  for (const row of hand.history) {
    if (!Number.isInteger(row?.seat) || !deltas[row.seat]) continue
    const { seat, street, action, canRaise } = row
    if (!['fold', 'check', 'call', 'raise'].includes(action)) continue
    const invested = action === 'call' || action === 'raise'
    if (invested && (row.timeout || row.auto || !Number.isSafeInteger(row.paid) || row.paid <= 0)) continue
    const stats = deltas[seat]
    if (street === 0) {
      if (invested) stats.vpip = 1
      // Use the engine's decision-time permission, including for timed-out folds.
      // Older actions without a recorded permission contribute no opportunity.
      if (raises === 1 && seat !== aggressor && canRaise === true) {
        stats.threeBetOpp = 1
        if (action === 'raise') stats.threeBet = 1
      }
      if (action === 'raise') {
        stats.pfr = 1
        raises++
        aggressor = seat
      }
    } else if (street === 1 && hand.board.length >= 3 && aggressor !== null) {
      // A lead by another player or the aggressor's first decision ends this window.
      if (seat === aggressor && canRaise === true) {
        stats.cbetOpp = 1
        if (action === 'raise') stats.cbet = 1
      }
      if (seat === aggressor || action === 'raise') aggressor = null
    }
  }
  return deltas
}

function seated(player) {
  return player && !player.bot && !player.departed && typeof player.person === 'string' && !!player.person
}

export function createStats(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS poker_stats(
      person TEXT NOT NULL, mode TEXT NOT NULL,
      hands INTEGER NOT NULL, vpip INTEGER NOT NULL, pfr INTEGER NOT NULL,
      three_bet INTEGER NOT NULL, three_bet_opp INTEGER NOT NULL,
      cbet INTEGER NOT NULL, cbet_opp INTEGER NOT NULL,
      PRIMARY KEY(person,mode)
    ) WITHOUT ROWID
  `)
  const add = db.prepare(`INSERT INTO poker_stats
    (person,mode,hands,vpip,pfr,three_bet,three_bet_opp,cbet,cbet_opp) VALUES(?,?,?,?,?,?,?,?,?)
    ON CONFLICT(person,mode) DO UPDATE SET
      hands=hands+excluded.hands, vpip=vpip+excluded.vpip, pfr=pfr+excluded.pfr,
      three_bet=three_bet+excluded.three_bet, three_bet_opp=three_bet_opp+excluded.three_bet_opp,
      cbet=cbet+excluded.cbet, cbet_opp=cbet_opp+excluded.cbet_opp`)
  const read = db.prepare(`SELECT hands,vpip,pfr,three_bet AS threeBet,three_bet_opp AS threeBetOpp,
    cbet,cbet_opp AS cbetOpp FROM poker_stats WHERE person=? AND mode=?`)

  function settle({ hand, players, mode }) {
    if (!hand?.result || hand.statsSettled) return
    const deltas = handCounts(hand)
    players.forEach((player, seat) => {
      const delta = deltas[seat]
      if (!player || !delta) return
      const person = player.statPerson ?? player.person
      if (!player.person || player.person === person) player.stats = counts(player.stats, delta)
      if (!player.bot && typeof person === 'string' && person) {
        add.run(person, mode, ...fields.map(field => delta[field]))
      }
    })
    // The room and this marker are persisted by the same transaction as the counters.
    hand.statsSettled = true
  }

  function profile({ players, mode }, seat, viewerSeat) {
    const player = Number.isInteger(seat) && players[seat]
    if (!player || !Number.isInteger(viewerSeat) || !seated(players[viewerSeat])) {
      return { table: counts(), history: null }
    }
    const shared = seated(player) && (seat === viewerSeat || player.shareStats === true)
    return { table: counts(player.stats), history: shared ? counts(read.get(player.person, mode)) : null }
  }

  return { settle, profile }
}
