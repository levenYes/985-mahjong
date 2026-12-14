// Standalone test process. Production shuffling and bot decisions use the original engine.
import assert from 'node:assert/strict'
import game from '../miniprogram/mahjong/engine/table.js'
import bot from '../miniprogram/mahjong/engine/bot.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'

function seeded(seed) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 0x100000000
  }
}

function checkTable(g) {
  assert.equal(g.players.reduce((sum,p)=>sum+p.score,0),0,'scores must balance')
  const ledger=g.openingScores.slice()
  function transfer(to,payers,unit) {
    for (const seat of payers) { ledger[seat]-=unit; ledger[to]+=unit }
  }
  if (g.results.length) for (const bill of g.kongPayments) transfer(bill.to,bill.payers,bill.amount)
  for (const win of g.results) {
    const unit=win.result.pointsPerPayer*(win.liability?3:1)
    const declared=win.source===null ? win.payers.filter(seat=>g.players[seat].riichi) : []
    assert.deepEqual(win.riichiPayment?.payers || [],declared)
    assert.equal(win.result.totalIncome,unit*win.payers.length+4*declared.length,'winner income matches actual payers')
    transfer(win.seat,declared,4)
    transfer(win.seat,win.payers,unit)
  }
  assert.deepEqual(g.players.map(p=>p.score),ledger.map((n,i)=>n+(g.dealerMa?.delta[i]||0)),'player balances match settled bills')
  const physical = [...g.wall,...g.indicators]
  for (const p of g.players) {
    physical.push(...p.hand,...p.river)
    for (const m of p.melds) physical.push(...Array(m.kind==='pon'?3:4).fill(m.tile))
  }
  for (const w of g.results) physical.push(...w.extra)
  if (g.dealerMa && !g.dealerMa.fresh) physical.push(...g.dealerMa.cards.map(c=>c.tile))
  // A robbed tile leaves the declarer's hand; multiple winners share that single physical tile.
  if (g.kokushi?.winPhase==='rob') physical.push(g.kokushi.tile)
  else if (g.results.length && g.results[0].source!==null && g.event.fromDiscard===false) physical.push(g.results[0].tile)
  assert.equal(physical.length,136,'physical tile count')
  assert.ok(tiles.countsFromTiles(physical).every(n=>n===4),'four copies per tile')
  if (g.pending) {
    const eligible = g.pending.seats.filter(s=>s.options.includes('win') && !g.pending.answers.some(a=>a.seat===s.seat))
    if (eligible.length) assert.deepEqual(game.activeResponses(g).map(s=>[s.seat,s.options]),
      eligible.map(s=>[s.seat,['win']]),'all outstanding winners have priority')
  }
}

function play(seed, totals) {
  const log = []
  const original = Math.random
  Math.random = seeded(seed)
  try {
    let g = game.newRound()
    game.exchangeAll(g,g.players.map(p=>game.suggestExchange(p.hand)))
    checkTable(g)
    while (g.phase!=='ended') {
      assert.ok(log.length<600,'round stalled')
      if (log.length%17===16) g=JSON.parse(JSON.stringify(g))
      let seat=game.actor(g), action
      const phase=g.phase
      if (phase==='turn') {
        action=bot.chooseAction(g,seat,game.turnOptions(g),false)
        log.push([phase,seat,action.kind,action.tile])
        game.takeTurn(g,action)
      } else if (phase==='kokushiRoll') {
        log.push([phase,seat])
        game.autoStep(g)
      } else {
        const offers=game.activeResponses(g)
        const offer=offers[Math.floor(Math.random()*offers.length)]
        seat=offer.seat
        const options=offer.options.map(kind=>({kind}))
        action=bot.chooseAction(g,seat,options,true)
        // Vary response order and exercise decisions standard bots rarely take.
        if (Math.random()<0.3) action={kind:'pass'}
        else if (options.length && Math.random()<0.25) action=options[Math.floor(Math.random()*options.length)]
        const pending=g.pending, kongCount=g.kongPayments.length
        log.push([phase,seat,action.kind,pending.tile])
        game.respond(g,action.kind,seat)
        if (action.kind==='win' || pending.answers.some(a=>a.choice==='win')) {
          assert.equal(g.kongPayments.length,kongCount,'claimed win cannot also pay a kong')
          if (!g.pending) {
            const winners=pending.seats.filter(s=>pending.answers.some(a=>a.seat===s.seat && a.choice==='win')).map(s=>s.seat)
            assert.deepEqual(g.kokushi?.winners || g.results.map(r=>r.seat),winners,'exactly the accepted winners')
          }
        }
      }
      checkTable(g)
    }
    totals.steps+=log.length
    totals.wins+=Number(g.results.length>0)
    for (const [phase,,kind] of log) if (phase==='rob' || phase==='response')
      totals.responses[kind]=(totals.responses[kind]||0)+1
  } catch (error) {
    console.error('Replay: node tools/check_mahjong_selfplay.mjs '+seed+' 1\n'+JSON.stringify(log))
    throw error
  } finally { Math.random=original }
}
const [first=1,count=1]=process.argv.slice(2).map(Number)
if (!Number.isSafeInteger(first) || first<0 || !Number.isSafeInteger(count) || count<1 || first+count>2**32)
  throw Error('Usage: node tools/check_mahjong_selfplay.mjs <first uint32 seed> <number of rounds>')
const totals={first,count,steps:0,wins:0,responses:{}}
for(let i=0;i<count;i++) play(first+i,totals)
console.log(JSON.stringify(totals))
