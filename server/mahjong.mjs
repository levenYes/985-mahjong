import {initializeArchives, replayRows} from './replay-storage.mjs'
import {peakContest} from './mahjong-peak.mjs'
export {takePeakDeal} from './mahjong-peak.mjs'
import {kingContest} from './mahjong-king.mjs'
import {weekendContest,resetWeekendTimer,recordWeekendTimeout,privateWeekendRecords} from './mahjong-weekend.mjs'
import {mahjongWatch} from './mahjong-watch.mjs'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import historyWindow from '../miniprogram/history-window.js'
export {historyWindow}
import emoteMenu from '../miniprogram/mahjong/emotes.js'
import exchangeClock from '../miniprogram/mahjong/exchange-clock.js'
import engine from '../miniprogram/mahjong/engine/table.js'
import {easy,classic,terminator,currentTianjiang,botName,exchangeBot,chooseBot,playBot,practiceDiscard} from './peak-bots.mjs'
import {sichuan,auditEngine,wallOffers,wallPublic,wallWitness} from './wall-proof.mjs'
const standard=auditEngine(engine), blood=auditEngine(sichuan)
const rulesFor=g=>g?.variant==='sichuan'?blood:standard
const variantOf=r=>r.variant==='sichuan'?{variant:r.variant,cap:r.cap,bloodVersion:r.bloodVersion===2?2:1}:{}
import verification from '../miniprogram/mahjong/fair/verify.js'
import scoring from '../miniprogram/mahjong/engine/scoring.js'

import match from '../miniprogram/mahjong/match.js'
import {responseHistory} from './mahjong-responses.mjs'

const seats = [0, 1, 2, 3]
const voiceCatchUpMs = 4000
const botDelay = 600
const botPassMs = 150
// Allow 50 ms after the 320 ms flight into the river.
const quickDiscardMs = 370
const declaresRiichi = event => event.text === '立直' || event.text === '明牌立直'
const kokushiRevealMs = 5000
const allReady = people => people.every(person => !person || person.ready === true)

// Incoming copies follow kept copies in the stable hand sort.
export function receivedIndices(hand, incoming) {
  const wanted = incoming.slice(), indices = []
  for (let i = hand.length - 1; i >= 0; i--) {
    const hit = wanted.indexOf(hand[i])
    if (hit >= 0) { indices.push(i); wanted.splice(hit, 1) }
  }
  return indices
}
export function moveMarks(oldHand, marks, hand, freshDraw, tapped) {
  if (hand === oldHand) return marks
  const copies = new Map(), result = []
  oldHand.forEach((tile, i) => {
    if (i === tapped) return
    if (!copies.has(tile)) copies.set(tile, [])
    copies.get(tile).push(marks.includes(i))
  })
  for (let i = hand.length - 1 - Number(freshDraw); i >= 0; i--)
    if (copies.get(hand[i])?.pop()) result.push(i)
  return result
}
const mixedLevels=new Map([['easy',easy],['classic',classic],['terminator',terminator],['tianjiang',currentTianjiang]])
const opponentVersion=room=>room.peak?.botVersion ?? room.mixedBotVersion ?? classic
function moveDelay(room) {
  const g=room.game
  const game=rulesFor(g)
  const passed = room.botReply?.kind === 'pass'
  delete room.botReply
  if (game===blood) return g.phase==='turn'?450:botDelay
  if (g.phase==='kokushiRoll' && game.actor(g)===null) return kokushiRevealMs
  if (g.phase==='turn' && !room.people[g.turn] && !game.turnOptions(g).length) {
    // Passing doesn't put another tile on screen. Count it towards the same
    // interval, but leave room for calls, declarations and human decisions.
    if (room.quickBotTurns && g.event.tile && g.event.voice===g.event.tile && !declaresRiichi(g.event))
      return quickDiscardMs - (passed ? botPassMs : 0)
    return room.practice ? 400 : 450
  }
  // Decide once, but only apply and log the response when its timer fires.
  const offer=game.activeResponses(g)[0]
  if (offer && !room.people[offer.seat] && !offer.options.includes('win')) {
    const options=offer.options.map(kind=>({kind}))
    const {kind}=chooseBot(opponentVersion(room),g,offer.seat,options,true)
    room.botReply={seat:offer.seat,kind}
    if (kind==='pass') return botPassMs
  }
  return botDelay
}
// The first discard waits for the exchange animation; later turns start at the last game step.
function turnDeadline(room) {
  return room.due+10000-(room.eventNumber===1 ? 0 : botDelay)
}
function step(room, now, apply, seat, index) {
  const g = room.game, hands = g.players.map(p => p.hand), event = g.event
  apply()
  if (event !== g.event) {
    room.eventNumber++
    if (g.event.voice && g.event.voice !== 'win') {
      const recent = (room.voiceEvents || []).filter(e => now - e.at < voiceCatchUpMs)
      recent.push({number:room.eventNumber, at:now, seat:g.event.seat, voice:g.event.voice,
        riichi:declaresRiichi(g.event)})
      room.voiceEvents = recent
    }
  }
  room.marks = g.players.map((p, i) => moveMarks(hands[i], room.marks[i], p.hand,
    g.phase === 'turn' && g.turn === i && !!g.drawn, i === seat ? index : undefined))
  room.due = now + moveDelay(room)
}
function missedVoices(room, body, self, now) {
  if (!Number.isSafeInteger(body.voiceAfter) || body.round !== room.game?.round ||
      room.game?.phase === 'ended' || body.voiceAfter + 1 >= room.eventNumber) return
  return (room.voiceEvents || [])
    .filter(e => e.number > body.voiceAfter && e.number < room.eventNumber && now - e.at < voiceCatchUpMs)
    .map(e => ({number:e.number, seat:(e.seat + 4 - self) % 4, voice:e.voice, riichi:e.riichi}))
}
function finishExchange(room, now) {
  const g = room.game
  if (room.people.some((person, i) => person && !room.picks[i])) return
  const game=rulesFor(g)
  game.exchangeAll(g, g.players.map((p, i) => room.picks[i] || (game===blood ? game.suggestExchange(p.hand) : exchangeBot(opponentVersion(room),p.hand))))
  if (game===blood) g.players.forEach((p,i)=>{
    if (!room.people[i]) game.chooseSuit(g,i,game.suggestSuit(p.hand))
  })
  room.marks = g.players.map((p, i) => receivedIndices(p.hand, g.receivedBySeat[i]))
  room.exchangedAt = now
  // Older tables and clients need the original animation before the first turn.
  room.due = now + (room.quickExchange ? exchangeClock.landed : 4900)
  room.eventNumber++
}
function matchFinished(room) {
  return room.game?.phase === 'ended' && room.game.round >= room.roundLimit
}
function nextReadySeats(room) {
  return room.people.map(person => !person || person.nextReadyRound === room.game.round)
}
function nextReadyCount(room) {
  return nextReadySeats(room).filter(Boolean).length
}
function ceremonyView(room,self,now) {
  if (!room.ceremony || room.game?.phase!=='exchange') return
  const {at,awards}=room.ceremony
  const age=Math.max(0,now-at)
  const duration=3600
  if (age>=duration*awards.length) return
  return {age,duration,awards:awards.map(a=>({...a,seat:(a.seat+4-self)%4}))}
}
const seatName = (room,i) => room.people[i]?.name || (room.peak ? botName(room.peak.botVersion) : '机器人') + (i+1)

function canRequestDraw(g) {
  return !!g && g.variant!=='sichuan' && ['exchange','turn','response','rob'].includes(g.phase) &&
    !g.pending?.answers.some(answer=>answer.choice==='win')
}
const emoteCooldownMs = 4000
function remainingEmoteCooldown(room, seat, now) {
  const last = (room.emotes || []).findLast(event => event.from === seat)
  return last ? Math.max(0, last.at + emoteCooldownMs - now) : 0
}

function privateDrawFor(room, seat) {
  return room.privateDraw?.[seat] || {enabled:false, revision:0}
}

function finishAgreedDraw(room, seat, now) {
  step(room,now,()=>standard.endDraw(room.game,seat))
  room.game.event.drawReason = 'consent'
  delete room.drawVote
  delete room.privateDraw
}

function drawConsent(room, self) {
  if (room.weekend || room.peak || !canRequestDraw(room.game)) return null
  const vote = room.drawVote
  const state = {privateDraw:privateDrawFor(room,self), round:room.game.round,revision:vote?.revision || 0}
  if (!vote?.id && !vote?.rejected) return state
  if (vote.rejected) return {...state,rejected:true}
  return {...state,proposal:vote.id,requester:seatName(room,vote.seat),
    agreed:vote.yes.filter(Boolean).length,mine:vote.yes[self]}
}

function seatOptions(g, self, response) {
  if (response) return [...response.options,'pass'].map(kind=>({kind}))
  return g.phase==='turn' && g.turn===self ? rulesFor(g).turnOptions(g) : []
}

