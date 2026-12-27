import {randomBytes,randomUUID} from 'node:crypto'
import {Worker,parentPort,workerData} from 'node:worker_threads'
import game from '../miniprogram/mahjong/engine/table.js'
import fair from '../miniprogram/mahjong/fair/protocol.js'
import match from '../miniprogram/mahjong/match.js'
import {peakChallenge} from './peak-challenge.mjs'
import {peakActivity} from './peak-activity.mjs'
import {peakHistory} from './peak-history.mjs'
import ranks from '../miniprogram/mahjong/peak-rank.js'

import {classic,botName,versionFor,exchangeBot,playBot} from './peak-bots.mjs'

import {dailyPeak,dailyOpponent,dailyWeight,weightsStart,launch,dayAt,referenceTotals,isV3,v3Season} from './peak-daily.mjs'
const seasonLength=28*86400000
const dailySeason=14*86400000
const firstSeason=Date.UTC(2026,11,11,16) // 12月12日，北京时间零点
const qualify=10
const legacyOfficial=20
const listedMinimum=4
const prizeMinimum=20
const {names:tierNames,borders,protection}=ranks

function seasonAt(now) {
  if(now>=launch)return launch+Math.floor((now-launch)/dailySeason)*dailySeason
  return firstSeason+Math.floor((now-firstSeason)/seasonLength)*seasonLength
}
function levelAt(rating) {
  return Math.max(0,borders.findLastIndex(floor=>rating>=floor))
}
export function peakRank(rating,played,level=levelAt(rating)) {
  if (played<qualify) return {tier:'定位中',level:-1,stars:0,nextTier:'',remaining:0}
  const floor=borders[level],next=borders[level+1]
  const stars=next ? Math.max(0,Math.min(4,Math.floor(5*(rating-floor)/(next-floor)))) : 0
  const demotion=level>0 ? floor-protection : null
  return {tier:tierNames[level],level,stars,nextTier:tierNames[level+1] || '',remaining:next ? Math.max(0,next-rating) : 0,
    demotion,protected:level>0 && rating<floor && rating>=demotion,
    pending:rating>=next || (level>0 && rating<demotion)}
}
function settledLevel(rating,held) {
  return Math.max(levelAt(rating),Math.min(held,levelAt(rating+protection)))
}
// Preserve pending promotions within a match. Older standings keep points and
// earned protection, but use the new thresholds before their next hand.
const rankVersion=3
const king=tierNames.indexOf('王者')
function entryRank(row) {
  const last=row.last && JSON.parse(row.last)
  const held=row.idleLevel ?? last?.level ?? -1
  const level=last?.rankVersion===rankVersion && last.number===row.played ? held : settledLevel(row.rating,held)
  return peakRank(row.rating,row.played,level)
}
function starChange(before,after) {
  return before.level<0 ? 0 : (after.level-before.level)*5+after.stars-before.stars
}
function rankedResult(hand,before,level) {
  const after=peakRank(hand.rating,hand.number,level)
  const result={...hand,...after,rankVersion,starsEarned:starChange(before,after)}
  if(before.level!==after.level) {
    result.change={kind:before.level<0 ? 'place' : after.level>before.level ? 'up' : 'down',from:before.tier}
  }
  return result
}
// Old rooms stored only the opening score. Recover their original tier before migration.
function legacyLevel(rating) {
  return settledLevel(rating,[980,1050,1120,1200,1300].filter(floor=>rating>=floor).length)
}
function legacyResult(hand) {
  const {number,score,reference,delta,previous,rating}=hand
  const before=peakRank(previous,number-1,legacyLevel(previous))
  return rankedResult({number,score,reference,delta,previous,rating,...(hand.bonus?{bonus:hand.bonus}:{}),...(hand.scoringVersion?{baseDelta:hand.baseDelta,scoringVersion:hand.scoringVersion}:{})},before,settledLevel(rating,hand.level ?? -1))
}
function matchSummary(start,round,result) {
  const before=peakRank(start.rating,result.number-round,start.level ?? legacyLevel(start.rating))
  return {previous:start.rating,delta:result.rating-start.rating,previousTier:before.tier,
    starsEarned:starChange(before,result)}
}
// Historical gap-only audit tools default to the pre-growth cap.
export function peakBaseDelta(gap,rating,played=0,cap=1040) {
  const factor=played<qualify ? 24 : 10
  // Bounded observed performance and a rating-dependent expectation, both in [-1,1].
  const performance=Math.tanh(gap/80)
  const effective=played<qualify ? rating : Math.min(rating,cap)
  const expectation=Math.tanh((effective-1000)/400)
  return Math.max(-factor,Math.min(factor,Math.round(factor*(performance-expectation))))
}
export function protectPeakDelta(score,delta) {
  // Protect this hand's net table result, independent of the reference and earlier hands.
  return score>0 ? Math.max(1,delta) : score===0 ? Math.max(0,delta) : delta
}
function capFor(level) {
  return level<king ? 1000 : 1040
}
export function peakDelta(score,reference,rating,played=0,level=levelAt(rating)) {
  return protectPeakDelta(score,peakBaseDelta(score-reference,rating,played,capFor(level)))
}
function prepareDeal(botVersion) {
  const ticket=randomUUID(),secret=randomBytes(32).toString('hex')
  const key=fair.derive(ticket,secret,[null,null,null,null])
  const g=game.newRound(null,match.defaultMinDealerMa,{key})
  game.exchangeAll(g,g.players.map((p,i)=>exchangeBot(i===0?classic:botVersion,p.hand)))
  for(let moves=0;g.phase!=='ended';moves++){
    if(moves>=600) throw Error('同牌参考未完成')
    const seat=game.actor(g)
    playBot(game,g,seat,seat===0?classic:botVersion)
  }
  return {ticket,secret,botVersion,reference:g.players[0].score}
}
if(workerData?.job==='985-peak-group'){
  parentPort.postMessage({ticket:workerData.group[0].ticket,totals:referenceTotals(workerData.group,workerData.opponent)})
}
if(workerData?.job==='985-peak-deals'){
  parentPort.postMessage(Array.from({length:4},()=>prepareDeal(workerData.version)))
}

