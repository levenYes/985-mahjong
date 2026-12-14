import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import game from '../../miniprogram/mahjong/engine/table.js'
import {checkTable, scores, seats} from './fixtures.mjs'

const zero = () => [0,0,0,0]
const honors = ['east','south','west','north','red','green','white']
const terminals = new Set([...honors,'1m','9m','1p','9p','1s','9s'])
const sum = a => a.reduce((x,y)=>x+y,0)
function exempt(p) {
  // Thirteen distinct orphans, or twelve distinct plus one repeated orphan.
  return !p.melds.length && p.hand.length===13 && p.hand.every(t=>terminals.has(t)) &&
    new Set(p.hand).size>=12
}
function target(tile) {
  if (honors.includes(tile)) return honors[(honors.indexOf(tile)+1)%7]
  return (Number(tile[0])%9+1)+tile[1]
}
function hit(tile,dealer) {
  const offset = honors.includes(tile) ? honors.indexOf(tile) : Number(tile[0])-1
  return (dealer+offset)%4
}

// Count hits in aggregate. Do not call ma-payments, use recorded payments,
// or take a dealerMa.delta as an input to the expected balance.
function post(bill, base, ma, dealer, hits) {
  const {from,to,unit,pack} = bill
  const move = (row,a,b,n) => { row[a]-=n; row[b]+=n }
  move(base,from,to,unit*(pack ? 3 : 1))
  if (pack) {
    const other = sum(hits)-hits[from]-hits[to]
    move(ma,from,to,unit*(3*hits[from]+other))
    move(ma,from,dealer,unit*3*hits[to])
  } else {
    move(ma,from,dealer,unit*hits[to])
    move(ma,dealer,to,unit*hits[from])
  }
}

function bookKong(g, source, tile, kongs, base) {
  const to = g.turn
  const {kind} = g.players[to].melds.find(m => m.tile===tile)
  const unit = {concealedKan:2, addedKan:1, openKan:3}[kind]
  const payers = (kind==='openKan' ? [source] : seats.filter(i => i!==to)).filter(i=>!exempt(g.players[i]))
  assert.deepEqual(g.kongPayments[kongs.length],{kind,to,amount:unit,payers},tile)
  const transfers = payers.map(from=>({from,to,unit}))
  kongs.push(transfers)
  for (const row of transfers) post(row,base,zero(),g.dealer,zero())
}

// The engine supplies pattern names, not the expected point values.
// Count physical dora (including the fourth copy), bonuses and actual payers.
const fanByName = {
  'half-flush':3, 'full-flush':6, 'all-honors':20, 'mixed-terminals':9, 'pure-terminals':15,
  'all-triplets':3, 'big-three-dragons':15, 'small-three-dragons':10,
  'big-four-winds':20, 'small-four-winds':15, straight:3, 'three-color-straight':3,
  'mixed-outside':3, 'pure-outside':9, tycoon:10, 'pure-nine-gates':20, 'eighteen-arhats':18,
  'seven-pairs':5, 'dragon-seven-pairs':9, 'double-dragon-seven-pairs':17, 'triple-dragon-seven-pairs':33,
  heavenly:44, earthly:22,
}
function winBills(g,w,phase,left) {
  const {seat,source,tile,result} = w
  const self = source===null, p = g.players[seat]
  const cards = self ? p.hand.slice() : p.hand.concat(tile)
  for (const m of p.melds) cards.push(...Array(m.kind==='pon'?3:4).fill(m.tile))
  const dora = sum(g.indicators.concat(w.extra).map(t=>cards.filter(c=>c===target(t)).length))
  const names = result.qualifications.filter(q=>q.code!=='three-dora')
  const has = code => names.some(q=>q.code===code)
  const closed = p.melds.every(m=>m.kind==='concealedKan')
  const absorbed = result.shape!=='standard' || ['tycoon','pure-nine-gates','heavenly','earthly'].some(has)
  const flags = [closed && !absorbed, p.riichi, !self && g.players[source].riichi,
    p.riichi && p.sinceRiichi===(self?1:0), self && left<4,
    phase==='rob', g.rinshan && phase!=='rob']
  const patternFan = names.map(q=>q.code==='kokushi' ? 13+Math.max(...w.kokushiDice) : fanByName[q.code])
  assert.deepEqual(names.map(q=>q.fan),patternFan)
  assert.equal(new Set(names.map(q=>q.code)).size,names.length)
  assert.deepEqual(result.qualifications.filter(q=>q.code==='three-dora').map(q=>q.fan),dora>=3 ? [dora] : [])
  const fan = sum(patternFan) + dora + 2*flags.filter(Boolean).length
  assert.equal(result.doraCount,dora)
  assert.equal(result.totalFan,fan)
  assert.equal(result.pointsPerPayer,2*fan)
  assert.ok(names.length || dora>=3)

  let pack
  if (phase==='rob') pack = {payer:source,reason:'rob'}
  else if (self) {
    const honor = p.honorLiability
    if (honor && (has('big-three-dragons') || has('small-four-winds') || has('big-four-winds'))) pack = honor
    else if (g.rinshan && Number.isInteger(g.openKanPayer)) pack = {payer:g.openKanPayer,reason:'rinshan'}
    else if (fan>=6 && p.fourthSetWaits?.includes(tile)) pack = {payer:p.fourthSetSource,reason:'fourthSet'}
  }
  assert.deepEqual(w.liability,pack)
  const liable = pack ? [pack.payer] : self ? seats.filter(i=>i!==seat) : [source]
  const payers = liable.filter(i=>!exempt(g.players[i]))
  assert.deepEqual(w.payers,payers)
  const extra = payers.filter(i=>self && g.players[i].riichi)
  assert.deepEqual(w.riichiPayment?.payers || [],extra)
  assert.equal(result.totalIncome,(pack?3:1)*2*fan*payers.length+extra.length*4)
  return payers.map(from=>({from,to:seat,unit:2*fan,pack}))
    .concat(extra.map(from=>({from,to:seat,unit:4})))
}

