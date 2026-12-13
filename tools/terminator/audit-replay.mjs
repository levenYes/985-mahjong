// Run from the initial deal with ordinary autoStep opponents, never via paired/play.
// TERMINATOR_V2_ROOT may point to a separate read-only checkout of the frozen policy.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import game from '../../miniprogram/mahjong/engine/table.js'
import tiles from '../../miniprogram/mahjong/engine/tiles.js'
import scoring from '../../miniprogram/mahjong/engine/scoring.js'
import risk from '../../miniprogram/mahjong/engine/risk-features.js'
import hints from '../../miniprogram/mahjong/engine/wait-hint.js'

const {TILE_IDS, countsFromTiles, tileIndex} = tiles
export async function loadPolicy() {
  const root = process.env.TERMINATOR_V2_ROOT
  const dir = root ? pathToFileURL(join(root,'tools/terminator')+'/') : import.meta.url
  const {compareActions} = await import(new URL('./strategy.mjs',dir))
  const {exposure} = await import(new URL('./reconsider.mjs',dir))
  return {compareActions,exposure}
}

// Give the policy a physically incomplete object. Unknown fields and attempts
// to enumerate the wall should fail even if a read has no effect on the action.
function restrict(fields) {
  return new Proxy(fields, {
    get(o,k) {
      assert.ok(Object.hasOwn(o,k), '不可见字段 '+String(k))
      return o[k]
    },
    ownKeys() { throw Error('禁止枚举牌局') },
  })
}

function visible(g, seat) {
  const view = {dealer:g.dealer, dealerMaCount:g.dealerMaCount, discards:g.discards,
    indicators:g.indicators.slice(), wall:restrict({length:g.wall.length}),
    players:g.players.map((p,i) => restrict({
      ...(i===seat ? {hand:p.hand.slice()} : {}),
      river:p.river.slice(), riichi:p.riichi, openHand:p.openHand?.slice(), passedDiscards:p.passedDiscards?.slice(),
      melds:p.melds.map(({kind,tile}) => ({kind,tile})),
    }))}
  if (g.phase === 'turn') view.drawn = g.drawn
  else view.pending = restrict({tile:g.pending.tile})
  return restrict(view)
}

function seenCounts(view, seat) {
  const publicTiles = [...view.indicators,...view.players[seat].hand]
  for (const p of view.players) {
    publicTiles.push(...p.river)
    if (p!==view.players[seat] && p.openHand) publicTiles.push(...p.openHand)
    for (const m of p.melds) publicTiles.push(...Array(m.kind==='pon'?3:4).fill(m.tile))
  }
  const seen = countsFromTiles(publicTiles)
  assert.ok(seen.every(n => n<=4))
  return seen
}

// Direct ordinary ron formula. A dealer pays extra for a hit on themselves.
// A nondealer pays extra for a hit on the winner. No liability or multiple wins.
export function exposureOracle(seat,dealer,count,wall,seen) {
  const hits = [0,0,0,0]
  const honor = ['east','south','west','north','red','green','white']
  for (const tile of TILE_IDS) {
    const offset = honor.includes(tile) ? honor.indexOf(tile) : Number(tile[0])-1
    hits[(dealer+offset)%4] += wall<count ? 4 : 4-seen[tileIndex(tile)]
  }
  const total = hits.reduce((a,b) => a+b)
  return hits.map((_,i) => i===seat ? 1 : 1+count*hits[seat===dealer?dealer:i]/total)
}

function checkRisk(view,seat,seen,tile,reported) {
  const mult = exposureOracle(seat,view.dealer,view.dealerMaCount,view.wall.length,seen)
  const dora = countsFromTiles(view.indicators.map(tiles.nextDora))
  const i = tileIndex(tile)
  const raw = view.players.map((p,j) => j===seat ? 0 : risk.ronChance(i,tile,risk.tileShape(i,seen),
    risk.opponentView(p,view.wall.length),dora))
  const weighted = raw.map((x,j) => x*mult[j])
  for (const [k,values] of Object.entries({raw,weighted})) {
    assert.ok(Math.abs(values.reduce((s,x) => s+x)-reported[k]) < 1e-10)
  }
  return weighted
}

function without(hand,tile) {
  const copy = hand.slice()
  assert.ok(copy.includes(tile))
  copy.splice(copy.indexOf(tile),1)
  return copy
}

