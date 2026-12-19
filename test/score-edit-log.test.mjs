import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {localTable} from './local-room.mjs'

const id=d=>d.page.profile.id
const call=(d,action,body={})=>d.page.call(action,{code:d.page.data.room.code,...body})
const payTea=(d,h,amount,action='quicktea')=>call(d,action,{key:randomUUID(),handId:h,to:'tea',amount})

test('正反向补记逐次记下原因，正反两笔茶水相抵后仍能查到，重试不重复',async t=>{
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
  const back={handId,key:randomUUID(),to:id(c),amount:'20'}
  await call(b,'addscore',back);await call(b,'addscore',back)
  await table.restart()
  const final=await call(a,'end')
  assert.equal(final.tea,1000)
  assert.deepEqual(final.edits.map(e=>e.kind),['addscore','addscore'])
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

test('旧版手动分把保留操作人、原把和退茶水记录',async t=>{
  const table=await localTable(t),[a,b,c]=await table.four()
  await a.pay(id(b),'80');await a.pay(id(b),'20')
  const {code,entries:[{id:key,stamp}]}=a.page.lastSnapshot
  const paid=await payTea(b,a.page.data.room.hands[0].id,'10')
  const tea=paid.entries.find(e=>e.recipient==='tea').id
  const effects=[{person:id(b),netBefore:10000,netAfter:8000,before:1000,after:800,credits:[{key:tea,credit:200}]}]
  const {DatabaseSync}=await import('node:sqlite')
  const db=new DatabaseSync(table.file)
  try{
    db.prepare('INSERT INTO score_changes(code,key,split_by,stamp) VALUES(?,?,?,?)').run(code,key,id(c),stamp)
    db.prepare('INSERT INTO score_changes(code,key,tea_credit,stamp) VALUES(?,?,200,?)').run(code,tea,stamp)
    db.prepare('INSERT INTO score_edit_events(code,entry_key,kind,actor,hand_no,stamp,effects) VALUES(?,?,?,?,1,?,?)')
      .run(code,key,'splithand',id(c),stamp,JSON.stringify(effects))
  }finally{db.close()}
  await table.restart()
  const split=await call(c,'state')
  assert.equal(split.tea,800)
  assert.equal(new Set(split.entries.map(e=>e.handId)).size,2)
  assert.equal(split.edits.length,1)
  assert.deepEqual([split.edits[0].actor,split.edits[0].number,split.edits[0].effects[0].after],[id(c),1,800])
  b.page.showRoom(split)
  assert.equal(b.page.data.room.archive.length,1)
  assert.match(b.page.data.room.archive[0].note,/第 2 把/)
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

test('旧版已撤销的流水不复活，未完成的申请只读失效，保留原分',async t=>{
  const table=await localTable(t),[a,b]=await table.four()
  await a.pay(id(b),'20');await a.pay(id(b),'30');await a.pay(id(b),'40')
  const {code,entries}=a.page.lastSnapshot
  const {DatabaseSync}=await import('node:sqlite')
  const db=new DatabaseSync(table.file)
  try{
    for(const [i,kind] of ['pending','approved','rejected'].entries()){
      const e=entries[i],status=kind==='approved'?'cancelled':kind
      db.prepare('INSERT INTO score_changes(code,key,status,stamp) VALUES(?,?,?,?)').run(code,e.id,status,e.stamp)
      db.prepare('INSERT INTO score_edit_events(code,entry_key,kind,actor,hand_no,stamp,effects) VALUES(?,?,?,?,1,?,?)')
        .run(code,e.id,kind,kind==='pending'?id(a):id(b),e.stamp,'[]')
    }
  }finally{db.close()}
  await table.restart()
  await assert.rejects(call(b,'decideundo',{key:entries[0].id,accept:true}),e=>e.status===410)
  for(const raw of [await call(b,'state'),await call(a,'end')]){
    b.page.showRoom(raw)
    assert.equal(raw.seats[1].points,6000)
    assert.equal(b.page.data.room.requests,undefined)
    assert.deepEqual(Array.from(b.page.data.room.archive,e=>e.kind),['拒绝撤销','同意撤销','申请已失效'])
    assert.match(b.page.data.room.archive[2].note,/保留/)
  }
})