// Each queue is tied to the opponents used to compute the seat-0 reference.
// Refill off the request thread, including in the deployed single-file bundle.
const queues=new Map()
function refill(queue,version) {
  if(!queue.pending) queue.pending=new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:{job:'985-peak-deals',version},execArgv:[]})
    worker.once('message',deals=>{queue.stock.push(...deals);resolve()})
    worker.once('error',reject)
    worker.once('exit',code=>reject(Error('参考牌局准备失败 '+code)))
  }).finally(()=>{queue.pending=null})
  return queue.pending
}
// The production host has one core. Bound memory and CPU when friends
// enter different groups together. No request carries a private work item.
let queueTail=Promise.resolve()
function computeGroup(group,opponent){
  const result=queueTail.then(()=>new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:{job:'985-peak-group',group,opponent},execArgv:[]})
    worker.once('message',resolve)
    worker.once('error',reject)
    worker.once('exit',code=>reject(Error('同牌参考准备失败 '+code)))
  }))
  queueTail=result.catch(()=>{})
  return result
}
export async function takePeakDeal(version=classic) {
  botName(version) // Validate before allocating a queue.
  if(!queues.has(version)) queues.set(version,{stock:[],pending:null})
  const queue=queues.get(version)
  while(!queue.stock.length) await refill(queue,version)
  const deal=queue.stock.pop()
  if(!queue.stock.length) refill(queue,version).catch(()=>{})
  return deal
}