function board(room, self, recording = false, deferKongs = recording) {
  const g = room.game, game=rulesFor(g), acting = game.actor(g)
  const rel = i => i === null ? null : (i + 4 - self) % 4
  const order = seats.map(i => (self + i) % 4)
  let progress
  if (g.phase==='exchange') {
    progress=room.people.map((person,i)=>!person ? 'auto' : room.picks[i] ? 'chosen' : 'choosing')
  } else if (g.phase==='ended' && !matchFinished(room)) {
    progress=nextReadySeats(room).map(ready=>ready ? 'ready' : 'unready')
  }
  const roll = g.kokushi?.rolls[g.kokushi.index]
  const response = game.activeResponses(g).find(entry => entry.seat === self)
  const legacy = !deferKongs && g.deferKongs && g.phase!=='ended' && g.kongPayments.length
    ? engine.legacyScores(g) : null
  const view = {
    ...variantOf(g),
    ...(deferKongs && g.deferKongs ? {deferKongs:true} : {}),
    ...(g.adjustments ? {adjustments:g.adjustments.map(b=>({...b,to:rel(b.to),payers:b.payers.map(rel)}))} : {}),
    wallProof:wallPublic(g,(!room.peak?.day || recording) && !privateWeekendRecords(room.weekend)),
    roundLimit:room.roundLimit, minDealerMa:room.minDealerMa, matchFinished:matchFinished(room),
    dealerMaCount:g.dealerMaCount,
    kongPayments:(g.kongPayments || []).map(({kind,to,payers,amount})=>({kind,to:rel(to),payers:payers.map(rel),amount})),
    dealerMa:g.dealerMa ? {
      fresh:g.dealerMa.fresh,
      cards:g.dealerMa.cards.map(({tile,seat})=>({tile,seat:rel(seat)})),
      delta:order.map(i=>g.dealerMa.delta[i]),
      kongDelta:g.dealerMa.kongDelta && order.map(i=>g.dealerMa.kongDelta[i]),
    } : null,
    round:g.round, phase:g.phase, dealer:rel(g.dealer), turn:rel(g.turn), actor:response ? 0 : g.phase === 'turn' || roll ? rel(acting) : null,
    ...(roll ? {kokushiRoll:{seat:rel(roll.seat), dice:roll.dice}} : {}),
    wallCount:g.wall.length, viewSeat:self, dice:g.dice, indicators:g.indicators,
    event:{...g.event, seat:rel(g.event.seat),...(g.event.winners?{winners:g.event.winners.map(rel)}:{})}, eventNumber:room.eventNumber,
    names:order.map(i => room.finalNames?.[i] || seatName(room,i)),
    players:order.map(i => {
      const p = g.players[i]
      return {...(room.mixedBotSeats?.includes(i) ? {botLabel:botName(room.mixedBotVersion)+(i+1)} : {}),
        avatar:room.people[i]?.avatar || '',...(room.people[i]?.stars ? {stars:room.people[i].stars} : {}),...(progress ? {progress:progress[i]} : {}),handCount:p.hand.length, ...(i===self ? {hand:p.hand} : {}),
        ...(game===blood ? {won:p.won,missing:g.phase==='dingque' && i!==self?null:p.missing} : {}),
        ...(i===self && g.bloodVersion===2 ? {draws:p.draws} : {}),
        ...(p.openHand ? {openHand:p.openHand} : {}),
        ...(g.phase==='ended' ? {revealedHand:p.hand} : {}),
        ...(g.phase==='ended' && Array.isArray(p.fourthSetWaits) && Number.isInteger(p.fourthSetSource ?? p.fourthSetPayer)
          ? {fourthSetReview:{source:rel(p.fourthSetSource ?? p.fourthSetPayer), waits:p.fourthSetWaits}} : {}),
        ...(Array.isArray(p.fourthSetWaits) ? {fourthSetByWait:true} : {}),
        ...(game===standard && p.melds.length === 4 ? {fourthSetPayer:Number.isInteger(p.fourthSetPayer) ? rel(p.fourthSetPayer) : null} : {}),
        ...(p.honorLiability ? {honorLiability:{...p.honorLiability,payer:rel(p.honorLiability.payer)}} : {}),
        score:legacy ? legacy[i] : p.score, river:p.river, riichi:p.riichi, riichiRiverIndex:p.riichiRiverIndex ?? null,
        melds:p.melds.map(m=>m.kind==='openKan' && Number.isInteger(m.from) ? {...m,from:rel(m.from)} : m)}
    }),
    openingScores:order.map(i => g.openingScores[i]),
    drawn:acting===self && g.phase==='turn' ? g.drawn : null,
    pending:response ? {source:rel(g.pending.source),tile:g.pending.tile,sinceVersion:g.pending.sinceVersion} : null,
    ...(!recording && response?.meldsAfterWin ? {meldsAfterWin:response.meldsAfterWin} : {}),
    options:recording ? [] : seatOptions(g,self,response),
    submitted:g.phase==='exchange' && !!room.picks[self],
    exchangeSelection:!recording && room.pickIndices?.[self] && (g.phase==='exchange' || room.eventNumber===1)
      ? {indices:room.pickIndices[self],tiles:room.picks[self]} : null,
    received:g.receivedBySeat?.[self] || [], marks:room.marks[self],
    results:g.results.map(r => ({...r,seat:rel(r.seat),source:rel(r.source),
      ...(game===blood && g.phase!=='ended'?{concealed:undefined,result:{...r.result,decomposition:undefined}}:{}),
      ...(r.liability ? {liability:{...r.liability,payer:rel(r.liability.payer)}} : {}),
      ...(r.riichiPayment ? {riichiPayment:{...r.riichiPayment,payers:r.riichiPayment.payers.map(rel)}} : {}),
      ...(r.payers ? {payers:r.payers.map(rel)} : {})})),
  }
  // A reconnect may have missed the kong. Only the player making the
  // decision needs this offer and their current pass restriction.
  if (!recording && game===blood && g.phase!=='ended' && !g.players[self].won) {
    const passed=g.players[self].passed
    if (passed>=0) view.passedFan=passed
    if (view.options.some(o=>o.kind==='win')) {
      const q=g.pending
      const result=game.winScore(g,self,q ? q.source : null,q ? q.tile : g.drawn,g.phase==='rob')
      // A stored response can outlive the scoring context that created it.
      // An unavailable preview must not block the original actions.
      if (result) {
        const tags=result.qualifications.concat(result.bonuses)
          .filter(b=>['heavenly','earthly','kong','robbing-kan','last'].includes(b.code)).map(b=>b.label)
        view.winOffer={fan:result.totalFan,tags}
      }
    }
  }
  if (!recording && room.practice && !room.peak && !room.weekend && game===standard &&
      g.phase==='turn' && acting===self && !g.players[self].riichi && room.people.filter(Boolean).length===1) {
    const tile=practiceDiscard(g,self,view.options)
    if (tile) view.botDiscard=tile
  }
  if (!recording && view.wallProof) view.wallWitness=wallWitness(g,view)
  return view
}
// Old archives did not record this public relationship. Consult the caller's
// contemporaneous private frame only for scoring; return only the relative payer.
function restoreFourthSetPayers(frames, versions, readHand) {
  if (frames[0]?.variant==='sichuan') return
  const pending = new Map(), assigned = new Map()
  for (let index = 1; index < frames.length; index++) {
    const frame = frames[index], before = frames[index - 1]
    const event = frame.event, seat = event.seat
    const caller = frame.players[seat], previous = before.players[seat]
    const settled = frames.at(-1)?.players[seat]
    if (caller?.fourthSetByWait && settled && !settled.fourthSetReview && previous?.melds.length===3 && caller.melds.length===4) {
      const meld=caller.melds[3], discard=before.event
      if (['pon','openKan'].includes(meld.kind) && discard.tile===meld.tile && discard.voice===meld.tile &&
          discard.seat!==seat && event.tile===meld.tile && event.voice===(meld.kind==='pon' ? 'pon' : 'kong')) {
        settled.fourthSetReview={source:discard.seat,waits:scoring.qualifiedFourthSetWaits(caller.melds,before.indicators)}
      }
    }
    if (caller?.melds.length === 4 && caller.fourthSetPayer === undefined) {
      const meld = caller.melds[3]
      const discard = before.event
      if (previous?.melds.length === 3 && ['pon','openKan'].includes(meld.kind) &&
          discard.voice === meld.tile && discard.tile === meld.tile && discard.seat !== seat &&
          event.tile === meld.tile && event.voice === (meld.kind === 'pon' ? 'pon' : 'kong')) {
        if (meld.kind === 'pon') pending.set(seat, discard.seat)
        else {
          const hand = readHand(before, versions[index - 1], seat)
          if (hand?.length === 4 && hand.filter(t => t === meld.tile).length === 3 &&
              standard.qualifiesFourthSet(hand.filter(t => t !== meld.tile), caller.melds, before.indicators))
            assigned.set(seat, discard.seat)
        }
      }
      if (pending.has(seat) && event.tile && event.voice === event.tile) {
        const hand = readHand(frame, versions[index], seat)
        if (hand && standard.qualifiesFourthSet(hand, caller.melds, frame.indicators))
          assigned.set(seat, pending.get(seat))
        pending.delete(seat)
      }
    }
    for (const [callerSeat, payer] of assigned) {
      const player = frame.players[callerSeat]
      if (player.fourthSetPayer === undefined) player.fourthSetPayer = payer
    }
  }
}
// Rebuild already-settled weekend hands from the original move log. The
// private wall, proof and account identity stay on the server.
export function weekendFrames({game,name}) {
  const saved=JSON.parse(game)
  const room={game:saved,people:[{name},null,null,null],marks:[[],[],[],[]],picks:[],
    minDealerMa:saved.minDealerMa,roundLimit:saved.round,eventNumber:0}
  const final=board(room,0,true)
  const discards=new Map((saved.ownDiscards||[]).map(d=>[d.moveIndex+1,{tile:d.tile,source:d.source}]))
  const frames=[]
  let event
  verification.replayDeal(final,0,(g,index)=>{
    if(index && g.event!==event)room.eventNumber++
    event=g.event
    room.game=g
    // Engine arrays are mutable. Freeze each seat-zero view before advancing.
    const frame=structuredClone(board(room,0,true))
    if(discards.has(index))frame.ownDiscard=discards.get(index)
    frames.push(frame)
  })
  return {frames}
}

