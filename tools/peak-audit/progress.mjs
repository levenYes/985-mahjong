import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {catchUp,improved,season,stable,summarize} from './trajectories.mjs'

const target=1, burst=8, ramp=40, window=80
const start=stable[target], end=improved[target]
const rival=Math.max(...stable)
const gradual=t=>start+(end-start)*Math.min(t,ramp)/ramp
// The target first ties the strongest rival at t=30. Only games from t=31
// qualify for a true lead, so extend these two paths by 30 games.
const preLead=Array.from({length:ramp},(_,i)=>gradual(i+1)).findIndex(x=>x>rival)
function path(length,gap) {
  return Array.from({length},(_,i)=>stable.map((x,j)=>j===target ? gap(i+1) : x))
}

const paths={
  // A lucky player has no skill change. Only the observed gaps get a pulse.
  luck:path(window,t=>t<=burst ? end : start),
  gradual:path(preLead+window,gradual),
  sustained:path(preLead+window,t=>gradual(t)+Math.max(0,Math.floor((t-ramp)/2)))
}

export function progressSeason(seed,scale) {
  return season(seed,scale,paths)
}

export function recovery(rows,skip=0) {
  assert.equal(rows.length,skip+window)
  const hand=catchUp(rows.slice(skip),target)
  return {by20:Number(hand!==null && hand<=20),missed80:Number(hand===null),handsCapped81:hand ?? window+1}
}

function measures({fixed,jump,luck,gradual,sustained}) {
  const alarm=(rows,n)=>Number(catchUp(rows.slice(0,n),target)!==null)
  const base=alarm(fixed,20), lucky=alarm(luck,20), during=alarm(luck,burst)
  return {
    falseLead:{
      fixedBy20:base,luckBy20:lucky,excessBy20:lucky-base,
      luckBy8:during,firstAfterBurstBy20:lucky-during,
      fixedBy80:alarm(fixed,window),luckBy80:alarm(luck,window),
      fixedBy30:alarm(fixed,preLead),rampBy30:alarm(gradual,preLead)
    },
    jump:recovery(jump),gradual:recovery(gradual,preLead),sustained:recovery(sustained,preLead)
  }
}

export function progress(first,count,scale) {
  assert.ok(Number.isSafeInteger(first) && first>=0 && Number.isSafeInteger(count) &&
    count>0 && Number.isSafeInteger(first+count),'用法 node tools/peak-audit/progress.mjs 起始种子 赛季数 噪声倍率')
  const batches=Array.from({length:count},(_,i)=>{
    const {current,slow}=progressSeason(first+i,scale)
    return [measures(current),measures(slow)]
  })
  return {first,count,scale,stable,target,burst,ramp,firstTrueLead:preLead+1,window,...summarize(batches)}
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [first=0,count=1024,scale=10]=process.argv.slice(2).map(Number)
  console.log(JSON.stringify(progress(first,count,scale),null,2))
}