export function peakContest({db,one,all,run,fail}) {
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_peak_entries(
    season INTEGER, person TEXT, name TEXT NOT NULL, played INTEGER NOT NULL DEFAULT 0,
    stars INTEGER NOT NULL DEFAULT 0, rating INTEGER NOT NULL DEFAULT 1000, best INTEGER NOT NULL DEFAULT 1000,
    room TEXT UNIQUE, last TEXT, PRIMARY KEY(season,person));
    CREATE INDEX IF NOT EXISTS mahjong_peak_ranking ON mahjong_peak_entries(season,rating DESC) WHERE played>=10;`)
  const activity=peakActivity({db,one,all,run},{official:legacyOfficial,seasonAt,seasonLength,cutoff:launch,
    afterLoss(row,rating) {
      const held=entryRank(row).level
      return peakRank(rating,row.played,Math.min(held,levelAt(rating+protection)))
    }})
  const daily=dailyPeak({db,one,run,fail,computeGroup})
  const challenge=peakChallenge({db,one,all,run,fail,adjust(person,delta){
    if(!delta)return
    const row=one('SELECT * FROM mahjong_peak_entries WHERE season=? AND person=?',v3Season,person)
    const rating=row.rating+delta
    const level=settledLevel(rating,entryRank(row).level)
    const rank=peakRank(rating,row.played,level)
    // Preserve the last played hand and its net score. Overnight adjustments
    // change only the standing, personal best, and current/highest tier.
    run(`UPDATE mahjong_peak_entries SET rating=?,best=MAX(best,?),idleLevel=?,stars=?
      WHERE season=? AND person=?`,rating,rating,rank.level,rank.stars,v3Season,person)
    run('UPDATE mahjong_peak_totals SET highest=MAX(highest,?) WHERE season=? AND person=?',rank.level,v3Season,person)
  }})
  const sweep=(now,...args)=>now<launch?activity.sweep(now,...args):challenge.advance(now)
  const record=peakHistory({db,one,all,run},entryRank)
  function currentEntry(season,person) {
    return one(`SELECT e.*,json_extract(r.data,'$.peak.botVersion') AS opponentVersion,
      CASE WHEN json_extract(r.data,'$.roundLimit')=4
      THEN (json_extract(r.data,'$.game.round')-(json_extract(r.data,'$.game.phase')!='ended'))%4 ELSE 0 END AS completed,
      COALESCE(json_extract(r.data,'$.game.phase')!='ended'
      OR json_extract(r.data,'$.game.round')<json_extract(r.data,'$.roundLimit'),0) AS active
      FROM mahjong_peak_entries e LEFT JOIN mahjong_rooms r ON r.id=e.room
      WHERE e.season=? AND e.person=?`,season,person)
  }
  function board(me,now,version){
    if(isV3(now) && version!==3)fail('新赛季已开始，请更新小程序后查看榜单',409)
    sweep(now,true)
    const season=seasonAt(now)
    const entry=currentEntry(season,me.id)
    const next=isV3(season)?challenge.standings(me.id,now):null
    const limit=next?16:64
    // The old ladder used provisional standings. Daily seasons publish
    // the full ranking after four hands, regardless of prize eligibility.
    const official=now>=launch?listedMinimum:legacyOfficial
    const listed=all(`WITH history AS (
      SELECT person,MAX(highest) highest,MAX(through>recorded) partial
      FROM mahjong_peak_totals GROUP BY person
    ) SELECT e.person,e.name,e.rating,e.played,e.last,e.idleLevel,e.person=? AS mine,t.recorded,t.net,h.highest,h.partial,
        rank() OVER (ORDER BY e.rating DESC) AS rank
      FROM mahjong_peak_entries e
      LEFT JOIN mahjong_peak_totals t ON t.season=e.season AND t.person=e.person
      LEFT JOIN history h ON h.person=e.person
      WHERE e.season=? AND e.played>=? ORDER BY e.rating DESC,e.name,e.person`,me.id,season,official)
    const rank=listed.find(row=>row.mine)?.rank || null
    const mine=entry || {played:0,rating:1000,best:1000,stars:0}
    const above=listed.filter(row=>row.rating>mine.rating)
    const provisionalRank=now<launch&&!rank&&mine.played>=qualify ? above.length+1 : null
    const last=entry?.last && JSON.parse(entry.last)
    const personal=one(`SELECT MAX(highest) highest,MAX(through>recorded) partial,
      MAX(CASE WHEN season=? THEN net END) net,MAX(CASE WHEN season=? THEN recorded END) recorded
      FROM mahjong_peak_totals WHERE person=?`,season,season,me.id)
    function stats(row,history){
      const current=entryRank(row)
      const recorded=history.recorded??0
      const high=Math.max(history.highest??-1,current.level)
      const player=next?.people.get(row.person??me.id)
      const eligibility=next?{completed:player?.completed??0,prizeEligible:player?.completed>=5,intents:player?.intents??0}
        :now>=launch?{prizeEligible:row.played>=prizeMinimum}:{}
      return {...current,...eligibility,highestTier:tierNames[high]||'',partialHistory:!!history.partial||recorded<row.played,
        recorded,net:recorded||!row.played ? history.net??0 : null}
    }
    const day=dayAt(now)
    const today=now>=launch?daily.progress(day,me.id):0
    const previousDaily=season>launch
    const previousV3=season===v3Season+dailySeason
    const previousPrize=previousDaily && !previousV3
    const previous=now<launch ? [] : all(`SELECT person,name,rating,played,person=? AS mine,
      rank() OVER (ORDER BY rating DESC) AS rank
      FROM mahjong_peak_entries WHERE season=? AND played>=? ORDER BY rating DESC,name,person`,
      me.id,previousDaily?season-dailySeason:firstSeason,previousDaily?listedMinimum:legacyOfficial)
    // The entire leaderboard remains visible. An unqualified leader must
    // never displace a qualified champion, including a tie at the cutoff.
    let winningScore=null
    const past=previous.map(({person,...row})=>{
      if(!previousV3)return {...row,prizeEligible:previousPrize && row.played>=prizeMinimum}
      const completed=challenge.completed(person),prizeEligible=completed>=5
      if(prizeEligible)winningScore??=row.rating
      return {...row,completed,prizeEligible,champion:prizeEligible && row.rating===winningScore}
    })
    const details=now>=launch ? {day,today,limit,...(next?{}:{prize:288,prizeMinimum}),transitionDay:day===launch,
      weightPercent:next||today>=limit?null:dailyWeight(day,today),
      opponent:today>=limit?null:botName(entry?.active?(entry.opponentVersion??classic):dailyOpponent(today,day)),
      previous:past,previousPrize,...(next?{v3:next.v3}:{}),
      ...(previousV3?{previousV3,previousChallenge:challenge.record(me.id)}:{})} : {}
    return {...details,season,endsAt:now>=launch?season+dailySeason:Math.min(launch,season+seasonLength),qualify,official,protection,
      rows:listed.map(row=>({name:row.name,rating:row.rating,played:row.played,mine:row.mine,
        rank:row.rank,...stats(row,row)})),
      active:!!entry?.active,activity:now>=launch?{now,dueAt:null,history:[]}:activity.personal(season,me.id,entry,now),
      mine:{...stats(mine,personal),played:mine.played,rating:mine.rating,best:mine.best,rank,provisionalRank,
        gap:(rank||provisionalRank)&&above.length?above.at(-1).rating-mine.rating:0},
      thresholds:tierNames.slice(1).map((tier,i)=>({tier,rating:borders[i+1]})),
      last:last ? (last.rankVersion>=2 ? last : legacyResult(last)) : null}
  }
  function enter(me,body,now,deal,create) {
    sweep(now)
    const season=seasonAt(now)
    if(body.season!==season) fail('赛季已更新，请刷新榜单',409)
    const entry=currentEntry(season,me.id)
    if(body.played!==(entry?.played || 0)) fail('单排进度已更新，请刷新榜单',409)
    if(now>=launch){
      if(isV3(season) && body.rulesVersion!==3)fail('赛制已更新，请更新小程序后再开局',409)
      if(body.roundLimit!==4)fail('巅峰单排每场四局，请更新小程序',409)
      if(body.day==null)fail('已改为同牌赛，请更新小程序后再开局',409)
      if(body.day!==dayAt(now))fail('今日牌组已更新，请刷新榜单',409)
    }
    if(entry?.active){
      if(now>=launch)daily.prepare(dayAt(now),me.id,daily.progress(dayAt(now),me.id),entry.opponentVersion??classic,true)
      return entry.room
    }
    const {tier,level,stars,nextTier}=entryRank(entry || {rating:1000,played:0})
    let botVersion=versionFor(tier)
    let dailyInfo={}
    if(now>=launch){
      const day=dayAt(now),today=daily.progress(day,me.id)
      const limit=isV3(season)?16:64
      if(today>=limit)fail('今日已打满 '+limit+' 局，明天再来',409)
      if(today%4!==0)fail('未完场记录缺失，请联系管理员',409)
      botVersion=dailyOpponent(today,day)
      deal=daily.prepare(day,me.id,today,botVersion)
      dailyInfo={day,today,endsAt:day+86400000}
    }
    if(!deal) return {preparePeak:botVersion}
    if(deal.botVersion!==botVersion) fail('段位已更新，请刷新榜单',409)
    const id=randomUUID()
    if(isV3(season))Object.assign(dailyInfo,challenge.open(dailyInfo.day,me.id,dailyInfo.today,id))
    if(entry?.room) run('DELETE FROM mahjong_rooms WHERE id=?',entry.room)
    run(`INSERT INTO mahjong_peak_entries(season,person,name,room) VALUES(?,?,?,?)
      ON CONFLICT(season,person) DO UPDATE SET name=excluded.name,room=excluded.room`,season,me.id,me.name,id)
    create(id,{season,endsAt:season+seasonLength,...dailyInfo,number:body.played+1,tier,botVersion,stars:nextTier ? stars : null,rankVersion},deal,
      {rating:entry?.rating ?? 1000,level})
    return id
  }
  function settle(id,r,now) {
    if(now!=null) sweep(now,false,id)
    if(r.peak.duel)return challenge.duels.settle(id,r,now)
    const row=one('SELECT * FROM mahjong_peak_entries WHERE room=?',id)
    if(!row || row.played!==r.peak.number-1) fail('单排结算进度已更新',409)
    const score=r.game.players[0].score-r.game.openingScores[0],reference=r.peakReference
    const before=entryRank(row)
    const modern=row.season>=launch
    const comparison=modern?daily.finish(row.person,r,now):null
    const baseDelta=modern?0:peakBaseDelta(score-reference,row.rating,row.played,capFor(before.level))
    const delta=modern?(comparison?.delta??0):protectPeakDelta(score,baseDelta)
    const complete=r.peakStart && r.roundLimit===4 && r.game.round===4
    const cost=!modern && complete ? activity.matchCost(id) : 0
    // The table score is cumulative. Add back any idle deductions only when
    // computing the four-hand floor, never when crediting the actual rating.
    let bonus=0
    if(!modern && complete && row.played>=qualify && before.level<king && r.game.players[0].score>0){
      const subtotal=row.rating+delta-r.peakStart.rating+cost
      bonus=4+Math.max(0,-subtotal)
    }
    const rating=row.rating+delta+bonus
    const level=before.level<0 || r.game.round===r.roundLimit ? settledLevel(rating,before.level) : before.level
    if(isV3(row.season) && comparison)challenge.finish(id,r,comparison)
    const detail=isV3(row.season)?{scoringVersion:6,complete}:modern ? {scoringVersion:r.peak.day>=weightsStart?5:4,complete,
      ...(comparison?{wins:comparison.wins}:{}),
      ...(comparison?.weightPercent?{weightPercent:comparison.weightPercent,rawDelta:comparison.rawDelta}:{})}
      : {reference,baseDelta,scoringVersion:3,...(bonus?{bonus}:{})}
    const result=rankedResult({number:r.peak.number,score,delta,previous:row.rating,rating,...detail},before,level)
    run(`UPDATE mahjong_peak_entries SET idleLevel=NULL,played=played+1,stars=?,rating=?,best=MAX(best,?),last=? WHERE room=?`,
      result.stars,rating,rating,JSON.stringify(result),id)
    record(row,score,result.level)
    if(!modern && now!=null && result.number>=legacyOfficial)
      activity.align(row.season,now,r.roundLimit===4 && r.game.round===4 ? row.person : null)
    r.peak.rankVersion=rankVersion
    r.peak.result=result
    r.peak.tier=result.tier
    r.peak.stars=result.nextTier ? result.stars : null
    if(r.peakStart && r.game.round===r.roundLimit){
      r.peak.summary=matchSummary(r.peakStart,r.game.round,result)
      if(comparison)Object.assign(r.peak.summary,comparison)
      if(bonus) r.peak.summary.bonus=bonus
      if(cost) r.peak.summary.idlePenalty=cost
    }
  }
  function roomRank(id){
    return entryRank(one('SELECT rating,played,last,idleLevel FROM mahjong_peak_entries WHERE room=?',id))
  }
  function nextVersion(id,event){
    return versionFor(event.rankVersion===rankVersion ? event.tier : roomRank(id).tier)
  }
  // Older rooms can still be resumed after the scoring update.
  function view(id,room) {
    const event=room.peak
    if(!event || event.duel || (event.rankVersion===rankVersion && event.stars!==undefined)) return event
    if(event.rankVersion>=2 && event.result){
      return event.stars!==undefined ? event : {...event,stars:event.result.nextTier ? event.result.stars : null}
    }
    if(event.result){
      const result=legacyResult(event.result)
      return {...event,tier:result.tier,stars:result.nextTier ? result.stars : null,result,summary:event.summary && {...event.summary,...matchSummary(room.peakStart,room.game.round,result)}}
    }
    const {tier,stars,nextTier}=roomRank(id)
    return {...event,tier,stars:nextTier ? stars : null}
  }
  function expire(now) {
    challenge.advance(now)
    const season=seasonAt(now)
    if(now>=launch){
      const day=dayAt(now)
      // The active room is disposable, while entries, results and replay frames survive.
      const expired=all(`SELECT e.room FROM mahjong_peak_entries e JOIN mahjong_rooms r ON e.room=r.id
        WHERE e.season=? AND r.updated<=? AND COALESCE(json_extract(r.data,'$.peak.day'),0)<?`,season,day,day)
      for(const {room} of expired){
        run('UPDATE mahjong_peak_entries SET room=NULL WHERE room=?',room)
        run('DELETE FROM mahjong_rooms WHERE id=?',room)
      }
    }
    if(!one('SELECT 1 FROM mahjong_peak_entries WHERE season<? AND room IS NOT NULL LIMIT 1',season)) return
    run('DELETE FROM mahjong_rooms WHERE id IN (SELECT room FROM mahjong_peak_entries WHERE season<?)',season)
    run('UPDATE mahjong_peak_entries SET room=NULL WHERE season<? AND room IS NOT NULL',season)
  }
  return {board,enter,settle,expire,view,nextVersion,sweep,daily,challenge}
}
