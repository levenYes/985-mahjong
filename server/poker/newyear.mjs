import {randomUUID} from 'node:crypto'
import {start,advance,snapshot,tick,restore} from './challenge.mjs'

function fail(message,status=400) {
  throw Object.assign(new Error(message),{status})
}

// Clients without turn-by-turn playback cannot safely operate a timed hand.
function command(body) {
  if(body.protocol!==2 && body.protocol!==3)fail('请更新体验版后继续元旦挑战赛',409)
  const {step,key,version,id,action,raiseTo,resolve}=body
  const fields=['op','protocol','step']
  if(step!=='state' || resolve===true) {
    if(!Number.isSafeInteger(version)||version<0)fail('赛程版本无效，请核对赛程')
    fields.push('version')
    if(step!=='poll') {
      if(typeof key!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(key))fail('操作编号无效，请核对赛程')
      fields.push('key')
    }
  }
  if(step==='state') {
    if(resolve===true)fields.push('resolve')
  } else if(['act','next','reveal','pause','resume','poll'].includes(step) || (step==='nextSet' && body.protocol===3)) {
    if(typeof id!=='string'||!id||id.length>64)fail('赛程编号无效')
    fields.push('id')
    if(step==='act') {
      if(!['fold','check','call','raise'].includes(action))fail('行动无效')
      fields.push('action')
      if(action==='raise') {
        if(!Number.isSafeInteger(raiseTo))fail('加注金额无效')
        fields.push('raiseTo')
      }
    }
  } else if(step!=='start')fail('没有这个比赛操作')
  if(Object.keys(body).some(k=>!fields.includes(k)))fail('比赛参数无效')
  // Preserve identifiers of pending actions from the previous release.
  return JSON.stringify([step,version,id,action,raiseTo])
}

export function createNewYear({db,now=Date.now}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS poker_ny2027(
      person TEXT PRIMARY KEY, version INTEGER NOT NULL, game TEXT, touched INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS poker_ny2027_actions(
      person TEXT NOT NULL REFERENCES poker_ny2027(person), key TEXT NOT NULL, command TEXT NOT NULL,
      PRIMARY KEY(person,key)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS poker_ny2027_access(
      slot INTEGER PRIMARY KEY CHECK (slot=1), person TEXT NOT NULL UNIQUE
    );
  `)
  // Empty by default. The single private seat is provisioned outside the app.
  const access=db.prepare('SELECT 1 FROM poker_ny2027_access WHERE slot=1 AND person=?')
  const allowed=me=>!!access.get(me.id)
  const read=db.prepare('SELECT version,game FROM poker_ny2027 WHERE person=?')
  const save=db.prepare(`INSERT INTO poker_ny2027(person,version,game,touched) VALUES(?,?,?,?)
    ON CONFLICT(person) DO UPDATE SET version=excluded.version,game=excluded.game,touched=excluded.touched`)
  const receipt=db.prepare('SELECT command FROM poker_ny2027_actions WHERE person=? AND key=?')
  const record=db.prepare('INSERT INTO poker_ny2027_actions VALUES(?,?,?)')

  function apply(person,body,signature) {
    const row=read.get(person)
    let version=row?.version??0
    let game=row?.game?restore(JSON.parse(row.game),body.protocol):null
    const {step,key}=body
    const prior=key && receipt.get(person,key)
    const stamp=now()
    const persist=()=>save.run(person,++version,JSON.stringify(game),stamp)
    if(step==='state') {
      // The entry screen never plays. A negative acknowledgement fences
      // an undelivered command, without resetting a decision's deadline.
      if(body.resolve && !prior && version===body.version) {
        save.run(person,++version,row?.game??null,stamp)
      }
    } else if(step==='poll') {
      if(!game||body.id!==game.id)fail('场次不匹配，请核对赛程',409)
      // Only the version the player actually saw may advance one seat.
      // Duplicate, delayed and concurrent requests just read the result.
      if(version===body.version && tick(game,stamp))persist()
    } else if(prior) {
      if(prior.command!==signature)fail('操作编号已使用，请核对赛程',409)
    } else {
      if(body.version!==version)fail('进度已更新，请核对赛程',409)
      if(step==='start') {
        if(game)fail('每人只能挑战一次，请继续原赛程',409)
        game={...start(stamp,body.protocol),id:randomUUID()}
      } else {
        if(!game||body.id!==game.id)fail('场次不匹配，请核对赛程',409)
        if((step==='act'||step==='pause') && game.deadline!=null && game.deadline<=stamp && tick(game,stamp)) {
          persist()
          return {late:true}
        }
        advance(game,body,stamp)
      }
      persist()
      record.run(person,key,signature)
    }
    const result=snapshot(game&&{...game,version},body.protocol)
    return {...result,version,event:'ny2027',serverTime:now(),...(body.resolve?{accepted:!!prior}:{})}
  }

  function request(me,body) {
    let result
    db.exec(body.step==='state'&&!body.resolve?'BEGIN':'BEGIN IMMEDIATE')
    try {
      // Check the session-derived identity on every path, including replay
      // and negative acknowledgements. Never opt in by name or request body.
      if(!allowed(me))throw Object.assign(new Error('元旦挑战赛暂未向此账号开放'),{status:403,code:'NY_PRIVATE'})
      result=apply(me.id,body,command(body))
      db.exec('COMMIT')
    } catch(e) {
      db.exec('ROLLBACK')
      throw e
    }
    if(result.late)fail('行动已超时，请核对赛程',409)
    return result
  }
  return {allowed,request}
}
