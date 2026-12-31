const fields = ['hands', 'vpip', 'pfr', 'threeBet', 'threeBetOpp', 'cbet', 'cbetOpp']
const postflopFields = ['sawFlop', 'showdowns', 'showdownWins', 'showdownTies', 'postflopRaises', 'postflopCalls']
const allFields = [...fields, ...postflopFields]

// Copy only aggregate counts. Neither the stored room nor SQLite rows are returned by reference.
function counts(advanced, source, change) {
  const result = {}
  for (const field of advanced ? allFields : fields) {
    const value = source?.[field]
    result[field] = (Number.isSafeInteger(value) && value >= 0 ? value : 0) + (change?.[field] ?? 0)
  }
  return result
}

function dealt(cards) {
  return Array.isArray(cards) && cards.length === 2
}

function handCounts(hand, advanced) {
  // A forced runout can reach the flop without a single postflop action.
  // Start with everyone dealt in, then exclude folds on street zero.
  const boardSize = hand.board.length
  const deltas = hand.holes.map(cards =>
    dealt(cards) ? counts(advanced, { hands: 1, sawFlop: Number(boardSize >= 3) }) : null)
  let raises = 0, aggressor = null
  for (const row of hand.history) {
    if (!Number.isInteger(row?.seat) || !deltas[row.seat]) continue
    const { seat, street, action, canRaise } = row
    if (!['fold', 'check', 'call', 'raise'].includes(action)) continue
    const invested = action === 'call' || action === 'raise'
    if (invested && (row.timeout || row.auto || !Number.isSafeInteger(row.paid) || row.paid <= 0)) continue
    const stats = deltas[seat]
    if (street === 0) {
      if (advanced && action === 'fold') stats.sawFlop = 0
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
    } else if (street === 1 && boardSize >= 3 && aggressor !== null) {
      // A lead by another player or the aggressor's first decision ends this window.
      if (seat === aggressor && canRaise === true) {
        stats.cbetOpp = 1
        if (action === 'raise') stats.cbet = 1
      }
      if (seat === aggressor || action === 'raise') aggressor = null
    }
    // The engine records both opening bets and raises as 'raise'. AF counts actions, not hands.
    if (stats.sawFlop && invested && Number.isInteger(street) && street >= 1 && street + 2 <= boardSize) {
      if (action === 'raise') stats.postflopRaises++
      else stats.postflopCalls++
    }
  }
  if (advanced && hand.result.showdown === true) {
    deltas.forEach((stats, seat) => {
      if (!stats?.sawFlop || hand.folded[seat]) return
      stats.showdowns = 1
      // One result per hand: any outright pot win takes precedence over shared pots.
      const awards = hand.result.pots.filter(pot => !pot.refund && pot.winners.includes(seat))
      if (awards.some(pot => pot.winners.length === 1)) stats.showdownWins = 1
      else if (awards.length) stats.showdownTies = 1
    })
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
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS poker_postflop_stats(
      person TEXT NOT NULL, mode TEXT NOT NULL,
      saw_flop INTEGER NOT NULL, showdowns INTEGER NOT NULL,
      showdown_wins INTEGER NOT NULL, showdown_ties INTEGER NOT NULL,
      postflop_raises INTEGER NOT NULL, postflop_calls INTEGER NOT NULL,
      PRIMARY KEY(person,mode)
    ) WITHOUT ROWID
  `)
  const add = db.prepare(`INSERT INTO poker_stats
    (person,mode,hands,vpip,pfr,three_bet,three_bet_opp,cbet,cbet_opp) VALUES(?,?,?,?,?,?,?,?,?)
    ON CONFLICT(person,mode) DO UPDATE SET
      hands=hands+excluded.hands, vpip=vpip+excluded.vpip, pfr=pfr+excluded.pfr,
      three_bet=three_bet+excluded.three_bet, three_bet_opp=three_bet_opp+excluded.three_bet_opp,
      cbet=cbet+excluded.cbet, cbet_opp=cbet_opp+excluded.cbet_opp`)
  // Old hands carry no postflop sample. Keep their ledger and the v2 response shape intact.
  const addPostflop = db.prepare(`INSERT INTO poker_postflop_stats
    (person,mode,saw_flop,showdowns,showdown_wins,showdown_ties,postflop_raises,postflop_calls)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(person,mode) DO UPDATE SET
      saw_flop=saw_flop+excluded.saw_flop, showdowns=showdowns+excluded.showdowns,
      showdown_wins=showdown_wins+excluded.showdown_wins, showdown_ties=showdown_ties+excluded.showdown_ties,
      postflop_raises=postflop_raises+excluded.postflop_raises, postflop_calls=postflop_calls+excluded.postflop_calls`)
  const read = db.prepare(`SELECT hands,vpip,pfr,three_bet AS threeBet,three_bet_opp AS threeBetOpp,
    cbet,cbet_opp AS cbetOpp,saw_flop AS sawFlop,showdowns,showdown_wins AS showdownWins,
    showdown_ties AS showdownTies,postflop_raises AS postflopRaises,postflop_calls AS postflopCalls
    FROM poker_stats LEFT JOIN poker_postflop_stats USING(person,mode) WHERE person=? AND mode=?`)

  function settle({ hand, players, mode, edition }) {
    if (!hand?.result || hand.statsSettled) return
    const advanced = edition === 3
    const deltas = handCounts(hand, advanced)
    players.forEach((player, seat) => {
      const delta = deltas[seat]
      if (!player || !delta) return
      const person = player.statPerson ?? player.person
      if (!player.person || player.person === person) player.stats = counts(advanced, player.stats, delta)
      if (!player.bot && typeof person === 'string' && person) {
        add.run(person, mode, ...fields.map(field => delta[field]))
        if (delta.sawFlop) addPostflop.run(person, mode, ...postflopFields.map(field => delta[field]))
      }
    })
    // The room and this marker are persisted by the same transaction as the counters.
    hand.statsSettled = true
  }

  function profile({ players, mode, hand, edition }, seat, viewerSeat) {
    const advanced = edition === 3
    const player = Number.isInteger(seat) && players[seat]
    const viewer = Number.isInteger(viewerSeat) && players[viewerSeat]
    if (!player || !seated(viewer) || (advanced && (viewer.awayUntil || !dealt(hand?.holes?.[viewerSeat])))) {
      return { table: counts(advanced), history: null }
    }
    const shared = seated(player) && (seat === viewerSeat || player.shareStats === true)
    return { table: counts(advanced, player.stats), history: shared ? counts(advanced, read.get(player.person, mode)) : null }
  }

  return { settle, profile }
}
