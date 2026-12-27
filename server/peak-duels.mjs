import {randomBytes,randomUUID} from 'node:crypto'
import {classic} from './peak-bots.mjs'
import {dayAt,isV3,v3Season} from './peak-daily.mjs'
import {duelAward} from './peak-duel-rules.mjs'

const day=86400000
const issuedAt=round=>v3Season+round*day
// All four walls and both private tables belong to one immutable issue.
// These columns are never spread into a response or a regular match.
export const duelSchema=`CREATE TABLE IF NOT EXISTS mahjong_peak_v3_duels(
  id TEXT PRIMARY KEY, round INTEGER NOT NULL CHECK(round BETWEEN 8 AND 13),
  attacker TEXT NOT NULL, defender TEXT NOT NULL, attackName TEXT NOT NULL, defenseName TEXT NOT NULL,
  stake INTEGER NOT NULL CHECK(stake BETWEEN 1 AND 20), deals TEXT NOT NULL,
  reply TEXT NOT NULL DEFAULT 'pending' CHECK(reply IN ('pending','accept','refuse')),
  attackRoom TEXT UNIQUE, defenseRoom TEXT UNIQUE,
  attackPlayed INTEGER NOT NULL DEFAULT 0, defensePlayed INTEGER NOT NULL DEFAULT 0,
  attackNet INTEGER, defenseNet INTEGER, attackDelta INTEGER, defenseDelta INTEGER, outcome TEXT,
  CHECK(attacker<>defender), UNIQUE(round,attacker), UNIQUE(round,defender),
  UNIQUE(attacker,defender));`

function roleOf(row,person){
  return row.attacker===person?'attack':'defense'
}
function describe(row,person){
  const role=roleOf(row,person),opposing=role==='attack'?'defense':'attack'
  const issued=issuedAt(row.round)
  const duel={id:row.id,round:row.round,role,opponent:row[opposing+'Name'],stake:row.stake,
    issuedAt:issued,deadline:issued+day,reply:row.reply,played:row[role+'Played'],
    active:!row.outcome && !!row[role+'Room'] && row[role+'Played']<4,net:row[role+'Net']}
  if(row.outcome)Object.assign(duel,{outcome:row.outcome,delta:row[role+'Delta'],otherNet:row[opposing+'Net']})
  return duel
}

export function peakDuels({one,all,run,fail,adjust}){
  function issue(round,pairs,people){
    for(const {attacker,defender,stake} of pairs){
      const deals=Array.from({length:4},()=>({ticket:randomUUID(),secret:randomBytes(32).toString('hex')}))
      run(`INSERT INTO mahjong_peak_v3_duels(id,round,attacker,defender,attackName,defenseName,stake,deals)
        VALUES(?,?,?,?,?,?,?,?)`,randomUUID(),round,attacker,defender,people.get(attacker).name,
        people.get(defender).name,stake,JSON.stringify(deals))
    }
  }
  function resolve(round){
    for(const row of all('SELECT * FROM mahjong_peak_v3_duels WHERE round=? AND outcome IS NULL',round)){
      const {attackDelta,defenseDelta,outcome}=duelAward(row)
      adjust(row.attacker,attackDelta)
      adjust(row.defender,defenseDelta)
      run('UPDATE mahjong_peak_v3_duels SET attackDelta=?,defenseDelta=?,outcome=? WHERE id=?',
        attackDelta,defenseDelta,outcome,row.id)
      run('DELETE FROM mahjong_rooms WHERE id IN (?,?)',row.attackRoom,row.defenseRoom)
    }
  }
  function personal(person){
    const rows=all(`SELECT * FROM mahjong_peak_v3_duels WHERE attacker=? OR defender=? ORDER BY round DESC`,
      person,person).map(row=>describe(row,person))
    return {duel:rows.find(r=>!r.outcome)??null,history:rows.filter(r=>r.outcome)}
  }
  function current(person,body,now){
    if(!isV3(now))fail('该赛季挑战未开放',409)
    if(body.season!==v3Season || body.day!==dayAt(now) || typeof body.duelId!=='string')
      fail('战书已更新，请刷新榜单',409)
    const row=one(`SELECT * FROM mahjong_peak_v3_duels WHERE id=? AND (attacker=? OR defender=?)
      AND outcome IS NULL`,body.duelId,person,person)
    if(!row || issuedAt(row.round)!==dayAt(now))fail('没有可用战书，请刷新榜单',409)
    return row
  }
  function reply(person,body,now){
    const row=current(person,body,now)
    if(row.defender!==person)fail('只有收到战书的玩家可以回应',403)
    if(!['accept','refuse'].includes(body.reply))fail('请选择接受或拒绝')
    if(row.reply===body.reply)return
    if(row.reply!=='pending')fail('已经回应过这封战书，请刷新榜单',409)
    run("UPDATE mahjong_peak_v3_duels SET reply=? WHERE id=? AND reply='pending'",body.reply,row.id)
  }
  function checkReply(row,role){
    if(role==='defense' && row.reply!=='accept')fail('请先接受挑战再开局',409)
  }
  function deal(row,index){
    if(!Number.isInteger(index)||index<0||index>=4)fail('挑战已结束，请刷新榜单',409)
    return {...JSON.parse(row.deals)[index],botVersion:classic}
  }
  function enter(me,body,now,_prepared,create){
    const row=current(me.id,body,now),role=roleOf(row,me.id)
    if(body.roundLimit!==4)fail('每场挑战需打四把',409)
    checkReply(row,role)
    if(row[role+'Room']) return row[role+'Room']
    const room=randomUUID(),{id,opponent,stake,deadline}=describe(row,me.id)
    run('UPDATE mahjong_peak_v3_duels SET '+role+'Room=? WHERE id=?',room,id)
    create(room,{season:v3Season,day:dayAt(now),endsAt:deadline,number:1,today:0,limit:4,
      rulesVersion:3,botVersion:classic,duel:{id,role,opponent,stake,deadline}},deal(row,0))
    return room
  }
  function owns(id,person,now){
    return isV3(now) && !!one(`SELECT 1 FROM mahjong_peak_v3_duels WHERE outcome IS NULL
      AND ((attackRoom=? AND attacker=?) OR (defenseRoom=? AND defender=?))`,id,person,id,person)
  }
  function next(id,r,now){
    const event=r.peak,person=r.people[0].id
    const row=current(person,{season:event.season,day:event.day,duelId:event.duel.id},now)
    const role=roleOf(row,person)
    checkReply(row,role)
    if(row[role+'Room']!==id || row[role+'Played']!==event.today || event.duel.role!==role ||
      event.botVersion!==classic || event.number!==r.game.round || r.roundLimit!==4)
      fail('挑战进度已更新，请刷新榜单',409)
    return deal(row,event.today)
  }
  function settle(id,r,now){
    const expected=next(id,r,now)
    const {duel,today}=r.peak
    if(r.game.round!==today+1 || r.game.wallAudit.header.ticket!==expected.ticket)
      fail('挑战牌局不一致，请刷新榜单',409)
    const role=duel.role
    const net=today===3?r.game.players[0].score:null
    run('UPDATE mahjong_peak_v3_duels SET '+role+'Played=?,'+role+'Net=? WHERE id=?',today+1,net,duel.id)
    r.peak.today++
    if(net!=null)r.peak.summary={total:net}
  }
  return {issue,resolve,personal,reply,enter,owns,next,settle}
}