export function readReplay(db, room, round, person, shared=false) {
  const rows = replayRows(db,room,round,person)
  const frames = rows.map(row => JSON.parse(row.frame))
  // Older recordings have no declaration index. Recover it only from a recorded discard.
  // Earlier frames hid opposing concealed kongs. Their identities are recorded at settlement.
  const finalPlayers = frames.at(-1)?.players
  const declared = seats.map(() => null)
  for (const frame of frames) {
    for (const [i, player] of frame.players.entries()) {
      player.melds.forEach((meld, index) => {
        if (meld.kind !== 'concealedKan' || meld.tile) return
        const known = finalPlayers?.[i]?.melds[index]
        if (known?.kind === 'concealedKan' && known.tile) meld.tile = known.tile
      })
      if (Number.isInteger(player.riichiRiverIndex)) declared[i] = player.riichiRiverIndex
      else if (player.riichi && declared[i] === null && frame.event.seat === i &&
        frame.event.text === '立直' && frame.event.tile && player.river.at(-1) === frame.event.tile)
        declared[i] = player.river.length - 1
      if (player.riichi) player.riichiRiverIndex = declared[i]
    }
  }
  const peerViews = new Map()
  restoreFourthSetPayers(frames, rows.map(row => row.version), (frame, version, seat) => {
    if (seat === 0) return frame.players[0].hand
    const owner = (frame.viewSeat + seat) % 4
    if (!peerViews.has(owner)) {
      // A legacy fourth-set ruling can need a peer's private hand. Only return the ruling.
      const peer = db.prepare(`SELECT person FROM mahjong_frames WHERE room=? AND round=?
        AND finished IS NOT NULL AND json_extract(frame,'$.viewSeat')=?`).get(room,round,owner)
      const view = peer ? replayRows(db,room,round,peer.person) : []
      peerViews.set(owner,new Map(view.map(row => [row.version,row.frame])))
    }
    const raw = peerViews.get(owner).get(version)
    if (raw) return JSON.parse(raw).players[0].hand
    const row = db.prepare(`SELECT json_extract(frame,'$.players[0].hand') AS hand FROM mahjong_frames
      WHERE room=? AND round=? AND version=? AND json_extract(frame,'$.viewSeat')=?`).get(room,round,version,owner)
    return row?.hand && JSON.parse(row.hand)
  })
  if (shared) {
    // Only this settled view is shared. Keep the proof (including its room id),
    // private discard labels and identity data out of the recipient's copy.
    if (frames.at(-1)?.phase!=='ended') throw Error('牌局未结算')
    for (const frame of frames) {
      delete frame.ownDiscard
      delete frame.wallProof
      delete frame.seatSpeakers
      delete frame.seatVoicePacks
      frame.names=['牌手一','牌手二','牌手三','牌手四']
      for (const player of frame.players) {
        delete player.avatar
        delete player.stars
      }
    }
  }
  return {frames}
}

