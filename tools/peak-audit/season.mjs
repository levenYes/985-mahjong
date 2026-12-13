// 28-day schedule. Paired resampling: changing the cap never changes which
// original deal is scheduled. Opponents depend on the settled level only.
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import ranks from '../../miniprogram/mahjong/peak-rank.js'
import {classic,terminator,upgraded,versionFor} from '../../server/peak-bots.mjs'
import {protectPeakDelta} from '../../server/mahjong-peak.mjs'

const lineups=[classic,terminator,upgraded]
const players=[...lineups,'random']
const levelAt=score=>Math.max(0,ranks.borders.findLastIndex(n=>n<=score))
const opponent=[-1,0,1,2,3,4,5,6].map(level=>lineups.indexOf(versionFor(ranks.names[level])))
assert.ok(opponent.every(i=>i>=0))

export function change(score,reference,points,played,cap){
  const k=played<10?24:10
  const effective=played<10?points:Math.min(points,cap)
  const raw=Math.round(k*(Math.tanh((score-reference)/80)-Math.tanh((effective-1000)/400)))
  return protectPeakDelta(score,Math.max(-k,Math.min(k,raw)))
}

export function runSeason(schedule,player,cap){
  let level=-1,highest=-1,points=1000
  const faced=[0,0,0]
  for(let i=0;i<schedule.length;i++){
    const group=opponent[level+1]
    faced[group]++
    const cell=schedule[i][group+1]
    points+=change(cell[player],cell[0],points,i,cap)
    if(i===9 || (i>=11 && (i+1)%4===0)){
      level=Math.max(levelAt(points),Math.min(level,levelAt(points+ranks.protection)))
      highest=Math.max(highest,level)
    }
  }
  return {points,level,highest,faced}
}

export function simulate(pool,daily,seasons,cap){
  assert.ok(pool.length>0&&Number.isInteger(daily)&&daily>0&&daily%4===0)
  assert.ok(Number.isSafeInteger(seasons)&&seasons>0)
  let seed=985
  const rows=players.map(player=>({player,points:[],reach:ranks.names.map(()=>0),end:ranks.names.map(()=>0),faced:[0,0,0]}))
  for(let n=0;n<seasons;n++){
    const schedule=Array.from({length:daily*28},()=>{
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      return pool[Math.floor(seed/4294967296*pool.length)]
    })
    rows.forEach((row,p)=>{
      const result=runSeason(schedule,p,cap)
      row.points.push(result.points)
      for(let i=0;i<=result.highest;i++)row.reach[i]++
      row.end[result.level]++
      result.faced.forEach((x,i)=>row.faced[i]+=x)
    })
  }
  return rows.map(({points,...other})=>({...other,median:points.sort((a,b)=>a-b)[Math.floor(seasons/2)]}))
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [dir,part='all',count='5000']=process.argv.slice(2)
  const pool=readdirSync(dir).filter(f=>f.endsWith('.jsonl')).flatMap(f=>
    readFileSync(dir+'/'+f,'utf8').trim().split('\n').map(JSON.parse)).sort((a,b)=>a[0]-b[0])
  assert.ok(['dev','holdout','all'].includes(part))
  const target=part==='dev'?2040:4080
  assert.ok(pool.length>=target)
  for(let i=0;i<target;i++){
    const [id,...cells]=pool[i]
    assert.equal(id,i)
    assert.ok(cells.length===3&&cells.every(c=>c.length===4&&c.every(Number.isSafeInteger)))
  }
  const data=pool.slice(part==='holdout'?2040:0,target)
  for(const daily of [12,4,32])for(const cap of [Infinity,1060,1040,1025]){
    const rows=simulate(data,daily,+count,cap)
    console.log(JSON.stringify({part,deals:data.length,daily,seasons:+count,cap:Number.isFinite(cap)?cap:'old',rows}))
  }
}
