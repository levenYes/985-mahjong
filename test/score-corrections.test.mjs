import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {localTable,event,idle} from './local-room.mjs'

const id=d=>d.page.profile.id
const api=(d,action,body)=>d.page.call(action,body)
const state=(d,code)=>api(d,'state',{code})
const quick=(d,code,handId,amount)=>api(d,'quicktea',{key:randomUUID(),code,amount,to:'tea',handId})

test('普通流水和补记均不能撤销或审批，旧版请求不会改变账目',async t=>{
  const table=await localTable(t),[a,b]=await table.four()
  await a.pay(id(b),'80')
  const {code}=a.page.data.room,handId=a.page.lastSnapshot.entries[0].id
  await quick(b,code,handId,'8')
  const key=randomUUID()
  const before=await api(b,'addscore',{code,handId,key,to:id(a),amount:'10'})
  assert.equal(before.undoMs,undefined)
  for(const [sender,receiver,entry] of [[a,b,handId],[b,a,key]]){
    for(const ms of [0,16000]){
      table.advance(ms)
      await assert.rejects(api(sender,'undoscore',{code,key:entry}),e=>e.status===410 && /补记/.test(e.message))
      for(const accept of [true,false])await assert.rejects(api(receiver,'decideundo',{code,key:entry,accept}),e=>e.status===410)
    }
  }
  await table.restart()
  const after=await state(b,code)
  assert.deepEqual(after.entries,before.entries)
  assert.deepEqual(after.edits,before.edits)
  assert.equal(after.tea,700)
  await api(a,'end',{code})
  assert.equal((await api(b,'history')).list[0].points,6300)
})

test('手动分把保留第一把已交的茶水，第二把单独交，其他人曲线实时刷新',async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  await a.pay(id(b),'80')
  const {code}=a.page.data.room,first=a.page.lastSnapshot.entries[0].id
  table.advance(55000)
  await c.pay(id(a),'100')
  const key=c.page.lastSnapshot.entries[0].id
  await quick(b,code,first,'8')
  await a.page.refresh()
  a.page.openTrend()
  await assert.rejects(api(a,'splithand',{code,key:first}),e=>e.status===409)
  await api(a,'spectate',{code,target:id(d)})
  await assert.rejects(api(d,'splithand',{code,key}),e=>e.status===403)
  for(let i=0;i<2;i++){
    const r=await api(c,'splithand',{code,key})
    assert.equal(r.tea,800)
    assert.equal(r.quickTea[key][id(a)],10)
    assert.equal(r.quickTea[first],undefined)
  }
  await a.page.refresh()
  assert.equal(a.page.data.trend.last,2)
  a.page.closeTrend()
  await quick(a,code,key,'10')
  await table.restart()
  const result=await state(a,code)
  assert.equal(result.tea,1800)
  assert.equal(new Set(result.entries.map(e=>e.handId)).size,2)
  await api(a,'end',{code})
  await assert.rejects(api(a,'splithand',{code,key}),e=>e.status===409)
})

test('手输分数确认后才发送，分摊预览和最终转账相符，其他人收到散场弹窗且关闭后不重弹',async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  const p=a.page
  p.score(event({id:id(b),name:'乙'}))
  p.input({...event({field:'amount'}),detail:{value:'80'}})
  assert.equal(p.data.amount,'80')
  assert.equal(p.lastSnapshot.entries.length,0)
  await p.send(event({mode:'give'}))
  assert.equal(p.data.undo,undefined)
  assert.equal(p.lastSnapshot.entries.length,1)
  await quick(b,p.data.room.code,p.data.room.hands[0].id,'8')
  await p.refresh()
  p.openSheet(event({sheet:'expense'}))
  p.input({...event({field:'amount'}),detail:{value:'200'}})
  assert.match(p.data.preview.rule,/4 人各摊 48/)
  assert.deepEqual(p.data.preview.finals,[7200,2400,-4800,-4800])
  await p.send(event({mode:'expense'}))
  assert.equal(p.data.sheet,'bill')
  p.closeSheet()
  await p.end();await idle(p)
  for(const f of [a,b,c,d]){
    await f.page.refresh()
    const {room,sheet}=f.page.data
    assert.equal(sheet,'bill')
    assert.equal(room.bill.myResult,f===a?'我应收 72 分':f===b?'我应收 24 分':'我应付 48 分')
    assert.ok(room.bill.transfers[0].mine,'本人涉及的转账应优先显示')
    const ledger=new Map([a,b,c,d].map(x=>[id(x),0]))
    for(const r of room.bill.transfers){
      ledger.set(r.fromId,ledger.get(r.fromId)-r.value)
      ledger.set(r.toId,ledger.get(r.toId)+r.value)
    }
    assert.deepEqual([...ledger.values()],[7200,2400,-4800,-4800])
    f.page.closeSheet();await f.page.refresh(true)
    assert.equal(f.page.data.sheet,'')
  }
})

test('报销预览随垫付人、封顶和其他人记分更新，防止按过期预览扣款',async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  await a.pay(id(b),'1100');await b.pay(id(c),'330');await table.legacyTea(b,'110')
  const p=a.page
  await p.refresh()
  p.openSheet(event({sheet:'expense'}))
  p.input({...event({field:'amount'}),detail:{value:'200'}})
  p.choosePayer({detail:{value:3}})
  assert.equal(p.data.preview.used,'110')
  assert.match(p.data.preview.rule,/赢家/)
  assert.deepEqual(p.data.preview.finals,[-92000,48000,24000,20000])
  await c.pay(id(b),'10')
  await p.send(event({mode:'expense'}))
  assert.match(p.data.error,/分摊已变化/)
  assert.equal(p.data.sheet,'expense')
  assert.equal(p.lastSnapshot.expenses.length,0)
  const expected=p.data.preview.finals
  assert.equal(expected[3],20000)
  await p.send(event({mode:'expense'}))
  assert.deepEqual(p.lastSnapshot.seats.map(s=>s.finalPoints),expected)
})

test('原把反向补记退回多交茶水，不覆盖原分，已退茶水不能透支',async t=>{
  const table=await localTable(t),[a,b,c]=await table.four()
  await a.pay(id(b),'80')
  const {code}=a.page.data.room,handId=a.page.lastSnapshot.entries[0].id
  await c.pay(id(b),'20')
  await quick(b,code,handId,'10')
  const back={code,handId,key:randomUUID(),to:id(a),amount:'80'}
  const raw=await api(b,'addscore',back)
  assert.equal(raw.tea,200)
  assert.equal(raw.seats[1].points,1800)
  assert.equal(raw.changes.find(x=>x.credit).credit,800)
  assert.deepEqual((await api(b,'addscore',back)).entries,raw.entries)
  table.advance(140001)
  await table.legacyTea(b,'2','refund')
  const before=await state(b,code)
  await assert.rejects(api(b,'addscore',{code,handId,key:randomUUID(),to:id(c),amount:'20'}),/余额不足/)
  const after=await state(a,code)
  assert.deepEqual(after.entries,before.entries)
  assert.deepEqual(after.edits,before.edits)
})
