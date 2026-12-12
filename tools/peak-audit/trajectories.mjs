import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {peakBaseDelta} from '../../server/mahjong-peak.mjs'
import fair from '../../miniprogram/mahjong/fair/protocol.js'
import {slowerDelta} from './experiment.mjs'

// Each player plays a separate solo game. These are expected score gaps against
// that player's reference, not four seats sharing a zero-sum score sheet.
export const stable = Object.freeze([-40,-20,0,20,40])
export const improved = Object.freeze([-40,60,0,20,40])
const placement = 10, changeAfter = 80, horizon = 80
const mean = xs=>xs.reduce((a,b)=>a+b,0)/xs.length
const round = x=>Number(x.toFixed(5))

// Fork all paths from the same ratings and pre-generate one shared noise
// tape. Extending a path cannot shift any player's earlier random draws.
export function season(seed,scale,extra={}) {
  const paths={...extra,fixed:Array(horizon).fill(stable),jump:Array(horizon).fill(improved)}
  const length=Math.max(...Object.values(paths).map(rows=>rows.length))
  assert.ok(Number.isSafeInteger(seed) && seed>=0)
  assert.ok(Number.isSafeInteger(scale) && scale>=0)
  for (const levels of Object.values(paths)) {
    for (const row of levels)
      assert.ok(row.length===stable.length && row.every(gap=>Number.isSafeInteger(16*scale+Math.abs(gap))))
  }
  const next = fair.integers('peak-audit-trajectory-v1',String(seed))
  const noise = Array.from({length:changeAfter+length},()=>stable.map(()=>scale*(next(17)-next(17))))
  function play(delta) {
    function replay(levels,start,offset) {
      let ratings=start
      return levels.map((row,j)=>{
        const played=offset+j
        ratings=ratings.map((r,i)=>r+delta(row[i]+noise[played][i],r,played))
        return ratings
      })
    }
    const before=replay(Array(changeAfter).fill(stable),stable.map(()=>1000),0)
    const result={before}
    for (const [name,levels] of Object.entries(paths))
      result[name]=replay(levels,before.at(-1),changeAfter)
    return result
  }
  const current=play((gap,rating,played)=>peakBaseDelta(gap,rating,played)), slow=play(slowerDelta)
  assert.deepEqual(current.before.slice(0,placement),slow.before.slice(0,placement))
  return {current,slow}
}

// All true levels in either scenario are distinct. A rating tie shares credit.
export function order(ratings,levels) {
  let correct=0,pairs=0
  for (let i=0;i<levels.length;i++) {
    for (let j=0;j<i;j++) {
      const aligned=(levels[i]-levels[j])*(ratings[i]-ratings[j])
      correct+=aligned>0 ? 1 : aligned===0 ? .5 : 0
      pairs++
    }
  }
  const leader=levels.indexOf(Math.max(...levels)), top=Math.max(...ratings)
  const tied=ratings.filter(x=>x===top).length
  return {pairs:correct/pairs,first:ratings[leader]===top ? 1/tied : 0}
}

// Confirmation time, not the first hand of a run. A tie breaks the run.
export function catchUp(rows,leader) {
  let run=0
  for (const [i,row] of rows.entries()) {
    run=row.every((x,j)=>j===leader || x<row[leader]) ? run+1 : 0
    if (run===3) return i+1
  }
  return null
}

function metrics({fixed,jump}) {
  function accuracy(rows,levels) {
    const scores=rows.map(row=>order(row,levels))
    return {pairs:mean(scores.map(x=>x.pairs)),first:mean(scores.map(x=>x.first))}
  }
  function late(path,levels) {
    const rows=path.slice(-40)
    const withinPlayerSd=mean(levels.map((_,i)=>{
      const center=mean(rows.map(row=>row[i]))
      return Math.sqrt(mean(rows.map(row=>(row[i]-center)**2)))
    }))
    return {...accuracy(rows,levels),withinPlayerSd}
  }
  const leader=improved.indexOf(Math.max(...improved))
  const caught=catchUp(jump,leader), falseLead=catchUp(fixed,leader)
  const by20=hand=>Number(hand!==null && hand<=20)
  return {
    stableLate:late(fixed,stable),
    jumpFirst20:accuracy(jump.slice(0,20),improved),
    jumpLate:late(jump,improved),
    recovery:{by20:by20(caught),unchangedBy20:by20(falseLead),missed80:Number(caught===null),
      handsCapped81:caught ?? horizon+1}
  }
}

// One independent observation is one simulated season, not one hand, pair
// or player. Approximate paired mean-difference interval for large batches.
export function paired(rows) {
  const differences=rows.map(([a,b])=>b-a)
  const diff=mean(differences), n=rows.length
  const se=n<40 ? null : Math.sqrt(mean(differences.map(d=>(d-diff)**2))/(n-1))
  return {current:round(mean(rows.map(x=>x[0]))),slow:round(mean(rows.map(x=>x[1]))),
    slowMinusCurrent:round(diff),ci95:se===null ? null : [round(diff-1.96*se),round(diff+1.96*se)]}
}

export function trajectories(first,count,scale) {
  assert.ok(Number.isSafeInteger(first) && first>=0 && Number.isSafeInteger(count) &&
    count>0 && Number.isSafeInteger(first+count),'用法 node tools/peak-audit/trajectories.mjs 起始种子 赛季数 噪声倍率')
  const batches=Array.from({length:count},(_,i)=>{
    const {current,slow}=season(first+i,scale)
    return [metrics(current),metrics(slow)]
  })
  const report={first,count,scale,noiseSd:round(scale*Math.sqrt(48)),placement,changeAfter,horizon,stable,improved}
  return {...report,...summarize(batches)}
}

export function summarize(batches) {
  const report={}
  for (const [window,values] of Object.entries(batches[0][0])) {
    report[window]={}
    for (const key of Object.keys(values)) {
      report[window][key]=paired(batches.map(([a,b])=>[a[window][key],b[window][key]]))
    }
  }
  return report
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [first=0,count=1024,scale=10]=process.argv.slice(2).map(Number)
  console.log(JSON.stringify(trajectories(first,count,scale),null,2))
}
