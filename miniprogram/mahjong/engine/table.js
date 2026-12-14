const { defaultMinDealerMa, legacyMinDealerMa } = require('../match')
const {
  TILE_IDS,
  tileIndex,
  countsFromTiles,
  isClosedHand,
  isTerminalOrHonorIndex,
  tileLabel,
} = require('./tiles')
const { scoreWinningHand, qualifiedFourthSetWaits } = require('./scoring')
const { calculateShanten, clearShantenCache, kokushiShanten } = require('./shanten')
const { decomposeStandard, isKokushi, isSevenPairs } = require('./decompose')

const { forEachMaTransfer } = require('./ma-payments')
const { chooseAction, exchangeValue } = require('./bot')

const { windTiles, dragonTiles, minWallForRiichiOrPon, minWallForKan } = require('./call-rules')
const SEATS = [0, 1, 2, 3]
const names = ['你', '下家', '对家', '上家']
const count = (hand, tile) => hand.filter((t) => t === tile).length
const fair = require('../fair/protocol')
const die = () => 1 + Math.floor(Math.random() * 6)
const sorted = (hand) =>
  hand.slice().sort((a, b) => tileIndex(a) - tileIndex(b))
const unique = (hand) => Array.from(new Set(hand))
function without(hand, tile, n = 1) {
  const copy = hand.slice()
  for (let i = 0; i < n; i++) {
    const index = copy.indexOf(tile)
    if (index < 0) throw Error('手中没有该牌')
    copy.splice(index, 1)
  }
  return copy
}

function firstDealer(roll = die) {
  let eligible = SEATS.slice()
  while (eligible.length > 1) {
    const rolls = eligible.map(() => roll() + roll())
    eligible = eligible.filter((_, i) => rolls[i] === Math.max(...rolls))
  }
  return eligible[0]
}
function shuffledWall() {
  const wall = TILE_IDS.flatMap((t) => [t, t, t, t])
  for (let i = wall.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[wall[i], wall[j]] = [wall[j], wall[i]]
  }
  return wall
}

function dealerAfterRound(round) {
  const wins = round.results
  if (!wins || !wins.length) return round.nextDealer ?? round.dealer
  if (wins.length === 1) return wins[0].seat
  if (wins.length === 2 && wins.every(win => win.seat !== round.dealer)) return wins[0].source
  return round.dealer
}

function newRound(previous, minDealerMa = previous ? previous.minDealerMa ?? legacyMinDealerMa : defaultMinDealerMa, proof) {
  clearShantenCache()
  const wall = proof ? fair.wall(proof.key) : shuffledWall()
  const dealerRng = proof && fair.integers(proof.key,'dealer')
  const dealer = proof?.dealer ?? (previous ? dealerAfterRound(previous) : firstDealer(dealerRng ? ()=>1+dealerRng(6) : die))
  const dealerMaCount = previous && Number.isInteger(previous.dealerMaCount)
    ? Math.max(minDealerMa, previous.dealerMaCount + (dealer === previous.dealer ? 2 : -2))
    : minDealerMa
  const players = SEATS.map((seat) => ({
    hand: sorted(wall.splice(0, seat === dealer ? 14 : 13)),
    melds: [],
    river: [],
    riichi: false,
    sinceRiichi: 0,
    missedPon: [],
    missedFan: -1,
    score: previous ? previous.players[seat].score : 0,
  }))
  return {
    players,
    ...(proof ? {wallKey:proof.key} : {}),
    openingScores: players.map((p) => p.score),
    dealer,
    dealerMaCount,
    minDealerMa,
    kongPayments: [],
    deferKongs: true,
    turn: dealer,
    wall,
    phase: 'exchange',
    round: previous ? previous.round + 1 : 1,
    indicators: [],
    dice: [],
    drawn: null,
    rinshan: false,
    discards: 0,
    firstDiscard: false,
    event: { seat: dealer, text: '开局' },
    results: [],
    nextDealer: dealer,
  }
}

