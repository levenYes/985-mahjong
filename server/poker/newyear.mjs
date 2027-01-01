import {randomUUID} from 'node:crypto'
import {start,advance,snapshot} from './challenge.mjs'

function fail(message,status=400) {
  throw Object.assign(new Error(message),{status})
}

// Only the logged-in identity can select a save. Never accept a client score,
// hand, ruleset or participant list, even on replay of a successful command.
function command(body) {
  const {step,key,version,id,action,raiseTo,resolve}=body
  const fields=['op','step']
  if(step!=='state' || resolve===true) {
    if(typeof key!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(key)||
       !Number.isSafeInteger(version)||version<0)fail('操作编号无效，请核对赛程')
    fields.push('key','version')
  }
  if(step==='state') {
    if(resolve===true)fields.push('resolve')
  } else if(step==='act'||step==='next'||step==='reveal') {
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
  `)
  const read=db.prepare('SELECT version,game FROM poker_ny2027 WHERE person=?')
  const save=db.prepare(`INSERT INTO poker_ny2027(person,version,game,touched) VALUES(?,?,?,?)
    ON CONFLICT(person) DO UPDATE SET version=excluded.version,game=excluded.game,touched=excluded.touched`)
  const receipt=db.prepare('SELECT command FROM poker_ny2027_actions WHERE person=? AND key=?')
  const record=db.prepare('INSERT INTO poker_ny2027_actions VALUES(?,?,?)')

  function apply(person,body,signature) {
    const row=read.get(person)
    let version=row?.version??0
    let game=row?.game?JSON.parse(row.game):null
    const prior=body.key && receipt.get(person,body.key)
    const {step,key}=body
    if(step==='state') {
      // Close an undelivered request before acknowledging its absence. A
      // version change also fences any earlier in-flight write from another
      // device. No imaginary action or additional receipt is created.
      if(body.resolve && !prior && version===body.version) {
        save.run(person,++version,row?.game??null,now())
      }
    } else if(prior) {
      if(prior.command!==signature)fail('操作编号已使用，请核对赛程',409)
    } else {
      if(body.version!==version)fail('进度已更新，请核对赛程',409)
      if(step==='start') {
        if(game)fail('每人只能挑战一次，请继续原赛程',409)
        game={...start(),id:randomUUID()}
      } else {
        if(!game||body.id!==game.id)fail('场次不匹配，请核对赛程',409)
        advance(game,body)
      }
      save.run(person,++version,JSON.stringify(game),now())
      record.run(person,key,signature)
    }
    const result=snapshot(game&&{...game,version})
    return {...result,version,event:'ny2027',serverTime:now(),...(body.resolve?{accepted:!!prior}:{})}
  }

  return function request(me,body) {
    const signature=command(body)
    if(body.step==='state'&&!body.resolve)return apply(me.id,body,signature)
    db.exec('BEGIN IMMEDIATE')
    try {
      const result=apply(me.id,body,signature)
      db.exec('COMMIT')
      return result
    } catch(e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
}
