import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {localTable,event} from './local-room.mjs'
import {settlementScores} from '../server/settlement.mjs'

const cents=n=>Math.round(n*100)
function calculate(raw,tea,paid,index=3) {
  const seats=raw.map((v,i)=>({points:cents(v),reimbursement:i===index?cents(paid):0}))
  return settlementScores(seats,cents(tea),true).map(n=>n/100)
}
test('报销优先于赢家分配，封顶不折损垫付款',()=>{
  assert.deepEqual(calculate([-1100,660,330,0],110,200),[-920,480,240,200])
  assert.deepEqual(calculate([-2000,1800,0,0],200,200,0),[-720,720,0,0])
  assert.deepEqual(calculate([-500,200,0,0],300,200),[-400,200,0,200])
  assert.deepEqual(calculate([-920,600,320,0],0,92),[-920,540,288,92])
  assert.deepEqual(calculate([-1500,-1200,1600,800],300,400),[-920,-920,960,880])
})
test('不封顶时全员平摊，触顶后的未摊部分转给赢家',()=>{
  assert.deepEqual(calculate([-910,600,310,0],0,100),[-920,565.11,279.89,75])
  assert.deepEqual(calculate([-400,300,0,0],100,200),[-425,275,-25,175])
  assert.deepEqual(calculate([0,0,0,0],0,1.01),[-0.26,-0.25,-0.25,0.76])
})
test('独立报销流水、权限、重试、撤销、历史及战绩隔离',async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  const code=a.page.data.room.code
  await a.pay(b.page.profile.id,'1100')
  await b.pay(c.page.profile.id,'330')
  await table.legacyTea(b,'110')
  const body={code,key:randomUUID(),to:d.page.profile.id,amount:'200',category:'外卖',note:'晚饭'}
  const post=(obj=body)=>a.page.call('expense',obj)
  for(const patch of [{category:'非法'},{to:'tea'},{amount:'-5'},{amount:'1.234'},{note:'a'.repeat(61)}])
    await assert.rejects(post({...body,...patch}),e=>e.status===400)
  const room=await post()
  assert.equal(room.entries.length,3)
  assert.equal(room.tea,11000)
  assert.deepEqual(room.seats.map(s=>s.finalPoints),[-92000,48000,24000,20000])
  assert.deepEqual(room.seats.map(s=>s.settledPoints),[-92000,61333,30667,0])
  assert.equal((await post()).expenses.length,1)
  await assert.rejects(post({...body,amount:'9'}),e=>e.status===409)
  await assert.rejects(b.page.call('cancelexpense',body),e=>e.status===403)
  const undone=await a.page.call('cancelexpense',body)
  assert.ok(undone.expenses[0].cancelled)
  assert.equal((await post()).seats[3].finalPoints,0)
  table.advance(3000000)
  await post({...body,key:randomUUID()})
  table.advance(1200000)
  await table.restart()
  const state=await d.page.call('state',{code})
  assert.equal(state.closed,false)
  assert.equal(state.seats[3].finalPoints,20000)
  await a.page.call('end',{code})
  await assert.rejects(post({...body,key:randomUUID()}),e=>e.status===409)
  assert.equal((await d.page.call('history')).list[0].points,0)
  assert.equal((await d.page.call('state',{code})).seats[3].finalPoints,20000)
})
test('开局可垫付，旁观者只读且不参与均摊，丢包恢复不重复',async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  const p=a.page,code=p.data.room.code
  p.showRoom(await p.call('spectate',{code,target:d.page.profile.id}))
  await assert.rejects(d.page.call('expense',{code}),e=>e.status===403)
  p.openSheet(event({sheet:'expense'}))
  p.setData({amount:'120'})
  a.fail('expense','after')
  await p.send(event({mode:'expense'}))
  assert.ok(p.data.pending)
  await p.refresh()
  assert.equal(p.data.pending,false)
  assert.equal(p.data.room.handCount,0)
  assert.deepEqual(p.lastSnapshot.seats.map(s=>s.finalPoints),[8000,-4000,-4000,0])
  for(const mode of ['give','refund'])await assert.rejects(p.call('transfer',{code,to:'tea',amount:'30',key:randomUUID(),mode}),/每把流水/)
  assert.equal(p.lastSnapshot.tea,0)
})
test('多人多笔按百分位合计后再分摊，超出可承担上限不入账',async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  const code=a.page.data.room.code
  const add=(to,amount)=>a.page.call('expense',{code,key:randomUUID(),category:'房费',to:to.page.profile.id,amount})
  await add(a,'10.01')
  await add(a,'10.02')
  const room=await add(d,'79.98')
  assert.deepEqual(room.seats.map(s=>s.finalPoints),[-498,-2500,-2500,5498])
  await assert.rejects(add(b,'4000'),e=>e.status===409)
  const next=await c.page.call('state',{code})
  assert.equal(next.expenses.length,3)
  assert.deepEqual(next.seats,room.seats)
})