function validExchange(tiles) {
  return (
    tiles.length === 3 &&
    (tiles.every((t) => isTerminalOrHonorIndex(tileIndex(t))) ||
      ['m', 'p', 's'].some((s) =>
        tiles.every((t) => t.length === 2 && t[1] === s),
      ))
  )
}
function suggestExchange(hand) {
  const tiles = sorted(hand)
  const seen = countsFromTiles(tiles)
  const kept = seen.slice()
  let best, bestValue = -Infinity
  // Skip duplicate physical copies at each depth. Equal scores keep the first
  // combination in tile order so the answer is independent of hand order.
  for (let a = 0; a < tiles.length - 2; a++) {
    if (a && tiles[a] === tiles[a - 1]) continue
    for (let b = a + 1; b < tiles.length - 1; b++) {
      if (b > a + 1 && tiles[b] === tiles[b - 1]) continue
      for (let c = b + 1; c < tiles.length; c++) {
        if (c > b + 1 && tiles[c] === tiles[c - 1]) continue
        const picks = [tiles[a], tiles[b], tiles[c]]
        if (!validExchange(picks)) continue
        for (const tile of picks) kept[tileIndex(tile)]--
        const value = exchangeValue(kept, seen)
        for (const tile of picks) kept[tileIndex(tile)]++
        if (value > bestValue) {
          bestValue = value
          best = picks
        }
      }
    }
  }
  return best
}
function exchange(g, picks) {
  return exchangeAll(g, g.players.map((p, i) => i === 0 ? picks : suggestExchange(p.hand)))
}
function exchangeAll(g, chosen) {
  if (g.phase !== 'exchange' || chosen.length !== 4 || !chosen.every(validExchange))
    throw Error('请选择同门三张或三张幺九字牌')
  const rest = g.players.map((p, i) =>
    chosen[i].reduce((h, t) => without(h, t), p.hand),
  )
  g.dice = g.wallKey ? fair.dice(g.wallKey,'exchange') : [die(), die()]
  const offset = Math.ceil(g.dice[0] / 2)
  g.players.forEach((p, i) => {
    p.hand = sorted(rest[i].concat(chosen[(i + offset) % 4]))
  })
  g.receivedBySeat = g.players.map((_, i) => chosen[(i + offset) % 4])
  g.received = g.receivedBySeat[0]
  g.indicators.push(g.wall.pop())
  g.phase = 'turn'
  g.drawn = g.players[g.dealer].hand[g.players[g.dealer].hand.length - 1]
  g.event = { seat: g.dealer, text: '换牌完成' }
}

