import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import fair from '../../miniprogram/mahjong/fair/protocol.js'
import {peakBaseDelta,peakRank,protectPeakDelta} from '../../server/mahjong-peak.mjs'
import {change,gap,pair,reshuffle} from './model.mjs'

const mean = xs => xs.reduce((s,x)=>s+x,0)/xs.length
const round = n => Math.round(n*1000)/1000
function spread(xs) {
  if (!xs.length) return null
  const sorted = xs.slice().sort((a,b)=>a-b), avg=mean(xs)
  return {n:xs.length,mean:round(avg),sd:round(Math.sqrt(mean(xs.map(x=>(x-avg)**2)))),
    p10:sorted[Math.floor(xs.length*.1)],p50:sorted[Math.floor(xs.length*.5)],p90:sorted[Math.floor(xs.length*.9)]}
}

// Second, independent candidate: leave placement unchanged, then use 12 as the
// update factor and cap before rounding. No ma correction in this comparison.
export function slowerDelta(diff,rating,played) {
  assert.ok(Number.isSafeInteger(played) && played>=0)
  if (played<10) return peakBaseDelta(diff,rating)
  const signal = Math.tanh(diff/80)-Math.tanh((rating-1000)/400)
  return Math.max(-12,Math.min(12,Math.round(12*signal)))
}
export function sequence(diffs,start=1000,slow=false) {
  return diffs.reduce((r,d,i)=>r+(slow ? slowerDelta(d,r,i) : peakBaseDelta(d,r,i)),start)
}
function rise(slow) {
  let rating=1000
  for (let i=0;i<100;i++) {
    rating+=slow ? slowerDelta(80,rating,10+i) : peakBaseDelta(80,rating,10+i)
    if (rating>=1120) return i+1
  }
  throw Error('未达到 1120')
}

// Compare identical sets of independently generated walls in multiple orders.
// Each synthetic season sample draws distinct indices, not repeated copies.
function sample(rows,n,next) {
  const order = rows.slice()
  for (let i=0;i<n;i++) {
    const j=i+next(order.length-i)
    ;[order[i],order[j]]=[order[j],order[i]]
  }
  return order.slice(0,n)
}
function scoreGames(games,weight=0,slow=false) {
  return games.reduce((r,g,i)=>r+(slow ? protectPeakDelta(g.player.score,slowerDelta(gap(g),r,i))
    : change(g,r,weight,i)),1000)
}
function seasonSamples(rows,n,trials) {
  const next = fair.integers('peak-audit-samples-v1',String(n))
  const current=[],candidate=[],orderGap=[],reversed=[],slow=[],slowReverse=[]
  for (let i=0;i<trials;i++) {
    const games = sample(rows,n,next)
    const a = scoreGames(games), b = scoreGames(games,.5)
    slow.push(scoreGames(games,0,true))
    const reverse = scoreGames(games.reverse())
    slowReverse.push(scoreGames(games,0,true))
    current.push(a)
    candidate.push(b)
    orderGap.push(Math.abs(a-reverse))
    reversed.push(reverse)
  }
  return {hands:n,current:spread(current),candidate:spread(candidate),
    meanAbsOrderGap:round(mean(orderGap)),orderTierChanges:reversed.filter((r,i)=>tier(current[i])!==tier(r)).length,
    candidateTierChanges:current.filter((r,i)=>tier(r)!==tier(candidate[i])).length,
    slow:spread(slow),slowMeanAbsOrderGap:round(mean(slow.map((r,i)=>Math.abs(r-slowReverse[i])))),
    slowOrderTierChanges:slow.filter((r,i)=>tier(r)!==tier(slowReverse[i])).length}
}
const tier = r => peakRank(r,10).level
const flips = (a,b) => a*b<0

function compare(rows) {
  if (!rows.length) return {n:0}
  const current = rows.map(r=>change(r)), candidate = rows.map(r=>change(r,1000,.5))
  return {n:rows.length,current:spread(current),candidate:spread(candidate),
    cap:current.filter(x=>Math.abs(x)===24).length,capCandidate:candidate.filter(x=>Math.abs(x)===24).length,
    changes:current.filter((x,i)=>x!==candidate[i]).length,
    reversals:current.filter((x,i)=>flips(x,candidate[i])).length,
    rawGapReversals:rows.filter(r=>flips(gap(r),gap(r,.5))).length,
    tableFirstButDown:rows.filter(r=>r.player.rank===1 && !r.player.tied && change(r)<0).length,
    tableLastButUp:rows.filter(r=>r.player.rank===4 && change(r)>0).length}
}

