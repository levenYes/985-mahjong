import test from 'node:test'
import assert from 'node:assert/strict'
import {localTable} from './local-room.mjs'

test('两位号满额、回收、旧邀请和旧流水隔离，重试开房幂等',async t=>{
  const table=await localTable(t)
  const player=async()=>{
    const d=table.device()
    await d.boot()
    return d.page.profile
  }
  const host=await player()
  const guest=await player()
  const call=(action,body,token=host.token)=>table.post(action,body,token)
  const open=i=>call('create',{key:'test-room-number-'+i})
  const first=(await open(0)).data
  assert.match(first.number,/^[1-9]\d$/)
  const numbers=new Set([first.number])
  for(let i=1;i<90;i++) numbers.add((await open(i)).data.number)
  assert.equal(numbers.size,90)
  assert.equal((await open(90)).status,409)
  assert.equal((await open(0)).data.code,first.code)
  assert.equal((await call('join',{code:first.number},guest.token)).data.code,first.code)
  const payment={code:first.code,to:guest.id,amount:'3',key:'original-room-transfer'}
  await call('transfer',payment);await call('end',{code:first.code})
  const next=(await open(90)).data
  assert.equal(next.number,first.number)
  assert.notEqual(next.code,first.code)
  assert.equal((await call('state',{code:first.code})).data.entries.length,1)
  assert.equal((await call('transfer',payment)).data.closed,true)
  assert.equal((await call('state',{code:next.code})).data.entries.length,0)
  const newcomer=await player()
  assert.equal((await call('join',{code:first.code},newcomer.token)).status,409)
  assert.equal((await call('join',{code:next.number},newcomer.token)).data.code,next.code)
  table.advance(60*60*1000+1)
  assert.equal((await open(91)).status,200)
  assert.equal((await call('state',{code:next.code})).data.closed,true)
})

test('既有六位房间原表升级后可进入、记分、重启及从战绩回看',async t=>{
  const {DatabaseSync}=await import('node:sqlite')
  const table=await localTable(t,path=>{
    const db=new DatabaseSync(path)
    db.exec(`CREATE TABLE rooms(code TEXT PRIMARY KEY, opener TEXT, creation TEXT, active_at INTEGER, closed INTEGER DEFAULT 0, locked INTEGER DEFAULT 0, capacity INTEGER DEFAULT 10, UNIQUE(opener,creation));
      INSERT INTO rooms(code,opener,creation,active_at) VALUES('123456','old-host','old-key',`+Date.UTC(2026,0,1,10)+')')
    db.close()
  })
  const guest=table.device()
  await guest.boot({room:'123456'});await guest.page.join()
  assert.equal(guest.page.data.room.number,'123456')
  assert.equal(guest.navigationTitle,'房号 123456')
  await table.legacyTea(guest,'2')
  await table.restart();await guest.page.refresh()
  assert.equal(guest.page.data.room.tea,200)
  assert.equal((await table.post('end',{code:'123456'},guest.page.profile.token)).status,200)
  await guest.page.home()
  assert.equal(guest.navigationTitle,'线下记分')
  assert.equal(guest.page.data.history[0].number,'123456')
  assert.equal(guest.page.data.history[0].score,'0')
})
