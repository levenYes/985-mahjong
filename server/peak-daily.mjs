import {randomBytes,randomUUID,randomInt} from 'node:crypto'
import {easy,classic,terminator,currentTianjiang,botName,exchangeBot,playBot} from './peak-bots.mjs'
import game from '../miniprogram/mahjong/engine/table.js'
import match from '../miniprogram/mahjong/match.js'
import fair from '../miniprogram/mahjong/fair/protocol.js'

export const launch=Date.UTC(2026,11,21,16)
const dayMs=86400000
export const v3Season=launch+14*dayMs
export const isV3=day=>day>=v3Season && day<v3Season+14*dayMs
export const weightsStart=Date.UTC(2026,11,22,16) // 12 月 23 日北京时间零点
export const dayAt=now=>launch+Math.floor((now-launch)/dayMs)*dayMs
const policies=[easy,classic,terminator,currentTianjiang]
const awards=[-2,3,6,10,15]
function referencesFor(total,scores){
  if(!Number.isSafeInteger(total)||scores.length!==4||!scores.every(Number.isSafeInteger))throw Error('同牌结算数据不完整')
  return scores.map((score,i)=>({name:botName(policies[i]),score}))
}
export function compareGroup(total,scores){
  const references=referencesFor(total,scores)
  const wins=scores.reduce((n,v)=>n+(total>v?1:total===v?0.5:0),0)
  const delta=Math.round((awards[Math.floor(wins)]+awards[Math.ceil(wins)])/2)
  return {total,wins,delta,references}
}
function v3Group(offset,total,scores){
  const references=referencesFor(total,scores)
  const average=scores.reduce((sum,n)=>sum+n,0)/4
  const difference=total-average
  // Round the magnitude so negative half-points also round away from zero.
  const points=Math.min(12,Math.round(Math.abs(difference)/20))
  const baseDelta=points && difference<0 ? -points : points
  const firstBonus=offset<4?6:0
  const delta=firstBonus?Math.max(0,baseDelta+firstBonus):baseDelta
  return {total,references,average,baseDelta,firstBonus,delta}
}

// Compute once per group, off the room event loop. Only seat zero changes policy.
export function referenceTotals(group,opponent=classic){
  const totals=[0,0,0,0]
  for(const {ticket,secret} of group){
    const key=fair.derive(ticket,secret,[null,null,null,null])
    for(const [i,policy] of policies.entries()){
      const g=game.newRound(null,match.defaultMinDealerMa,{key})
      game.exchangeAll(g,g.players.map((p,s)=>exchangeBot(s===0?policy:opponent,p.hand)))
      for(let moves=0;g.phase!=='ended';moves++){
        if(moves>=600)throw Error('同牌参考未完成')
        const seat=game.actor(g)
        playBot(game,g,seat,seat===0?policy:opponent)
      }
      totals[i]+=g.players[0].score
    }
  }
  return totals
}

function shuffle(items){
  for(let i=items.length-1;i>0;i--){
    const j=randomInt(i+1)
    ;[items[i],items[j]]=[items[j],items[i]]
  }
  return items
}
// Offset is the number of completed hands today, not the season count.
const bands=[
  {start:0,end:16,opponent:classic,percent:100},
  {start:16,end:32,opponent:terminator,percent:50},
  {start:32,end:64,opponent:currentTianjiang,percent:25}
]
function bandAt(offset){
  const band=bands.find(b=>offset>=b.start && offset<b.end)
  if(!band)throw Error('今日局数超出范围')
  return band
}
const v3Opponents=[classic,classic,terminator,currentTianjiang]
const groupCount=day=>isV3(day)?v3Opponents.length:16
const v3Opponent=offset=>Number.isInteger(offset)?v3Opponents[Math.floor(offset/4)]:undefined
export function dailyOpponent(offset,day){
  if(!isV3(day))return bandAt(offset).opponent
  const opponent=v3Opponent(offset)
  if(!opponent)throw Error('今日局数超出范围')
  return opponent
}
export const dailyWeight=(day,offset)=>day<weightsStart?100:bandAt(offset).percent