function finish(g, before, base, kongs) {
  assert.deepEqual(g.results.map(w=>w.seat),before.winners)
  if (!g.results.length) {
    assert.deepEqual(scores(g),g.openingScores)
    assert.deepEqual(g.kongPayments,[])
    assert.equal(g.dealerMa,undefined)
    return
  }
  const {wall,phase,source} = before
  const winners = g.results.map(w=>w.seat)
  const wins = []
  for (const w of g.results) {
    assert.equal(w.source,source)
    const shared = source===null ? g.players.every(p=>p.riichi) : g.players[source].riichi
    const count = Number(g.players[w.seat].riichi)+Number(shared)
    const extra = Array.from({length:Math.min(count,wall.length)},()=>wall.pop())
    assert.deepEqual(w.extra,extra)
    wins.push(...winBills(g,w,phase,before.left))
  }
  const hits = zero()
  if (g.dealerMaCount) {
    const {cards,fresh} = g.dealerMa
    assert.equal(fresh,wall.length<g.dealerMaCount)
    assert.equal(cards.length,g.dealerMaCount)
    if (!fresh) assert.deepEqual(cards.map(c=>c.tile),wall.splice(0,g.dealerMaCount))
    if (fresh && cards.length===136) {
      const copies = new Map()
      for (const {tile} of cards) copies.set(tile,(copies.get(tile)||0)+1)
      assert.ok(copies.size===34 && [...copies.values()].every(n=>n===4))
    }
    for (const c of cards) {
      const seat = hit(c.tile,g.dealer)
      assert.equal(c.seat,seat)
      hits[seat]++
    }
  } else assert.equal(g.dealerMa,undefined)
  assert.deepEqual(g.wall,wall)
  const ma = zero()
  for (const row of kongs.flat()) post(row,zero(),ma,g.dealer,hits)
  assert.deepEqual(g.dealerMa?.kongDelta || zero(),ma)
  for (const row of wins) post(row,base,ma,g.dealer,hits)
  assert.deepEqual(g.dealerMa?.delta || zero(),ma)
  assert.deepEqual(scores(g),base.map((v,i)=>v+ma[i]))
  assert.equal(g.nextDealer,winners.length===1 ? winners[0] :
    winners.length===2 && !winners.includes(g.dealer) ? source : g.dealer)
}

export function audit(first,count) {
  if (!Number.isSafeInteger(first) || first<0 || !Number.isSafeInteger(count) || count<1 ||
      !Number.isSafeInteger(first+count)) throw Error('用法 node tools/985-audit/selfplay.mjs 起始种子 局数')
  const totals = {first,count,steps:0,draws:0,multi:0,rob:0,liability:0,kongs:0,fresh:0,over920:0}
  for (let seed=first; seed<first+count; seed++) {
    let step = 0
    try {
      let g = game.newRound(null,[0,6,20,136][seed%4],{key:'985-audit-'+seed})
      const base = g.openingScores.slice(), kongs = []
      game.exchangeAll(g,g.players.map(p=>game.suggestExchange(p.hand)))
      checkTable(g)
      while (g.phase!=='ended') {
        assert.ok(++step<=600,'未能在 600 步内结束')
        if (step%17===0) g = JSON.parse(JSON.stringify(g))
        const before = {wall:g.wall.slice(),left:g.wall.length,phase:g.kokushi?.winPhase || g.phase,
          source:g.pending?.source ?? g.kokushi?.source ?? null}
        before.winners = g.kokushi?.winners.slice() ||
          (g.pending?.answers || []).filter(a=>a.choice==='win').map(a=>a.seat)
        const indicators = g.indicators.length
        // Alternate response order while keeping actual bot decisions.
        const offers = game.activeResponses(g)
        const actor = step%2 && offers.length ? offers.at(-1).seat : game.actor(g)
        let kongTile = g.pending?.tile
        game.autoStep(g,actor,move=>{
          const action = move[0]==='takeTurn' ? move[1] : {kind:move[1]}
          if (action.tile) kongTile = action.tile
          if (action.kind==='win') before.winners.push(actor)
        })
        const rank = seat => (seat-before.source+4)%4
        before.winners.sort((a,b)=>rank(a)-rank(b))
        if (g.phase==='kokushiRoll') assert.deepEqual(g.kokushi.winners,before.winners)
        if (g.indicators.length>indicators) bookKong(g,before.source,kongTile,kongs,base)
        checkTable(g)
        if (g.phase==='ended') finish(g,before,base,kongs)
        else {
          assert.deepEqual(scores(g),g.openingScores)
          assert.equal(g.kongPayments.length,kongs.length)
        }
      }
      totals.steps+=step
      totals.draws+=Number(!g.results.length)
      totals.multi+=Number(g.results.length>1)
      totals.rob+=Number(g.results.some(w=>w.liability?.reason==='rob'))
      totals.liability+=Number(g.results.some(w=>w.liability))
      totals.kongs+=kongs.length
      totals.fresh+=Number(!!g.dealerMa?.fresh)
      totals.over920+=Number(Math.min(...scores(g)) < -920)
    } catch (error) {
      throw new Error('第 '+step+' 步失败，重跑 node tools/985-audit/selfplay.mjs '+seed+' 1',{cause:error})
    }
  }
  return totals
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [first=98500,count=128] = process.argv.slice(2).map(Number)
  console.log(JSON.stringify(audit(first,count)))
}
