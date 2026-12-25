import {randomBytes,randomInt,randomUUID} from 'node:crypto'

const hour = 3600000
const week = 168*hour
const endsAtFor = event => event===Date.UTC(2026,11,25,10) ? Date.UTC(2026,11,27,10) : event+54*hour
const firstFriday = Date.UTC(1970,0,2,10) // 周五 18:00 北京时间
const selectedWeekends = new Map([
  [Date.UTC(2026,11,18,10),64],
  [Date.UTC(2026,11,25,10),72],
])
const roundsFor = startsAt => selectedWeekends.get(startsAt) ?? 48
const timedFrom = Date.UTC(2026,11,18,10) // 北京时间 12 月 18 日 18:00
const privateRecordsFrom = Date.UTC(2026,11,18,10)
const deductions = [0,0,1,2,4]
const finishBonuses = [20,16,12]

export function privateWeekendRecords(event) {
  return !!event?.king || event?.startsAt>=privateRecordsFrom
}

function finishBonus(startsAt,place) {
  if (startsAt<timedFrom || !place) return 0
  return finishBonuses[place-1] ?? 0
}

export function resetWeekendTimer(event) {
  if (!event || event.king || event.startsAt<timedFrom) return
  event.timeouts=0
  event.penalty=0
  delete event.net
}

export function recordWeekendTimeout(event) {
  event.penalty+=deductions[event.timeouts] ?? 6
  event.timeouts++
}

function period(now) {
  const startsAt = now - (now-firstFriday)%week
  const endsAt = endsAtFor(startsAt)
  return {startsAt,endsAt,open:now<endsAt}
}

// 每周固定周五开赛。回放、颁星和清桌共用最后一个已结榜的开赛时间。
function closedThrough(now) {
  const {startsAt,open}=period(now)
  return open ? startsAt-week : startsAt
}

export function sequence(total) {
  const order = Array.from({length:total},(_,i)=>i)
  for (let i=order.length-1;i>0;i--) {
    const j = randomInt(i+1)
    const tmp = order[j]
    order[j] = order[i]
    order[i] = tmp
  }
  return JSON.stringify(order)
}