// Use the zero-based offset before incrementing today's progress. The 16th
// and 32nd hands close the preceding band. Half-wins are rounded only once,
// in compareGroup. Multiples of 0.25 have an exact binary representation.
export function weightedGroup(day,offset,total,scores){
  const result=compareGroup(total,scores)
  if(day<weightsStart)return result
  const weightPercent=dailyWeight(day,offset)
  return {...result,rawDelta:result.delta,weightPercent,delta:result.delta*weightPercent/100}
}
// A group must face the same opponents for all players. Existing shuffled
// orders stay intact on rollout day, so their reference cache also needs a version.
export function dailySequence(day){
  const groups=Array.from({length:groupCount(day)},(_,i)=>shuffle([0,1,2,3].map(k=>4*i+k)))
  if(isV3(day))return groups.flat()
  return bands.flatMap(({start,end})=>shuffle(groups.slice(start/4,end/4)).flat())
}
export function dailyPeak({db,one,run,fail,computeGroup}){
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_peak_groups(
    day INTEGER,idx INTEGER,deals TEXT NOT NULL,totals TEXT,PRIMARY KEY(day,idx));
    CREATE TABLE IF NOT EXISTS mahjong_peak_references(
    day INTEGER,idx INTEGER,opponent TEXT NOT NULL,totals TEXT NOT NULL,PRIMARY KEY(day,idx,opponent));
    CREATE TABLE IF NOT EXISTS mahjong_peak_days(
    day INTEGER,person TEXT,sequence TEXT NOT NULL,played INTEGER DEFAULT 0 NOT NULL CHECK(played BETWEEN 0 AND 64),
    PRIMARY KEY(day,person))`)
  function progress(day,person){
    return one('SELECT played FROM mahjong_peak_days WHERE day=? AND person=?',day,person)?.played??0
  }
  function checkOpponent(day,offset,opponent){
    if(!isV3(day))return
    const expected=v3Opponent(offset)
    if(!expected)fail('今日常规赛限 16 局，请刷新榜单',409)
    if(opponent!==expected)fail('今日对手不一致，请刷新榜单',409)
  }
  function group(day,person,offset,opponent){
    const row=one('SELECT * FROM mahjong_peak_days WHERE day=? AND person=?',day,person)
    if(!row||row.played!==offset||offset>=64)fail('今日单排进度已更新，请刷新榜单',409)
    const sequence=JSON.parse(row.sequence)
    if(isV3(day) && (!Array.isArray(sequence)||sequence.length!==4*groupCount(day)||
      new Set(sequence).size!==sequence.length||
      sequence.some((slot,i)=>!Number.isInteger(slot)||Math.floor(slot/4)!==Math.floor(i/4))))
      fail('今日同牌顺序不一致，无法继续',409)
    const slot=sequence[offset]
    const index=Math.floor(slot/4)
    const pack=one('SELECT * FROM mahjong_peak_groups WHERE day=? AND idx=?',day,index)
    if(!pack)fail('今日同牌数据缺失，请联系管理员',503)
    // Legacy totals always used three classic opponents. Never use them
    // as a fallback for a stronger table, even while its worker is queued.
    if(opponent!==classic)pack.totals=one(
      'SELECT totals FROM mahjong_peak_references WHERE day=? AND idx=? AND opponent=?',day,index,opponent)?.totals
    return {pack,slot}
  }
  const pending=new Set()
  function schedule(pack,deals,opponent){
    const key=deals[0].ticket+':'+opponent
    if(pending.has(key))return
    pending.add(key)
    computeGroup(deals,opponent).then(({ticket,totals})=>{
      if(!db.isOpen || ticket!==deals[0].ticket)return
      referencesFor(0,totals)
      // The opener may have rolled back. Only ever update the original pack.
      if(opponent!==classic){
        run(`INSERT OR IGNORE INTO mahjong_peak_references(day,idx,opponent,totals)
          SELECT day,idx,?,? FROM mahjong_peak_groups WHERE day=? AND idx=? AND deals=?`,
          opponent,JSON.stringify(totals),pack.day,pack.idx,pack.deals)
        return
      }
      run('UPDATE mahjong_peak_groups SET totals=? WHERE day=? AND idx=? AND deals=? AND totals IS NULL',
        JSON.stringify(totals),pack.day,pack.idx,pack.deals)
    }).catch(()=>console.error('巅峰同牌参考未完成',pack.day,pack.idx)).finally(()=>pending.delete(key))
  }
  function prepare(day,person,offset,opponent,resuming=false){
    if(opponent===undefined)opponent=isV3(day)?v3Opponent(offset):dailyOpponent(offset)
    checkOpponent(day,offset,opponent)
    // Called inside BEGIN IMMEDIATE. Concurrent openers share one immutable set.
    if(offset===0){
      if(!one('SELECT 1 FROM mahjong_peak_groups WHERE day=?',day)){
        for(let i=0;i<groupCount(day);i++){
          const deals=Array.from({length:4},()=>({ticket:randomUUID(),secret:randomBytes(32).toString('hex')}))
          run('INSERT INTO mahjong_peak_groups(day,idx,deals) VALUES(?,?,?)',day,i,JSON.stringify(deals))
        }
      }
      if(!one('SELECT 1 FROM mahjong_peak_days WHERE day=? AND person=?',day,person))
        run('INSERT INTO mahjong_peak_days(day,person,sequence) VALUES(?,?,?)',day,person,JSON.stringify(dailySequence(day)))
    }
    const {pack,slot}=group(day,person,offset,opponent)
    const deals=JSON.parse(pack.deals)
    if(!pack.totals){
      schedule(pack,deals,opponent)
      if(!resuming && offset%4===3)fail('同牌分计算中，请稍后再点下一局',409)
    }
    return {...deals[slot%4],botVersion:opponent}
  }
  function finish(person,r,now){
    const {day,today}=r.peak
    if(day!==dayAt(now)||today%4!==r.game.round-1||r.roundLimit!==4)fail('今日牌局已更新，请刷新榜单',409)
    checkOpponent(day,today,r.peak.botVersion)
    const {pack,slot}=group(day,person,today,r.peak.botVersion)
    if(JSON.parse(pack.deals)[slot%4].ticket!==r.game.wallAudit.header.ticket||(r.game.round===4&&!pack.totals))
      fail('同牌记录不一致，无法结算',409)
    let comparison=null
    if(r.game.round===4){
      const total=r.game.players[0].score,scores=JSON.parse(pack.totals)
      comparison=isV3(day)?v3Group(today,total,scores):weightedGroup(day,today,total,scores)
    }
    run('UPDATE mahjong_peak_days SET played=played+1 WHERE day=? AND person=? AND played=?',day,person,today)
    r.peak.today++
    return comparison
  }
  return {progress,prepare,finish}
}
