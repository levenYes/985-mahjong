// Independent single-seat driver. Does not call experiment, guard-trial or study.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import game from '../../miniprogram/mahjong/engine/table.js'
import fair from '../../miniprogram/mahjong/fair/protocol.js'
import {compareActions} from './strategy.mjs'

const first = 40000, size = 1024
export function opening(index) {
  assert.ok(Number.isSafeInteger(index) && index>=first)
  const key = fair.hash(['985-terminator-v4','fourth',index])
  const g = game.newRound(null,20,{key})
  game.exchangeAll(g,g.players.map(p=>game.suggestExchange(p.hand)))
  return g
}

export function policy(compare,id) {
  return (g,s) => {
    const response = g.phase!=='turn'
    const options = response ? game.responseOptions(g,s).map(kind=>({kind})) : game.turnOptions(g)
    // Only the engine owns full state. Give each policy a separate observation.
    const view = {
      phase:g.phase, turn:g.turn, dealer:g.dealer, dealerMaCount:g.dealerMaCount,
      indicators:g.indicators.slice(), discards:g.discards, wall:{length:g.wall.length},
      drawn:response ? null : g.drawn,
      pending:response ? {tile:g.pending.tile,source:g.pending.source} : null,
      players:g.players.map((p,i)=>({
        ...(i===s ? {hand:p.hand.slice()} : {}),
        river:p.river.slice(), riichi:p.riichi, passedDiscards:p.passedDiscards?.slice(),
        melds:p.melds.map(({tile,kind})=>({tile,kind})),
      })),
    }
    return compare(view,s,options,response,id)
  }
}

function actionsDiffer(a,b) {
  return a.kind!==b.kind || a.tile!==b.tile
}

function step(g,s,action) {
  if (g.phase==='turn') game.takeTurn(g,action)
  else game.respond(g,action.kind,s)
}

// Reconstruct pre-ma transfers independently and reconcile every terminal seat.
function ledger(g) {
  const raw = [0,0,0,0]
  function pay(to,payers,amount) {
    for (const p of payers) {raw[p]-=amount; raw[to]+=amount}
  }
  for (const k of g.kongPayments) pay(k.to,k.payers,k.amount)
  for (const w of g.results) {
    pay(w.seat,w.payers,2*w.result.totalFan*(w.liability?3:1))
    if (w.riichiPayment) pay(w.seat,w.riichiPayment.payers,4)
  }
  const scores = g.players.map((p,s)=>{
    const net=p.score-g.openingScores[s]
    assert.equal(net,raw[s]+(g.dealerMa?.delta[s]??0))
    return {net,withoutMa:raw[s],win:Number(g.results.some(w=>w.seat===s)),
      dealIn:Number(g.results.some(w=>w.source===s)),riichi:Number(p.riichi)}
  })
  assert.equal(scores.reduce((sum,r)=>sum+r.net,0),0)
  return scores
}

export function complete(initial,target,choose,offset=0) {
  const g=structuredClone(initial)
  const trace=[]
  let n=offset
  while (g.phase!=='ended') {
    assert.ok(++n<=600)
    const s=game.actor(g)
    if (s!==target || g.phase==='kokushiRoll') {
      game.autoStep(g)
      continue
    }
    const {selected,review}=choose(g,s)
    trace.push({step:n,action:selected,reason:review?.reason})
    step(g,s,selected)
  }
  return {trace,score:ledger(g)[target]}
}

function branch(g,s,left,right,fork) {
  // Re-run the target on BOTH paths. A version that agrees with classic on
  // this step may depart on a later step, after a shared nonclassic decision.
  const a=complete(g,s,left,fork-1), b=complete(g,s,right,fork-1)
  const row={fork,left:a.score,right:b.score}
  for (let i=0; i<Math.min(a.trace.length,b.trace.length); i++) {
    const x=a.trace[i], y=b.trace[i]
    assert.equal(x.step,y.step)
    if (actionsDiffer(x.action,y.action)) {
      return {...row,change:{step:x.step,left:x.action,right:y.action,reason:y.reason??'other'}}
    }
  }
  assert.equal(a.trace.length,b.trace.length)
  assert.deepEqual(a.score,b.score)
  return row
}