function score(g, seat, tile, source, extra = [], wallAfterDraw = g.wall.length, kokushiDice) {
  const p = g.players[seat]
  const self = source === null
  return scoreWinningHand({
    concealedTiles: self ? p.hand : p.hand.concat(tile),
    melds: p.melds,
    winTile: tile,
    doraIndicators: g.indicators.concat(extra),
    context: {
      winMethod: self ? 'tsumo' : 'ron',
      riichiDiscarder: !self && g.players[source].riichi,
      kanDiscard: !self && g.phase === 'response' && g.rinshan,
      ...(kokushiDice ? { redDie: kokushiDice[0], whiteDie: kokushiDice[1] } : {}),
      riichi: p.riichi,
      openRiichi: !!p.openHand,
      firstRon: !self && p.riichi && p.sinceRiichi === 0,
      firstTsumo: self && p.riichi && p.sinceRiichi === 1,
      heavenly:
        self &&
        !g.discards &&
        !g.rinshan &&
        !p.melds.length &&
        seat === g.dealer,
      earthly:
        !self && g.firstDiscard && g.phase !== 'rob' && seat !== g.dealer,
      rinshan: self && g.rinshan,
      haitei: self && wallAfterDraw < 4,
      robbingKan: !self && g.phase === 'rob',
    },
  })
}
function shapes(hand, melds, win) {
  if (
    count(hand, win) +
      melds
        .filter((m) => m.tile === win)
        .reduce((n, m) => n + (m.kind === 'pon' ? 3 : 4), 0) >=
    4
  )
    return []
  const counts = countsFromTiles(hand.concat(win))
  const ways = decomposeStandard(counts, melds)
  if (!melds.length && (isKokushi(counts) || isSevenPairs(counts)))
    ways.push({ melds: [] })
  return ways
}
function unchangedKan(p, tile) {
  const before = without(p.hand, tile)
  const after = without(p.hand, tile, 4)
  const melds = p.melds.concat({ tile, kind: 'concealedKan' })
  let ready = false
  for (const win of TILE_IDS) {
    const ways = shapes(before, p.melds, win)
    if (Boolean(ways.length) !== Boolean(shapes(after, melds, win).length))
      return false
    if (
      ways.some(
        (d) =>
          !d.melds.some(
            (m) =>
              m.type === 'triplet' &&
              m.tile === tileIndex(tile) &&
              m.source === 'hand',
          ),
      )
    )
      return false
    ready = ready || ways.length > 0
  }
  return ready
}
function canRiichiAfter(g, tile) {
  const { hand, melds } = g.players[g.turn]
  const rest = without(hand, tile)
  if (calculateShanten(countsFromTiles(rest), melds.length) !== 0) return false

  return TILE_IDS.some(winTile => {
    if (!shapes(rest, melds, winTile).length) return false
    const concealedTiles = rest.concat(winTile)
    // 试算弃牌后的听口，只计已翻开的指示牌，不带入本回合的天胡、地胡等状态。
    return ['tsumo', 'ron'].some(winMethod => scoreWinningHand({
      concealedTiles,
      melds,
      winTile,
      doraIndicators: g.indicators,
      context: { winMethod, riichi: true },
    }).legal)
  })
}
function turnOptions(g) {
  if (g.phase !== 'turn') return []
  const p = g.players[g.turn]
  const opts = []
  if (g.drawn && score(g, g.turn, g.drawn, null).legal)
    opts.push({ kind: 'win' })
  if (g.drawn && g.wall.length >= minWallForKan) {
    for (const tile of unique(p.hand)) {
      if (
        count(p.hand, tile) === 4 &&
        (!p.riichi || (g.drawn === tile && unchangedKan(p, tile)))
      )
        opts.push({ kind: 'concealedKan', tile })
      if (p.melds.some((m) => m.kind === 'pon' && m.tile === tile))
        opts.push({ kind: 'addedKan', tile })
    }
  }
  if (g.wall.length >= minWallForRiichiOrPon && !p.riichi && isClosedHand(p.melds)) {
    for (const tile of unique(p.hand))
      if (canRiichiAfter(g, tile)) opts.push({ kind: 'riichi', tile })
  }
  return opts
}
function endDraw(g, seat) {
  // Only hands started before deferred settlement actually paid their kongs.
  if (!g.deferKongs) for (const bill of g.kongPayments || []) {
    pay(g, { ...bill, amount: -bill.amount })
  }
  g.kongPayments = []
  g.pending = null
  g.drawn = null
  g.phase = 'ended'
  g.event = { seat, text: '流局' }
}
function draw(g, seat, supplement = false) {
  g.firstDiscard = false
  if (!g.wall.length) return endDraw(g, seat)
  const p = g.players[seat]
  p.missedFan = -1
  p.missedPon = []
  if (p.riichi) p.sinceRiichi++
  else p.passedDiscards = []
  g.drawn = supplement ? g.wall.pop() : g.wall.shift()
  p.hand = sorted(p.hand).concat(g.drawn)
  g.turn = seat
  g.rinshan = supplement
  g.phase = 'turn'
}
function payment(g, to, source, amount) {
  const seats = source === null ? SEATS.filter(i => i !== to) : [source]
  const payers = seats.filter(seat => {
    const {hand, melds} = g.players[seat]
    return hand.length !== 13 || kokushiShanten(countsFromTiles(hand), melds.length) !== 0
  })
  return {to, payers, amount}
}

