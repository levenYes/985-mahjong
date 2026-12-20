import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {localTable} from './local-room.mjs'
import {preview} from '../miniprogram/pages/table/expenses.js'

const id=d=>d.page.profile.id
async function configure(table,pairs,since=0) {
  writeFileSync(table.file+'.pairs.json',JSON.stringify({since,pairs:pairs.map(pair=>pair.map(id))}))
  await table.restart()
}
test('同桌合并后再分茶水、报销，改名、转账、曲线与两人战绩一致',async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  const p=a.page,code=p.data.room.code
  await a.pay(id(b),'400')
  await b.pay(id(c),'150')
  await d.pay(id(c),'250')
  await table.legacyTea(c,'100')
  const prior=p.lastSnapshot
  await configure(table,[[a,c],[b,d]])
  await c.page.call('rename',{name:'新昵称'})
  await p.refresh()
  const raw=p.lastSnapshot
  assert.deepEqual(raw.groups.map(g=>g.points),[-10000,0])
  assert.deepEqual(raw.groups.map(g=>g.settledPoints),[0,0])
  assert.equal(p.data.room.bill.rows.length,2)
  assert.equal(p.data.room.seats.length,4)
  assert.equal(p.data.room.seats[0].joint.score,'-100')
  assert.equal(p.data.room.seats[1].id,id(c))
  p.openTrend()
  assert.deepEqual([...p.trendRows.at(-1)],[0,0])
  const payment={code,key:randomUUID(),to:id(c),amount:'200',category:'房费'}
  await assert.rejects(p.call('expense',{...payment,billVersion:prior.billVersion}),e=>e.status===409)
  const estimate=preview(raw,id(c),'200')
  assert.deepEqual(estimate.finals,[5000,-5000])
  const updated=await p.call('expense',{...payment,billVersion:raw.billVersion})
  assert.deepEqual(updated.groups.map(g=>g.finalPoints),estimate.finals)
  assert.equal(updated.seats[2].reimbursement,20000)
  assert.equal(updated.seats.reduce((n,s)=>n+s.finalPoints,0),0)
  await p.call('end',{code})
  await table.restart()
  for(const who of [a,c,b,d]){
    const page=who.page
    page.showRoom(await page.call('state',{code}))
    const {bill}=page.data.room
    assert.equal(bill.myResult,[a,c].includes(who)?'我家应收 50 分':'我家应付 50 分')
    assert.equal(bill.transfers.length,1)
    assert.equal(bill.transfers[0].mine,true)
    assert.match(bill.transfers[0].to,/新昵称/)
    const [row]=(await page.call('history')).list
    assert.equal(row.points,0)
    assert.equal(row.finalPoints,[a,c].includes(who)?5000:-5000)
    assert.equal(row.joint,true)
  }
})
test('两人共用 920 封顶，未同桌不泄漏配对，生效前的旧场保留原结算',async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  const p=a.page,code=p.data.room.code
  await a.pay(id(b),'800')
  await c.pay(id(b),'700')
  const old=await p.call('end',{code})
  table.advance(1000)
  await configure(table,[[a,c],[b,d]],old.serverTime+1)
  assert.equal((await p.call('state',{code})).groups,undefined)
  const room=await p.call('create',{key:randomUUID()})
  const join=who=>who.page.call('join',{code:room.code})
  const two=await join(b)
  assert.equal(two.groups,undefined)
  assert.ok(!JSON.stringify(two).includes(id(c)))
  await join(c)
  for(const who of [a,c])await who.page.call('transfer',{code:room.code,key:randomUUID(),to:id(b),amount:'800'})
  const paid=await p.call('expense',{code:room.code,key:randomUUID(),category:'房费',to:id(a),amount:'10'})
  p.showRoom(paid)
  assert.match(p.data.room.bill.rule,/已有封顶/)
  const [family,,single]=p.data.room.seats
  assert.equal(family.joint.settlementScore,'-910')
  assert.equal(single.settlementScore,'+910')
  assert.deepEqual([family.joint.settlementScore,single.settlementScore],p.data.room.bill.rows.map(r=>r.final))
  assert.deepEqual(paid.groups.map(g=>g.finalPoints),[-91000,91000])
  const result=await p.call('end',{code:room.code})
  assert.deepEqual(result.groups.map(g=>g.settledPoints),[-92000,92000])
  assert.deepEqual((await p.call('history')).list.map(r=>r.points),[-92000,-80000])
  assert.deepEqual((await b.page.call('history')).list.map(r=>r.points),[92000,150000])
})

test('同名不合并，纯观战不参与，家内互记抵消，旁观留账与历史一致',async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  const p=a.page,code=p.data.room.code
  for(const x of [b,c,d])await x.page.call('rename',{name:'牌友'})
  await configure(table,[[a,c],[b,d]])
  await p.call('spectate',{code,target:id(d)})
  await a.pay(id(c),'400')
  await b.pay(id(c),'120')
  await table.legacyTea(b,'20')
  const raw=await p.call('spectate',{code,target:id(c)})
  assert.deepEqual(raw.groups.map(g=>g.ids),[[id(a),id(c)],[id(b)],[id(d)]])
  assert.deepEqual(raw.groups.map(g=>g.settledPoints),[12000,-12000,0])
  assert.ok(preview(raw,id(c),'10').error)
  const expense=preview(raw,id(a),'40')
  assert.deepEqual(expense.finals,[15000,-15000,0])
  p.showRoom(await p.call('end',{code}))
  assert.equal(p.data.room.bill.rows.length,2)
  assert.equal(p.data.room.bill.payers.length,2)
  assert.equal((await c.page.call('history')).list[0].points,12000)
  assert.equal((await d.page.call('history')).list[0].points,0)
})

test('合并曲线按人累计胡牌，同把两人各算一次',async t=>{
  const table=await localTable(t),[a,b,c]=await table.four()
  await configure(table,[[a,b]])
  await c.pay(id(a),'100')
  await c.pay(id(b),'60')
  const code=c.page.data.room.code,handId=c.page.data.room.hands[0].id
  await a.page.call('quicktea',{code,handId,key:randomUUID(),to:'tea',amount:'10'})
  await b.page.call('supplementtea',{code,handId,key:randomUUID(),to:'tea',amount:'6'})
  await a.page.refresh()
  a.page.openTrend()
  assert.deepEqual(Array.from(a.page.data.trend.players,p=>p.wins),[2,0,0])
})
