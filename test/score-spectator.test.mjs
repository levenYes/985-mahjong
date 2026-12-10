import assert from 'node:assert/strict'
import test from 'node:test'
import {localTable} from './local-room.mjs'

test('房主转观战保留旧账、释放座位，观战者重进仍只读，其他人不能向他记分',async t=>{
  const h=await localTable(t),host=h.device(),guest=h.device(),later=h.device()
  for(const client of [host,guest,later]) await client.boot()
  await host.page.create();host.page.closeSheet()
  const {code,number}=host.page.data.room
  const owner=host.page.profile.id, id=guest.page.profile.id
  const call=(client,op,body={})=>client.page.call(op,{code,...body})
  await guest.join(code)
  await guest.pay(owner,'20')
  await call(host,'settings',{capacity:2,locked:false})
  await assert.rejects(call(guest,'spectate',{target:owner}),e=>e.status===403)
  await assert.rejects(call(host,'spectate',{target:owner}),e=>e.status===409)
  await assert.rejects(call(host,'spectate',{target:later.page.profile.id}),e=>e.status===404)
  guest.page.score({currentTarget:{dataset:{id:owner,name:'房主'}}})
  const once=await call(host,'spectate',{target:id})
  assert.ok(once.seats.find(s=>s.id===id).spectator)
  await call(host,'spectate',{target:id})
  await guest.page.refresh()
  assert.equal(guest.page.data.sheet,'')
  assert.equal(guest.page.data.room.spectator,true)
  assert.deepEqual(Array.from(guest.page.data.room.seats,s=>s.id),[owner])
  assert.equal(guest.page.data.room.hands.length,1)
  const key='spectator-payment-00001'
  for(const [op,body] of [['transfer',{key,to:owner,amount:'1'}],['transfer',{key,to:'tea',amount:'1',mode:'refund'}],['supplementtea',{}],['quicktea',{}],['end',{}],['settings',{locked:true,capacity:2}],['invite',{}],['spectate',{target:owner}]]){
    await assert.rejects(call(guest,op,body),e=>e.status===403)
  }
  await assert.rejects(call(host,'transfer',{key,to:id,amount:'5'}))
  await later.join(code)
  await later.pay(owner,'3')
  await h.restart()
  const resumed=await call(guest,'join',{code:number})
  assert.equal(resumed.seats.find(s=>s.id===id).spectator,true)
  assert.equal(resumed.entries.length,2)
  assert.equal(resumed.seats.find(s=>s.id===owner).points,2300)
  await assert.rejects(call(guest,'end'),e=>e.status===403)
  await call(host,'end')
  const archive=await call(guest,'history')
  assert.equal(archive.list.find(r=>r.code===code).points,-2000)
})