function pay(g, { to, payers, amount }) {
  for (const from of payers) {
    g.players[from].score -= amount
    g.players[to].score += amount
  }
}

const kongPoints = { openKan: 3, addedKan: 1, concealedKan: 2 }
function bookKong(g, kind, to, source) {
  // A hand already in progress at upgrade has no record of its earlier payers.
  if (!g.kongPayments) return
  const bill = { kind, ...payment(g, to, source, kongPoints[kind]) }
  g.kongPayments.push(bill)
  if (!g.deferKongs) pay(g, bill)
}

// v1 receipts and older clients include provisional kong points in live scores.
// Keep this projection separate from the actual balances, including on reconnect.
function legacyScores(g) {
  const scores = g.players.map(p => p.score)
  if (g.deferKongs && g.phase !== 'ended') {
    for (const {to, payers, amount} of g.kongPayments) {
      for (const from of payers) {
        scores[from] -= amount
        scores[to] += amount
      }
    }
  }
  return scores
}

function dealerMaDeltas(dealer, hits, payments) {
  const delta = [0, 0, 0, 0]
  for (const bill of payments) {
    hits.forEach((count, hit) => {
      if (!count) return
      forEachMaTransfer(hit, dealer, bill, (from, to, amount) => {
        delta[from] -= count * amount
        delta[to] += count * amount
      })
    })
  }
  return delta
}

function settleDealerMa(g, winPayments) {
  const count = g.dealerMaCount
  // Rooms opened before this rule finish their current hand under the old rules.
  if (!count) return
  const fresh = g.wall.length < count
  const drawn = fresh ? [] : g.wall.splice(0, count)
  while (drawn.length < count) {
    const deck = g.wallKey ? fair.wall(g.wallKey,'ma'+drawn.length) : shuffledWall()
    drawn.push(...deck.slice(0, count - drawn.length))
  }
  const hits = [0, 0, 0, 0]
  const cards = drawn.map(tile => {
    const index = tileIndex(tile)
    // Suits start at one; honors are ordered east, south, west, north, red, green, white.
    const offset = (index < 27 ? index % 9 : index - 27) % 4
    const seat = (g.dealer + offset) % 4
    hits[seat]++
    return { tile, seat }
  })
  const winDelta = dealerMaDeltas(g.dealer, hits, winPayments)
  const kongDelta = dealerMaDeltas(g.dealer, hits, g.kongPayments || [])
  const delta = winDelta.map((value, i) => value + kongDelta[i])
  g.players.forEach((player, seat) => { player.score += delta[seat] })
  g.dealerMa = { cards, delta, kongDelta, fresh }
}

// Legacy rooms and archived frames used the singleton left after discarding.
function qualifiesFourthSet(handTiles, melds, indicators) {
  if (handTiles.length !== 1 || melds.length !== 4) return false
  const [wait] = handTiles
  const hand = scoreWinningHand({
    concealedTiles: [wait, wait], melds, winTile: wait,
    doraIndicators: indicators,
    context: {winMethod: 'tsumo'},
  })
  return hand.legal && hand.totalFan >= 6
}

function recordHonorCall(player, tile, payer) {
  const family = windTiles.includes(tile) ? windTiles : dragonTiles.includes(tile) ? dragonTiles : null
  if (!family) return
  const called = player.melds.filter(m => m.kind !== 'concealedKan' && family.includes(m.tile))
  if (called.length === 3) player.honorLiability = {payer, reason:family === windTiles ? 'fourWinds' : 'threeDragons'}
}