// Resample entire paired walls, keeping all permutations of a wall together.
// Percentile interval for the absolute drop in RMS within-wall dispersion.
function pairedInterval(current,candidate) {
  const next = fair.integers('peak-audit-interval-v1',String(current.length))
  const drops = []
  for (let sample=0;sample<1000;sample++) {
    let a=0,b=0
    for (let i=0;i<current.length;i++) {
      const j=next(current.length)
      a+=current[j]
      b+=candidate[j]
    }
    drops.push(Math.sqrt(a/current.length)-Math.sqrt(b/current.length))
  }
  drops.sort((a,b)=>a-b)
  return [round(drops[25]),round(drops[974])]
}

function sensitivity(rows,repeats) {
  const current=[], candidate=[]
  let variable=0, first=null
  for (const row of rows) {
    const next = fair.integers('peak-audit-ma-v1',String(row.index))
    const variants = Array.from({length:repeats},()=>reshuffle(row,next))
    const a = variants.map(g=>change(g)), b = variants.map(g=>change(g,1000,.5))
    const variance = xs => {const avg=mean(xs);return mean(xs.map(x=>(x-avg)**2))}
    current.push(variance(a))
    candidate.push(variance(b))
    if (variance(a)>0) variable++
    if (!first && Math.min(...a)<0 && Math.max(...a)>0) first = {index:row.index,
      current:[Math.min(...a),Math.max(...a)],candidate:[Math.min(...b),Math.max(...b)]}
  }
  const rms = xs=>round(Math.sqrt(mean(xs)))
  return {repeats,variable,withinWallRmsSd:rms(current),candidateRmsSd:rms(candidate),
    pairedDrop95:rows.length>=40 ? pairedInterval(current,candidate) : null,firstSignFlip:first}
}

function example(row) {
  if (!row) return null
  const describe = p => ({score:p.score,ma:p.ma,meanMa:round(p.meanMa),rank:p.rank,source:p.source})
  return {index:row.index,dealer:row.player.dealer,player:describe(row.player),reference:describe(row.reference),
    delta:change(row),candidate:change(row,1000,.5)}
}
export function experiment(first,count) {
  assert.ok(Number.isSafeInteger(first) && first>=0 && Number.isSafeInteger(count) &&
    count>=1 && Number.isSafeInteger(first+count),'用法 node tools/peak-audit/experiment.mjs 起始种子 局数')
  const rows = Array.from({length:count},(_,i)=>pair(first+i))
  const extreme = rows.filter(r=>Math.abs(r.player.ma-r.reference.ma)>=240)
  const largest = rows.reduce((a,b)=>Math.abs(gap(a))>Math.abs(gap(b)) ? a : b)
  const repeated = Array(10).fill(largest)
  return {first,count,changedExchange:rows.filter(r=>r.changed).length,comparison:compare(rows),
    asDealer:compare(rows.filter(r=>r.player.dealer===0)),asOther:compare(rows.filter(r=>r.player.dealer!==0)),
    maGapAtLeast240:compare(extreme),sensitivity:sensitivity(rows,32),
    handsFrom1000To1120AfterPlacementAtPlus80:{current:rise(false),slow:rise(true)},
    samples:[10,40,100].filter(n=>n<=count).map(n=>seasonSamples(rows,n,1000)),
    reversal:example(rows.find(r=>flips(change(r),change(r,1000,.5)))),
    firstButDown:example(rows.find(r=>r.player.rank===1 && !r.player.tied && change(r)<0)),
    lastButUp:example(rows.find(r=>r.player.rank===4 && change(r)>0)),
    duplicateStress:{largest:example(largest),once:scoreGames(repeated.slice(0,1)),tenCopies:scoreGames(repeated)}}
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [first=0,count=512] = process.argv.slice(2).map(Number)
  console.log(JSON.stringify(experiment(first,count),null,2))
}
