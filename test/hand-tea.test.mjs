import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {localTable,event,idle} from './local-room.mjs'

const id=d=>d.page.profile.id
const send=(d,action,body)=>d.page.call(action,{code:d.page.data.room.code,key:randomUUID(),...body})
const tea=(d,handId,amount,action='quicktea')=>send(d,action,{to:'tea',handId,amount})
const add=(d,handId,to,amount,key=randomUUID())=>send(d,'addscore',{to:id(to),handId,amount,key})

test('公共茶水不能付退，第二人从原把按本人净赢补交，不能重复或自填',async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  await a.pay(id(b),'100');await a.pay(id(c),'60')
  const h=a.page.data.room.hands[0].id
  for(const mode of ['give','refund'])await assert.rejects(send(a,'transfer',{to:'tea',amount:'1',mode}),/每把流水/)
  await assert.rejects(tea(c,h,'6','supplementtea'),/先/)
  await tea(b,h,'10')
  await c.page.refresh()
  const hand=c.page.data.room.hands[0]
  assert.equal(hand.teaPaid,true)
  assert.equal(hand.summaries.find(s=>s.isMe).quickTea,0)
  c.page.filterTea({detail:{value:true}})
  assert.equal(c.page.data.room.hands.length,0)
  c.page.filterTea({detail:{value:false}})
  await assert.rejects(tea(c,h,'6'),/已交过/)
  await assert.rejects(tea(c,h,'5','supplementtea'),/更新/)
  await assert.rejects(tea(d,h,'1','supplementtea'),/不足/)
  const both=await Promise.allSettled([tea(c,h,'6','supplementtea'),tea(c,h,'6','supplementtea')])
  assert.equal(both.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(both.find(r=>r.status==='fulfilled').value.tea,1600)
  const raw=await add(b,h,c,'10')
  assert.deepEqual(raw.entries.filter(e=>e.recipient==='tea').map(e=>e.value),[700,900])
  await assert.rejects(tea(b,h,'9','supplementtea'),/已交过/)
  await assert.rejects(add(a,h,a,'1'),/其他牌友/)
  await assert.rejects(send(a,'addscore',{handId:h,to:'tea',amount:'1'}))
})

test('第15把补记第8把，茶水10退到9，曲线、重试、反向补记和重启都归原把',async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  for(let i=1;i<=15;i++){
    if(i>1)table.advance(141000)
    await a.pay(id(b),i===8?'100':'1')
  }
  const h=a.page.data.room.hands.find(r=>r.number===8).id
  await tea(b,h,'10')
  const key=randomUUID()
  const first=await add(b,h,c,'10',key)
  assert.equal(first.tea,900)
  assert.equal(first.entries.find(e=>e.id===key).handId,h)
  assert.equal(first.entries.find(e=>e.id===key).late,true)
  assert.equal(new Set(first.entries.map(e=>e.handId)).size,15)
  assert.deepEqual((await add(b,h,c,'10',key)).entries,first.entries)
  await assert.rejects(add(b,h,d,'10',key),e=>e.status===409)
  await assert.rejects(add(b,'missing',c,'2'),e=>e.status===404)
  await table.restart()
  await b.page.refresh();b.page.openTrend()
  assert.equal(b.page.trendRows[8][1],8800)
  assert.equal(b.page.trendRows[15][1],9500)
  assert.equal(b.page.data.room.hands[7].summaries.find(s=>s.isMe).actual,'81')
  const reverted=await add(c,h,b,'10')
  assert.equal(reverted.tea,1000)
  assert.equal(reverted.entries.some(e=>e.id===key),true)
  assert.equal(reverted.entries.filter(e=>e.late && e.handId===h).length,2)
  await send(a,'spectate',{target:id(d)})
  await assert.rejects(add(d,h,a,'1'),e=>e.status===403)
  await assert.rejects(add(b,h,d,'1'))
  await send(a,'end',{})
  await assert.rejects(add(b,h,a,'10'),e=>e.status===409)
  assert.equal((await b.page.call('history')).list[0].points,10400)
})

test('交茶水后同一秒的新记分另起一把，重试、补交与补记不分把，原把退款不合并',async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  await a.pay(id(b),'100')
  await a.pay(id(c),'60')
  const h=a.page.data.room.hands[0].id
  await tea(b,h,'10')
  const transfer={key:randomUUID(),to:id(b),amount:'30'}
  const next=await send(a,'transfer',transfer)
  assert.equal(next.entries[0].handId,transfer.key)
  assert.equal(next.tea,1000)
  assert.equal(next.quickTea[transfer.key][id(b)],3)
  assert.deepEqual(next.changes,[])
  assert.deepEqual((await send(a,'transfer',transfer)).entries,next.entries)
  await tea(c,h,'6','supplementtea')
  await add(b,h,d,'100')
  await add(c,h,d,'60')
  table.advance(2000)
  await d.pay(id(b),'10')
  await table.restart()
  const state=await send(a,'state',{})
  assert.equal(state.tea,0)
  assert.deepEqual(state.entries.map(e=>e.handId),[transfer.key,transfer.key,h,h,h,h])
  assert.equal(state.quickTea[transfer.key][id(b)],4)
  await a.page.refresh()
  assert.equal(a.page.data.room.handCount,2)
  a.page.openTrend()
  assert.equal(a.page.data.trend.last,2)
})