function winLiability(g, player, source, result, tile) {
  if (source !== null) return g.phase === 'rob' ? {payer:source, reason:'rob'} : null
  const honor = player.honorLiability
  if (honor) {
    const codes = honor.reason === 'fourWinds' ? ['big-four-winds', 'small-four-winds'] : ['big-three-dragons']
    if (result.qualifications.some(q => codes.includes(q.code))) return honor
  }
  if (g.rinshan && Number.isInteger(g.openKanPayer)) return {payer:g.openKanPayer, reason:'rinshan'}
  if (Number.isInteger(player.fourthSetPayer) && result.totalFan >= 6 &&
      (!player.fourthSetWaits || player.fourthSetWaits.includes(tile))) {
    return {payer:player.fourthSetPayer, reason:'fourthSet'}
  }
  return null
}

function declareWins(g, winners, source, tile) {
  const rolls = []
  for (const seat of winners) {
    const { hand, melds } = g.players[seat]
    const complete = source === null ? hand : hand.concat(tile)
    if (!melds.length && isKokushi(countsFromTiles(complete))) rolls.push({seat, dice:null})
  }
  if (!rolls.length) return settle(g, winners, source, tile)
  g.kokushi = {winners, source, tile, winPhase:g.phase, rolls, index:0}
  g.phase = 'kokushiRoll'
  g.event = {seat:rolls[0].seat, text:'国士无双，等待摇骰'}
}

function rollKokushi(g) {
  if (g.phase !== 'kokushiRoll' || actor(g) === null) throw Error('当前不能摇骰子')
  const roll = g.kokushi.rolls[g.kokushi.index]
  roll.dice = g.wallKey ? fair.dice(g.wallKey,'kokushi'+g.kokushi.index) : [die(), die()]
  g.event = {seat:roll.seat, text:'国士无双，摇得 ' + roll.dice.join('、') + ' 点'}
}

function advanceKokushi(g) {
  if (g.phase !== 'kokushiRoll' || actor(g) !== null) throw Error('尚无待结算的骰点')
  const pending = g.kokushi
  pending.index++
  if (pending.index < pending.rolls.length) {
    g.event = {seat:pending.rolls[pending.index].seat, text:'国士无双，等待摇骰'}
    return
  }
  g.phase = pending.winPhase
  delete g.kokushi
  settle(g, pending.winners, pending.source, pending.tile, pending.rolls)
}

function settle(g, winners, source, tile, rolls = []) {
  const self = source === null
  const wallAfterDraw = g.wall.length
  const winPayments = []
  for (const seat of winners) {
    const p = g.players[seat]
    const extraForTable = self && g.players.every(player => player.riichi)
    const extraCount = Number(p.riichi) + Number(extraForTable || (!self && g.players[source].riichi))
    const available = Math.min(extraCount, g.wall.length)
    const extra = g.wall.splice(g.wall.length - available, available).reverse()
    const dice = rolls.find(roll => roll.seat === seat)?.dice
    const result = score(g, seat, tile, source, extra, wallAfterDraw, dice)
    if (!result.legal) throw Error('胡牌资格无效')
    const liability = winLiability(g, p, source, result, tile)
    const bill = payment(g, seat, liability ? liability.payer : source, result.pointsPerPayer)
    if (liability) bill.liability = liability
    result.payerCount = bill.payers.length
    const amount = bill.amount * (liability ? 3 : 1)
    result.totalIncome = amount * bill.payers.length
    winPayments.push(bill)
    pay(g, {...bill, amount})
    const riichiPayers = self ? bill.payers.filter(from => g.players[from].riichi) : []
    let riichiPayment
    if (riichiPayers.length) {
      // The extra two fan belong to each declaring payer's own share.
      riichiPayment = {payers:riichiPayers, amount:4}
      const extraBill = {to:seat, ...riichiPayment}
      pay(g, extraBill)
      winPayments.push(extraBill)
      result.totalIncome += extraBill.amount * riichiPayers.length
    }
    const concealed = sorted(self ? p.hand : p.hand.concat(tile))
    g.results.push({ seat, source, tile, concealed, extra, result, ...(dice ? {kokushiDice:dice} : {}), ...(liability ? {liability} : {}), payers: bill.payers, ...(riichiPayment ? {riichiPayment} : {}) })
  }
  if (g.deferKongs) for (const bill of g.kongPayments) pay(g, bill)
  settleDealerMa(g, winPayments)
  g.nextDealer = dealerAfterRound(g)
  g.event = { seat: winners[0], text: self ? '自摸' : '胡牌', voice: 'win', fromDiscard: !self && g.phase === 'response' }
  g.phase = 'ended'
}

