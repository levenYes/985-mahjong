import {scoreGrouping} from './score-pairs.mjs'
import {counters} from './usage.mjs'
import {replayService} from './replay-worker.mjs'
import { tablePace } from './table-pace.mjs'
import { createServer } from 'node:http'
import { randomInt, randomUUID, createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

import { mahjongRooms,takePeakDeal } from './mahjong.mjs'
import QRCode from 'qrcode'
import { settlementScores } from './settlement.mjs'
import { exchangeLoginCode } from './wechat.mjs'

const quickTeaPoints = netCents => Math.floor(Math.max(0,netCents) / 1000)
const undoMs = 15000
const handGapMs = 140 * 1000
const idle = 60 * 60_000
// Keep entire rooms, using the same Beijing calendar as the replay history.
const dayMs=86400000
const beijingDay=stamp=>Math.floor((stamp+28800000)/dayMs)*dayMs-28800000
const historyStart=stamp=>beijingDay(stamp)-29*dayMs
const historyExpiry=stamp=>beijingDay(stamp)+30*dayMs
function checkHistory(room,stamp) {
  if(room.closed && room.active_at<historyStart(stamp)) fail('仅可查看近 30 天的线下战绩',404)
}
function fail(message, status = 400) { throw Object.assign(new Error(message), { status }) }
function nickname(value,current) {
  if (typeof value !== 'string' || !value.trim()) fail('请填写名字')
  const name=value.trim()
  // Only the account's current name is grandfathered, including avatar-only saves.
  if (name===current) return current
  const units=Array.from(name).reduce((n,c)=>n+(/[\x00-\x7f\uff61-\uffdc\uffe8-\uffee]/.test(c)?1:2),0)
  if (units>14) fail('名字过长，最多 7 个汉字或 14 个半角字符')
  return name
}

export function roomServer(filename, now = Date.now, exchange = exchangeLoginCode) {
  const groupSeats=scoreGrouping(filename)
  const db = new DatabaseSync(filename)
  db.exec(`PRAGMA busy_timeout=1000; PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS people(id TEXT PRIMARY KEY, token TEXT UNIQUE, name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS wechat_accounts(openid TEXT PRIMARY KEY, person TEXT UNIQUE NOT NULL REFERENCES people(id));
    CREATE TABLE IF NOT EXISTS wechat_sessions(digest TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES people(id), expires INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS wechat_sessions_expiry ON wechat_sessions(expires);
    CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, opener TEXT, creation TEXT, active_at INTEGER, closed INTEGER DEFAULT 0, locked INTEGER DEFAULT 0, capacity INTEGER DEFAULT 10, UNIQUE(opener,creation));
    CREATE TABLE IF NOT EXISTS player_profiles(person TEXT PRIMARY KEY, gender TEXT NOT NULL, avatar TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS avatar_images(key TEXT PRIMARY KEY, image BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS seats(code TEXT, id TEXT, PRIMARY KEY(code,id));
    CREATE TABLE IF NOT EXISTS score_spectators(code TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY(code,id));
    CREATE VIEW IF NOT EXISTS score_room_members AS
      SELECT s.code,s.id,s.rowid AS seat_order,o.id IS NOT NULL AS spectator
      FROM seats s LEFT JOIN score_spectators o ON o.code=s.code AND o.id=s.id;
    CREATE TABLE IF NOT EXISTS hidden_history(person TEXT NOT NULL, code TEXT NOT NULL, PRIMARY KEY(person,code));
    CREATE TABLE IF NOT EXISTS tea_supplements(code TEXT NOT NULL, hand_id TEXT NOT NULL, entry_key TEXT NOT NULL,
      quick INTEGER NOT NULL DEFAULT 0, topup INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(code,entry_key));
    CREATE TABLE IF NOT EXISTS score_hand_starts(
      code TEXT NOT NULL, entry_key TEXT NOT NULL, PRIMARY KEY(code,entry_key));
    CREATE TABLE IF NOT EXISTS score_hand_links(
      code TEXT NOT NULL, entry_key TEXT NOT NULL, hand_id TEXT NOT NULL,
      kind TEXT NOT NULL, released INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(code,entry_key));
    CREATE TABLE IF NOT EXISTS score_expenses(
      code TEXT NOT NULL, key TEXT NOT NULL, author TEXT NOT NULL, payer TEXT NOT NULL,
      category TEXT NOT NULL, note TEXT NOT NULL, value INTEGER NOT NULL, stamp INTEGER NOT NULL,
      cancelled INTEGER, PRIMARY KEY(code,key));
    CREATE TABLE IF NOT EXISTS score_edit_events(
      code TEXT NOT NULL, entry_key TEXT NOT NULL, kind TEXT NOT NULL, actor TEXT NOT NULL,
      hand_no INTEGER NOT NULL, stamp INTEGER NOT NULL, effects TEXT NOT NULL, PRIMARY KEY(code,entry_key,kind));
    CREATE TABLE IF NOT EXISTS score_changes(
      code TEXT NOT NULL, key TEXT NOT NULL, status TEXT, split_by TEXT,
      tea_credit INTEGER NOT NULL DEFAULT 0, stamp INTEGER NOT NULL, PRIMARY KEY(code,key));
    CREATE TABLE IF NOT EXISTS entries(code TEXT, key TEXT, sender TEXT, recipient TEXT, value INTEGER, stamp INTEGER, PRIMARY KEY(code,key));`)
  const one = (sql,...args) => db.prepare(sql).get(...args)
  const all = (sql,...args) => db.prepare(sql).all(...args)
  const run = (sql,...args) => db.prepare(sql).run(...args)
  // The permanent code is used by seats, ledger entries, links and older clients.
  // Only active rooms reserve a two-digit number.
  db.exec('BEGIN IMMEDIATE')
  try {
    const columns = all('PRAGMA table_info(tea_supplements)').map(column=>column.name)
    if (!columns.includes('topup')) {
      // Older databases allow only one attached payment per hand. Preserve its mode and entry key.
      db.exec(`ALTER TABLE tea_supplements RENAME TO old_tea_supplements;
        CREATE TABLE tea_supplements(code TEXT NOT NULL, hand_id TEXT NOT NULL, entry_key TEXT NOT NULL,
          quick INTEGER NOT NULL DEFAULT 0, topup INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(code,entry_key));
        INSERT INTO tea_supplements(code,hand_id,entry_key,quick)
          SELECT code,hand_id,entry_key,${columns.includes('quick') ? 'quick' : '0'} FROM old_tea_supplements;
        DROP TABLE old_tea_supplements;`)
    }
    if (!columns.includes('released')) {
      db.exec('ALTER TABLE tea_supplements ADD COLUMN released INTEGER NOT NULL DEFAULT 0; DROP INDEX IF EXISTS first_attached_tea')
    }
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS first_attached_tea ON tea_supplements(code,hand_id) WHERE topup=0 AND released=0;
      CREATE VIEW IF NOT EXISTS score_values AS
      SELECT e.rowid AS seq,e.code,e.key,e.sender,e.recipient,e.stamp,c.split_by,
        CASE WHEN c.status='cancelled' THEN 0 ELSE e.value-COALESCE(c.tea_credit,0) END AS value
      FROM entries e LEFT JOIN score_changes c ON c.code=e.code AND c.key=e.key`)
    if (!all('PRAGMA table_info(rooms)').some(column => column.name === 'number')) {
      db.exec('ALTER TABLE rooms ADD COLUMN number TEXT')
    }
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS active_room_number ON rooms(number) WHERE closed=0')
    // Older releases also touched active_at on joins and settings changes.
    db.exec(`UPDATE rooms SET active_at=latest.stamp
      FROM (SELECT e.code,MAX(e.stamp) AS stamp FROM (
              SELECT code,stamp FROM entries UNION ALL SELECT code,stamp FROM score_changes UNION ALL
              SELECT code,COALESCE(cancelled,stamp) FROM score_expenses
            ) e JOIN rooms r ON r.code=e.code
            WHERE r.closed=0 GROUP BY e.code) AS latest
      WHERE rooms.code=latest.code AND rooms.active_at<>latest.stamp`)
    db.exec('COMMIT')
  } catch (error) { db.exec('ROLLBACK'); throw error }
  const usage=counters(db.location() ? db.location()+'.usage' : ':memory:',fail)
  const replay = db.location() ? replayService(db.location()) : null
  const mahjong = mahjongRooms({db, one, all, run, fail, availableNumber, replay})
  const pace=tablePace(db,mahjong,now)
  function expireRooms(stamp) {
    mahjong.expire(stamp-idle,stamp)
    run('UPDATE rooms SET closed=1 WHERE closed=0 AND active_at<=?',stamp-idle)
  }
  let expiryTimer
  function scheduleExpiry() {
    if (expiryTimer) return
    const first=one('SELECT MIN(active_at) AS stamp FROM rooms WHERE closed=0').stamp
    if (first===null) return
    // New records can postpone an existing deadline. At wake-up always check the database.
    expiryTimer=setTimeout(()=>{
      expiryTimer=null
      expireRooms(now())
      scheduleExpiry()
    },Math.max(1,Math.min(idle,first+idle-now())))
    expiryTimer.unref()
  }
  function availableNumber({friends=false}={}) {
    const occupied = new Set(all('SELECT number FROM rooms WHERE closed=0 AND number IS NOT NULL UNION SELECT number FROM mahjong_rooms').map(row => row.number))
    // Reserve 1–9 for friend tables. Practice spectators and scorekeeping keep two digits.
    const numbers = friends ? Array.from('123456789') : Array.from({length:90}, (_,i) => String(i+10))
    const free = numbers.filter(number => !occupied.has(number))
    if (!free.length && friends) fail('1 到 9 号房间都已占用，请稍后再开房',409)
    if (!free.length) fail('两位房间号已用完，请稍后再开房',409)
    return free[randomInt(free.length)]
  }
  const digest = token => createHash('sha256').update(token || '').digest('hex')
  function personalProfile(person) {
    return one('SELECT gender,avatar FROM player_profiles WHERE person=?',person) || {gender:'private',avatar:''}
  }
  function saveProfile(me,body) {
    const name=nickname(body.name,me.name), gender=body.gender
    if (!['private','female','male'].includes(gender)) fail('请选择有效的性别')
    let avatar=body.avatar
    if (body.photo !== undefined) {
      if (typeof body.photo!=='string' || body.photo.length>48*1024) fail('头像图片过大')
      const image=Buffer.from(body.photo,'base64')
      // Only accept a small, square JPEG thumbnail. Ignore filenames and client MIME declarations.
      if (image.length<12 || image.readUInt16BE(0)!==0xffd8 || image.readUInt16BE(image.length-2)!==0xffd9) fail('头像格式无效')
      let size=0
      for (let offset=2; offset+9<image.length && image[offset]===255;) {
        const marker=image[offset+1], length=image.readUInt16BE(offset+2)
        if (length<2 || offset+2+length>image.length || marker===0xda) break
        if ([0xc0,0xc1,0xc2].includes(marker) && length>=8) {
          const h=image.readUInt16BE(offset+5), w=image.readUInt16BE(offset+7)
          if (w===h) size=w
          break
        }
        offset+=2+length
      }
      if (!size || size>192) fail('请重新选择头像')
      avatar=createHash('sha256').update(image).digest('hex')
      run('INSERT OR IGNORE INTO avatar_images VALUES(?,?)',avatar,image)
    } else if (typeof avatar!=='string' || (avatar!=='' && !/^p[0-3]$/.test(avatar) && avatar!==personalProfile(me.id).avatar)) fail('请选择有效的头像')
    run('UPDATE people SET name=? WHERE id=?',name,me.id)
    run('INSERT INTO player_profiles VALUES(?,?,?) ON CONFLICT(person) DO UPDATE SET gender=excluded.gender, avatar=excluded.avatar',me.id,gender,avatar)
    updateRoomIdentity(me.id,name,avatar)
    return {name,gender,avatar}
  }
  function updateRoomIdentity(person,name,avatar) {
    const row=one('SELECT r.id,r.data FROM mahjong_rooms r JOIN mahjong_members m ON m.room=r.id WHERE m.person=?',person)
    if (!row) return
    const room=JSON.parse(row.data), member=room.people.find(p=>p?.id===person)
    if (!member || (member.name===name && (member.avatar || '')===avatar)) return
    Object.assign(member,{name,avatar})
    run('UPDATE mahjong_rooms SET data=?,version=version+1 WHERE id=?',JSON.stringify(room),row.id)
  }
  function login(openid, token, allowSwitch) {
    const guest = one('SELECT id,name FROM people WHERE token=?', token || '')
    let account = one('SELECT p.id,p.name FROM wechat_accounts w JOIN people p ON p.id=w.person WHERE w.openid=?', openid)
    if (account && guest && guest.id !== account.id && one('SELECT 1 FROM seats WHERE id=? LIMIT 1',guest.id)) {
      if (!one('SELECT 1 FROM seats WHERE id=? LIMIT 1',account.id) &&
          !one('SELECT 1 FROM king_entries WHERE person=? LIMIT 1',account.id) &&
          !one('SELECT 1 FROM mahjong_weekend_entries WHERE person=? LIMIT 1',account.id) &&
          !one('SELECT 1 FROM mahjong_peak_entries WHERE person=? LIMIT 1',account.id)) {
        // An earlier sign-in without any rooms must not strand the original device's ledger.
        mahjong.transferSpeaker(account.id,guest.id)
        run('INSERT OR IGNORE INTO player_profiles SELECT ?,gender,avatar FROM player_profiles WHERE person=?',guest.id,account.id)
        run('DELETE FROM wechat_sessions WHERE person=?',account.id)
        run('UPDATE wechat_accounts SET person=? WHERE openid=?',guest.id,openid)
        run('UPDATE people SET token=NULL WHERE id=?',guest.id)
        account = guest
      } else if (!allowSwitch) {
        fail('这个微信已有记分账号，本机还有另一份独立的旧房间记录。',409)
      }
    }
    if (!account) {
      account = guest || {id:randomUUID(),name:'牌友' + randomInt(1000,10000)}
      if (guest) run('UPDATE people SET token=NULL WHERE id=?',guest.id)
      else run('INSERT INTO people(id,token,name) VALUES(?,NULL,?)',account.id,account.name)
      run('INSERT INTO wechat_accounts(openid,person) VALUES(?,?)',openid,account.id)
    }
    Object.assign(account,one('SELECT gender,avatar FROM player_profiles WHERE person=?',account.id))
    const expiry = now() + 30 * 24 * 60 * 60_000
    run('DELETE FROM wechat_sessions WHERE expires<=?',now())
    if (token && one('SELECT 1 FROM wechat_sessions WHERE digest=? AND person=?',digest(token),account.id)) {
      run('UPDATE wechat_sessions SET expires=? WHERE digest=?',expiry,digest(token))
      return {...account,token}
    }
    const session = randomUUID()
    run('INSERT INTO wechat_sessions VALUES(?,?,?)',digest(session),account.id,expiry)
    return {...account,token:session}
  }
  function ledgerHands(code,includeEmpty=false) {
    const rows=all(`SELECT e.key AS id,e.sender,e.recipient,e.value,e.stamp,e.split_by,b.entry_key AS afterTea,
      COALESCE(l.hand_id,s.hand_id) AS attached,l.kind,s.quick,s.topup,COALESCE(l.released,s.released,0) AS released
      FROM score_values e LEFT JOIN tea_supplements s ON s.code=e.code AND s.entry_key=e.key
      LEFT JOIN score_hand_links l ON l.code=e.code AND l.entry_key=e.key
      LEFT JOIN score_hand_starts b ON b.code=e.code AND b.entry_key=e.key
      WHERE e.code=? ORDER BY e.seq`,code)
    const hands=new Map()
    let current
    for(const {attached,kind,quick,topup,split_by,afterTea,released,...entry} of rows){
      // Only ordinary entries advance the gap clock. A void first row still
      // anchors subsequent entries, including later additions to that hand.
      if(!attached){
        if(!current || split_by || afterTea || entry.stamp-current.lastStamp>handGapMs){
          current={id:entry.id,entries:[],teaPaid:false,netPoints:new Map(),payments:new Map()}
          hands.set(current.id,current)
        }
        current.lastStamp=entry.stamp
      }
      const hand=attached?hands.get(attached):current
      entry.handId=hand.id
      if(attached){
        entry.recordedAt=entry.stamp
        entry.stamp=hand.lastStamp
        if(kind==='addscore')entry.late=true
        if(quick || kind==='quicktea')entry.quickTea=true
        if(topup)entry.topup=true
      }
      // A confirmed winner can temporarily fall below 10, then win again.
      if(entry.recipient==='tea' && !released && attached){
        if(!hand.payments.has(entry.sender))hand.payments.set(entry.sender,[])
        hand.payments.get(entry.sender).push(entry)
      }
      // A later correction may refund every point, but the hand still ended.
      if(entry.recipient==='tea')hand.teaConfirmed=true
      if(!entry.value)continue
      hand.entries.push(entry)
      if(entry.recipient==='tea')hand.teaPaid=true
      else if(entry.sender!=='tea'){
        const net=hand.netPoints
        net.set(entry.recipient,(net.get(entry.recipient)||0)+entry.value)
        net.set(entry.sender,(net.get(entry.sender)||0)-entry.value)
      }
    }
    if(!includeEmpty)for(const [id,h] of hands)if(!h.entries.length)hands.delete(id)
    return hands
  }

  // score_changes is the live balance. Keep each cause and its effects together
  // in the write transaction, even when later corrections cancel each other.
  function recordEdit(code,key,kind,actor,number,stamp,effects=[]) {
    run('INSERT INTO score_edit_events(code,entry_key,kind,actor,hand_no,stamp,effects) VALUES(?,?,?,?,?,?,?)',
      code,key,kind,actor,number,stamp,JSON.stringify(effects))
  }

  // Only reprice confirmed payers on the changed hand. Keep original values
  // for retries and use the same signed adjustment in history and snapshots.
  function reconcileTea(code,key,stamp,original) {
    const effects=[]
    const hands=ledgerHands(code,true)
    const changed=[...hands.values()].find(h=>h.entries.some(e=>e.id===key))
    for(const hand of new Set([hands.get(original.id),changed])){
      if(!hand)continue
      for(const [person,paid] of hand.payments){
        const due=quickTeaPoints(hand.netPoints.get(person)||0)*100
        const refunded=hand.entries.reduce((n,e)=>n+(e.sender==='tea' && e.recipient===person?e.value:0),0)
        const before=paid.reduce((n,e)=>n+e.value,0)-refunded
        let delta=before-due
        const credits=[]
        // Legacy hands can have multiple payments and refunds. Do not
        // replenish an unrelated historic refund from a player's balance.
        if(refunded && delta<0 && !due)continue
        for(const e of paid.slice().reverse()){
          if(!delta)break
          const credit=Math.min(e.value,delta)
          if(!credit)continue
          run(`INSERT INTO score_changes(code,key,tea_credit,stamp) VALUES(?,?,?,?)
            ON CONFLICT(code,key) DO UPDATE SET tea_credit=tea_credit+excluded.tea_credit,stamp=excluded.stamp`,
            code,e.id,credit,stamp)
          credits.push({key:e.id,credit})
          delta-=credit
        }
        if(credits.length)effects.push({person,before,after:due+delta,credits,
          netBefore:original.netPoints.get(person)||0,netAfter:hand.netPoints.get(person)||0})
        if(!hand.netPoints.size){
          for(const e of paid){
            run('UPDATE score_hand_links SET released=1 WHERE code=? AND entry_key=?',code,e.id)
            run('UPDATE tea_supplements SET released=1 WHERE code=? AND entry_key=?',code,e.id)
          }
        }
      }
    }
    return effects
  }
  function changeScore(action,me,room,body,stamp) {
    if(room.closed)fail('房间已结束',409)
    const {code}=room,{key}=body
    if(typeof key!=='string')fail('请选择记分流水')
    const entry=one(`SELECT e.*,c.status,c.split_by FROM entries e LEFT JOIN score_changes c
      ON e.code=c.code AND e.key=c.key WHERE e.code=? AND e.key=?`,code,key)
    if(!entry || entry.sender==='tea' || entry.recipient==='tea')fail('请选择牌友之间的记分')
    const hands=[...ledgerHands(code).values()]
    const original=hands.find(h=>h.entries.some(e=>e.id===key))
    let status=entry.status,split=entry.split_by
    if(action==='splithand'){
      if(!original)fail('这笔记分已撤销',409)
      if(split)return snapshot(room)
      if(original.entries.some(e=>e.id===key && e.late))fail('补记已归入指定牌局，不能作为分把起点',409)
      if(original.entries.find(e=>e.sender!=='tea' && e.recipient!=='tea').id===key)fail('已经是本把第一笔',409)
      split=me.id
    }else if(action==='undoscore'){
      if(entry.sender!==me.id)fail('只能撤销本人给出的分数',403)
      if(status==='rejected')fail('对方已拒绝撤销',409)
      if(status)return snapshot(room)
      status=stamp-entry.stamp<=undoMs?'cancelled':'pending'
    }else{
      if(entry.recipient!==me.id)fail('仅收分人可以处理',403)
      if(typeof body.accept!=='boolean')fail('请选择同意或拒绝')
      const next=body.accept?'cancelled':'rejected'
      if(status===next)return snapshot(room)
      if(status!=='pending')fail('没有待确认的撤销申请',409)
      status=next
    }
    run(`INSERT INTO score_changes(code,key,status,split_by,stamp) VALUES(?,?,?,?,?)
      ON CONFLICT(code,key) DO UPDATE SET status=excluded.status,split_by=excluded.split_by,stamp=excluded.stamp`,
      code,key,status,split,stamp)
    const kind=action==='splithand'?'splithand':action==='decideundo' && status==='cancelled'?'approved':status
    const effects=action==='splithand' || status==='cancelled'?reconcileTea(code,key,stamp,original):[]
    recordEdit(code,key,kind,me.id,hands.indexOf(original)+1,stamp,effects)
    run('UPDATE rooms SET active_at=? WHERE code=?',stamp,code)
    return snapshot(room)
  }
  function snapshot(room) {
    const seats = all('SELECT p.id,p.name,pr.avatar,s.spectator FROM score_room_members s JOIN people p ON p.id=s.id LEFT JOIN player_profiles pr ON pr.person=p.id WHERE s.code=? ORDER BY s.seat_order',room.code)
    const hands = Array.from(ledgerHands(room.code).values())
    const entries = hands.flatMap(hand=>hand.entries).reverse()
    const teaDue = Object.fromEntries(hands.map(hand=>[
      hand.id,Object.fromEntries(Array.from(hand.netPoints,([id,net])=>[id,quickTeaPoints(net)]))
    ]))
    // Older clients use membership in quickTea to identify an unpaid hand.
    const quickTea = Object.fromEntries(hands.filter(hand=>!hand.teaPaid).map(hand=>[hand.id,teaDue[hand.id]]))
    const scores = new Map(seats.map(p => [p.id,0]))
    scores.set('tea',0)
    for(const e of entries) {
      scores.set(e.sender,scores.get(e.sender)-e.value)
      scores.set(e.recipient,scores.get(e.recipient)+e.value)
    }
    if(scores.get('tea')<0)fail('茶水已退回，余额不足以冲正，请先核对茶水',409)
    const players = seats.map(p=>({...p,spectator:!!p.spectator,host:p.id===room.opener,points:scores.get(p.id)}))
    const expenses=all(`SELECT key AS id,author,payer,category,note,value,stamp,cancelled FROM score_expenses
      WHERE code=? ORDER BY rowid DESC`,room.code)
    const advances=new Map()
    for(const e of expenses) if(e.cancelled===null) advances.set(e.payer,(advances.get(e.payer)||0)+e.value)
    for(const p of players) p.reimbursement=advances.get(p.id)||0
    const groups=groupSeats(players,room.active_at)
    const units=groups || players
    const settled=settlementScores(units,scores.get('tea'))
    let final=settled
    if(advances.size) {
      try { final=settlementScores(units,scores.get('tea'),true) }
      catch(error) {
        if(error instanceof RangeError) fail(error.message,409)
        throw error
      }
    }
    const changes=all(`SELECT c.key AS id,c.status,c.split_by AS splitBy,c.tea_credit AS credit,c.stamp,
      e.sender,e.recipient,e.value FROM score_changes c JOIN entries e ON e.code=c.code AND e.key=c.key
      WHERE c.code=? ORDER BY c.stamp DESC,c.rowid DESC`,room.code)
    const edits=all(`SELECT a.entry_key AS key,a.kind,a.actor,a.hand_no AS number,a.stamp,a.effects,
      e.sender,e.recipient,e.value,e.stamp AS originalStamp,l.kind AS source
      FROM score_edit_events a JOIN entries e ON e.code=a.code AND e.key=a.entry_key
      LEFT JOIN score_hand_links l ON l.code=a.code AND l.entry_key=a.entry_key
      WHERE a.code=? ORDER BY a.rowid DESC`,room.code)
    for(const edit of edits)edit.effects=JSON.parse(edit.effects)
    const inputs=players.map(p=>[p.id,p.spectator,p.points,p.reimbursement])
    if(groups)inputs.push(groups.map(g=>g.ids))
    const billVersion=digest(JSON.stringify(inputs))
    // Older clients sum seat fields. Carry each total once at its first seat.
    const posted=new Map(units.map((unit,i)=>[unit.id,{settledPoints:settled[i],finalPoints:final[i]}]))
    const seatsWithScores=players.map(p=>({...p,...(posted.get(p.id)||{settledPoints:0,finalPoints:0})}))
    return {expenses,billVersion,changes,edits,undoMs,quickTea,teaDue,handGapMs,serverTime:now(),historyExpiry:room.closed?historyExpiry(room.active_at):null,code:room.code,number:room.number || room.code,closed:!!room.closed,locked:!!room.locked,capacity:room.capacity,
      groups:groups?.map(g=>({...g,...posted.get(g.id)})),seats:seatsWithScores,tea:scores.get('tea'),entries}
  }
  const historyBalances = db.prepare(`WITH movements AS (
      SELECT sender AS id,-value AS change FROM score_values WHERE code=?
      UNION ALL SELECT recipient AS id,value AS change FROM score_values WHERE code=?
    ), balances AS (SELECT id,SUM(change) AS points FROM movements GROUP BY id)
    SELECT s.id,s.spectator,COALESCE(b.points,0) AS points,
      CASE WHEN s.spectator THEN EXISTS(SELECT 1 FROM score_expenses e
        WHERE e.code=s.code AND e.payer=s.id AND e.cancelled IS NULL) ELSE 0 END AS reimbursement
    FROM score_room_members s LEFT JOIN balances b ON b.id=s.id
    WHERE s.code=? ORDER BY s.seat_order`)
  function personalHistory(person,stamp) {
    const rooms=all(`SELECT r.code,COALESCE(r.number,r.code) AS number,r.active_at AS stamp
      FROM rooms r JOIN seats s ON s.code=r.code AND s.id=?
      WHERE r.closed=1 AND r.active_at>=? AND EXISTS (SELECT 1 FROM entries e WHERE e.code=r.code)
        AND NOT EXISTS (SELECT 1 FROM hidden_history h WHERE h.person=s.id AND h.code=r.code)
      ORDER BY r.active_at DESC,r.code`,person,historyStart(stamp))
    const list=rooms.map(room=>{
      const seats=historyBalances.all(room.code,room.code,room.code)
      // Every transfer balances to zero across the seats and the tea account.
      const tea=-seats.reduce((sum,seat)=>sum+seat.points,0)
      const groups=groupSeats(seats,room.stamp)
      const units=groups || seats
      const i=units.findIndex(s=>groups?s.ids.includes(person):s.id===person)
      return {...room,points:settlementScores(units,tea)[i],joint:groups?.[i].ids.length===2 || undefined}
    })
    // Bind a clear confirmation to the exact list shown, including when a request is retried.
    return {list,serverTime:stamp,historyExpiry:list.length?historyExpiry(list[list.length-1].stamp):null,version:digest(JSON.stringify([person,...list.map(row=>row.code)]))}
  }
  function handle(action, token, body, preparedDeal) {
    const stamp = now()
    if(action==='profile') fail('网页版已停用，请使用微信小程序「985记分」',410)
    // Legacy device tokens can only be exchanged during a verified WeChat login.
    const me=one('SELECT p.id,p.name FROM wechat_sessions s JOIN people p ON p.id=s.person WHERE s.digest=? AND s.expires>?',digest(token),stamp)
    if(!me) fail('本机身份已失效，请重新打开小程序',401)
    expireRooms(stamp)
    if(action==='myprofile') {
      const king=mahjong.kingStats(me)
      return {name:me.name,...personalProfile(me.id),...(king.games?{king}:{})}
    }
    if(action==='saveprofile') return saveProfile(me,body)
    if(action.startsWith('mj')) return mahjong.handle(action, me, body, stamp, preparedDeal)
    if(action==='rename') {
      const name=nickname(body.name,me.name)
      run('UPDATE people SET name=? WHERE id=?',name,me.id)
      updateRoomIdentity(me.id,name,personalProfile(me.id).avatar)
      return {name}
    }
    if(action==='history') return personalHistory(me.id,stamp)
    if(action==='clearhistory') {
      const current=personalHistory(me.id,stamp)
      if(body.version!==current.version) fail('战绩已更新，请核对列表后再清空。',409)
      const hide=db.prepare('INSERT OR IGNORE INTO hidden_history(person,code) VALUES(?,?)')
      for(const room of current.list) hide.run(me.id,room.code)
      return personalHistory(me.id,stamp)
    }
    if(action==='create') {
      if(!/^[\w-]{16,80}$/.test(body.key || '')) fail('开房请求无效')
      let room=one('SELECT * FROM rooms WHERE opener=? AND creation=?',me.id,body.key)
      if(!room) {
        let code
        do {code=String(randomInt(100000,1000000))} while(one('SELECT code FROM rooms WHERE code=?',code))
        run('INSERT INTO rooms(code,opener,creation,active_at,capacity,number) VALUES(?,?,?,?,10,?)',code,me.id,body.key,stamp,availableNumber())
        run('INSERT INTO seats VALUES(?,?)',code,me.id)
        room=one('SELECT * FROM rooms WHERE code=?',code)
      }
      checkHistory(room,stamp)
      return snapshot(room)
    }
    const requested=String(body.code || '')
    const room=action==='join' && /^[1-9]\d$/.test(requested)
      ? one('SELECT * FROM rooms WHERE closed=0 AND number=?',requested)
      : one('SELECT * FROM rooms WHERE code=?',requested)
    if(!room) fail('没有找到这个房间',404)
    checkHistory(room,stamp)
    const member=one('SELECT spectator FROM score_room_members WHERE code=? AND id=?',room.code,me.id)
    if(action==='join' && !member) {
      if(room.closed || room.locked) fail(room.closed?'房间已结束':'房间已锁定',409)
      if(one('SELECT count(*) AS n FROM score_room_members WHERE code=? AND spectator=0',room.code).n>=room.capacity) fail('房间已满',409)
      run('INSERT INTO seats VALUES(?,?)',room.code,me.id)
    } else if(!member) fail('请先加入这间房',403)
    if(action==='deletehistory') {
      if(!room.closed) fail('房间进行中，结束后才能删除战绩。',409)
      if(!one('SELECT 1 FROM entries WHERE code=? LIMIT 1',room.code)) fail('这场没有记分记录',404)
      run('INSERT OR IGNORE INTO hidden_history(person,code) VALUES(?,?)',me.id,room.code)
      return personalHistory(me.id,stamp)
    }
    if(['join','state'].includes(action)) return snapshot(room)
    if(member?.spectator) fail('当前为观战者，只能查看本房间',403)
    if(['undoscore','decideundo','splithand'].includes(action))return changeScore(action,me,room,body,stamp)
    if(action==='spectate') {
      if(me.id!==room.opener) fail('只有房主可以调整桌上成员',403)
      if(room.closed) fail('房间已结束',409)
      if(body.target===me.id) fail('房主需要留在桌上',409)
      if(typeof body.target!=='string' || !one('SELECT 1 FROM seats WHERE code=? AND id=?',room.code,body.target))
        fail('找不到这位桌上成员',404)
      run('INSERT OR IGNORE INTO score_spectators(code,id) VALUES(?,?)',room.code,body.target)
      return snapshot(room)
    }
    if(action==='expense' || action==='cancelexpense') {
      const {key,category,amount,to,note=''}=body
      if(typeof key!=='string' || !/^[\w-]{16,80}$/.test(key)) fail('报销请求无效')
      const prior=one('SELECT * FROM score_expenses WHERE code=? AND key=?',room.code,key)
      if(action==='cancelexpense') {
        if(!prior) fail('未找到这笔报销',404)
        if(prior.author!==me.id && room.opener!==me.id) fail('仅登记人或房主可撤销',403)
        if(prior.cancelled!==null) return snapshot(room)
        if(room.closed) fail('房间已结束',409)
        run('UPDATE score_expenses SET cancelled=? WHERE code=? AND key=?',stamp,room.code,key)
      } else {
        if(!['房费','外卖','饮料','其他'].includes(category) || typeof note!=='string' || note.length>60) fail('请核对报销项目和备注')
        if(typeof amount!=='string' || !/^\d{1,7}(\.\d{1,2})?$/.test(amount) || Number(amount)<=0) fail('请输入正数，最多两位小数')
        const value=Math.round(Number(amount)*100)
        if(prior) {
          if(prior.author!==me.id || prior.payer!==to || prior.value!==value || prior.category!==category || prior.note!==note.trim())
            fail('请重新发起报销',409)
          return snapshot(room)
        }
        if(room.closed) fail('房间已结束',409)
        if(typeof to!=='string' || !one('SELECT 1 FROM score_room_members WHERE code=? AND id=? AND spectator=0',room.code,to))
          fail('请选择在桌垫付人')
        if(body.billVersion!==undefined && body.billVersion!==snapshot(room).billVersion)
          fail('分摊已变化，请核对最新预览后再确认',409)
        run('INSERT INTO score_expenses(code,key,author,payer,category,note,value,stamp) VALUES(?,?,?,?,?,?,?,?)',
          room.code,key,me.id,to,category,note.trim(),value,stamp)
      }
      run('UPDATE rooms SET active_at=? WHERE code=?',stamp,room.code)
      return snapshot(room)
    }
    if(action==='invite') return {code:room.code}
    if(['transfer','addscore','supplementtea','quicktea'].includes(action)) {
      const {key,amount,to,handId}=body
      const tea=action==='quicktea' || action==='supplementtea'
      const attached=action!=='transfer'
      if(attached && (typeof handId!=='string' || !handId))fail('请选择原牌局')
      if(typeof key!=='string' || !/^[\w-]{16,80}$/.test(key))fail('记分请求无效')
      const pattern=tea?/^\d{1,13}(\.\d{1,2})?$/:/^\d{1,7}(\.\d{1,2})?$/
      if(typeof amount!=='string' || !pattern.test(amount))fail('请输入正分数，最多两位小数')
      const value=Math.round(Number(amount)*100)
      if(value<=0)fail('分数必须大于零')
      const prior=one(`SELECT e.*,COALESCE(l.hand_id,s.hand_id) AS hand_id,l.kind,s.quick,s.topup
        FROM entries e LEFT JOIN tea_supplements s ON s.code=e.code AND s.entry_key=e.key
        LEFT JOIN score_hand_links l ON l.code=e.code AND l.entry_key=e.key
        WHERE e.code=? AND e.key=?`,room.code,key)
      if(prior){
        const kind=prior.kind || (!prior.hand_id?'transfer':prior.quick?'quicktea':'supplementtea')
        const refund=body.mode==='refund'
        if(kind!==action || prior.sender!==(refund?'tea':me.id) || prior.recipient!==(refund?me.id:to) ||
          (refund && to!=='tea') || prior.value!==value || !!prior.topup!==(body.mode==='topup') ||
          prior.hand_id!==(attached?handId:null))fail('请重新发起记分',409)
        return snapshot(room)
      }
      if(room.closed)fail('房间已结束',409)
      if(body.mode==='refund' || body.mode==='topup' || tea!==(to==='tea'))fail('请从每把流水按净赢交茶水，不支持自定义收付')
      if(!attached && handId!=null)fail('请使用补记分数')
      if(!tea && (typeof to!=='string' || to===me.id ||
        !one('SELECT 1 FROM score_room_members WHERE code=? AND id=? AND spectator=0',room.code,to)))
        fail('请选择本桌其他牌友')
      let original,number
      if(attached){
        const hands=ledgerHands(room.code)
        const hand=hands.get(handId)
        if(!hand)fail('找不到原来那一把',404)
        original=hand
        number=[...hands.keys()].indexOf(handId)+1
        if(tea){
          if(hand.payments.has(me.id) || hand.entries.some(e=>e.sender===me.id && e.recipient==='tea'))fail('本人已交过这把茶水',409)
          if(action==='quicktea' && hand.teaPaid)fail('这一把已交过茶水，另一位胡牌人请长按补交',409)
          if(action==='supplementtea' && !hand.teaPaid)fail('请先通过本把流水交茶水',409)
          const due=quickTeaPoints(hand.netPoints.get(me.id)||0)
          if(!due)fail('本人这把净赢不足 10 分，无需交茶水',409)
          if(value!==due*100)fail('这把净赢分已更新，请核对最新茶水金额',409)
        }
        run('INSERT INTO score_hand_links(code,entry_key,hand_id,kind) VALUES(?,?,?,?)',room.code,key,handId,action)
      }else{
        // Decide once, in the same transaction as the ordinary transfer.
        // Replaying an old room must never move entries across a payment.
        const last=Array.from(ledgerHands(room.code,true).values()).at(-1)
        if(last?.teaConfirmed)run('INSERT INTO score_hand_starts(code,entry_key) VALUES(?,?)',room.code,key)
      }
      run('INSERT INTO entries VALUES(?,?,?,?,?,?)',room.code,key,me.id,to,value,stamp)
      if(action==='addscore' || action==='supplementtea'){
        const effects=action==='addscore'?reconcileTea(room.code,key,stamp,original):[]
        recordEdit(room.code,key,action,me.id,number,stamp,effects)
      }
      run('UPDATE rooms SET active_at=? WHERE code=?',stamp,room.code)
    } else if(action==='end') {
      if(!room.closed) run('UPDATE rooms SET closed=1,active_at=? WHERE code=?',stamp,room.code)
      return snapshot(room.closed?room:{...room,closed:1,active_at:stamp})
    } else if(action==='settings') {
      if(room.closed) fail('房间已结束',409)
      if(typeof body.locked!=='boolean' || !Number.isInteger(body.capacity) || body.capacity<2 || body.capacity>100) fail('人数范围为 2 到 100')
      if(body.capacity<one('SELECT count(*) AS n FROM score_room_members WHERE code=? AND spectator=0',room.code).n) fail('人数上限不能小于当前在桌人数')
      run('UPDATE rooms SET locked=?,capacity=? WHERE code=?',Number(body.locked),body.capacity,room.code)
    } else fail('没有这个操作',404)
    return snapshot(one('SELECT * FROM rooms WHERE code=?',room.code))
  }
  const server=createServer(async(req,res)=>{
    res.setHeader('Content-Type','application/json; charset=utf-8')
    res.setHeader('Cache-Control','no-store')
    try {
      if(req.method==='GET' && /^\/api\/avatar\/[a-f0-9]{64}$/.test(req.url)) {
        const row=one('SELECT image FROM avatar_images WHERE key=?',req.url.slice('/api/avatar/'.length))
        if(!row) fail('头像不存在',404)
        res.setHeader('Content-Type','image/jpeg')
        res.setHeader('X-Content-Type-Options','nosniff')
        res.setHeader('Cache-Control','public, max-age=31536000, immutable')
        return res.end(row.image)
      }
      if(req.url==='/api/health') return res.end('{"ok":true}')
      if(req.method!=='POST' || !/^\/api\/[a-z]+$/.test(req.url)) fail('没有这个操作',404)
      if(req.headers.origin && new URL(req.headers.origin).host!==req.headers.host) fail('请求来源无效',403)
      let raw='', size=0
      req.setEncoding('utf8')
      for await(const part of req) { size+=Buffer.byteLength(part); if(size>(req.url==='/api/saveprofile' ? 50*1024 : 4096)) fail('内容太长',413); raw+=part }
      let body
      try { body=JSON.parse(raw) } catch { fail('请求格式无效') }
      if(!body || typeof body!=='object' || Array.isArray(body)) fail('请求格式无效')
      const action=req.url.slice(5), token=req.headers['x-demo-session']
      // Read-only authentication, outside the game transaction and all turn/expiry processing.
      if(action==='usage'){
        const stamp=now(), session=digest(token)
        if(!one('SELECT 1 FROM wechat_sessions WHERE digest=? AND expires>?',session,stamp))fail('请先登录',401)
        return res.end(JSON.stringify(usage.write(body,stamp,session)))
      }
      let openid
      if (action === 'login') {
        if (typeof body.code !== 'string' || !body.code.trim() || body.code.length > 256) fail('微信登录凭证无效')
        openid = await exchange(body.code)
      }
      function transact(preparedDeal) {
        db.exec('BEGIN IMMEDIATE')
        let result
        try {
          result=action==='login' ? login(openid,token,body.useExisting===true) : handle(action,token,body,preparedDeal)
          db.exec('COMMIT')
        } catch (error) { db.exec('ROLLBACK'); throw error }
        pace.flush()
        return result
      }
      let data=transact()
      if (data?.preparePeak) data=transact(await takePeakDeal(data.preparePeak))
      if ((action==='mjreplay'||action==='mjweekendreplay') && replay) return res.end(await data)
      if (action==='mjstate' && body.wait===true) {
        let supported=true
        if (data.unchanged && !data.emotes?.length && (body.cursor==null || body.cursor===pace.cursor(body.id))) {
          const wake=pace.wait(body.id,token,res)
          if (wake) {
            await wake
            if (res.destroyed) return
            data=transact()
          } else supported=false
        }
        data.liveWait=supported
        data.cursor=pace.cursor(body.id)
      }
      if(action==='create') scheduleExpiry()
      if(req.url==='/api/invite') data.qr=await QRCode.toDataURL('table-score:room:'+data.code,{width:280,margin:2})
      return res.end(JSON.stringify(data))
    } catch(e) {
      res.statusCode=e.status || 500
      res.end(JSON.stringify({error:e.status?e.message:'服务暂时不可用'}))
    }
  })
  let peakTimer
  server.on('listening',()=>{
    // First installation gives existing leaders a full day. Restarting
    // preserves saved deadlines, even when no client is online.
    mahjong.peakActivity(now(),true)
    peakTimer=setInterval(()=>{
      try { if(mahjong.peakActivity(now())) pace.flush() }
      catch(error) { console.error('巅峰赛活跃扣分失败',error.message) }
    },1000)
    peakTimer.unref()
    expireRooms(now())
    pace.flush()
    pace.start()
    scheduleExpiry()
    replay?.start()
  })
  server.on('close',()=>{clearInterval(peakTimer);clearTimeout(expiryTimer);pace.close();replay?.close();usage.close();db.close()})
  return server
}
