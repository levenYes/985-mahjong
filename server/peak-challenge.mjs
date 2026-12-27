import {createHash,randomInt} from 'node:crypto'
import {dayAt,isV3,v3Season} from './peak-daily.mjs'
import {duelRound,reserveLeaders} from './peak-duel-rules.mjs'
import {duelSchema,peakDuels} from './peak-duels.mjs'

const dayMs=86400000, finalDay=14
const stamp=n=>v3Season+(n-1)*dayMs
const dayNumber=now=>1+(dayAt(now)-v3Season)/dayMs
// A key cannot be used to join a table or look up a player's account.
const publicKey=person=>createHash('sha256').update(v3Season+'|'+person).digest('base64url').slice(0,22)
function drawOrder(players){
  const ids=players.map(p=>p.person)
  for(let i=ids.length-1;i>0;i--){
    const j=randomInt(i+1)
    ;[ids[i],ids[j]]=[ids[j],ids[i]]
  }
  return ids
}

// This edition has a fixed time range. Keep its entries separate from both
// earlier and subsequent scoring systems, including each day's original deals.
const schema=`CREATE TABLE IF NOT EXISTS mahjong_peak_v3_matches(
  day INTEGER NOT NULL, person TEXT NOT NULL, slot INTEGER NOT NULL CHECK(slot BETWEEN 0 AND 3),
  room TEXT NOT NULL UNIQUE, net INTEGER, delta INTEGER, incomplete INTEGER,
  PRIMARY KEY(day,person,slot));
  CREATE INDEX IF NOT EXISTS mahjong_peak_v3_completed ON mahjong_peak_v3_matches(person,net);
  CREATE TABLE IF NOT EXISTS mahjong_peak_v3_signups(
    day INTEGER NOT NULL, person TEXT NOT NULL, revision INTEGER NOT NULL, intent TEXT, picks TEXT NOT NULL,
    PRIMARY KEY(day,person));
  CREATE TABLE IF NOT EXISTS mahjong_peak_v3_closings(
    round INTEGER PRIMARY KEY CHECK(round BETWEEN 1 AND 14), draw TEXT NOT NULL, reserved TEXT NOT NULL);
  ${duelSchema}`