export function weekendContest({db,one,all,run,fail}) {
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_weekend_deals(
    event INTEGER PRIMARY KEY, deals TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS mahjong_weekend_entries(
    event INTEGER NOT NULL, person TEXT NOT NULL, name TEXT NOT NULL, sequence TEXT NOT NULL,
    room TEXT UNIQUE, target INTEGER NOT NULL DEFAULT 0, played INTEGER NOT NULL DEFAULT 0,
    score INTEGER NOT NULL DEFAULT 0, finish_order INTEGER, PRIMARY KEY(event,person));
    CREATE INDEX IF NOT EXISTS mahjong_weekend_active ON mahjong_weekend_entries(event) WHERE room IS NOT NULL;
    CREATE TABLE IF NOT EXISTS mahjong_weekend_records(
    event INTEGER NOT NULL, person TEXT NOT NULL, played INTEGER NOT NULL,
    finished INTEGER NOT NULL, timeouts INTEGER NOT NULL, penalty INTEGER NOT NULL,
    bonus INTEGER NOT NULL, net INTEGER NOT NULL, game TEXT NOT NULL,
    PRIMARY KEY(event,person,played)) WITHOUT ROWID`)

  if (!all('PRAGMA table_info(mahjong_weekend_entries)').some(column=>column.name==='penalty')) {
    db.exec('ALTER TABLE mahjong_weekend_entries ADD COLUMN penalty INTEGER NOT NULL DEFAULT 0')
  }

  // A closed event is immutable. Finalize it once, even when nobody finished.
  // Claiming the presentation and starting the hand share the room transaction.
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_weekend_stars(
    event INTEGER PRIMARY KEY, person TEXT, played INTEGER, score INTEGER, presented INTEGER);
    CREATE INDEX IF NOT EXISTS mahjong_stars_person ON mahjong_weekend_stars(person,presented)`)

  function startStars(room,now) {
    delete room.ceremony
    const full=room.people.every(Boolean)
    if (full) {
      const closed=all(`SELECT DISTINCT event FROM mahjong_weekend_entries
        WHERE event<=? AND event NOT IN (SELECT event FROM mahjong_weekend_stars)`,closedThrough(now))
      for (const {event} of closed) {
        const winner=one(`SELECT person,played,score FROM mahjong_weekend_entries
          WHERE event=? AND played=? ORDER BY score DESC,finish_order IS NULL,finish_order,rowid LIMIT 1`,event,roundsFor(event))
        run('INSERT INTO mahjong_weekend_stars(event,person,played,score) VALUES(?,?,?,?)',
          event,winner?.person ?? null,winner?.played ?? null,winner?.score ?? null)
      }
    }
    const awards=[]
    room.people.forEach((person,seat)=>{
      if (!person) return
      const wins=all(`SELECT played,score,presented FROM mahjong_weekend_stars
        WHERE person=? ORDER BY event DESC`,person.id)
      const pending=wins.filter(w=>w.presented===null)
      person.stars=wins.length-pending.length
      if (!full || !pending.length) return
      const {played,score}=pending[0]
      person.stars=wins.length
      awards.push({seat,played,score,stars:wins.length,added:pending.length})
      run('UPDATE mahjong_weekend_stars SET presented=? WHERE person=? AND presented IS NULL',now,person.id)
    })
    if (awards.length) room.ceremony={at:now,awards}
  }

  function standings(me,now) {
    const {startsAt,endsAt,open} = period(now)
    const total=roundsFor(startsAt)
    const entries = all(`SELECT name,score,penalty,finish_order,played,target,person=? AS mine FROM mahjong_weekend_entries
      WHERE event=? ORDER BY (played=? OR ?) DESC,score DESC,finish_order IS NULL,finish_order,rowid`,me.id,startsAt,total,Number(open))
    const self = entries.find(e=>e.mine)
    const rows = entries.map(({name,score,penalty,finish_order,played,mine},i)=>{
      const technical=finishBonus(startsAt,finish_order)-penalty
      const ranked = open || played===total
      return {position:i,name,score,penalty,technical,played,mine:!!mine,rank:ranked ? i+1 : null,champion:!open && ranked && i===0}
    })
    return {startsAt,endsAt,open,total,preselected:selectedWeekends.has(startsAt),timed:startsAt>=timedFrom,
      rows,played:self?.played || 0,target:self?.target || 0}
  }

  // The entry, room and score are written in the room service's single transaction.
  function enter(me,body,now,create) {
    const {startsAt,endsAt,open} = period(now)
    if (!open || body.startsAt!==startsAt) fail('本期周末赛未开放，请刷新榜单',409)
    const total=roundsFor(startsAt)
    const entry=one('SELECT * FROM mahjong_weekend_entries WHERE event=? AND person=?',startsAt,me.id)
    const played=entry?.played || 0
    if (entry && played<entry.target) return entry.room
    if (played===total) fail('本期已完赛',409)
    if (played!==body.played) fail('比赛进度已更新，请刷新榜单',409)
    const size=body.roundLimit
    if (![8,16].includes(size) || played+size>total) fail('请选择有效的比赛局数')
    const pack=one('SELECT json_array_length(deals) AS count FROM mahjong_weekend_deals WHERE event=?',startsAt)
    if (!pack && !selectedWeekends.has(startsAt)) {
      const deals=Array.from({length:total},()=>({ticket:randomUUID(),secret:randomBytes(32).toString('hex')}))
      run('INSERT INTO mahjong_weekend_deals VALUES(?,?)',startsAt,JSON.stringify(deals))
    } else if (pack?.count!==total) fail('本期比赛用牌尚未就绪',503)
    const id=randomUUID()
    if (entry) {
      run('DELETE FROM mahjong_rooms WHERE id=?',entry.room)
      run('UPDATE mahjong_weekend_entries SET room=?,target=? WHERE event=? AND person=?',
        id,played+size,startsAt,me.id)
    } else {
      run(`INSERT INTO mahjong_weekend_entries(event,person,name,sequence,room,target)
        VALUES(?,?,?,?,?,?)`,startsAt,me.id,me.name,sequence(total),id,size)
    }
    create(id,{startsAt,endsAt,total,offset:played},size)
    return id
  }

  function deal(id,index) {
    const row=one(`SELECT sequence,deals FROM mahjong_weekend_entries
      JOIN mahjong_weekend_deals USING(event) WHERE room=? AND played=? AND played<target`,id,index)
    if (!row) fail('比赛进度已更新',409)
    return JSON.parse(row.deals)[JSON.parse(row.sequence)[index]]
  }

  function settle(id,room,now) {
    const g=room.game
    const played=room.weekend.offset+g.round
    if (now>=room.weekend.endsAt) fail('本期周末赛已结束',409)
    // Transactions serialize finishes even when both requests share a millisecond.
    const total=roundsFor(room.weekend.startsAt)
    const finishOrder=played===total ? one(`SELECT COUNT(*)+1 AS place FROM mahjong_weekend_entries
      WHERE event=? AND played=?`,room.weekend.startsAt,total).place : null
    const bonus=finishBonus(room.weekend.startsAt,finishOrder)
    const penalty=room.weekend.penalty ?? 0
    const delta=g.players[0].score-g.openingScores[0]-penalty+bonus
    if (room.weekend.timeouts!=null) {
      room.weekend.net=delta
      if (finishOrder) {
        room.weekend.finishOrder=finishOrder
        room.weekend.bonus=bonus
      }
    }
    const result=run(`UPDATE mahjong_weekend_entries SET played=?,score=score+?,penalty=penalty+?,finish_order=?
      WHERE room=? AND played=? AND played<target`,played,delta,penalty,finishOrder,id,played-1)
    if (!result.changes) fail('本局已结算',409)
    // The final game includes the sealed wall and every move. Keep it out of
    // player replay storage and independent of the short-lived contest room.
    if (privateWeekendRecords(room.weekend)) {
      run(`INSERT INTO mahjong_weekend_records
        (event,person,played,finished,timeouts,penalty,bonus,net,game)
        VALUES(?,?,?,?,?,?,?,?,?)`,room.weekend.startsAt,room.people[0].id,played,now,
        room.weekend.timeouts,penalty,bonus,delta,JSON.stringify(g))
    }
  }

  function history(me,now) {
    const rows=all(`SELECT r.event,r.played AS round,e.score FROM mahjong_weekend_records r
      JOIN mahjong_weekend_entries e USING(event,person)
      WHERE r.person=? AND r.event<=? ORDER BY r.event DESC,r.played`,me.id,closedThrough(now))
    const items=[]
    for(const {event,round,score} of rows){
      if(items.at(-1)?.event!==event)items.push({event,score,rounds:[]})
      items.at(-1).rounds.push(round)
    }
    return {items}
  }
  function recording(me,{event,round},now) {
    if(!Number.isSafeInteger(event)||!Number.isInteger(round)||round<1||round>roundsFor(event))fail('请选择赛事和局数')
    if(now<endsAtFor(event))fail('本期挑战赛结束后才能回放',403)
    const row=one(`SELECT r.game,e.name FROM mahjong_weekend_records r
      JOIN mahjong_weekend_entries e USING(event,person)
      WHERE r.person=? AND r.event=? AND r.played=?`,me.id,event,round)
    if(!row)fail('回放不存在',404)
    return row
  }

  function expire(now) {
    const cutoff=closedThrough(now)
    if (!one('SELECT 1 FROM mahjong_weekend_entries WHERE event<=? AND room IS NOT NULL LIMIT 1',cutoff)) return
    run(`DELETE FROM mahjong_rooms WHERE number IS NULL AND id IN
      (SELECT room FROM mahjong_weekend_entries WHERE event<=? AND room IS NOT NULL)`,cutoff)
    run('UPDATE mahjong_weekend_entries SET room=NULL WHERE event<=? AND room IS NOT NULL',cutoff)
  }
  return {standings,enter,deal,settle,expire,startStars,history,recording}
}