test('补记让已交茶水全退，下一笔普通流水仍然另起一把',async t=>{
  const table=await localTable(t),[a,b,c]=await table.four()
  await a.pay(id(b),'20')
  const h=a.page.data.room.hands[0].id
  await tea(b,h,'2')
  assert.equal((await add(b,h,c,'20')).tea,0)
  await a.pay(id(b),'100')
  const [next,old]=a.page.data.room.hands
  assert.equal(old.id,h)
  assert.notEqual(next.id,h)
  assert.equal(a.page.data.room.tea,0)
})

test('为早先一把首次交水不结束当前把，未交时仍按相邻普通流水超过140秒分把',async t=>{
  const table=await localTable(t),[a,b]=await table.four()
  await a.pay(id(b),'100')
  const h=a.page.data.room.hands[0].id
  table.advance(140001)
  await a.pay(id(b),'5')
  const next=a.page.data.room.hands[0].id
  table.advance(139000)
  await tea(b,h,'10')
  table.advance(1000)
  await a.pay(id(b),'8')
  assert.equal(a.page.data.room.hands[0].id,next)
  assert.equal(a.page.data.room.handCount,2)
  table.advance(140001)
  await a.pay(id(b),'30')
  assert.equal(a.page.data.room.handCount,3)
})

test('旧版交水后的连续记分不重排，升级后仅下一笔普通记分开新把',async t=>{
  const table=await localTable(t),[a,b]=await table.four()
  await a.pay(id(b),'100')
  const {code,hands:[{id:h}]}=a.page.data.room
  await tea(b,h,'10')
  const {DatabaseSync}=await import('node:sqlite')
  const db=new DatabaseSync(table.file)
  try {
    db.prepare('INSERT INTO entries SELECT code,?,sender,recipient,500,stamp+1 FROM entries WHERE code=? AND key=?')
      .run(randomUUID(),code,h)
  } finally {db.close()}
  await table.restart()
  table.advance(2000)
  const state=await send(a,'state',{})
  assert.deepEqual(state.entries.map(e=>e.handId),[h,h,h])
  const result=await send(a,'transfer',{to:id(b),amount:'20'})
  assert.notEqual(result.entries[0].handId,h)
  assert.deepEqual(result.entries.slice(1),state.entries)
  assert.equal(result.tea,1000)
  await send(a,'end',{})
  await table.restart()
  assert.deepEqual((await send(b,'state',{})).entries,result.entries)
})

test('原把补记自动多退少补，降到零后仍认原付款人，未确认者不扣',async t=>{
  const table=await localTable(t),[a,b,c]=await table.four()
  await a.pay(id(b),'100')
  const h=a.page.data.room.hands[0].id
  await tea(b,h,'10')
  assert.equal((await add(a,h,b,'50')).tea,1500)
  assert.equal((await add(b,h,c,'145')).tea,0)
  const state=await add(a,h,b,'20')
  assert.equal(state.tea,200)
  assert.equal(state.seats[2].points,14500)
  await table.restart()
  assert.equal((await send(c,'state',{})).tea,200)
})

test('普通和补记都按同一格式列出双方均未净赢的流水，右栏显示收分人的本把净分',async t=>{
  const table=await localTable(t),[me,a,b,c]=await table.four()
  await a.pay(id(b),'600')
  await c.pay(id(b),'50')
  const first=a.page.data.room.hands[0].id
  await tea(b,first,'65')
  table.advance(180000)
  await a.pay(id(b),'600')
  await c.pay(id(b),'50')
  await me.pay(id(a),'200')
  await add(me,first,a,'200')
  await me.page.refresh()
  const [normal,late]=me.page.data.room.hands
  for(const hand of [normal,late]){
    assert.deepEqual(Array.from(hand.summaries,g=>[g.id,g.total]),[[id(b),'+650'],[id(a),'-400']])
    const group=hand.summaries[1]
    assert.deepEqual(Array.from(group.lines,l=>[l.sender,l.recipient,l.score,l.late]),[
      [id(a),id(b),'600',false],[id(me),id(a),'200',hand===late]])
    assert.equal(group.quickTea,0)
  }
  assert.equal(me.page.data.room.tea,6500)
  assert.equal(me.page.lastSnapshot.entries.length,7)
  await add(me,first,a,'400')
  await a.page.refresh()
  const even=a.page.data.room.hands[1].summaries.find(g=>g.isMe)
  assert.equal(even.total,'0')
  assert.equal(even.quickTea,0)
})