export function peakChallenge({db,one,all,run,fail,adjust}){
  const duels=peakDuels({one,all,run,fail,adjust})
  const completed=person=>one('SELECT COUNT(net) n FROM mahjong_peak_v3_matches WHERE person=?',person).n
  function open(day,person,offset,id){
    run('INSERT INTO mahjong_peak_v3_matches(day,person,slot,room) VALUES(?,?,?,?)',day,person,offset/4,id)
    return {rulesVersion:3,limit:16,completed:completed(person)}
  }
  function finish(id,r,comparison){
    const {changes}=run(`UPDATE mahjong_peak_v3_matches SET net=?,delta=? WHERE day=?
      AND room=? AND slot=? AND delta IS NULL`,comparison.total,comparison.delta,r.peak.day,id,r.peak.today/4-1)
    if(changes!==1)fail('常规赛场次已更新，请刷新榜单',409)
    r.peak.completed++
  }
  function roster(day){
    return all(`SELECT e.person,e.name,e.rating,e.played,
      (SELECT COUNT(net) FROM mahjong_peak_v3_matches m WHERE m.person=e.person) completed,
      s.intent,s.picks,s.revision FROM mahjong_peak_entries e
      LEFT JOIN mahjong_peak_v3_signups s ON s.day=? AND s.person=e.person
      WHERE e.season=? ORDER BY e.name,e.person`,day,v3Season)
      .map(row=>({...row,key:publicKey(row.person),picks:JSON.parse(row.picks||'[]')}))
  }
  const reservations=()=>JSON.parse(one('SELECT reserved FROM mahjong_peak_v3_closings WHERE round=10')?.reserved||'[]')
  const history=()=>all('SELECT round,attacker,defender FROM mahjong_peak_v3_duels')
  function close(round){
    const day=stamp(round)
    // A started match always has a durable slot, even before its first discard.
    const unfinished=all(`SELECT m.person,m.slot,m.room,COALESCE(d.played,0)-m.slot*4 AS played
      FROM mahjong_peak_v3_matches m LEFT JOIN mahjong_peak_days d USING(day,person)
      WHERE m.day=? AND m.delta IS NULL`,day)
    for(const {person,slot,room,played} of unfinished){
      const delta=slot===0?0:-12
      adjust(person,delta)
      run('UPDATE mahjong_peak_v3_matches SET delta=?,incomplete=? WHERE room=?',delta,played,room)
    }
    if(round>=9) duels.resolve(round-1)
    const active=round>=8 && round<=13
    const players=active?roster(day):[]
    const reserved=round===10?reserveLeaders(players):[]
    const draw=active?drawOrder(players):[]
    if(active){
      const {pairs}=duelRound({players,round,draw,history:history(),reserved:reservations()})
      duels.issue(round,pairs,new Map(players.map(p=>[p.person,p])))
    }
    run('INSERT INTO mahjong_peak_v3_closings VALUES(?,?,?)',round,JSON.stringify(draw),JSON.stringify(reserved))
  }
  let ready=false,through=0
  // Authenticated actions already have a transaction. The idle timer and
  // cold start need their own. Never cache a watermark from a pending commit.
  function advance(now){
    if(now<v3Season)return false
    const due=Math.min(finalDay,dayNumber(now)-1)
    if(ready && through>=due)return false
    const own=!db.isTransaction
    if(own)db.exec('BEGIN IMMEDIATE')
    try{
      if(!ready && !one("SELECT 1 FROM sqlite_master WHERE name='mahjong_peak_v3_closings'")) db.exec(schema)
      const done=one('SELECT COALESCE(MAX(round),0) AS n FROM mahjong_peak_v3_closings').n
      for(let round=done+1;round<=due;round++)close(round)
      if(own){
        db.exec('COMMIT')
        ready=true
        through=Math.max(due,done)
      }
      return done<due
    }catch(error){
      if(own)db.exec('ROLLBACK')
      throw error
    }
  }
  function record(person,{history}=duels.personal(person)){
    const lastPenalty=one(`SELECT day,delta,incomplete AS played FROM mahjong_peak_v3_matches
      WHERE person=? AND incomplete IS NOT NULL ORDER BY day DESC LIMIT 1`,person)??null
    return {history,lastPenalty}
  }
  function standings(person,now){
    const day=dayAt(now),round=dayNumber(now)
    const players=roster(day),people=new Map(players.map(p=>[p.person,p]))
    const me=people.get(person),reserved=reservations()
    const {counts,candidates}=duelRound({round,players,reserved,history:history(),viewer:person})
    for(const p of players){
      const target=people.get(p.intent)
      if(target)target.intents=(target.intents??0)+1
    }
    let registration=null
    if(round>=8 && round<=13){
      const closesAt=day+dayMs,opensAt=closesAt-900000
      const started=one('SELECT 1 FROM mahjong_peak_v3_matches WHERE day=? AND person=?',day,person)
      const phase=now>=opensAt?'open':started?'waiting':'intent'
      const targets=[...new Set([me?.intent,...(me?.picks??[])])].map(id=>people.get(id)).filter(Boolean)
      registration={phase,opensAt,closesAt,revision:me?.revision??0,intentKey:people.get(me?.intent)?.key??'',
        picks:(me?.picks??[]).map(publicKey),targets:targets.map(({key,name})=>({key,name})),
        candidates:(candidates.get(person)??[]).map(id=>{
          const {key,name,rating,intents=0}=people.get(id)
          return {key,name,rating,stake:Math.min(20,rating-me.rating),intents}
        })}
    }
    const leaders=all(`SELECT e.name,m.net FROM mahjong_peak_v3_matches m JOIN mahjong_peak_entries e USING(person)
      WHERE e.season=? AND m.day=? AND m.slot=0 AND m.net=(
        SELECT MAX(net) FROM mahjong_peak_v3_matches WHERE day=? AND slot=0) ORDER BY e.name,e.person`,v3Season,day,day)
    const king=leaders.length?{names:leaders.map(x=>x.name),net:leaders[0].net}:null
    const {sent=0,received=0}=counts.get(person)??{}
    const personal=duels.personal(person)
    const v3={now,dayNumber:round,completed:me?.completed??0,king,reserved:reserved.map(id=>people.get(id)?.name),
      protected:(round===11||round===12)&&reserved.includes(person),sent,received,eligible:me?.completed>=5,
      registration,duel:personal.duel,...record(person,personal)}
    return {people,v3}
  }
  function register(person,body,now){
    if(!isV3(now))fail('该赛季挑战未开放',409)
    const day=dayAt(now)
    if(body.season!==v3Season || body.day!==day)fail('报名日期已更新，请刷新榜单',409)
    const {people,v3}=standings(person,now),reg=v3.registration
    if(!reg)fail('本日挑战报名未开放',409)
    if(!v3.eligible)fail('完成 5 场常规赛后才可报名',403)
    const {kind,revision,keys}=body
    if(kind==='intent'){
      if(reg.phase!=='intent')fail('请在今天常规赛开始前登记意向',409)
    }else if(kind==='apply'){
      if(reg.phase!=='open')fail('请在 23:45 后正式报名',409)
    }else fail('请选择报名方式')
    if(revision!==reg.revision)fail('报名记录已更新，请刷新榜单',409)
    if(!Array.isArray(keys) || keys.length>(kind==='intent'?1:2) || new Set(keys).size!==keys.length ||
      keys.some(k=>!reg.candidates.some(c=>c.key===k)))fail('挑战对象已变化，请刷新榜单',409)
    const me=people.get(person),ids=new Map([...people.values()].map(p=>[p.key,p.person]))
    const intent=kind==='intent'?ids.get(keys[0])??null:me.intent
    const picks=kind==='apply'?keys.map(k=>ids.get(k)):me.picks
    run(`INSERT INTO mahjong_peak_v3_signups(day,person,revision,intent,picks) VALUES(?,?,?,?,?)
      ON CONFLICT(day,person) DO UPDATE SET revision=excluded.revision,intent=excluded.intent,picks=excluded.picks`,
      day,person,revision+1,intent,JSON.stringify(picks))
  }
  return {advance,open,finish,record,standings,completed,register,duels}
}
