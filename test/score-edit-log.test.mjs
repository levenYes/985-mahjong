import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {localTable} from './local-room.mjs'

const id=d=>d.page.profile.id
const call=(d,action,body={})=>d.page.call(action,{code:d.page.data.room.code,...body})
const payTea=(d,h,amount,action='quicktea')=>call(d,action,{key:randomUUID(),handId:h,to:'tea',amount})

test('补记和撤销逐次记下原因，正反两笔茶水相抵后仍能查到，重试不重复',async t=>{
  const table=await localTable(t),[a,b,c]=await table.four()
  await a.pay(id(b),'100')
  const handId=a.page.data.room.hands[0].id
  await payTea(b,handId,'10')
  await a.pay(id(c),'20')
  const extra={handId,key:randomUUID(),to:id(b),amount:'20'}
  await call(c,'addscore',extra)
  const charged=await call(c,'addscore',extra)
  assert.equal(charged.edits.length,1)
  const event=charged.edits[0]
  assert.deepEqual([event.kind,event.number,event.actor,event.sender,event.recipient,event.value],['addscore',1,id(c),id(c),id(b),2000])
  const change=event.effects[0]
  assert.deepEqual([change.person,change.netBefore,change.netAfter,change.before,change.after],[id(b),10000,12000,1000,1200])
  const key=extra.key
  await call(c,'undoscore',{key});await call(c,'undoscore',{key})
  await table.restart()
  const final=await call(a,'end')
  assert.equal(final.tea,1000)
  assert.deepEqual(final.edits.map(e=>e.kind),['cancelled','addscore'])
  assert.equal(final.edits[0].effects[0].after,1000)
  a.page.showRoom(final)
  const rows=a.page.data.room.archive
  assert.equal(rows.length,2)
  assert.equal(rows[0].hand,'第 1 把')
  assert.match(rows[0].effects[0].label,/退回茶水 2 分/)
  assert.match(rows[1].effects[0].detail,/100 → 120.*10 → 12/)
  assert.deepEqual((await call(b,'state')).edits,final.edits)
})

test('两位交水人之间补记，同一原因列出两个人的变化，并保留补交来源',async t=>{
  const table=await localTable(t),[a,b,c]=await table.four()
  await a.pay(id(b),'100');await a.pay(id(c),'60')
  const handId=a.page.data.room.hands[0].id
  await payTea(b,handId,'10');await payTea(c,handId,'6','supplementtea')
  const raw=await call(b,'addscore',{key:randomUUID(),to:id(c),handId,amount:'20'})
  assert.deepEqual(raw.edits.map(e=>e.kind),['addscore','supplementtea'])
  assert.deepEqual(raw.edits[0].effects.map(e=>[e.before,e.after]),[[1000,800],[600,800]])
  a.page.showRoom(raw)
  assert.equal(a.page.data.room.archive.length,2)
  assert.equal(a.page.data.room.archive[0].effects.length,2)
})

test('手动分把保留操作人和原把，申请撤销由收分人确认，原把消失后仍能追溯',async t=>{
  const table=await localTable(t),[a,b,c]=await table.four()
  await a.pay(id(b),'80');await a.pay(id(b),'20')
  const key=a.page.lastSnapshot.entries[0].id
  await payTea(b,a.page.data.room.hands[0].id,'10')
  await call(c,'splithand',{key})
  const split=await call(c,'splithand',{key})
  assert.equal(split.edits.length,1)
  assert.deepEqual([split.edits[0].actor,split.edits[0].number,split.edits[0].effects[0].after],[id(c),1,800])
  table.advance(16000)
  const pending=await call(a,'undoscore',{key})
  b.page.showRoom(pending)
  assert.equal(b.page.data.room.requests[0].id,key)
  assert.equal(b.page.data.room.requests[0].decide,true)
  assert.equal(b.page.data.room.archive.length,1)
  table.advance(1000)
  const done=await call(b,'decideundo',{key,accept:true})
  b.page.showRoom(done)
  assert.deepEqual(done.edits.map(e=>e.kind),['approved','pending','splithand'])
  assert.equal(done.edits[0].number,2)
  assert.equal(b.page.data.room.requests.length,0)
  assert.equal(b.page.data.room.archive.length,2)
  assert.match(b.page.data.room.archive[0].note,/同意/)
  assert.match(b.page.data.room.archive[1].note,/第 2 把/)
})

test('旧版累计茶水仅显示可核实的金额，不推断原因',async t=>{
  const table=await localTable(t),[a,b]=await table.four()
  await a.pay(id(b),'100')
  const handId=a.page.data.room.hands[0].id
  await payTea(b,handId,'10')
  const state=await call(a,'addscore',{handId,key:randomUUID(),to:id(b),amount:'20'})
  delete state.edits
  a.page.showRoom(state)
  const row=a.page.data.room.archive.find(x=>x.kind==='历史汇总')
  assert.equal(row.kind,'历史汇总')
  assert.match(row.line,/10 → 12 分/)
})

test('拒绝和散场失效明确保留原分，挂起时仍只有本人可决定',async t=>{
  const table=await localTable(t),[a,b,c]=await table.four()
  await a.pay(id(b),'20');await c.pay(id(b),'30')
  const [second,first]=c.page.lastSnapshot.entries
  table.advance(16000)
  await call(a,'undoscore',{key:first.id})
  const pending=await call(c,'undoscore',{key:second.id})
  c.page.showRoom(pending)
  assert.ok(c.page.data.room.requests.every(r=>!r.decide))
  await call(b,'decideundo',{key:first.id,accept:false})
  const final=await call(b,'end')
  b.page.showRoom(final)
  assert.equal(final.seats[1].points,5000)
  assert.equal(b.page.data.room.requests.length,0)
  const rows=b.page.data.room.archive
  assert.deepEqual(Array.from(rows,e=>e.kind),['拒绝撤销','申请已失效'])
  assert.ok(rows.every(e=>e.note.includes('保留')))
})