// Recheck saved options too: a room may have queued a response before the rule changed.
function legalClaims(g, candidates) {
  return candidates.filter(kind =>
    (kind !== 'pon' || g.wall.length >= minWallForRiichiOrPon) &&
    (kind !== 'openKan' || g.wall.length >= minWallForKan))
}
// A discard can have several winners. Preserve seat order for settlement, while
// allowing all outstanding winners (including robots) to answer independently.
function activeResponses(g) {
  if (!g.pending || (g.phase !== 'response' && g.phase !== 'rob')) return []
  const {seats, answers} = g.pending
  const remaining = seats.filter(info => !answers.some(a => a.seat === info.seat))
  const winners = remaining.filter(info => info.options.includes('win'))
  if (winners.length) return winners.map(info => {
    const meldsAfterWin = legalClaims(g,info.options).filter(kind => kind === 'pon' || kind === 'openKan')
    return {...info, options:['win'], ...(meldsAfterWin.length ? {meldsAfterWin} : {})}
  })
  if (answers.some(a => a.choice === 'win')) return []
  // An obsolete claim in an old save may have only the automatic pass left.
  return remaining.slice(0, 1).map(info => ({...info, options:legalClaims(g,info.options)}))
}
function responseOptions(g, seat = actor(g)) {
  return activeResponses(g).find(info => info.seat === seat)?.options || []
}
function responses(g, source, tile, kind) {
  const seats = []
  for (let d = 1; d < 4; d++) {
    const seat = (source + d) % 4,
      p = g.players[seat],
      options = []
    const result = score(g, seat, tile, source)
    if (
      result.legal &&
      result.totalFan > p.missedFan &&
      (kind !== 'concealedKan' || result.shape === 'kokushi')
    )
      options.push('win')
    if (kind === 'discard' && !p.riichi) {
      const n = count(p.hand, tile)
      if (n >= 2 && !p.missedPon.includes(tile)) options.push('pon')
      if (n === 3) options.push('openKan')
    }
    const allowed = legalClaims(g, options)
    if (allowed.length) seats.push({ seat, options: allowed, fan: result.totalFan })
  }
  g.pending = { source, tile, kind, seats, answers: [] }
  if (!seats.length) resolve(g)
}