// Rebuild the odd-count singleton and simulate replacing it by each unseen
// draw. The hypothetical draw itself no longer counts as a winning copy.
function checkSeven(view,seat,seen,discard,review) {
  const rest = without(view.players[seat].hand,discard)
  const singletons = countsFromTiles(rest).flatMap((n,i) => n%2 ? [TILE_IDS[i]] : [])
  assert.equal(singletons.length,1)
  const wait = singletons[0]
  const pairs = without(rest,wait)
  const fan = tile => {
    const score = scoring.scoreWinningHand({concealedTiles:[...pairs,tile,tile], winTile:tile,
      doraIndicators:view.indicators, melds:[], context:{winMethod:'ron',riichi:true}})
    return score.legal ? score.totalFan : 0
  }
  const oldFan = fan(wait)
  assert.ok(oldFan > 0)
  let improving = 0
  const unseen = 136-seen.reduce((a,b) => a+b)
  for (const tile of TILE_IDS) {
    const n = 4-seen[tileIndex(tile)]
    if (tile!==wait && n>1 && fan(tile)>=oldFan && n-1>4-seen[tileIndex(wait)]) improving += n
  }
  assert.equal(review.improving,improving)
  assert.equal(review.unseen,unseen)
  return {reason:review.reason,improving,unseen}
}

// One-draw attack proxy. Count unseen copies leading to a qualifying live wait
// after the best discard, without assuming a particular next wall tile.
function readyDraws(view,seat,seen,discard) {
  const p = view.players[seat]
  const hand = without(p.hand,discard)
  const others = view.players.filter((_,i) => i!==seat)
  let count = 0
  for (const [i,tile] of TILE_IDS.entries()) {
    if (seen[i]===4) continue
    const self = {hand:[...hand,tile],melds:p.melds,river:[...p.river,discard],riichi:false}
    const g = {phase:'turn',actor:0,indicators:view.indicators,players:[self,...others]}
    if (self.hand.some((_,j) => hints.waitHint(g,j,false)?.total>0)) count += 4-seen[i]
  }
  return count
}

export async function replay(index,seat,{split='dev',id='terminator-v2',onlyFirst=false,skipKanAt}={}) {
  assert.ok(['dev','confirm'].includes(split) && Number.isSafeInteger(index) && index>=0)
  assert.ok(Number.isInteger(seat) && seat>=0 && seat<4)
  const {compareActions} = await loadPolicy()
  const domain = split==='confirm' ? '985-terminator-v2' : '985-terminator-v1'
  const key = createHash('sha256').update(JSON.stringify([domain,split,index])).digest('hex')
  const g = game.newRound(undefined,20,{key})
  game.exchangeAll(g,g.players.map(p => game.suggestExchange(p.hand)))
  const changes = [], seven = [], kans = []
  let step = 0
  while (g.phase!=='ended') {
    assert.ok(++step<=600)
    if (game.actor(g)!==seat || g.phase==='kokushiRoll') {
      game.autoStep(g)
      continue
    }
    const responding = g.phase!=='turn'
    const view = visible(g,seat)
    const options = responding ? game.responseOptions(g,seat).map(kind => ({kind})) : game.turnOptions(g)
    const policy = onlyFirst && changes.length ? 'classic' : id
    const choice = compareActions(view,seat,options,responding,policy)
    const {classic,selected,review} = choice
    if (review) {
      const seen = seenCounts(view,seat)
      const before = checkRisk(view,seat,seen,classic.tile,review.before)
      if (review.reason!=='defend') seven.push(checkSeven(view,seat,seen,classic.tile,review))
      if (review.reason==='keep-flexibility') assert.deepEqual(selected,classic)
      else {
        const detail = {step,classic,selected,review}
        if (review.reason==='defend') {
          const after = checkRisk(view,seat,seen,selected.tile,review.after)
          detail.riskBySeat = {before,after}
          detail.readyDraws = [classic,selected].map(a => readyDraws(view,seat,seen,a.tile))
        }
        changes.push(detail)
      }
    }
    let action = selected
    if (selected.kind==='addedKan') {
      if (step===skipKanAt) action = compareActions(view,seat,options.filter(o => o.kind!=='addedKan'),false,policy).selected
      kans.push({step,selected,action})
    }
    if (responding) game.respond(g,action.kind,seat)
    else game.takeTurn(g,action)
  }
  const net = g.players[seat].score
  return {index,seat,split,id,dealer:g.dealer,changes,seven,kans,net,
    withoutMa:net-(g.dealerMa?.delta[seat]??0),kongMa:g.dealerMa?.kongDelta[seat]??0,
    wins:g.results.map(w => ({seat:w.seat,source:w.source,tile:w.tile,fan:w.result.totalFan,reason:w.liability?.reason}))}
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [index='387',seat='0',split='dev'] = process.argv.slice(2)
  const modes = [{id:'classic'},{id:'terminator'},{},{onlyFirst:true}]
  if (index==='387' && seat==='0' && split==='dev') modes.push({skipKanAt:61})
  for (const mode of modes) console.log(JSON.stringify({mode,...await replay(+index,+seat,{...mode,split})}))
}
