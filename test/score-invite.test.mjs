import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { localTable, idle } from './local-room.mjs'

test('网页停止建客号，旧凭证不能再读写，微信登录仍能接续原身份', async t=>{
  const table=await localTable(t,file=>{
    const db=new DatabaseSync(file)
    db.exec(`CREATE TABLE people(id TEXT PRIMARY KEY,token TEXT UNIQUE,name TEXT NOT NULL);
      INSERT INTO people VALUES('before','old-key','旧名')`)
    db.close()
  })
  assert.equal((await table.post('profile',{name:'游客'})).status,410)
  for(const action of ['history','create','rename','saveprofile','myprofile','mjcurrent']){
    assert.equal((await table.post(action,{key:'test-retired-web',name:'改名'},'old-key')).status,401)
  }
  const device=table.device(new Map([['score985-cloud-profile-v1',{id:'before',token:'old-key',name:'旧名'}]]))
  await device.boot()
  assert.equal(device.page.profile.id,'before')
  assert.equal(device.page.profile.name,'旧名')
  assert.equal((await table.post('history',{},device.page.profile.token)).status,200)
})

test('微信同名玩家身份独立，重复记分幂等，战绩按账号保留', async t => {
  const table=await localTable(t)
  const host=table.device()
  await host.boot()
  await host.page.create()
  const code=host.page.data.room.code
  const guests=await Promise.all(Array.from({length:3},async()=>{
    const d=table.device()
    await d.boot()
    const p=d.page.profile
    await d.page.call('saveprofile',{name:'牌友',gender:'private',avatar:''})
    assert.equal((await table.post('join',{code},p.token)).status,200)
    return p
  }))
  assert.equal(new Set(guests.map(p=>p.id)).size,3)
  const payment={code,to:host.page.profile.id,key:'same-name-transfer',amount:'2.50'}
  for(let i=0;i<2;i++) assert.equal((await table.post('transfer',payment,guests[0].token)).status,200)
  await host.page.refresh()
  assert.equal(host.page.data.room.seats.length,4)
  assert.equal(host.page.data.room.seats[0].points,250)
  await host.pay(guests[1].id,'1')
  await table.post('end',{code},guests[2].token)
  assert.equal((await table.post('history',{},guests[1].token)).data.list[0].points,100)
})

test('小程序仅分享原生路径，支持房间码扫码并拒绝已退役的网页链接', async t=>{
  const table=await localTable(t), host=table.device()
  await host.boot();await host.page.create()
  const code=host.page.data.room.code
  assert.equal(host.page.copyWebInvite,undefined)
  assert.equal(host.page.onShareAppMessage().path,'/pages/table/table?room='+code+'&number='+host.page.data.room.number)
  const guest=table.device()
  await guest.boot()
  guest.scanResult='https://www.liwenye.cn/985-score/?room='+code+'&number='+host.page.data.room.number
  guest.page.scan()
  await idle(guest.page)
  assert.match(guest.page.data.error,/邀请二维码/)
  assert.ok(!guest.requests.includes('join'))
  guest.scanResult='table-score:room:'+code
  guest.page.scan()
  await idle(guest.page)
  assert.equal(guest.page.data.room.code,code)
})