test('封顶后房间括号与明细实结逐人一致，垫付人战绩仍为零，散场回看不变',async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  const code=a.page.data.room.code
  await a.pay(b.page.profile.id,'1100')
  await b.pay(c.page.profile.id,'330')
  await table.legacyTea(b,'110')
  await d.page.call('expense',{code,key:randomUUID(),to:d.page.profile.id,amount:'200',category:'外卖'})
  for(const action of ['state','end','state']){
    d.page.showRoom(await d.page.call(action,{code}))
    const {seats,bill}=d.page.data.room
    assert.deepEqual(Array.from(seats,s=>s.settlementScore),['-920','+480','+240','+200'])
    assert.deepEqual(Array.from(seats,s=>s.settlementTone),bill.rows.map(r=>r.tone))
    assert.deepEqual(Array.from(seats,s=>s.settlementScore),bill.rows.map(r=>r.final))
    assert.equal(seats[3].score,'0')
    if(action==='end'){
      assert.equal(bill.transfers[0].toId,d.page.profile.id)
      assert.equal(bill.transfers[0].value,20000)
    }
    assert.equal(bill.rows[3].game,'0')
    assert.deepEqual(bill.rows.map(r=>[r.teaEffect,r.share,r.paid]),[
      ['0','0','0'],['-73.33','-60','0'],['-36.67','-30','0'],['0','0','+200']])
    assert.equal(bill.rows[0].details.find(x=>x.label==='封顶影响').value,'+70')
  }
  assert.equal((await d.page.call('history')).list[0].points,0)
  for(const [i,user] of [a,b,c,d].entries()){
    await user.page.loadHistory()
    assert.equal(user.page.data.history[0].score,d.page.data.room.bill.rows[i].final)
  }
})

test('逐人拆开战绩、茶水抵报销、差额分摊和垫付返还，各步以分的百分位对齐',async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  const code=a.page.data.room.code
  await a.pay(b.page.profile.id,'100')
  const handId=a.page.data.room.hands[0].id
  await b.page.call('quicktea',{code,handId,key:randomUUID(),to:'tea',amount:'10'})
  const expense=amount=>d.page.call('expense',{code,to:d.page.profile.id,amount,key:randomUUID(),category:'外卖'})
  for(const [value,result] of [['6',['-96','+90','0','+6']],['24',['-105','+85','-5','+25']]]){
    d.page.showRoom(await expense(value))
    const {rows,used}=d.page.data.room.bill
    assert.equal(used,value==='6'?'6':'10')
    assert.deepEqual(rows.map(r=>r.final),result)
    assert.equal(rows[0].teaEffect,value==='6'?'-6':'-10')
    assert.equal(rows[1].share,value==='6'?'0':'-5')
    assert.equal(rows[1].game,'+90')
    assert.equal(rows[1].details.find(x=>x.label==='交茶水').value,'-10')
    assert.equal(rows[3].paid,value==='6'?'+6':'+30')
    for(const row of rows){
      assert.equal(row.details.filter(r=>!r.subtotal).reduce((sum,r)=>sum+cents(r.value),0),cents(row.final))
    }
  }
})
