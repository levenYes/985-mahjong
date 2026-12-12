import {randomBytes,randomUUID} from 'node:crypto'
import {Worker,parentPort,workerData} from 'node:worker_threads'
import game from '../miniprogram/mahjong/engine/table.js'
import fair from '../miniprogram/mahjong/fair/protocol.js'
import match from '../miniprogram/mahjong/match.js'

const seasonLength=28*86400000
const firstSeason=Date.UTC(2026,11,11,16) // 12月12日，北京时间零点
const qualify=10
const tiers=[['青铜',0],['白银',6],['黄金',18],['铂金',38],['钻石',68],['王者',110]]

function seasonAt(now) {
  return firstSeason+Math.floor((now-firstSeason)/seasonLength)*seasonLength
}
function tierAt(stars) {
  const i=tiers.findLastIndex(([,start])=>stars>=start)
  return {tier:tiers[i][0],stars,nextTier:tiers[i+1]?.[0] || '',remaining:(tiers[i+1]?.[1] ?? stars)-stars}
}
export function peakDelta(score,reference,rating) {
  // Bounded observed performance and a rating-dependent expectation, both in [-1,1].
  const performance=Math.tanh((score-reference)/80)
  const expectation=Math.tanh((rating-1000)/400)
  return Math.max(-24,Math.min(24,Math.round(24*(performance-expectation))))
}
function prepareDeal() {
  const ticket=randomUUID(),secret=randomBytes(32).toString('hex')
  const key=fair.derive(ticket,secret,[null,null,null,null])
  const g=game.newRound(null,match.defaultMinDealerMa,{key})
  game.exchangeAll(g,g.players.map(p=>game.suggestExchange(p.hand)))
  for(let moves=0;g.phase!=='ended';moves++){
    if(moves>=600) throw Error('同牌参考未完成')
    game.autoStep(g)
  }
  return {ticket,secret,reference:g.players[0].score}
}
if(workerData==='985-peak-deals') parentPort.postMessage(Array.from({length:4},prepareDeal))

// The source module and the deployed single-file bundle can both launch themselves.
let stock=[], refilling
function refill() {
  if(!refilling) refilling=new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:'985-peak-deals',execArgv:[]})
    worker.once('message',deals=>{stock.push(...deals);resolve()})
    worker.once('error',reject)
    worker.once('exit',code=>{if(code)reject(Error('参考牌局准备失败'))})
  }).finally(()=>{refilling=null})
  return refilling
}
export async function takePeakDeal() {
  while(!stock.length) await refill()
  const deal=stock.pop()
  if(!stock.length) refill().catch(()=>{})
  return deal
}

export function peakContest({db,one,all,run,fail}) {
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_peak_entries(
    season INTEGER, person TEXT, name TEXT NOT NULL, played INTEGER NOT NULL DEFAULT 0,
    stars INTEGER NOT NULL DEFAULT 0, rating INTEGER NOT NULL DEFAULT 1000, best INTEGER NOT NULL DEFAULT 1000,
    room TEXT UNIQUE, last TEXT, PRIMARY KEY(season,person));
    CREATE INDEX IF NOT EXISTS mahjong_peak_ranking ON mahjong_peak_entries(season,rating DESC) WHERE played>=10;`)
  function currentEntry(season,person) {
    return one(`SELECT e.*,COALESCE(json_extract(r.data,'$.game.phase')!='ended'
      OR json_extract(r.data,'$.game.round')<json_extract(r.data,'$.roundLimit'),0) AS active
      FROM mahjong_peak_entries e LEFT JOIN mahjong_rooms r ON r.id=e.room
      WHERE e.season=? AND e.person=?`,season,person)
  }
  function board(me,now){
    const season=seasonAt(now)
    const entry=currentEntry(season,me.id)
    const qualified=all(`SELECT name,stars,rating,played,person=? AS mine,
      rank() OVER (ORDER BY rating DESC) AS rank FROM mahjong_peak_entries
      WHERE season=? AND played>=? ORDER BY rating DESC,name,person`,me.id,season,qualify)
    const mine=entry || {played:0,rating:1000,best:1000,stars:0}
    const rank=qualified.find(row=>row.mine)?.rank || null
    const above=rank && qualified.filter(row=>row.rating>mine.rating).at(-1)
    return {season,endsAt:season+seasonLength,qualify,rows:qualified.map(row=>({...row,...tierAt(row.stars)})),
      active:!!entry?.active,
      mine:{...tierAt(mine.stars),played:mine.played,rating:mine.rating,best:mine.best,rank,gap:above?above.rating-mine.rating:0},
      last:entry?.last ? JSON.parse(entry.last) : null}
  }
  function enter(me,body,now,deal,create) {
    const season=seasonAt(now)
    if(body.season!==season) fail('赛季已更新，请刷新榜单',409)
    const entry=currentEntry(season,me.id)
    if(body.played!==(entry?.played || 0)) fail('单排进度已更新，请刷新榜单',409)
    if(entry?.active) return entry.room
    if(!deal) return null
    const id=randomUUID()
    if(entry?.room) run('DELETE FROM mahjong_rooms WHERE id=?',entry.room)
    run(`INSERT INTO mahjong_peak_entries(season,person,name,room) VALUES(?,?,?,?)
      ON CONFLICT(season,person) DO UPDATE SET name=excluded.name,room=excluded.room`,season,me.id,me.name,id)
    const tier=tierAt(entry?.stars || 0).tier
    create(id,{season,endsAt:season+seasonLength,number:body.played+1,tier},deal,
      {rating:entry?.rating ?? 1000,stars:entry?.stars || 0,tier})
    return id
  }
  function settle(id,r) {
    const row=one('SELECT * FROM mahjong_peak_entries WHERE room=?',id)
    if(!row || row.played!==r.peak.number-1) fail('单排结算进度已更新',409)
    const score=r.game.players[0].score-r.game.openingScores[0],reference=r.peakReference
    const delta=peakDelta(score,reference,row.rating),rating=row.rating+delta
    const starsEarned=score>reference ? 2 : 1
    const result={number:r.peak.number,score,reference,delta,previous:row.rating,rating,starsEarned,
      ...tierAt(row.stars+starsEarned)}
    run(`UPDATE mahjong_peak_entries SET played=played+1,stars=?,rating=?,best=MAX(best,?),last=? WHERE room=?`,
      result.stars,rating,rating,JSON.stringify(result),id)
    r.peak.result=result
    r.peak.tier=result.tier
    if(r.peakStart && r.game.round===r.roundLimit){
      r.peak.summary={starsEarned:result.stars-r.peakStart.stars,previous:r.peakStart.rating,
        delta:rating-r.peakStart.rating,previousTier:r.peakStart.tier}
    }
  }
  function expire(now) {
    const season=seasonAt(now)
    if(!one('SELECT 1 FROM mahjong_peak_entries WHERE season<? AND room IS NOT NULL LIMIT 1',season)) return
    run('DELETE FROM mahjong_rooms WHERE id IN (SELECT room FROM mahjong_peak_entries WHERE season<?)',season)
    run('UPDATE mahjong_peak_entries SET room=NULL WHERE season<? AND room IS NOT NULL',season)
  }
  return {board,enter,settle,expire}
}