export function compareDeal(initial,left,right) {
  const g=structuredClone(initial), forks=new Map()
  let n=0
  while (g.phase!=='ended') {
    assert.ok(++n<=600)
    const s=game.actor(g)
    if (s===null || g.phase==='kokushiRoll' || forks.has(s)) {
      game.autoStep(g)
      continue
    }
    const a=left(g,s), b=right(g,s)
    assert.deepEqual(a.classic,b.classic)
    if (actionsDiffer(a.selected,a.classic) || actionsDiffer(b.selected,b.classic)) {
      forks.set(s,branch(g,s,left,right,n))
    }
    step(g,s,a.classic)
  }
  const seats=ledger(g).map((classic,s)=>({classic,left:{...classic},right:{...classic},...forks.get(s)}))
  return {dealer:g.dealer,seats}
}

const fields = ['net','withoutMa','win','dealIn','riichi']
const get = (r,k) => k==='ma' ? r.net-r.withoutMa : r[k]

export function summarize(rows,start=first,count=size) {
  assert.ok(count>1 && rows.length===count)
  const out={start,count,pairs:count*4,changedSeats:0,changedDeals:0,late:0,
    greater:0,lower:0,equal:0,deltas:{},changes:[]}
  for (const [i,{index,seats,dealer}] of rows.entries()) {
    assert.equal(index,start+i)
    assert.ok(Number.isInteger(dealer) && dealer>=0 && dealer<4)
    assert.equal(seats.length,4)
    for (const k of ['net','withoutMa']) assert.equal(seats.reduce((n,r)=>n+r.classic[k],0),0)
    if (seats.some(r=>r.change)) out.changedDeals++
    for (const [s,{classic,left,right,fork,change}] of seats.entries()) {
      for (const score of [classic,left,right]) for (const k of fields) {
        assert.ok(Number.isSafeInteger(score[k]))
        if (k!=='net' && k!=='withoutMa') assert.ok([0,1].includes(score[k]))
      }
      if (fork===undefined) {
        assert.deepEqual(left,classic)
        assert.deepEqual(right,classic)
      } else assert.ok(Number.isInteger(fork) && fork>0 && fork<=600)
      if (!change) {assert.deepEqual(left,right); continue}
      assert.ok(Number.isInteger(change.step) && change.step>=fork && change.step<=600)
      assert.ok(actionsDiffer(change.left,change.right))
      out.changedSeats++
      if (change.step>fork) out.late++
      const delta=right.net-left.net
      out[delta>0?'greater':delta<0?'lower':'equal']++
      out.changes.push({index,seat:s,dealer,fork,...change,delta,withoutMa:right.withoutMa-left.withoutMa})
    }
  }
  function contrast(a,b,k) {
    const values=rows.map(d=>d.seats.reduce((n,r)=>n+get(r[a],k)-get(r[b],k),0)/4)
    const sum=4*values.reduce((a,b)=>a+b,0)
    const mean=sum/out.pairs
    const se=Math.sqrt(values.reduce((s,x)=>s+(x-mean)**2,0)/(count*(count-1)))
    return {sum,mean,ci95:[mean-1.96*se,mean+1.96*se]}
  }
  for (const k of [...fields,'ma']) out.deltas[k]=contrast('right','left',k)
  out.leftVsClassic=contrast('left','classic','net')
  out.rightVsClassic=contrast('right','classic','net')
  assert.equal(out.deltas.net.sum,out.rightVsClassic.sum-out.leftVsClassic.sum)
  return out
}

async function main([mode='self',file,...extra]) {
  assert.ok(!extra.length && ['self','sample','verify'].includes(mode),'self | sample [rows.json] | verify rows.json')
  if (mode==='verify') return summarize(JSON.parse(readFileSync(file,'utf8')))
  const self=mode==='self'
  const root=process.env.TERMINATOR_V4_ROOT
  const moduleAt=path=>pathToFileURL(join(root,path))
  const candidate=!self && root ? await import(moduleAt('tools/terminator/strategy.mjs')) : {compareActions}
  const cache=!self && root ? await import(moduleAt('miniprogram/mahjong/engine/shanten.js')) : null
  const left=policy(compareActions,'terminator-v3')
  const right=policy(candidate.compareActions,self?'terminator-v3':'terminator-v4')
  const start=self?50000:first, count=self?4:size
  const rows=[]
  for (let index=start;index<start+count;index++) {
    cache?.clearShantenCache()
    const g=opening(index)
    const row=compareDeal(g,left,right)
    if (self) {
      while (g.phase!=='ended') game.autoStep(g)
      assert.deepEqual(row.seats.map(r=>r.classic),ledger(g))
    }
    rows.push({index,...row})
  }
  const result=summarize(rows,start,count)
  if (self) assert.equal(result.changedSeats,0)
  if (file) writeFileSync(file,JSON.stringify(rows),{flag:'wx',mode:0o600})
  return result
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await main(process.argv.slice(2)),null,2))
}