function takeTurn(g, action) {
  if (g.phase !== 'turn') throw Error('还没轮到出牌')
  const seat = g.turn,
    p = g.players[seat],
    { kind, tile } = action
  if (
    kind !== 'discard' &&
    !turnOptions(g).some((o) => o.kind === (kind === 'openRiichi' ? 'riichi' : kind) && o.tile === tile)
  )
    throw Error('当前不可执行该操作')
  if (kind === 'win') return declareWins(g, [seat], null, g.drawn)
  if (kind === 'addedKan' || kind === 'concealedKan') {
    g.phase = 'rob'
    return responses(g, seat, tile, kind)
  }
  if (!p.hand.includes(tile) || (p.riichi && g.drawn !== tile))
    throw Error('只能打出合法手牌')
  p.hand = sorted(without(p.hand, tile))
  if (Number.isInteger(p.fourthPonSource)) {
    if (qualifiesFourthSet(p.hand, p.melds, g.indicators)) p.fourthSetPayer = p.fourthPonSource
    delete p.fourthPonSource
  }
  delete g.openKanPayer
  if (kind === 'riichi' || kind === 'openRiichi') {
    p.riichi = true
    // Keep the locked hand public, never the next draw awaiting a decision.
    if (kind === 'openRiichi') p.openHand = p.hand.slice()
    // A called discard is popped. Its replacement naturally lands in this same slot.
    p.riichiRiverIndex = p.river.length
  }
  p.river.push(tile)
  g.discards++
  g.firstDiscard = g.discards === 1 && seat === g.dealer && !p.melds.length
  g.drawn = null
  g.phase = 'response'
  g.event = {
    seat,
    text: kind === 'openRiichi' ? '明牌立直' : kind === 'riichi' ? '立直' : tileLabel(tile),
    voice: tile,
    tile,
  }
  responses(g, seat, tile, 'discard')
}
function respond(g, choice, seat = actor(g), passWin = false) {
  if (!['rob', 'response'].includes(g.phase)) throw Error('没有待响应的牌')
  const q = g.pending
  const info = activeResponses(g).find(entry => entry.seat === seat)
  // Older clients pass the win first and get a second chance to claim the meld.
  const combined = passWin && info?.meldsAfterWin?.length
  const options = combined ? info.options.concat(info.meldsAfterWin) : info?.options || []
  if (!info || (choice !== 'pass' && !options.includes(choice)))
    throw Error('当前不能执行该响应')
  const p = g.players[info.seat]
  if (options.includes('win') && choice !== 'win')
    p.missedFan = Math.max(p.missedFan, info.fan)
  if (
    options.includes('pon') &&
    choice === 'pass' &&
    !p.missedPon.includes(q.tile)
  )
    p.missedPon.push(q.tile)
  const original = q.seats.find(entry => entry.seat === seat)
  if (!combined && choice === 'pass' && options.includes('win') && original.options.length > 1) {
    original.options = original.options.filter(kind => kind !== 'win')
  } else {
    q.answers.push({seat, choice})
  }
  if (!activeResponses(g).length) resolve(g)
}
function revealKanIndicator(g) {
  g.indicators.push(g.wall.pop())
  for (const player of g.players) player.passedDiscards = []
}
function resolve(g) {
  const { source, tile, kind, answers } = g.pending
  const winners = g.pending.seats.filter(info => answers.some(a => a.seat === info.seat && a.choice === 'win')).map(info => info.seat)
  if (winners.length) {
    if (kind !== 'discard')
      g.players[source].hand = without(g.players[source].hand, tile)
    declareWins(g, winners, source, tile)
  } else if (kind === 'discard') {
    // Everyone observed this discard survive. Track it only while the same
    // hand and dora indicators remain in play, including across room restarts.
    for (const seat of SEATS) {
      const player = g.players[seat]
      if (seat === source) continue
      const passed = player.passedDiscards || (player.passedDiscards = [])
      if (!passed.includes(tile)) passed.push(tile)
    }
    const claim = answers.find(
      (a) => a.choice === 'pon' || a.choice === 'openKan',
    )
    if (!claim) draw(g, (source + 1) % 4)
    else {
      const p = g.players[claim.seat],
        pon = claim.choice === 'pon'
      const fourthSet = p.hand.length === 4 && p.melds.length === 3
      p.hand = without(p.hand, tile, pon ? 2 : 3)
      p.melds.push(pon ? { tile, kind: claim.choice } : { tile, kind: claim.choice, from: source })
      recordHonorCall(p, tile, source)
      p.passedDiscards = []
      g.players[source].river.pop()
      g.turn = claim.seat
      g.firstDiscard = false
      g.phase = 'turn'
      g.rinshan = false
      g.drawn = null
      if (fourthSet) {
        p.fourthSetSource = source
        p.fourthSetWaits = qualifiedFourthSetWaits(p.melds, g.indicators)
        if (p.fourthSetWaits.length) p.fourthSetPayer = source
      }
      if (!pon) {
        g.openKanPayer = source
        bookKong(g, claim.choice, claim.seat, source)
        revealKanIndicator(g)
        draw(g, claim.seat, true)
      }
      g.event = {
        seat: claim.seat,
        text: pon ? '碰' : '明杠',
        voice: pon ? 'pon' : 'kong',
        tile,
      }
    }
  } else {
    const p = g.players[source]
    if (kind === 'addedKan') {
      p.hand = without(p.hand, tile)
      p.melds.find((m) => m.tile === tile && m.kind === 'pon').kind = kind
    } else {
      p.hand = without(p.hand, tile, 4)
      p.melds.push({ kind, tile })
    }
    if (p.openHand) p.openHand = p.hand.slice()
    if (tile !== g.drawn) delete g.openKanPayer
    revealKanIndicator(g)
    bookKong(g, kind, source, null)
    draw(g, source, true)
    g.event = {
      seat: source,
      text: kind === 'addedKan' ? '加杠' : '暗杠',
      voice: 'kong',
    }
  }
  g.pending = null
}
function actor(g) {
  if (g.phase === 'kokushiRoll') {
    const roll = g.kokushi.rolls[g.kokushi.index]
    return roll.dice ? null : roll.seat
  }
  if (g.phase === 'turn') return g.turn
  if (g.phase === 'response' || g.phase === 'rob')
    return activeResponses(g)[0]?.seat ?? null
  return null
}
// Human declarations expose a locked hand. A bot can defend against that
// exact wait, using only public tiles and its own hand, unless already locked.
function avoidOpenWait(g, seat, action) {
  if ((action.kind !== 'discard' && action.kind !== 'riichi') || g.players[seat].riichi) return action
  const open = g.players.filter((p, i) => i !== seat && p.openHand)
  if (!open.length) return action
  const feeds = tile => open.some(p => scoreWinningHand({
    concealedTiles: p.openHand.concat(tile), melds: p.melds, winTile: tile,
    doraIndicators: g.indicators, context: {winMethod:'ron',riichi:true,openRiichi:true},
  }).legal)
  if (!feeds(action.tile)) return action
  const {hand, melds} = g.players[seat]
  let best = Infinity, safe
  for (const tile of unique(hand)) {
    if (tile === action.tile || feeds(tile)) continue
    const distance = calculateShanten(countsFromTiles(without(hand, tile)), melds.length)
    if (distance < best) { best = distance; safe = tile }
  }
  return safe ? {kind:'discard', tile:safe} : action
}
function autoStep(g, seat = actor(g), recordChoice) {
  if (g.phase === 'kokushiRoll') return actor(g) === null ? advanceKokushi(g) : rollKokushi(g)
  if (seat === null) {
    // Rooms saved by the sequential responder may already have a winning vote
    // and only obsolete meld decisions left. Finish that pending discard.
    if (g.pending && (g.phase === 'response' || g.phase === 'rob')) resolve(g)
    return
  }
  const responding = g.phase !== 'turn'
  const options = responding
    ? responseOptions(g, seat).map(kind => ({kind}))
    : turnOptions(g)
  const action = avoidOpenWait(g, seat, chooseAction(g, seat, options, responding))
  if (recordChoice) recordChoice(responding ? ['respond',action.kind,seat] : ['takeTurn',action])
  return responding ? respond(g, action.kind, seat) : takeTurn(g, action)
}
module.exports = {
  qualifiesFourthSet,
  legacyScores,
  endDraw,
  newRound,
  exchange,
  exchangeAll,
  validExchange,
  suggestExchange,
  turnOptions,
  activeResponses,
  responseOptions,
  takeTurn,
  respond,
  actor,
  autoStep,
  avoidOpenWait,
  rollKokushi,
  advanceKokushi,
  names,
  sorted,
}
