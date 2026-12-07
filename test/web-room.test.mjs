import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { localTable } from './local-room.mjs'

test('网页与小程序同桌：游客身份独立、同名可区分、双方可记分与查战绩', async t => {
  const html = await readFile(new URL('../web/index.html',import.meta.url),'utf8')
  assert.match(html,/加入房间/)
  const table=await localTable(t)
  const host=table.device()
  await host.boot()
  await host.page.create()
  const code=host.page.data.room.code
  const guests=await Promise.all(Array.from({length:3},async()=>{
    const {data:p}=await table.post('profile',{name:'牌友'})
    assert.equal((await table.post('join',{code},p.token)).status,200)
    return p
  }))
  assert.equal(new Set(guests.map(p=>p.id)).size,3)
  const payment={code,to:host.page.profile.id,key:'web-cross-client-transfer',amount:'2.50'}
  for(let i=0;i<2;i++) assert.equal((await table.post('transfer',payment,guests[0].token)).status,200)
  await host.page.refresh()
  assert.equal(host.page.data.room.seats.length,4)
  assert.equal(host.page.data.room.seats[0].points,250)
  await host.pay(guests[1].id,'1')
  await table.post('end',{code},guests[2].token)
  assert.equal((await table.post('history',{},guests[1].token)).data.list[0].points,100)
})

test('小程序复制网页邀请，扫码同时接受网页邀请和旧房间码', async t=>{
  const table=await localTable(t), host=table.device()
  await host.boot();await host.page.create()
  const code=host.page.data.room.code
  host.page.copyWebInvite()
  assert.equal(host.clipboard,'https://www.liwenye.cn/985-score/?room='+code+'&number='+host.page.data.room.number)
  for(const payload of [host.clipboard,'table-score:room:'+code]){
    const guest=table.device()
    await guest.boot()
    guest.scanResult=payload;guest.page.scan()
    const {idle}=await import('./local-room.mjs');await idle(guest.page)
    assert.equal(guest.page.data.room.code,code)
  }
})