function initializeSpeakerPreferences(db) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const schema=db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='mahjong_speaker_preferences'").get()
    const migrate=schema && !schema.sql.includes("'ye'")
    if (migrate) db.exec('ALTER TABLE mahjong_speaker_preferences RENAME TO mahjong_speaker_preferences_legacy')
    db.exec(`CREATE TABLE IF NOT EXISTS mahjong_speaker_preferences(
      person TEXT PRIMARY KEY, speaker TEXT NOT NULL CHECK(speaker IN ('serena','dylan','ye')), chosen_at INTEGER NOT NULL)`)
    if (migrate) db.exec(`INSERT INTO mahjong_speaker_preferences(person,speaker,chosen_at)
      SELECT person,speaker,chosen_at FROM mahjong_speaker_preferences_legacy;
      DROP TABLE mahjong_speaker_preferences_legacy`)
    db.exec(`INSERT OR IGNORE INTO mahjong_speaker_preferences(person,speaker,chosen_at)
      SELECT m.person,json_extract(p.value,'$.speaker'),0 FROM mahjong_members m
      JOIN mahjong_rooms r ON r.id=m.room JOIN json_each(r.data,'$.people') p
      WHERE json_extract(p.value,'$.id')=m.person AND json_extract(p.value,'$.speaker') IN ('serena','dylan','ye')`)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function mahjongRooms({db, one, all, run, fail, availableNumber, replay}) {
  initializeArchives(db)
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_rooms(id TEXT PRIMARY KEY,number TEXT UNIQUE,updated INTEGER,version INTEGER,data TEXT);
    CREATE TABLE IF NOT EXISTS mahjong_members(person TEXT PRIMARY KEY,room TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS mahjong_members_room ON mahjong_members(room);
    CREATE TABLE IF NOT EXISTS mahjong_emote_usage (
      day TEXT NOT NULL, room TEXT NOT NULL, round INTEGER NOT NULL, seat INTEGER NOT NULL,
      kind TEXT NOT NULL, person TEXT NOT NULL, humans INTEGER NOT NULL, sends INTEGER NOT NULL,
      PRIMARY KEY(day,room,round,seat,kind)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS mahjong_frames (
      room TEXT, round INTEGER, person TEXT, version INTEGER, frame TEXT NOT NULL,
      finished INTEGER, outcome TEXT, PRIMARY KEY(room,round,person,version));
    CREATE INDEX IF NOT EXISTS mahjong_settled_seats ON mahjong_frames(room,round,version) WHERE finished IS NOT NULL;
    CREATE TABLE IF NOT EXISTS mahjong_replay_codes(
      room TEXT NOT NULL, round INTEGER NOT NULL, person TEXT NOT NULL,
      code TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(room,round,person));
    CREATE INDEX IF NOT EXISTS mahjong_code_expiry ON mahjong_replay_codes(expires);
    CREATE INDEX IF NOT EXISTS mahjong_match_finished ON mahjong_frames(person,room,finished) WHERE finished IS NOT NULL;
    CREATE INDEX IF NOT EXISTS mahjong_finished ON mahjong_frames(person,finished DESC) WHERE finished IS NOT NULL;`)
  initializeSpeakerPreferences(db)
  const offers = wallOffers({db,one,run,fail})
  const responses = responseHistory(db,sichuan)
  const peak=peakContest({db,one,all,run,fail})
  const king=kingContest({db,one,all,run,fail})
  const weekend=weekendContest({db,one,all,run,fail})
  const watch=mahjongWatch({db,one,all,run,fail,board,matchFinished,publicSpeaker})
  // A recent settlement admits all settled hands of this player's match.
  // The room number can be reused, so group by the immutable room id.
  const recentRooms = 'SELECT DISTINCT room FROM mahjong_frames WHERE person=? AND finished>=?'
  function requireRecentMatch(person,id,now) {
    if (typeof id!=='string' || !one('SELECT 1 FROM mahjong_frames WHERE person=? AND room=? AND finished>=? LIMIT 1',
      person,id,historyWindow.historyStart(now))) fail('回放不存在',404)
  }
  function startRound(room,offers,id,scope,now,deal) {
    if(room.mixedBotVersion && !room.game)room.mixedBotSeats=seats.filter(i=>!room.people[i])
    delete room.privateDraw
    delete room.drawVote
    room.game = offers.start(room,id,scope,now,deal)
    weekend.startStars(room,now)
    king.crowns(room,now)
    room.emotes = []
    resetWeekendTimer(room.weekend)
    room.recordReplay = !room.weekend && !room.peak
    room.pickIndices = seats.map(()=>null)
    room.picks = seats.map(()=>null)
    room.quickExchange = true
    room.quickBotTurns = rulesFor(room.game)===standard && room.people.some(p=>!p)
    delete room.botReply
    room.marks = seats.map(()=>[])
    room.voiceEvents = []
    room.eventNumber = 0
    room.exchangedAt = null
  }
  function memberWithSpeaker(me) {
    const preference = one('SELECT speaker FROM mahjong_speaker_preferences WHERE person=?',me.id)
    const avatar = one('SELECT avatar FROM player_profiles WHERE person=?',me.id)?.avatar || ''
    return {...me,avatar,...(preference ? {speaker:preference.speaker} : {})}
  }
  function transferSpeaker(from,to) {
    run(`INSERT INTO mahjong_speaker_preferences(person,speaker,chosen_at)
      SELECT ?,speaker,chosen_at FROM mahjong_speaker_preferences WHERE person=?
      ON CONFLICT(person) DO UPDATE SET speaker=excluded.speaker,chosen_at=excluded.chosen_at
      WHERE excluded.chosen_at > mahjong_speaker_preferences.chosen_at`,to,from)
  }
  // Every authenticated request runs expiry, including each long-poll wake.
  const expireFrames=db.prepare(`DELETE FROM mahjong_frames AS f WHERE room IN (SELECT id FROM mahjong_rooms WHERE updated<=?)
      AND NOT EXISTS (SELECT 1 FROM mahjong_frames end WHERE end.person=f.person AND end.room=f.room
        AND end.round=f.round AND end.finished IS NOT NULL)`)
  const expireMembers=db.prepare('DELETE FROM mahjong_members WHERE room IN (SELECT id FROM mahjong_rooms WHERE updated<=?)')
  const expireRooms=db.prepare('DELETE FROM mahjong_rooms WHERE number IS NOT NULL AND updated<=?')
  function expire(before,now) {
    weekend.expire(now)
    king.expire(now)
    peak.expire(now)
    offers.expire(before-86400000)
    expireFrames.run(before)
    expireMembers.run(before)
    expireRooms.run(before)
  }
  function seatSpeaker(p, i) {
    return p?.speaker || (i%2 ? 'dylan' : 'serena')
  }
  // Earlier clients build an audio path directly from speaker and have only two packs.
  function publicSpeaker(person,seat) {
    const speaker=seatSpeaker(person,seat)
    return speaker==='ye' ? {speaker:'dylan',voicePack:'ye'} : {speaker}
  }
  const savePeakFrame=db.prepare('INSERT INTO mahjong_peak_frames VALUES(?,?,?,?,?,?)')
  function record(room, id, version, now, discard) {
    const ended = room.game.phase === 'ended'
    for (const seat of seats) {
      const person = room.people[seat]?.id
      if (!person) continue
      const frame = board(room, seat, true)
      // A replay annotation belongs to one accepted move and one viewer. The
      // public event can persist across multiple response and draw frames.
      if (discard?.seat===seat) frame.ownDiscard={source:discard.source,tile:discard.tile}
      frame.seatSpeakers = room.people.map((p,i)=>publicSpeaker(p,i).speaker)
      if (room.people.some(p=>p?.speaker==='ye')) frame.seatVoicePacks=room.people.map(seatSpeaker)
      if (room.weekend?.king) {
        king.record(room,id,version,frame,now)
        continue
      }
      if (room.peak) {
        frame.peak=room.peak
        savePeakFrame.run(id,frame.round,person,version,JSON.stringify(frame),ended ? now : null)
        continue
      }
      const outcome = (room.variant==='sichuan'?'血战 · ':'')+(ended && frame.results.length
        ? frame.results.map(r => frame.names[r.seat] + (r.source === null ? '自摸' : '胡牌')).join('、')
        : '流局')
      run('INSERT INTO mahjong_frames VALUES(?,?,?,?,?,?,?)',
        id,frame.round,person,version,JSON.stringify(frame),ended ? now : null,ended ? outcome : null)
    }
  }
  function mixedSelection(room,bots,level){
    if(room.practice || room.peak || room.weekend || room.variant==='sichuan' || bots<1 || bots>2){
      if(level!==undefined)fail('仅 985 混合桌可选机器人')
      return
    }
    if(level===undefined)return easy
    if(!mixedLevels.has(level))fail('请选择有效的机器人档位')
    return mixedLevels.get(level)
  }
  function automaticMove(r) {
    const g=r.game
    if (!g || g.phase==='ended') return null
    const game=rulesFor(g),actor=game.actor(g)
    const response=game.activeResponses(g).find(entry=>!r.people[entry.seat] || !entry.options.length)
    if (response && r.botReply?.seat===response.seat && !r.people[response.seat]) {
      const {kind,seat}=r.botReply
      return {respondingSeat:seat,apply:now=>step(r,now,()=>game.respond(g,kind,seat))}
    }
    const roll=g.phase==='kokushiRoll' && (actor===null || g.autoRollSeats?.includes(actor))
    const resolved=g.pending && actor===null && (g.phase==='response' || g.phase==='rob')
    if (response || roll || resolved || (actor!==null && !r.people[actor])) {
      return {respondingSeat:response?.seat, apply:now=>step(r,now,()=>playBot(game,g,response?.seat ?? actor,opponentVersion(r)))}
    }
    if (g.phase==='turn' && g.drawn && g.players[g.turn].riichi && !game.turnOptions(g).length) {
      return {discard:{seat:g.turn,tile:g.drawn,source:'riichiAuto'},
        apply:now=>step(r,now,()=>game.takeTurn(g,{kind:'discard',tile:g.drawn}),g.turn,g.players[g.turn].hand.length-1)}
    }
    return null
  }
  // Ballots live for the whole match, independently of a hand or turn.
  // Use the room alarm so a disconnected table also closes after a restart.
  function nextDue(r) {
    const move=automaticMove(r) ? r.due : null
    const deadline=r.dissolveVote?.deadline
    return deadline==null ? move : move==null ? deadline : Math.min(move,deadline)
  }
  function dissolve(id,r) {
    const g=r.game
    if (g && g.phase!=='ended') run('DELETE FROM mahjong_frames WHERE room=? AND round=?',id,g.round)
    run('DELETE FROM mahjong_members WHERE room=?',id)
    run('DELETE FROM mahjong_rooms WHERE id=?',id)
    return {room:null,dissolved:true}
  }
  function endBallot(r,reason) {
    if (r.dissolveVote?.proposal)
      r.dissolveVote={revision:r.dissolveVote.revision+1,[reason]:true}
  }
  function dissolveConsent(r,self,now) {
    if (r.practice || r.weekend || r.peak || !multiplayerMatch(r)) return null
    const vote=r.dissolveVote
    if (!vote?.proposal) return vote || {revision:0}
    return {revision:vote.revision,proposal:vote.proposal,requester:seatName(r,vote.seat),
      mine:vote.yes[self],owner:self===vote.seat,agreed:vote.yes.filter(Boolean).length,
      remainingMs:Math.max(0,vote.deadline-now)}
  }
  function ballot(r,self,action,body,now) {
    const consent=dissolveConsent(r,self,now)
    if (!consent) fail('仅多人好友桌可申请解散',409)
    if (action==='mjdissolverequest') {
      if (consent.proposal || body.revision!==consent.revision) fail('解散申请已更新',409)
      // A pending draw must not still be actionable behind the new ballot.
      if (r.drawVote?.id && !r.drawVote.rejected) r.drawVote={revision:r.drawVote.revision+1}
      r.dissolveVote={proposal:randomUUID(),seat:self,revision:consent.revision+1,
        deadline:now+180000,yes:r.people.map((p,i)=>!p || i===self)}
    } else {
      if (!consent.proposal || body.proposal!==consent.proposal) fail('解散申请已结束',409)
      if (typeof body.agree!=='boolean') fail('请选择同意或拒绝')
      if (!body.agree) endBallot(r,'rejected')
      else if (!consent.mine) {
        r.dissolveVote.yes[self]=true
        r.dissolveVote.revision++
      }
    }
  }
  function tick(row,now) {
    const r=JSON.parse(row.data), g=r.game
    if (r.peak && now>=r.peak.endsAt) {peak.expire(now);return}
    if (r.weekend && now>=r.weekend.endsAt) {
      if(r.weekend.king)king.expire(now)
      else weekend.expire(now)
      return
    }
    if (r.dissolveVote?.deadline<=now) return dissolve(row.id,r)
    if (!g || now<r.due) return
    const move=automaticMove(r)
    if (!move) return
    const before={phase:g.phase,pending:g.pending,round:g.round,turn:g.turn,discards:g.discards}
    if (g.pending) g.pending.sinceVersion ??= row.version
    move.apply(now)
    saveChange(row,r,now,before,{action:'mjstate',self:null,respondingSeat:move.respondingSeat,discard:move.discard})
  }
  function saveChange(row,r,now,before,{respondingSeat,action,self,kind,discard}) {
    const g=r.game
    if (matchFinished(r)) delete r.dissolveVote
    row.version++
    if (g?.pending) g.pending.sinceVersion ??= row.version
    if (r.peak) {
      if(g.phase==='ended' && before.phase!=='ended') peak.settle(row.id,r,now)
    } else if (r.weekend?.king) {
      if(!['mjvoice','mjemote'].includes(action))record(r,row.id,row.version,now,discard)
    } else if (r.weekend) {
      // Weekend records keep a single private game instead of per-seat frames.
      if (discard && privateWeekendRecords(r.weekend) && g.wallAudit) {
        g.ownDiscards ??= []
        g.ownDiscards.push({moveIndex:g.wallAudit.moves.length-1,source:discard.source,tile:discard.tile})
      }
      if (g.phase==='ended' && before.phase!=='ended') weekend.settle(row.id,r,now)
    } else {
      responses.record(row,r,now,before,respondingSeat,action)
      watch.record(row,r,now,self,action==='mjrespond' || action==='mjturn' ? kind : action==='mjexchange' ? 'exchange' : null)
    }
    if (r.peak && !['mjvoice','mjemote'].includes(action)) record(r,row.id,row.version,now,discard)
    else if (r.recordReplay && r.game && action!=='mjvoice' && !(['mjleave','mjnext'].includes(action) && r.game.phase==='ended'))
      record(r,row.id,row.version,now,discard)
    run('UPDATE mahjong_rooms SET data=?,updated=?,version=? WHERE id=?',JSON.stringify(r),now,row.version,row.id)
  }
  function multiplayerMatch(room) {
    return room.people.filter(Boolean).length >= 2 && !matchFinished(room)
  }
  // An opaque generation per room prevents stale selections joining a recycled number.
  const tableKey=id=>createHash('sha256').update(id).digest('hex').slice(0,16)
  function lobbyTables() {
    const rows=all(`SELECT id,number,CASE
      WHEN json_extract(data,'$.game.phase')='ended'
        AND json_extract(data,'$.game.round')>=json_extract(data,'$.roundLimit') THEN 'ended'
      WHEN json_type(data,'$.game')='object' THEN 'playing'
      WHEN (SELECT COUNT(*) FROM mahjong_members WHERE room=mahjong_rooms.id)>=4 THEN 'full'
      ELSE 'open' END AS state FROM mahjong_rooms WHERE number GLOB '[1-9]'`)
    return Object.fromEntries(rows.map(({id,number,state})=>[number,{state,key:tableKey(id)}]))
  }
  function handle(action, me, body, now, preparedDeal) {
    responses.expire(now)
    if (['mjpeak','mjpeakstart','mjpeakregister','mjpeakreply','mjpeakduel'].includes(action)) {
      if (!one('SELECT 1 FROM wechat_accounts WHERE person=?',me.id)) fail('请使用微信小程序参加巅峰单排',403)
      if (action==='mjpeakregister') peak.challenge.register(me.id,body,now)
      if (action==='mjpeakreply') peak.challenge.duels.reply(me.id,body,now)
      if (action==='mjpeak') return peak.board(me,now,body.rulesVersion)
      if (action==='mjpeakregister' || action==='mjpeakreply') return peak.board(me,now,3)
      const enter=action==='mjpeakduel'?peak.challenge.duels.enter:peak.enter
      const id=enter(me,body,now,preparedDeal,(id,event,deal,start)=>{
        // Older clients only know how to open single-hand ranked rooms.
        const roundLimit=body.roundLimit===4 ? 4 : 1
        const room={host:0,peak:event,peakReference:deal.reference,peakStart:roundLimit===4 ? start : undefined,roundLimit,minDealerMa:match.defaultMinDealerMa,
          people:[{...memberWithSpeaker(me),ready:true},null,null,null],game:null}
        startRound(room,offers,id,null,now,deal)
        run('INSERT INTO mahjong_rooms VALUES(?,NULL,?,?,?)',id,now,1,JSON.stringify(room))
        record(room,id,1,now)
      })
      return typeof id==='string' ? handle('mjstate',me,{id},now) : id
    }
    if (action==='mjcupreplays'||action==='mjweekendreplay') {
      if(!one('SELECT 1 FROM wechat_accounts WHERE person=?',me.id))fail('请使用微信小程序查看自己的比赛',403)
      if(action==='mjweekendreplay'){
        const record=weekend.recording(me,body,now)
        return replay ? replay.weekend(record) : weekendFrames(record)
      }
      if(body.mode==='king')return king.history(me)
      if(body.mode==='weekend')return weekend.history(me,now)
      fail('请选择赛事')
    }
    if (['mjking','mjkingjoin','mjkingcancel','mjkingstart','mjkingreplay','mjweekend','mjweekendstart'].includes(action)) {
      const tournament=action.startsWith('mjking')
      if (tournament && !one('SELECT 1 FROM wechat_accounts WHERE person=?',me.id)) fail('请使用微信小程序参加王者锦标赛',403)
      if (action==='mjking') return king.board(me,body.event,now)
      if (action==='mjkingreplay') return king.replay(me,body)
      if (action==='mjkingjoin'||action==='mjkingcancel')return king.signup(me,body.event,now,action==='mjkingjoin')
      if (!tournament && !one('SELECT 1 FROM wechat_accounts WHERE person=?',me.id)) fail('请使用微信小程序参加周末赛',403)
      if (action==='mjweekend') return weekend.standings(me,now)
      const contest=tournament?king:weekend
      const id=contest.enter(me,body,now,(id,event,roundLimit)=>{
        const room={host:0,weekend:event,roundLimit,minDealerMa:match.defaultMinDealerMa,
          people:[{...memberWithSpeaker(me),ready:true},null,null,null],game:null}
        startRound(room,offers,id,null,now,contest.deal(id,event.offset))
        if(tournament)record(room,id,1,now)
        // Private, unnumbered rooms can be resumed independently of the ordinary lobby.
        run('INSERT INTO mahjong_rooms VALUES(?,NULL,?,?,?)',id,now,1,JSON.stringify(room))
      })
      return handle('mjstate',me,{id},now)
    }
    if (body.tableKey!==undefined && (action==='mjjoin' || action==='mjwatchfind' && !body.id)) {
      const table=one('SELECT id FROM mahjong_rooms WHERE number=?',String(body.number || ''))
      if (!table || tableKey(table.id)!==body.tableKey) fail('房间已变更，请重新选择',409)
    }
    if (action.startsWith('mjwatch')) return watch.handle(action,me,body,now)
    if (action==='mjmatches') {
      const byRound = body.byRound === true
      const rows=all(`SELECT f.room AS id,f.round,f.finished,last.roundCount,
        json_extract(f.frame,'$.names') AS names,json_extract(f.frame,'$.variant') AS variant,
        json_extract(f.frame,'$.bloodVersion') AS bloodVersion,json_extract(f.frame,'$.cap') AS cap,
        json_extract(first.frame,'$.openingScores') AS opening, f.outcome,
        (SELECT json_group_array(json_extract(p.value,'$.score')) FROM json_each(f.frame,'$.players') p) AS scores,
        (SELECT json_group_object((json_extract(f.frame,'$.dealer')-json_extract(peer.frame,'$.dealer')+4)%4,peer.person)
          FROM mahjong_frames peer WHERE peer.room=f.room AND peer.round=f.round AND peer.version=f.version
          AND peer.finished IS NOT NULL) AS people
        FROM mahjong_frames f JOIN (
          SELECT room,MIN(round) AS firstRound,MIN(version) AS firstVersion,MAX(round) AS lastRound,
            MAX(version) AS version,COUNT(DISTINCT round) AS roundCount FROM mahjong_frames
          WHERE person=? AND finished IS NOT NULL AND room IN (${recentRooms}) GROUP BY room${byRound ? ',round' : ''}
        ) last ON f.room=last.room AND f.round=last.lastRound AND f.version=last.version
        JOIN mahjong_frames first ON first.room=f.room AND first.round=last.firstRound AND first.person=f.person AND first.version=last.firstVersion
        WHERE f.person=? AND f.finished IS NOT NULL ORDER BY f.finished DESC,f.room,f.round DESC`,me.id,me.id,historyWindow.historyStart(now),me.id)
      return {historyNow:now,...(byRound ? {byRound:true} : {}),items:rows.map(row=>{
        const names=JSON.parse(row.names), scores=JSON.parse(row.scores), people=JSON.parse(row.people)
        const opening = JSON.parse(row.opening)
        if (byRound && !Array.isArray(opening)) throw Error('该局缺少起始分数')
        const points = scores.map((score,i)=>score-(opening?.[i] || 0))
        // Each human has a recording from their own seat. Relative dealer positions align those recordings.
        const participants=names.map((name,i)=>({
          key:people[i] || (/^机器人[1-4]$/.test(name) ? 'bot:'+name : 'seat:'+row.id+':'+i),
          name,score:points[i]
        }))
        return {...variantOf(row),id:row.id,round:byRound ? row.round : row.roundCount,finished:row.finished,names,total:points[0],participants,
          ...(byRound ? {humansOnly:Object.keys(people).length===4,outcome:row.outcome} : {})}
      })}
    }
    if (action==='mjmatchrounds') {
      requireRecentMatch(me.id,body.id,now)
      const items=all(`SELECT f.round,f.finished,f.outcome,
        (SELECT json_group_array(json_extract(p.value,'$.avatar')) FROM json_each(f.frame,'$.players') p) AS avatars,
        (SELECT json_group_array(json_extract(p.value,'$.score')-json_extract(f.frame,'$.openingScores['||p.key||']'))
          FROM json_each(f.frame,'$.players') p) AS points,
        json_extract(f.frame,'$.players[0].score') AS total,
        json_extract(f.frame,'$.players[0].score')-json_extract(f.frame,'$.openingScores[0]') AS delta
        FROM mahjong_frames f JOIN (
          SELECT round,MAX(version) AS version FROM mahjong_frames
          WHERE person=? AND room=? AND finished IS NOT NULL GROUP BY round
        ) last ON f.round=last.round AND f.version=last.version
        WHERE f.person=? AND f.room=? ORDER BY f.round`,me.id,body.id,me.id,body.id)
      if (!items.length) fail('回放不存在',404)
      const opening = items[0].total - items[0].delta
      return {historyNow:now,avatars:JSON.parse(items.at(-1).avatars),
        items:items.map(({points,avatars,...row})=>({...row,points:JSON.parse(points),total:row.total-opening}))}
    }
    if (action==='mjreplays') return {items:all(`SELECT room AS id,round,finished,outcome FROM mahjong_frames
      WHERE person=? AND finished IS NOT NULL AND room IN (${recentRooms})
      ORDER BY finished DESC,rowid DESC LIMIT 5`,me.id,me.id,historyWindow.historyStart(now))}
    if (action==='mjreplay' && body.code!==undefined) {
      const invalid=()=>fail('回放码无效或已过期',404)
      if (typeof body.code!=='string' || !/^[0-9A-F]{16}$/.test(body.code) ||
          body.id!==undefined || body.round!==undefined) invalid()
      const ref=one('SELECT room,round,person FROM mahjong_replay_codes WHERE code=? AND expires>?',body.code,now)
      if (!ref) invalid()
      const {room,round,person}=ref
      requireRecentMatch(person,room,now)
      if (!one('SELECT 1 FROM mahjong_frames WHERE room=? AND round=? AND person=? AND finished IS NOT NULL',room,round,person)) invalid()
      return replay ? replay.read(room,round,person,true) : readReplay(db,room,round,person,true)
    }
    if (action==='mjreplay' || action==='mjreplaycode') {
      requireRecentMatch(me.id,body.id,now)
      if (!Number.isSafeInteger(body.round)) fail('回放不存在',404)
      if (!one('SELECT 1 FROM mahjong_frames WHERE person=? AND room=? AND round=? AND finished IS NOT NULL',me.id,body.id,body.round))
        fail('回放不存在',404)
      if (action==='mjreplaycode') {
        const key=[body.id,body.round,me.id]
        run('DELETE FROM mahjong_replay_codes WHERE expires<=?',now)
        if (body.revoke===true) {
          run('DELETE FROM mahjong_replay_codes WHERE room=? AND round=? AND person=?',...key)
          return {revoked:true}
        }
        const previous=one('SELECT code,expires FROM mahjong_replay_codes WHERE room=? AND round=? AND person=?',...key)
        const deadline=historyWindow.historyExpiry(
          one('SELECT MAX(finished) AS last FROM mahjong_frames WHERE room=? AND person=?',body.id,me.id).last
        )
        // Codes issued before the window changed may have a later stored expiry.
        if (previous) return {code:previous.code,expires:Math.min(previous.expires,deadline)}
        const code=randomBytes(8).toString('hex').toUpperCase()
        const expires=Math.min(now+historyWindow.dayMs,deadline)
        run('INSERT INTO mahjong_replay_codes(room,round,person,code,expires) VALUES(?,?,?,?,?)',...key,code,expires)
        return {code,expires}
      }
      if (replay) return replay.read(body.id,body.round,me.id)
      return readReplay(db,body.id,body.round,me.id)
    }
    const mine = one('SELECT room FROM mahjong_members WHERE person=?',me.id)?.room
    const soloScope='solo/'+me.id
    if (action==='mjwalloffer' && body.for==='mjsolo') {
      return mine ? {existing:true} : offers.prepare(soloScope,now)
    }
    if (mine && body.id && body.id!==mine && (action==='mjstate' || action==='mjrematch') &&
        one("SELECT id FROM mahjong_rooms WHERE id=? AND json_extract(data,'$.previousMatch')=?",mine,body.id)) {
      return handle('mjcurrent',me,{},now)
    }
    let id = body.id, changed = false
    const solo = action==='mjsolo'
    const creating = action==='mjcreate' || solo
    if (action==='mjcurrent' || creating) id = mine
    if (action==='mjcurrent' && !id) return body.includeTables===true ? {room:null,tables:lobbyTables()} : {room:null}
    if (creating && !id) {
      id = randomUUID()
      const {roundLimit = solo ? 1 : match.defaultRoundLimit} = body
      const limits = solo ? match.practiceRoundLimits : match.roundLimits
      if (body.roundLimit!==undefined && !limits.includes(roundLimit)) fail('请选择有效局数')
      const {variant='985',cap=match.bloodCaps[0]}=body
      if (!['985','sichuan'].includes(variant)) fail('请选择有效的麻将玩法')
      if (variant==='sichuan' && !match.bloodCaps.includes(cap)) fail('请使用新版选择 5、6 或 7 番封顶')
      const minDealerMa=variant==='sichuan'?0:(body.minDealerMa===undefined?match.defaultMinDealerMa:body.minDealerMa)
      if (variant==='985' && !match.validMinDealerMa(minDealerMa)) fail('请选择有效的初始最低码量')
      const room = {...variantOf({variant,cap,bloodVersion:cap>5?2:body.bloodVersion}),host:0,roundLimit,minDealerMa,people:[memberWithSpeaker(me),null,null,null],game:null}
      if (!solo && body.confirmBotFill===true) room.confirmBotFill=true
      if (solo) {
        room.practice = true
        room.people[0].ready = true
        offers.contribute(soloScope,me.id,body.wallShare,now)
        startRound(room,offers,id,soloScope,now)
      }
      run('INSERT INTO mahjong_rooms VALUES(?,?,?,?,?)',id,availableNumber({friends:!solo}),now,1,JSON.stringify(room))
      run('INSERT INTO mahjong_members VALUES(?,?)',me.id,id)
      if (solo) record(room,id,1,now)
    } else if (action==='mjjoin') {
      if (typeof body.number!=='string' || !/^[1-9]\d?$/.test(body.number)) fail('请选择有效房间号')
      id = one('SELECT id FROM mahjong_rooms WHERE number=?',body.number)?.id
      if (body.id !== undefined) fail('请在麻将大厅选择房间号加入',410)
      if (!id) fail('没有找到这个麻将房间',404)
      if (mine && mine!==id) fail('请先退出当前麻将房间',409)
    } else if (action!=='mjcurrent' && !creating && (!mine || id!==mine)) {
      if (typeof id!=='string' || !(one('SELECT 1 FROM king_entries WHERE room=? AND person=?',id,me.id) || one('SELECT 1 FROM mahjong_weekend_entries WHERE room=? AND person=?',id,me.id) || one('SELECT 1 FROM mahjong_peak_entries WHERE room=? AND person=?',id,me.id) || peak.challenge.duels.owns(id,me.id,now)))
        fail('你已不在这个麻将房间',403)
    }
    if (action==='mjnext') peak.sweep(now)
    const row = one('SELECT * FROM mahjong_rooms WHERE id=?',id)
    if (!row) fail('房间已结束',404)
    const r = JSON.parse(row.data)
    if (r.weekend || r.peak) {
      if (action==='mjleave') return {room:null}
      if (!['mjstate','mjexchange','mjturn','mjrespond','mjkokushiroll','mjnext','mjvoice','mjemote'].includes(action))
        fail((r.peak?'巅峰单排':r.weekend.king?'王者锦标赛':'周末赛')+'不支持此操作',403)
    }
    // Pre-limit rooms already beyond the default can finish their current hand.
    r.roundLimit ??= Math.max(match.defaultRoundLimit,r.game?.round || 0)
    if (r.previousMatch && r.roundLimit===1 && !r.weekend && !r.peak) r.practice=true
    r.minDealerMa ??= match.legacyMinDealerMa
    // A command may reach the server before the already-due timer runs.
    if (r.dissolveVote?.deadline<=now) return dissolve(id,r)
    let self = r.people.findIndex(p => p?.id===me.id)
    if (action==='mjjoin' && self===-1) {
      if (r.variant==='sichuan' && (body.supportsSichuan!==true || r.bloodVersion===2 && body.bloodVersion!==2 ||
          r.cap>5 && body.supportsHighCaps!==true))
        fail('请更新小程序后加入川麻房间',409)
      if (r.game) fail('这桌已经开局',409)
      watch.joining(id,me.id)
      self = r.people.indexOf(null)
      if (self<0) fail('房间已满',409)
      endBallot(r,'rosterChanged')
      r.people[self] = memberWithSpeaker(me)
      run('INSERT INTO mahjong_members VALUES(?,?)',me.id,id)
      changed = true
    }
    if (self<0) fail('请先加入房间',403)
    const g = r.game,game=rulesFor(g)
    const nextScope=id+'/'+(g ? g.round+1 : 1), rematchScope=id+'/rematch'
    if (action==='mjwalloffer') {
      if (body.for==='mjnext' && body.round!==undefined && body.round!==g?.round) fail('牌桌已更新',409)
      if (body.for==='mjready' && !g || body.for==='mjnext' && g?.phase==='ended' && !matchFinished(r))
        return offers.prepare(nextScope,now)
      if (body.for==='mjrematch' && matchFinished(r)) return offers.prepare(rematchScope,now)
      fail('准备阶段已结束，请刷新牌桌',409)
    }
    if (g?.pending) g.pending.sinceVersion ??= row.version
    if (action==='mjemote') {
      if (!g || g.round!==body.round || g.phase==='ended') fail('这一局已结束',409)
      const {target,kind} = body
      const menu = target===0 ? [...emoteMenu.expressions,...emoteMenu.quickPhrases] : emoteMenu.interactions
      if (!seats.includes(target) || !menu.some(item=>item.kind===kind)) fail('请选择有效的表情')
      const response = game.activeResponses(g).find(entry=>entry.seat===self)
      if (seatOptions(g,self,response).some(option=>option.kind==='win'))
        fail('请先处理胡牌，再发互动',409)
      const recent = (r.emotes || []).filter(event=>now-event.at<emoteCooldownMs)
      const remaining = remainingEmoteCooldown(r, self, now)
      if (remaining) fail('请等' + Math.ceil(remaining / 1000) + '秒再发', 429)
      r.emoteSequence = (r.emoteSequence || 0) + 1
      r.emotes = [...recent,{id:r.emoteSequence,kind,from:self,to:(self+target)%4,at:now}]
      // Social events must not invalidate an in-flight discard or create a replay frame.
      run('UPDATE mahjong_rooms SET data=? WHERE id=?',JSON.stringify(r),id)
      run(`INSERT INTO mahjong_emote_usage(day,room,round,seat,kind,person,humans,sends)
        VALUES(date(? / 1000, 'unixepoch', '+8 hours'),?,?,?,?,?,?,1)
        ON CONFLICT(day,room,round,seat,kind) DO UPDATE SET sends=sends+1`,
        now,id,g.round,self,kind,me.id,r.people.filter(Boolean).length)
      return {sent:true,cooldownMs:emoteCooldownMs}
    }
    if (['mjexchange','mjprivatedraw','mjdrawrequest','mjdrawvote'].includes(action) && ceremonyView(r,self,now))
      fail('正在颁奖，请稍后换牌',409)
    const before = {phase:g?.phase,pending:g?.pending, round:g?.round, turn:g?.turn, discards:g?.discards}
    let respondingSeat, discard
    if (action==='mjdissolverequest' || action==='mjdissolvevote') {
      ballot(r,self,action,body,now)
      if (r.dissolveVote.yes?.every(Boolean)) return dissolve(id,r)
      // Wake long polls without invalidating a discard or recording a replay frame.
      run('UPDATE mahjong_rooms SET data=?,updated=? WHERE id=?',JSON.stringify(r),now,id)
    } else if (action==='mjprivatedraw') {
      if (!canRequestDraw(g) || body.round!==g.round) fail('这一局已结束或已有玩家确认胡牌',409)
      if (typeof body.enabled!=='boolean') fail('请选择开启或关闭')
      const prior=privateDrawFor(r,self)
      if (body.revision!==prior.revision && !(body.revision===prior.revision-1 && body.enabled===prior.enabled))
        fail('你的弃胡可流局状态已更新',409)
      if (prior.enabled!==body.enabled) {
        r.privateDraw ??= {}
        r.privateDraw[self]={enabled:body.enabled,revision:prior.revision+1}
        if (r.people.every((person,i)=>!person || privateDrawFor(r,i).enabled)) {
          // The public draw event must not identify who enabled the setting last.
          finishAgreedDraw(r,g.turn,now)
          changed=true
        } else {
          run('UPDATE mahjong_rooms SET data=? WHERE id=?',JSON.stringify(r),id)
        }
      }
    } else if (action==='mjdrawrequest' || action==='mjdrawvote') {
      if (!canRequestDraw(g) || body.round!==g.round) fail('本局已结束或已有玩家确认胡牌',409)
      if (r.dissolveVote?.proposal) fail('正在表决是否解散房间',409)
      let vote=r.drawVote
      if (action==='mjdrawrequest') {
        if (body.revision!==(vote?.revision || 0) || (vote?.id && !vote.rejected)) fail('流局申请已更新',409)
        vote=r.drawVote={id:randomUUID(),seat:self,revision:(vote?.revision || 0)+1,
          yes:r.people.map((person,i)=>!person || i===self)}
      } else {
        if (!vote?.id || vote.rejected || body.proposal!==vote.id) fail('这次流局申请已结束',409)
        if (typeof body.agree!=='boolean') fail('请选择同意或拒绝')
        if (!vote.yes[self]) {
          if (body.agree) vote.yes[self]=true
          else vote.rejected=true
          vote.revision++
        }
      }
      if (vote.yes.every(Boolean)) {
        finishAgreedDraw(r,vote.seat,now)
        changed=true
      } else {
        // Ballot updates do not invalidate a discard or create extra replay frames.
        run('UPDATE mahjong_rooms SET data=? WHERE id=?',JSON.stringify(r),id)
      }
    } else if (action==='mjleave') {
      if (g && multiplayerMatch(r)) fail('多人对局已开局，请在整场结束后退出',409)
      if (r.drawVote && !r.drawVote.rejected) { r.drawVote.rejected=true; r.drawVote.revision++ }
      endBallot(r,'rosterChanged')
      watch.leaving(id,me.id)
      if (g) r.formerPlayers=[...new Set([...(r.formerPlayers || []),me.id])]
      run('DELETE FROM mahjong_members WHERE person=?',me.id)
      if (g && g.phase!=='ended') run('DELETE FROM mahjong_frames WHERE room=? AND round=? AND person=?',id,g.round,me.id)
      if (matchFinished(r) && !r.finalNames) r.finalNames=seats.map(i=>seatName(r,i))
      // Keep the original supplier visible after a finished match.
      for (const player of g?.players || []) {
        const liability = player.honorLiability
        if (liability?.payer === self) liability.payerName = seatName(r,self)
      }
      r.people[self] = null
      if (!r.people.some(Boolean)) {
        run('DELETE FROM mahjong_rooms WHERE id=?',id)
        return {room:null}
      }
      if (self===r.host) r.host = r.people.findIndex(Boolean)
      changed = true
    } else if (action==='mjvoice') {
      if (!['serena','dylan','ye'].includes(body.speaker)) fail('请选择列表中的报牌声')
      run(`INSERT INTO mahjong_speaker_preferences(person,speaker,chosen_at) VALUES(?,?,?)
        ON CONFLICT(person) DO UPDATE SET speaker=excluded.speaker,chosen_at=excluded.chosen_at`,
        me.id,body.speaker,now)
      if (r.people[self].speaker !== body.speaker) {
        r.people[self].speaker = body.speaker
        changed = true
      }
    } else if (action==='mjready') {
      if (g) fail('这桌已经开局',409)
      offers.contribute(nextScope,me.id,body.wallShare,now)
      if (!r.people[self].ready) {
        r.people[self].ready = true
        changed = true
      }
    } else if (action==='mjstart') {
      if (self!==r.host) fail('由房主开局',403)
      if (body.version!==row.version || g) fail('牌桌已更新',409)
      if (!allReady(r.people)) fail('等所有真人点准备后再开始',409)
      const bots=r.people.filter(p=>!p).length
      if ((r.confirmBotFill && bots || body.confirmedBots!==undefined) && body.confirmedBots!==bots) fail('入座人数已变，请重新确认',409)
      r.mixedBotVersion=mixedSelection(r,bots,body.botLevel)
      startRound(r,offers,id,nextScope,now)
      changed = true
    } else if (action==='mjrematch') {
      if (!matchFinished(r) || r.formerPlayers?.length) fail('原班续桌需要原场结束且所有牌友仍在桌上',409)
      const bots=r.people.filter(p=>!p).length
      if (self===r.host && !r.practice && bots && body.confirmedBots!==bots) fail('请确认补位机器人的人数',409)
      if(self!==r.host && body.botLevel!==undefined)fail('由房主选择机器人',403)
      if(self===r.host && !r.people[self].rematchReady)
        r.rematchBotVersion=mixedSelection(r,bots,body.botLevel)
      offers.contribute(rematchScope,me.id,body.wallShare,now)
      r.people[self].rematchReady=true
      if (r.people.every(p=>!p || p.rematchReady)) {
        const nextId=randomUUID()
        const next={...variantOf(r),host:r.host,roundLimit:r.roundLimit,minDealerMa:r.minDealerMa,previousMatch:id,
          mixedBotVersion:r.rematchBotVersion ?? mixedSelection(r,bots),
          ...(r.practice ? {practice:true} : {}),
          people:r.people.map(p=>p && memberWithSpeaker({id:p.id,name:p.name,ready:true}))}
        startRound(next,offers,nextId,rematchScope,now)
        watch.clearForRematch(id)
        run('UPDATE mahjong_rooms SET id=?,data=?,updated=?,version=1 WHERE id=?',nextId,JSON.stringify(next),now,id)
        run('UPDATE mahjong_members SET room=? WHERE room=?',nextId,id)
        record(next,nextId,1,now)
        return handle('mjcurrent',me,{},now)
      }
      // A confirmation updates the waiting seats, never the archived final board.
      const saved=JSON.stringify(r)
      if (saved!==row.data) {
        row.version++
        run('UPDATE mahjong_rooms SET data=?,updated=?,version=? WHERE id=?',saved,now,row.version,id)
      }
    } else if (action==='mjnext') {
      if (g?.phase!=='ended') fail('牌桌已更新',409)
      if (matchFinished(r)) fail('本场已结束',409)
      if (body.round === undefined ? body.version!==row.version : body.round!==g.round) fail('牌桌已更新',409)
      const person = r.people[self]
      if(r.peak?.duel){
        preparedDeal=peak.challenge.duels.next(id,r,now)
      }else if(r.peak?.day){
        preparedDeal=peak.daily.prepare(r.peak.day,me.id,r.peak.today,r.peak.botVersion)
      }else if (r.peak) {
        const version=peak.nextVersion(id,r.peak)
        if (!preparedDeal) return {preparePeak:version}
        if (preparedDeal.botVersion!==version) fail('段位已更新，请重新开始下一局',409)
      }
      if (!r.weekend && !r.peak) offers.contribute(nextScope,me.id,body.wallShare,now)
      if (person.nextReadyRound!==g.round) {
        person.nextReadyRound = g.round
        if (nextReadyCount(r)===4) {
          const deal=r.peak ? preparedDeal : r.weekend && (r.weekend.king?king:weekend).deal(id,r.weekend.offset+g.round)
          if (r.peak) {
            r.peak.number++
            r.peak.botVersion=deal.botVersion
            r.peakReference=deal.reference
            delete r.peak.result
          }
          startRound(r,offers,id,nextScope,now,deal)
        }
        changed = true
      }
    } else if (action==='mjexchange') {
      if (g?.round!==body.round || g.phase!=='exchange') fail('换牌已结束',409)
      const indices = body.indices, hand = g.players[self].hand
      if (!Array.isArray(indices) || indices.length!==3 || new Set(indices).size!==3 ||
        !indices.every(i=>Number.isInteger(i) && i>=0 && i<hand.length) ||
        !game.validExchange(indices.map(i=>hand[i]))) fail(game===blood?'请选择同门三张':'请选择同门三张或三张幺九字牌')
      if (!r.picks[self]) {
        if (!r.pickIndices) r.pickIndices = seats.map(()=>null)
        r.pickIndices[self] = indices.slice()
        if (body.quickExchange!==true) r.quickExchange=false
        if (body.quickBotTurns!==true) r.quickBotTurns=false
        r.picks[self] = indices.map(i=>hand[i])
        finishExchange(r,now)
        changed = true
      }
    } else if (action==='mjdingque') {
      if (game!==blood || g.phase!=='dingque' || g.round!==body.round || g.players[self].missing)
        fail('定缺已结束',409)
      if (!['m','p','s'].includes(body.suit)) fail('请选择万、筒或索')
      step(r,now,()=>game.chooseSuit(g,self,body.suit))
      changed=true
    } else if (action==='mjkokushiroll') {
      if (g?.phase!=='kokushiRoll' || body.round!==g.round || body.version!==row.version) fail('牌桌已更新',409)
      if (game.actor(g)!==self) fail('只能由本次胡牌的人摇骰子',403)
      step(r,now,()=>game.rollKokushi(g))
      changed = true
    } else if (action==='mjturn' || action==='mjrespond') {
      const responding = action==='mjrespond'
      const response = responding && g && game.activeResponses(g).find(entry=>entry.seat===self)
      // Only concurrent win votes for this very offer may cross a room version change.
      const sameWinOffer = response && response.options.includes('win') && Number.isSafeInteger(body.version) &&
        body.version>=g.pending.sinceVersion && body.version<row.version
      if (!g || (body.version!==row.version && !sameWinOffer)) fail('牌桌已更新',409)
      if (responding ? !response : game.actor(g)!==self) fail('还没轮到你',403)
      if (action==='mjturn' && g.phase!=='turn' || action==='mjrespond' && !['response','rob'].includes(g.phase)) fail('牌桌已更新',409)
      const kind = body.kind, index = body.index
      let tile = body.tile
      if (kind==='openRiichi' && (responding || game!==standard || body.confirmOpenRiichi!==true))
        fail('请确认明牌立直后再出牌')
      if (kind==='discard' || kind==='riichi' || kind==='openRiichi') {
        const p = g.players[self]
        if (!Number.isInteger(index) || index<0 || index>=p.hand.length || (p.riichi && index!==p.hand.length-1)) fail('请选择可打出的手牌')
        tile = p.hand[index]
        // Older clients did not distinguish a manual discard from either timer.
        // Never infer the source from the tile, or let it change the game action.
        const source=body.discardSource
        const autoDraw=source==='autoDraw' && g.drawn===tile && index===p.hand.length-1
        const automatic=kind==='discard' && !p.riichi && (source==='fold' || autoDraw)
        if (!responding && (source==='manual' || automatic)) discard={seat:self,tile,source}
      }
      const lateTurn = !responding && r.weekend?.timeouts!=null && now>turnDeadline(r)
      try {
        // Older clients have no roll button. Their confirmed win requests an automatic fresh roll.
        if (game===standard && kind==='win' && body.manualKokushiRoll!==true) {
          g.autoRollSeats = [...(g.autoRollSeats || []), self]
        }
        if (responding) respondingSeat = self
        step(r,now,()=>action==='mjrespond' ? game.respond(g,kind,self,body.passWin === true) : game.takeTurn(g,{kind,tile}),self,index)
      } catch (error) { fail(error.message) }
      if (lateTurn) recordWeekendTimeout(r.weekend)
      changed = true
    } else if (!creating && !['mjjoin','mjstate','mjcurrent'].includes(action)) fail('没有这个操作',404)
    if (action==='mjstate' && g && now>=r.due) {
      const move=automaticMove(r)
      if (move) {
        respondingSeat=move.respondingSeat
        discard=move.discard
        move.apply(now)
        changed=true
      }
    }
    if (changed) {
      saveChange(row,r,now,before,{respondingSeat,action,self,kind:body.kind,discard})
    } else if (action === 'mjstate' || action === 'mjcurrent') {
      // Round up so a quiet table gets a full idle hour, with at most one write per minute.
      const lastSeenMinute = Math.ceil(now / 60000) * 60000
      if (row.updated < lastSeenMinute)
        run('UPDATE mahjong_rooms SET updated=? WHERE id=?', lastSeenMinute, id)
    }
    if (action==='mjleave') return {room:null}
    const watchInfo=body.watchInfo && !r.weekend && !r.peak ? watch.info(id,r,self,now) : undefined
    const emotes = action==='mjstate' && Number.isSafeInteger(body.emoteAfter)
      ? (r.emotes || []).filter(e=>e.id>body.emoteAfter && now-e.at<4000 && r.game?.phase!=='ended')
        .map(e=>({id:e.id,round:r.game.round,kind:e.kind,from:(e.from-self+4)%4,to:(e.to-self+4)%4}))
      : undefined
    const cooldown = emotes && remainingEmoteCooldown(r, self, now)
    if (action==='mjstate' && body.version===row.version) return {unchanged:true,watchInfo,emotes,emoteCooldownMs:cooldown,
      dissolveConsent:body.dissolveConsent ? dissolveConsent(r,self,now) : undefined,drawConsent:body.drawConsent ? drawConsent(r,self) : undefined}
    return {emotes,emoteCooldownMs:cooldown,room:{...variantOf(r),weekend:r.weekend,peak:peak.view(id,r),practice:!!r.practice,missedVoices:missedVoices(r,body,self,now),watchInfo,drawConsent:drawConsent(r,self),id,number:row.number,roundLimit:r.roundLimit,minDealerMa:r.minDealerMa,version:row.version,host:self===r.host,started:!!r.game,
      leaveLocked:!!r.game && multiplayerMatch(r),dissolveConsent:dissolveConsent(r,self,now),
      replayAvailable:!!r.recordReplay && r.game?.phase==='ended',
      ...(!r.weekend && !r.peak && matchFinished(r) && !r.formerPlayers?.length ? {rematch:{mine:!!r.people[self].rematchReady,
        count:r.people.filter(p=>p?.rematchReady).length,total:r.people.filter(Boolean).length}} : {}),
      ...(r.game?.phase==='ended' && !matchFinished(r) ? {
        selfNextReady:r.people[self].nextReadyRound===r.game.round, nextReadyCount:nextReadyCount(r),
        nextReadySeats:nextReadySeats(r),
      } : {}),
      selfReady:r.people[self].ready===true,allReady:allReady(r.people),
      seats:r.people.map((p,i)=>({avatar:p?.avatar || '',playerId:p?.id || '',...publicSpeaker(p,i),ready:p?.ready===true,name:p?.name || '',self:i===self,host:i===r.host})),
      ...(r.quickBotTurns && r.exchangedAt!=null ? {quickBotTurns:true} : {}),
      turnRemainingMs:r.game?.phase==='turn' && Number.isFinite(r.due)
        ? Math.max(0,turnDeadline(r)-now) : null,
      ceremony:ceremonyView(r,self,now),
      game:r.game ? board(r,self,false,body.deferKongs===true) : null, exchangeAge:r.exchangedAt===null || !r.game ? null : now-r.exchangedAt}}
  }
  return {expire,handle,transferSpeaker,nextDue,tick,peakActivity:peak.sweep,kingStats:king.statistics}
}
