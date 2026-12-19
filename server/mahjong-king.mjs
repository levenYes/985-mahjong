import {randomBytes,randomUUID} from 'node:crypto'
import {gzipSync,gunzipSync} from 'node:zlib'
import {sequence} from './mahjong-weekend.mjs'

const total=64, freeze=48, capacity=8, duration=48*3600000
const prizes=[200,125,75]
const order='score DESC,wins DESC,fires,finish,slot'

// The room service serializes signup, the eighth seat, and the first deal
// in one SQLite write transaction. No timer or client clock starts a cup.
export function kingContest({db,one,all,run,fail}) {
  db.exec(`CREATE TABLE IF NOT EXISTS king_cups(
    event INTEGER PRIMARY KEY, starts INTEGER, ends INTEGER, closed INTEGER, cleaned INTEGER, deals TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS king_waiting ON king_cups((1)) WHERE starts IS NULL;
    CREATE INDEX IF NOT EXISTS king_deadlines ON king_cups(ends) WHERE cleaned IS NULL;
    INSERT OR IGNORE INTO king_cups(event) VALUES(1);
    CREATE TABLE IF NOT EXISTS king_entries(
      event INTEGER NOT NULL,person TEXT NOT NULL,slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 8),
      name TEXT NOT NULL,sequence TEXT NOT NULL,room TEXT UNIQUE,target INTEGER NOT NULL DEFAULT 0,
      played INTEGER NOT NULL DEFAULT 0,score INTEGER NOT NULL DEFAULT 0,wins INTEGER NOT NULL DEFAULT 0,
      fires INTEGER NOT NULL DEFAULT 0,shown INTEGER DEFAULT 0,shownWins INTEGER DEFAULT 0,shownFires INTEGER DEFAULT 0,
      finish INTEGER,place INTEGER,presented INTEGER,PRIMARY KEY(event,person),UNIQUE(event,slot));
    CREATE INDEX IF NOT EXISTS king_person ON king_entries(person,event);
    CREATE TABLE IF NOT EXISTS king_moves(room TEXT,version INTEGER,frame TEXT,PRIMARY KEY(room,version)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS king_hands(event INTEGER,slot INTEGER,round INTEGER,frames BLOB,
      PRIMARY KEY(event,slot,round)) WITHOUT ROWID;`)
  function get(event) {
    if(!Number.isSafeInteger(event))fail('请选择届次')
    const cup=one('SELECT event,starts,ends,closed FROM king_cups WHERE event=?',event)
    if(!cup)fail('没有找到这一届',404)
    return cup
  }
  function close(event,now) {
    if(!run('UPDATE king_cups SET closed=min(ends,?),deals=NULL WHERE event=? AND closed IS NULL AND starts IS NOT NULL',now,event).changes)return
    const finishers=all('SELECT slot FROM king_entries WHERE event=? AND played=64 ORDER BY '+order,event)
    finishers.forEach(({slot},i)=>run('UPDATE king_entries SET place=? WHERE event=? AND slot=?',i+1,event,slot))
  }
  // Keep the final room readable until the deadline, even after an early reveal.
  const due=db.prepare('SELECT event,closed FROM king_cups WHERE cleaned IS NULL AND ends<=?')
  function expire(now) {
    for(const {event,closed} of due.all(now)){
      if(closed==null)close(event,now)
      run('DELETE FROM king_moves WHERE room IN (SELECT room FROM king_entries WHERE event=?)',event)
      run('DELETE FROM mahjong_rooms WHERE number IS NULL AND id IN (SELECT room FROM king_entries WHERE event=?)',event)
      run('UPDATE king_entries SET room=NULL WHERE event=?',event)
      run('UPDATE king_cups SET cleaned=? WHERE event=?',now,event)
    }
  }
  function signup(me,event,now,join) {
    const cup=get(event)
    if(cup.starts!=null)fail('本届已开赛，请查看最新报名',409)
    if(!join)run('DELETE FROM king_entries WHERE event=? AND person=?',event,me.id)
    else if(!one('SELECT 1 FROM king_entries WHERE event=? AND person=?',event,me.id)){
      const taken=all('SELECT slot FROM king_entries WHERE event=?',event).map(x=>x.slot)
      const slot=Array.from({length:capacity},(_,i)=>i+1).find(i=>!taken.includes(i))
      if(!slot)fail('本届已满',409)
      run('INSERT INTO king_entries(event,person,slot,name,sequence) VALUES(?,?,?,?,?)',event,me.id,slot,me.name,sequence(total))
      if(taken.length===capacity-1){
        // Never replace a sealed pack, including after a restart or a cancellation.
        const existing=one('SELECT deals FROM king_cups WHERE event=?',event).deals
        if(existing==null){
          const deals=Array.from({length:total},()=>({ticket:randomUUID(),secret:randomBytes(32).toString('hex')}))
          run('UPDATE king_cups SET deals=? WHERE event=? AND deals IS NULL',JSON.stringify(deals),event)
        }else{
          let pack
          try{pack=JSON.parse(existing)}catch{fail('本届牌组格式异常',503)}
          if(!Array.isArray(pack)||pack.length!==total||
             !pack.every(d=>typeof d?.ticket==='string' && d.ticket && typeof d.secret==='string' && /^[0-9a-f]{64}$/.test(d.secret))||
             new Set(pack.map(d=>d.ticket)).size!==total || new Set(pack.map(d=>d.secret)).size!==total)
            fail('本届牌组不完整，请稍后重试',503)
        }
        run('UPDATE king_cups SET starts=?,ends=? WHERE event=? AND starts IS NULL',now,now+duration,event)
        run('INSERT INTO king_cups(event) VALUES(?)',event+1)
      }
    }
    return board(me,event,now)
  }
  function board(me,event,now) {
    const waiting=one('SELECT event FROM king_cups WHERE starts IS NULL').event
    const active=all(`SELECT e.event,played FROM king_entries e JOIN king_cups USING(event)
      WHERE e.person=? AND closed IS NULL AND starts IS NOT NULL ORDER BY e.event`,me.id)
    const cup=get(event ?? active.find(x=>x.played<total)?.event ?? active[0]?.event ?? waiting)
    event=cup.event
    if(cup.starts!=null && cup.closed==null && !one('SELECT 1 FROM king_entries WHERE event=? AND played<64',event)){
      close(event,now)
      cup.closed=now
    }
    const state=cup.closed!=null?'closed':cup.starts!=null?'playing':'waiting'
    const closed=state==='closed'
    const data=all(`SELECT slot,name,avatar,played,score,wins,fires,shown,shownWins,shownFires,place,target,e.person=? AS mine
      FROM king_entries e LEFT JOIN player_profiles p USING(person) WHERE event=? ORDER BY slot`,me.id,event)
    const self=data.find(x=>x.mine)
    const mine=self?{played:self.played,score:self.score,target:self.target,rank:self.place}:null
    // Sort exclusively on the public snapshot. Even the ordering must not
    // leak movements after hand 48. The owner sees their totals separately.
    const rows=data.map(r=>({slot:r.slot,name:r.name,avatar:r.avatar||'',mine:!!r.mine,
      played:closed?r.played:Math.min(freeze,r.played),score:closed?r.score:r.shown,
      wins:closed?r.wins:r.shownWins,fires:closed?r.fires:r.shownFires,
      rank:closed?r.place:null,prize:closed?prizes[r.place-1]||0:0}))
    if(closed)rows.sort((a,b)=>(a.rank??99)-(b.rank??99)||b.played-a.played)
    if(state==='playing'){
      rows.sort((a,b)=>b.score-a.score||b.wins-a.wins||a.fires-b.fires||a.slot-b.slot)
      rows.forEach((r,i)=>r.rank=i+1)
    }
    const stats=statistics(me)
    return {event,state,waiting,active,rows,mine,now,startsAt:cup.starts,endsAt:cup.ends,closedAt:cup.closed,
      stats,prizes,fee:50,total,freeze,capacity}
  }
  function statistics(me){
    return one(`SELECT count(*) AS games,count(*) FILTER(WHERE place=1) AS crowns,
      count(*) FILTER(WHERE place=2) AS silver,count(*) FILTER(WHERE place=3) AS bronze,min(place) AS best
      FROM king_entries JOIN king_cups USING(event) WHERE person=? AND closed IS NOT NULL`,me.id)
  }
  function enter(me,body,now,create) {
    const {event,starts,ends,closed}=get(body.event)
    if(starts==null)fail('本届未开赛',409)
    if(closed!=null||now>=ends)fail('本届已结束',409)
    const e=one('SELECT played,target,room,slot FROM king_entries WHERE event=? AND person=?',event,me.id)
    if(!e)fail('你未报名本届',403)
    if(e.played<e.target)return e.room
    if(e.played===total)fail('你已完赛',409)
    if(body.played!==e.played)fail('比赛进度已更新',409)
    const size=body.roundLimit
    if(![8,16].includes(size)||size+e.played>total)fail('请选择有效的比赛局数')
    const id=randomUUID()
    if(e.room)run('DELETE FROM mahjong_rooms WHERE id=? AND number IS NULL',e.room)
    run('UPDATE king_entries SET room=?,target=? WHERE event=? AND person=?',id,e.played+size,event,me.id)
    create(id,{king:event,slot:e.slot,startsAt:starts,endsAt:ends,total,offset:e.played},size)
    return id
  }
  function deal(id,index) {
    const row=one(`SELECT sequence,deals FROM king_entries JOIN king_cups USING(event)
      WHERE room=? AND played=? AND played<target AND closed IS NULL`,id,index)
    if(!row)fail('比赛进度已更新',409)
    return JSON.parse(row.deals)[JSON.parse(row.sequence)[index]]
  }
  function record(room,id,version,frame,now) {
    const {king:event,offset,slot,endsAt}=room.weekend
    if(now>=endsAt)fail('本届已结束',409)
    delete frame.wallProof
    run('INSERT INTO king_moves VALUES(?,?,?)',id,version,JSON.stringify(frame))
    if(frame.phase!=='ended')return
    const played=offset+frame.round
    const delta=frame.players[0].score-frame.openingScores[0]
    const fires=Number(frame.results.some(r=>r.source===0))
    const finish=played===total?one('SELECT count(*)+1 AS n FROM king_entries WHERE event=? AND played=64',event).n:null
    const result=run(`UPDATE king_entries SET played=?,score=score+?,wins=wins+?,fires=fires+?,finish=?
      WHERE room=? AND played=? AND played<target`,played,delta,Number(delta>0),fires,finish,id,played-1)
    if(!result.changes)fail('本局已结算',409)
    if(played<=freeze)run('UPDATE king_entries SET shown=score,shownWins=wins,shownFires=fires WHERE room=?',id)
    const frames=all('SELECT frame FROM king_moves WHERE room=? ORDER BY version',id)
    run('INSERT INTO king_hands VALUES(?,?,?,?)',event,slot,played,gzipSync('['+frames.map(r=>r.frame).join(',')+']',{level:1}))
    run('DELETE FROM king_moves WHERE room=?',id)
    if(finish===capacity)close(event,now)
  }
  function history(me) {
    const rows=all(`SELECT e.event,e.slot,e.score,h.round FROM king_entries e JOIN king_cups c USING(event)
      JOIN king_hands h USING(event,slot) WHERE e.person=? AND c.closed IS NOT NULL
      ORDER BY e.event DESC,h.round`,me.id)
    const items=[]
    for(const {event,slot,round,score} of rows){
      if(items.at(-1)?.event!==event)items.push({event,slot,score,rounds:[]})
      items.at(-1).rounds.push(round)
    }
    return {items}
  }
  function replay(me,{event,slot,round}) {
    if(get(event).closed==null)fail('揭榜后开放牌谱',403)
    if(!Number.isInteger(slot)||!Number.isInteger(round))fail('请选择牌谱')
    if(!one('SELECT 1 FROM king_entries WHERE event=? AND person=? AND slot=?',event,me.id,slot))
      fail('只能回看自己的比赛',403)
    const row=one('SELECT frames FROM king_hands WHERE event=? AND slot=? AND round=?',event,slot,round)
    if(!row)fail('回放不存在',404)
    return {frames:JSON.parse(gunzipSync(row.frames).toString())}
  }
  function crowns(room,now) {
    if(!room.people.every(Boolean))return
    room.people.forEach((p,seat)=>{
      const wins=all('SELECT score,presented FROM king_entries WHERE person=? AND place=1 ORDER BY event DESC',p.id)
      const pending=wins.filter(r=>r.presented==null)
      if(!pending.length)return
      room.ceremony??={at:now,awards:[]}
      room.ceremony.awards.push({seat,crown:true,played:total,score:pending[0].score,stars:wins.length,added:pending.length})
      run('UPDATE king_entries SET presented=? WHERE person=? AND place=1 AND presented IS NULL',now,p.id)
    })
  }
  return {statistics,board,signup,enter,deal,record,expire,replay,crowns,history}
}
