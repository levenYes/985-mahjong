import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import {settlementScores} from '../server/settlement.mjs'
import {localTable, event, idle} from './local-room.mjs'

const sync = devices => Promise.all(devices.map(d=>d.page.refresh()))
const plain = value => structuredClone(value)
const toggle = value => ({detail:{value}})
const ids = devices => devices.map(d=>d.page.profile.id)
const current = d => d.page.data.room
const checked = d => assert.equal(d.page.data.error || d.page.data.syncError, '')
async function end(d,confirm=true) {
  d.confirm=confirm
  d.page.end()
  await idle(d.page)
}
test('四人从建房、输入房号进入，到记分、结算、结束和历史回看', async t=>{
  const table=await localTable(t)
  const ds=Array.from({length:4},()=>table.device())
  const [a,b,c,d]=ds
  for(const [i,client] of ds.entries()){
    await client.boot()
    await client.page.call('saveprofile',{name:['甲','乙','丙','丁'][i],gender:'private',avatar:''})
    checked(client)
  }
  await a.page.create()
  const code=current(a).code
  const number=current(a).number
  assert.match(number,/^[1-9]\d$/)
  assert.equal(a.page.data.qr,undefined)
  assert.ok(!a.requests.includes('invite'),'开房不再请求二维码')
  a.page.closeSheet()
  await b.join(number)
  await c.join(number)
  await d.join(number)
  await sync(ds)
  const order=ids(ds)
  assert.equal(new Set(order).size,4)
  assert.equal(new Set(ds.map(client=>client.page.profile.token)).size,4)
  for(const client of ds) assert.deepEqual(plain(current(client).seats.map(p=>p.id)),order)
  await table.legacyTea(a,'2')
  await table.legacyTea(b,'8')
  await table.legacyTea(c,'8')
  table.advance(140_000)
  await b.pay(order[3],'4')
  table.advance(140_001)
  await c.pay(order[3],'8')
  await sync(ds)
  for(const client of ds){
    checked(client)
    const room=current(client)
    assert.equal(room.tea,1800)
    assert.deepEqual(plain(room.seats.map(p=>p.points)),[-200,-1200,-1600,1200])
    assert.deepEqual(plain(room.seats.map(p=>p.settlementScore)),['0','-4','-8','+12'])
    assert.deepEqual(plain(room.seats.map(p=>p.settlementTone)),['scoreZero','scoreNegative','scoreNegative','scorePositive'])
    assert.equal(room.handCount,3,'旧茶水后另起一把，超过140秒再次分把')
    client.page.filterTea(toggle(true))
    assert.deepEqual(plain(current(client).hands.map(h=>h.number)),[])
    client.page.filterTea(toggle(false))
  }
  a.storage.set('score985-show-settlement',false)
  await b.page.home()
  assert.equal(b.page.data.resume,number)
  await b.page.resume()
  const replacement=table.device(a.storage)
  await replacement.boot()
  assert.deepEqual(plain(current(replacement).seats.map(p=>p.settlementScore)),['0','-4','-8','+12'])
  assert.equal(current(replacement).code,code)
  await end(d,false)
  assert.equal(current(d).closed,false)
  await end(d)
  await sync(ds)
  for(const [i,client] of ds.entries()){
    assert.equal(current(client).closed,true)
    await client.page.home()
    await client.page.openSheet(event({sheet:'history'}))
    assert.equal(client.page.data.history[0].points,[0,-400,-800,1200][i])
    await client.page.past(event({code}))
    assert.equal(current(client).handCount,3)
    assert.equal(current(client).closed,true)
  }
})
test('兼容旧版房间人数、锁房、重复加入、最后一个座位并发加入',async t=>{
  const table=await localTable(t), [a,b,c,d]=Array.from({length:4},()=>table.device())
  await Promise.all([a,b,c,d].map(x=>x.boot()))
  await a.page.create(); a.page.closeSheet()
  const code=current(a).code
  const settings=(capacity,locked)=>a.page.call('settings',{code,capacity,locked})
  await settings(2,true)
  await b.join(code);assert.match(b.page.data.error,/锁/)
  await settings(2,false)
  await Promise.all([b.join(code),c.join(code)])
  assert.equal([b,c].filter(x=>x.page.data.error.includes('满')).length,1)
  await settings(4,false)
  await Promise.all([b.join(code),c.join(code),d.join(code)])
  await assert.rejects(settings(2,false),/当前在桌人数/)
  await sync([a,b,c,d])
  assert.equal(current(a).seats.length,4)
})
test('四人同时记分，零分与非法精度校验，同一请求重试及冲突',async t=>{
  const table=await localTable(t), ds=await table.four(), order=ids(ds)
  await Promise.all(ds.map((x,i)=>x.pay(order[(i+1)%4],'1.01')))
  await sync(ds)
  ds.forEach(x=>{
    checked(x)
    assert.equal(x.page.lastSnapshot.entries.length,4)
    assert.ok(current(x).seats.every(p=>p.points===0))
  })
  const a=ds[0]
  for(const amount of ['0','-2','1.001','10000000']) {
    await a.pay(order[1],amount);assert.ok(a.page.data.error)
  }
  const payload={code:current(a).code, key:randomUUID(), to:order[2],amount:'0.01'}
  const pair=await Promise.all([a.page.call('transfer',payload),a.page.call('transfer',payload)])
  for(const r of pair)assert.equal(r.entries.length,5)
  await assert.rejects(a.page.call('transfer',{...payload,amount:'2'}),e=>e.status===409)
})
test('旧茶水禁止再次手动退款，只有退款的历史把仍属未交；分配尾差到 0.01',async t=>{
  const table=await localTable(t), ds=await table.four(), [a,b,c,d]=ds
  for(const client of [a,b,c]) await client.pay(d.page.profile.id,'0.05')
  await table.legacyTea(a,'0.02')
  await sync(ds)
  assert.deepEqual(plain(current(a).seats.map(p=>p.settlementScore)),['-0.06','-0.04','-0.05','+0.15'])
  table.advance(140_001)
  for(const client of [a,b])await assert.rejects(client.page.call('transfer',{
    code:current(a).code,to:'tea',mode:'refund',amount:'0.02',key:randomUUID()}),/每把流水/)
  await table.legacyTea(a,'0.02','refund')
  await sync(ds)
  assert.equal(current(c).tea,0)
  c.page.filterTea(toggle(true))
  assert.deepEqual(plain(current(c).hands.map(h=>h.number)),[2])
})
test('开房响应丢失重试；记分发出前断网、已入库后丢回包、重开客户端与服务端重启',async t=>{
  const table=await localTable(t), a=table.device(), b=table.device()
  await a.boot();await b.boot()
  a.fail('create','after');await a.page.create()
  assert.ok(a.page.data.error)
  await a.page.create();checked(a)
  const code=current(a).code
  a.page.closeSheet()
  await b.join(code)
  await a.page.refresh()
  a.fail('transfer','before')
  await a.pay(b.page.profile.id,'12');assert.equal(a.page.data.pending,true)
  const replacement=table.device(a.storage);await replacement.boot()
  assert.equal(replacement.page.data.pending,true)
  await replacement.page.send(event({mode:'give'}));checked(replacement)
  replacement.fail('transfer','after')
  await replacement.pay(b.page.profile.id,'1')
  await replacement.page.refresh()
  assert.equal(replacement.page.data.pending,false)
  await table.restart()
  await b.page.refresh()
  assert.equal(b.page.lastSnapshot.entries.length,2)
  assert.equal(current(b).seats.find(p=>p.isMe).points,1300)
})
test('空房间自动结束，轮询和读取不延长 1 小时期限，历史不计空房',async t=>{
  const table=await localTable(t), ds=await table.four()
  table.advance(60*60000-1);await sync(ds)
  assert.ok(ds.every(x=>!current(x).closed))
  table.advance(1);await sync(ds)
  assert.ok(ds.every(x=>current(x).closed))
  await ds[0].page.home()
  assert.equal(ds[0].page.data.history.length,0)
})
test('一次拉取失败后恢复网络，错误提示应自动消失',async t=>{
  const table=await localTable(t), [a]=await table.four()
  a.fail('state','before');await a.page.refresh();assert.ok(a.page.data.error || a.page.data.syncError)
  await a.page.refresh();checked(a)
})
test('从未送达的记分遇到他人关房，应明确提示没有入账',async t=>{
  const table=await localTable(t), [a,b]=await table.four()
  a.fail('transfer','before');await a.pay(b.page.profile.id,'7')
  await end(b);await a.page.refresh()
  assert.equal(current(a).closed,true)
  assert.equal(a.page.lastSnapshot.entries.length,0)
  assert.match(a.page.data.error,/未记入|未入账/)
})
test('冷启动恢复失效房号后仍能开房',async t=>{
  const table=await localTable(t), a=table.device()
  await a.boot()
  a.storage.set('score985-cloud-code-v1','000000')
  const restored=table.device(a.storage);await restored.boot()
  assert.equal(a.storage.has('score985-cloud-code-v1'),false)
  await restored.page.create();checked(restored)
})
test('冷启动第一次断网，恢复后点加入即可正常进桌',async t=>{
  const table=await localTable(t), a=table.device(), b=table.device()
  await a.boot();await a.page.create()
  b.fail('login','before');await b.boot()
  assert.ok(b.page.data.error)
  await b.join(current(a).code)
  checked(b);assert.equal(current(b).seats.length,2)
})
test('输入房间号校验，页面事件都有对应处理函数',async t=>{
  const table=await localTable(t), a=table.device()
  const xml=await readFile(new URL('../miniprogram/pages/table/table.wxml',import.meta.url),'utf8')
  for(const [,handler] of xml.matchAll(/bind\w+="(\w+)"/g))assert.equal(typeof a.page[handler],'function',handler)
  await a.boot()
  assert.doesNotMatch(xml,/扫码|二维码|bindtap="scan"/)
  await a.join('123');assert.match(a.page.data.error,/两位/)
})
test('冷启动时旧房已结束：已落库和未送达的待确认记分分别核对', async t=>{
  const table=await localTable(t), [a,b,c]=await table.four()
  a.fail('transfer','before');await a.pay(c.page.profile.id,'2')
  b.fail('transfer','after');await b.pay(c.page.profile.id,'3')
  await end(c)
  for(const [device,committed] of [[a,false],[b,true]]) {
    const restored=table.device(device.storage)
    await restored.boot()
    assert.equal(device.storage.has('score985-cloud-transfer-v1'),false)
    if(!committed) assert.match(restored.page.data.error,/未记入|未入账/)
    else { checked(restored); assert.equal(restored.page.data.history[0].points,-300) }
  }
})
test('旧分享链接不会打断待确认记分，处理后仍需手输房号',async t=>{
  const table=await localTable(t), [a,b,c]=await table.four()
  const original=current(a).code
  a.fail('transfer','before');await a.pay(b.page.profile.id,'1')
  await c.page.home();await c.page.create()
  const invited=current(c).code
  const restored=table.device(a.storage);await restored.boot({room:invited})
  assert.equal(current(restored)?.code,original)
  assert.equal(restored.page.data.pending,true)
  await restored.page.send(event({mode:'give'}))
  assert.equal(restored.page.lastSnapshot.entries.length,1)
  await restored.page.home()
  assert.equal(restored.page.data.codeInput,'')
  assert.equal(restored.page.data.sheet,'')
  await restored.join(current(c).number);checked(restored)
  assert.equal(current(restored).code,invited)
})
test('开房回包丢失且房间已经超时：恢复时不弹出已关闭房间的房号',async t=>{
  const table=await localTable(t), a=table.device();await a.boot()
  a.fail('create','after');await a.page.create()
  table.advance(60*60000)
  await a.page.create()
  assert.equal(current(a).closed,true)
  assert.notEqual(a.page.data.sheet,'roomNumber')
  await a.page.home();await a.page.create();assert.equal(current(a).closed,false)
})
test('滞后的房间快照不能覆盖已经确认的记分',async t=>{
  const table=await localTable(t), [a,b]=await table.four()
  let release
  a.faults.push({action:'state', hold:new Promise(resolve=>{release=resolve})})
  const refresh=a.page.refresh()
  try {await a.pay(b.page.profile.id,'9')} finally {release();await refresh}
  assert.equal(current(a).seats.find(p=>p.isMe).points,-900)
})
test('本人缓存身份失效后，同一会话能恢复并重新加入', async t=>{
  const table=await localTable(t), [a,b]=await table.four()
  const old=current(a).code
  a.storage.set('score985-cloud-profile-v1',{...a.page.profile,token:'expired-test-session'})
  const restored=table.device(a.storage);await restored.boot()
  checked(restored)
  assert.equal(restored.page.profile.id,a.page.profile.id)
  await restored.join(old);checked(restored)
  assert.ok(current(restored).seats.some(p=>p.isMe))
  assert.equal(current(b).code,old)
})
test('恢复待确认记分时短暂断网，手输另一房号先核对旧账再恢复输入',async t=>{
  const table=await localTable(t), [a,b,c]=await table.four()
  const old=current(a).code
  a.fail('transfer','before');await a.pay(b.page.profile.id,'11')
  await c.page.home();await c.page.create()
  const other=current(c).number
  const restored=table.device(a.storage);restored.fail('state','before');await restored.boot()
  await restored.join(other)
  assert.equal(current(restored)?.code,old)
  assert.equal(restored.page.data.pending,true)
  await restored.page.send(event({mode:'give'}));await restored.page.home()
  assert.equal(restored.page.data.codeInput,other)
  await restored.page.join()
  assert.equal(current(restored).code,current(c).code)
  await b.page.refresh();assert.equal(current(b).seats.find(p=>p.isMe).points,1100)
})
test('手输待核对的同一房号，核对后不再弹加入框',async t=>{
  const table=await localTable(t), [a,b]=await table.four()
  a.fail('transfer','before');await a.pay(b.page.profile.id,'11')
  const restored=table.device(a.storage);restored.fail('state','before');await restored.boot()
  await restored.join(current(a).number)
  assert.equal(current(restored)?.code,current(a).code)
  assert.equal(restored.page.data.pending,true)
  await restored.page.send(event({mode:'give'}));await restored.page.home()
  assert.equal(restored.page.data.sheet,'')
})
test('补记回包丢失，重试仍是同一笔补记',async t=>{
  const table=await localTable(t), ds=await table.four(), [a,b]=ds
  await a.pay(b.page.profile.id,'10')
  table.advance(140001)
  await b.page.refresh()
  b.fail('addscore','after')
  b.page.handMenu(event({id:current(b).hands[0].id}))
  b.page.openAddition()
  await b.pay(a.page.profile.id,'2.50')
  assert.equal(b.page.data.pending,true)
  await b.page.send(event({mode:'give'}))
  checked(b)
  await sync(ds)
  for(const client of ds){
    assert.equal(current(client).tea,0)
    assert.equal(client.page.lastSnapshot.entries.length,2)
    assert.equal(current(client).seats.find(p=>p.id===b.page.profile.id).points,750)
    assert.equal(current(client).seats.reduce((sum,p)=>sum+p.points,current(client).tea),0)
  }
})
test('四台前台自动刷新；退到后台不轮询，切回来立即追上', async t=>{
  const table=await localTable(t), ds=await table.four(), [a,b,c,d]=ds
  t.after(()=>ds.forEach(x=>x.page.onUnload()))
  for(const client of ds)client.page.onShow()
  await Promise.all(ds.map(x=>idle(x.page)))
  d.page.onHide()
  const before=d.requests.length
  await a.pay(b.page.profile.id,'3')
  const deadline=Date.now()+6000
  while (Date.now()<deadline && [b,c].some(x=>x.page.lastSnapshot.entries.length===0))await delay(30)
  for(const client of [a,b,c])assert.equal(client.page.lastSnapshot.entries.length,1)
  assert.equal(d.requests.length,before)
  assert.equal(d.page.lastSnapshot.entries.length,0)
  d.page.onShow()
  await idle(d.page)
  assert.equal(d.page.lastSnapshot.entries.length,1)
})
test('历史按人隔离，室外成员不能读取或改分，结束后各设备禁止新流水',async t=>{
  const table=await localTable(t), [a,b,c,d]=await table.four()
  await d.page.home();await d.page.create()
  const privateCode=current(d).code
  await table.legacyTea(d,'2')
  const body={code:privateCode,key:randomUUID(),to:'tea',amount:'1'}
  await assert.rejects(a.page.call('state',body),e=>e.status===403)
  await assert.rejects(a.page.call('transfer',body),e=>e.status===403)
  await end(d)
  await assert.rejects(d.page.call('transfer',body),e=>e.status===409)
  for(const client of [a,b,c]){
    const history=await client.page.call('history')
    assert.equal(history.list.some(r=>r.code===privateCode),false)
  }
})

test('按最后一笔流水续时；入桌、设置、查看和重复提交不续时',async t=>{
  const table=await localTable(t),[a,b]=await table.four()
  const token=a.page.profile.token, code=current(a).code
  const post=(action,body={})=>table.post(action,{code,...body},token)
  const send=(key,to,amount,mode='give')=>post('transfer',{key,to,amount,mode})
  for (const [key,to,amount,mode] of [
    ['last-person-score',b.page.profile.id,'3','give'],
    ['second-score-key',b.page.profile.id,'5','give'],
    ['third-score-key-1',b.page.profile.id,'2','give']
  ]) {
    table.advance(59*60_000)
    assert.equal((await send(key,to,amount,mode)).status,200)
  }
  table.advance(60*60_000-1)
  const guest=table.device();await guest.boot();await guest.join(code)
  assert.equal((await post('settings',{capacity:7,locked:true})).status,200)
  assert.equal((await send('third-score-key-1',b.page.profile.id,'2','give')).data.entries.length,3)
  assert.equal((await post('state')).data.closed,false)
  table.advance(1)
  assert.equal((await send('late-person-score',b.page.profile.id,'1')).status,409)
  const room=(await post('state')).data
  assert.equal(room.closed,true);assert.equal(room.entries.length,3)
})

test('所有人退出后，满一小时由服务端定时关房，无需客户端请求',async t=>{
  const {DatabaseSync}=await import('node:sqlite')
  let dbPath
  const table=await localTable(t,path=>{dbPath=path})
  const a=table.device();await a.boot()
  t.mock.timers.enable({apis:['setTimeout']})
  await a.page.create()
  const code=current(a).code, observer=new DatabaseSync(dbPath,{readOnly:true})
  try{
    const status=()=>observer.prepare('SELECT closed FROM rooms WHERE code=?').get(code).closed
    table.advance(3_599_999);t.mock.timers.tick(3_599_999);assert.equal(status(),0)
    table.advance(1);t.mock.timers.tick(1);assert.equal(status(),1)
  }finally{observer.close()}
})

test('重启按老房间的最后流水恢复计时，旧设置时间不能延后关房',async t=>{
  const {DatabaseSync}=await import('node:sqlite')
  let dbPath
  const table=await localTable(t,path=>{dbPath=path}),[a,b]=await table.four()
  await a.pay(b.page.profile.id,'2')
  const code=current(a).code
  const legacy=new DatabaseSync(dbPath)
  legacy.prepare('UPDATE rooms SET active_at=active_at+? WHERE code=?').run(45*60_000,code)
  legacy.close()
  table.advance(60*60_000)
  await table.restart()
  const read=new DatabaseSync(dbPath,{readOnly:true})
  try { assert.equal(read.prepare('SELECT closed FROM rooms WHERE code=?').get(code).closed,1) }
  finally {read.close()}
  assert.equal((await a.page.call('history')).list[0].points,-200)
})

test('920封顶边界、多个输家、茶水补零和百分位尾差',()=>{
  const cases=[
    {points:[92000,0,-92000,0],tea:0,result:['+920','0','-920','0']},
    {points:[92001,0,-92001,0],tea:0,result:['+920','0','-920','0']},
    {points:[90000,-93000,-1000,0],tea:4000,result:['+900','-900','0','0']},
    {points:[180000,120000,-200000,-100000],tea:0,result:['+1104','+736','-920','-920']},
    {points:[40000,40000,40000,-120000],tea:0,result:['+306.67','+306.67','+306.66','-920']},
    {points:[20000,40000,60000,-120000],tea:0,result:['+153.33','+306.67','+460','-920']},
    {points:[0,0,-150000,0],tea:150000,result:['0','0','0','0']}
  ]
  for(const {points,tea,result} of cases) {
    const seats=points.map(points=>({points}))
    assert.deepEqual(settlementScores(seats,tea),result.map(value=>Math.round(Number(value)*100)))
    assert.deepEqual(seats.map(s=>s.points),points)
  }
})

test('快捷茶水归原把，并发和重试只扣一次',async t=>{
  const table=await localTable(t), [a,b,c]=await table.four()
  await a.pay(b.page.profile.id,'10')
  await c.pay(a.page.profile.id,'20')
  const id=current(a).hands[0].id, code=current(a).code
  const request={code,to:'tea',amount:'1',key:randomUUID(),handId:id}
  const pay=(device,body=request)=>device.page.call('quicktea',body)
  table.advance(140000)
  table.advance(1)
  await b.pay(a.page.profile.id,'3')
  const second=current(b).hands[0].id
  table.advance(100000)
  const other={...request,key:randomUUID()}
  const both=await Promise.allSettled([pay(a),pay(b,other)])
  assert.equal(both.filter(x=>x.status==='fulfilled').length,1)
  assert.match(both.find(x=>x.status==='rejected').reason.message,/已交过茶水/)
  const aWon=both[0].status==='fulfilled', payer=aWon?a:b, body=aWon?request:other
  await table.restart()
  assert.equal((await pay(payer,body)).tea,100)
  await assert.rejects(pay(payer,{...body,handId:second}),/重新发起/)
  await sync([a,b,c])
  assert.deepEqual(plain(current(a).hands.map(h=>[h.id,h.teaPaid])),[[second,false],[id,true]])
  assert.equal(current(a).seats.find(s=>s.id===payer.page.profile.id).points,aWon?1200:600)
  table.advance(40001)
  await a.pay(b.page.profile.id,'2')
  assert.equal(current(a).handCount,3)
  a.page.filterTea(toggle(true))
  assert.deepEqual(plain(current(a).hands.map(h=>h.number)),[])
})

test('本人快捷交茶水按多家给分合计向下取整，退款不计，过期金额和重复请求不多扣',async t=>{
  const table=await localTable(t),[winner,b,c]=await table.four()
  const me=winner.page.profile.id
  await b.pay(me,'9.99'); await winner.page.refresh()
  const {id}=current(winner).hands[0], code=current(winner).code
  const body={code,handId:id,key:randomUUID(),mode:'quick',to:'tea',amount:'1'}
  const pay=(device,amount)=>device.page.call('quicktea',{...body,amount})
  await assert.rejects(pay(winner,'1'),/不足 10/)
  await c.pay(me,'0.01'); await winner.page.refresh()
  assert.equal(current(winner).hands[0].summaries[0].quickTea,1)
  await b.pay(me,'28')
  await assert.rejects(pay(winner,'1'),/净赢分已更新/)
  await assert.rejects(pay(b,'3'),/不足 10/)
  await winner.page.refresh()
  const tap=event({id,amount:'3'})
  winner.fail('quicktea','after')
  await winner.page.quickTea(tap)
  assert.ok(winner.page.data.pending)
  await winner.page.send(event({mode:'give'}))
  assert.equal(current(winner).tea,300)
  assert.equal(current(winner).seats.find(s=>s.id===me).points,3500)
  await assert.rejects(pay(winner,'3'),/已交过/)
  table.advance(140001)
  await table.legacyTea(winner,'3','refund')
  await c.pay(me,'7')
  await winner.page.refresh()
  const next=current(winner).hands[0]
  assert.equal(next.summaries.find(s=>s.id===me).quickTea,0)
  assert.equal(current(winner).handCount,2)
})

test('快捷茶水只按本把牌友间净赢计，收100再分20只交8',async t=>{
  const table=await localTable(t), [me,a,b]=await table.four()
  const [myId,aId,bId]=ids([me,a,b])
  await a.pay(myId,'100')
  await me.page.refresh()
  const {code}=current(me), handId=current(me).hands[0].id
  const body={code,handId,to:'tea',mode:'quick',key:randomUUID()}
  await me.pay(bId,'20')
  const groups=current(me).hands[0].summaries
  assert.deepEqual(plain(groups.map(g=>[g.id,g.total,g.lines.map(l=>[l.sender,l.recipient,l.score])])),
    [[myId,'+80',[[aId,myId,'100'],[myId,bId,'20']]],[bId,'+20',[[myId,bId,'20']]]])
  const quote=await me.page.call('state',{code})
  assert.equal(quote.quickTea[handId][myId],8)
  assert.equal(quote.quickTea[handId][aId],0)
  await assert.rejects(me.page.call('quicktea',{...body,amount:'10'}),/已更新/)
  const paid=await me.page.call('quicktea',{...body,amount:'8'})
  me.page.showRoom(paid)
  const mine=current(me).hands[0].summaries[0]
  assert.deepEqual([mine.total,mine.feeLabel,mine.actual],['+80','已交 8 分','72'])
  assert.equal(mine.lines[2].recipient,'tea')
  assert.equal(paid.tea,800)
  assert.equal(paid.seats.find(s=>s.id===myId).points,7200)
  table.advance(quote.handGapMs+1)
  await b.pay(myId,'19.99')
  await me.pay(aId,'10')
  const next=await me.page.call('state',{code})
  assert.notEqual(next.entries[0].handId,handId)
  assert.equal(next.quickTea[next.entries[0].handId][myId],0)
})

test('全桌净赢均不足 10 分才免交茶水，同把追加到 10 分后恢复未交提醒',async t=>{
  const table=await localTable(t), [me,a,b,c]=await table.four()
  const [myId,,bId]=ids([me,a,b])
  await a.pay(myId,'5')
  await me.page.refresh()
  const latest=()=>current(me).hands[0]
  assert.equal(latest().teaExempt,true)
  assert.equal(latest().teaPaid,false)
  me.page.filterTea(toggle(true))
  assert.equal(current(me).hands.length,0)
  // Two winners, 9.99 and 5. Neither owes tea even though their total exceeds 10.
  await c.pay(bId,'9.99')
  await me.page.refresh()
  assert.equal(current(me).hands.length,0)
  await c.pay(bId,'0.01')
  await me.page.refresh()
  assert.equal(latest().teaExempt,false)
  assert.equal(latest().teaPaid,false)
  assert.equal(latest().summaries.find(g=>g.id===bId).total,'+10')
  await b.pay(myId,'1')
  await me.page.refresh()
  assert.equal(current(me).hands.length,0)
})

test('一人交水即从异常列表消失，第二位胡牌人可长按手动确认，取消不扣分',async t=>{
  const table=await localTable(t),[me,a,b]=await table.four()
  const [myId,,bId]=ids([me,a,b])
  await a.pay(myId,'100');await me.pay(bId,'20')
  me.page.filterTea(toggle(true))
  const {id}=current(me).hands[0]
  await me.page.quickTea(event({id,amount:8}))
  assert.equal(current(me).hands.length,0)
  await b.page.refresh()
  b.page.editLine(event({id:b.page.lastSnapshot.entries[0].id,hand:id}))
  assert.equal(b.page.data.correction.extraTea,2)
  b.page.extraTea()
  assert.equal(b.page.data.sheet,'teaConfirm')
  assert.deepEqual(plain(b.page.data.teaPreview),{id,number:1,net:'+20',amount:2,actual:'18'})
  b.page.closeSheet()
  await b.page.confirmExtraTea()
  assert.equal(current(b).tea,800)
  b.page.showHandMenu(id)
  b.page.extraTea()
  await Promise.all([b.page.confirmExtraTea(),b.page.confirmExtraTea()])
  assert.equal(b.requests.filter(r=>r==='supplementtea').length,1)
  assert.equal(b.page.data.sheet,'')
  assert.equal(current(b).tea,1000)
  assert.equal(current(b).hands[0].extraTea,0)
})

test('确认期间净赢有变化，即便应交茶水整分没变，也先更新实得再确认',async t=>{
  const table=await localTable(t),[a,b,c]=await table.four()
  await a.pay(b.page.profile.id,'20');await a.pay(c.page.profile.id,'17.95')
  const {code,hands:[{id}]}=current(a)
  await b.page.refresh()
  await b.page.quickTea(event({id,amount:2}))
  await c.page.refresh()
  c.page.showHandMenu(id);c.page.extraTea()
  assert.equal(c.page.data.teaPreview.actual,'16.95')
  await a.page.call('addscore',{code,handId:id,to:c.page.profile.id,key:randomUUID(),amount:'0.1'})
  await c.page.refresh()
  await c.page.confirmExtraTea()
  assert.equal(c.page.data.sheet,'teaConfirm')
  assert.equal(c.page.data.teaPreview.actual,'17.05')
  assert.match(c.page.data.error,/重新|再确认/)
  assert.ok(!c.requests.includes('supplementtea'))
  await c.page.confirmExtraTea()
  assert.equal(current(c).tea,300)
  assert.equal(current(c).hands[0].summaries.find(s=>s.isMe).actual,'17.05')
})

test('旧把补记后自动补扣，只扣一次，旧版补足入口不能再提交',async t=>{
  const table=await localTable(t),[payer,other]=await table.four()
  await other.pay(payer.page.profile.id,'100')
  await payer.page.refresh()
  const {code,hands}=current(payer), handId=hands[0].id
  await payer.page.quickTea(event({id:handId,amount:10}))
  table.advance(140001)
  await other.pay(payer.page.profile.id,'20')
  const request={code,handId,to:payer.page.profile.id,key:randomUUID(),amount:'20'}
  const results=await Promise.all([1,2].map(()=>other.page.call('addscore',request)))
  for(const snap of results)assert.equal(snap.tea,1200)
  await assert.rejects(payer.page.call('supplementtea',{code,handId,key:randomUUID(),to:'tea',amount:'2',mode:'topup'}),/每把流水/)
  payer.page.showRoom(results[0],true)
  assert.deepEqual(Array.from(current(payer).hands,h=>h.number),[2])
  assert.match(current(payer).archive[0].effects[0].label,/补扣茶水 2 分/)
})

test('旧版已绑定的茶水记录迁移后保留归属和原有付款方式',async t=>{
  const {DatabaseSync}=await import('node:sqlite')
  let path
  await localTable(t,file=>{
    path=file
    const db=new DatabaseSync(file)
    try {
      db.exec("CREATE TABLE tea_supplements(code TEXT,hand_id TEXT,entry_key TEXT,quick INTEGER DEFAULT 0,PRIMARY KEY(code,hand_id),UNIQUE(code,entry_key)); INSERT INTO tea_supplements VALUES('room','hand','first',1)")
    } finally {db.close()}
  })
  const db=new DatabaseSync(path)
  try {
    assert.deepEqual({...db.prepare("SELECT hand_id,quick,topup FROM tea_supplements WHERE entry_key='first'").get()},{hand_id:'hand',quick:1,topup:0})
    assert.throws(()=>db.exec("INSERT INTO tea_supplements(code,hand_id,entry_key,quick,topup) VALUES('room','hand','manual',0,0)"),/UNIQUE/)
    db.exec("INSERT INTO tea_supplements(code,hand_id,entry_key,quick,topup) VALUES('room','hand','delta',0,1)")
  } finally {db.close()}
})

test('解封目标按茶水补零后实亏计算，尾差按座次分，本人行跟随茶水实时更新',async t=>{
  const table=await localTable(t), [a,b,c,d]=await table.four()
  const target=d.page.profile.id
  await a.pay(target,'1200')
  await b.pay(target,'1000')
  await c.pay(target,'3')
  await table.legacyTea(d,'163.01')
  await a.page.refresh()
  const targets=()=>plain(current(a).seats.map(s=>s.uncapWin))
  // 先补足 3 分，再分别补 80.01 和 80 分。-1119.99 需 200，-920 需 1。
  assert.deepEqual(targets(),[200,1,0,0])
  const self=()=>current(a).seats.find(s=>s.isMe)
  assert.equal(self().uncapWin,200)
  await table.legacyTea(d,'0.01','refund')
  await a.page.refresh()
  assert.equal(self().uncapWin,201)
  await d.pay(a.page.profile.id,'200')
  await a.page.refresh()
  assert.equal(self().uncapWin,1)
  await d.pay(a.page.profile.id,'0.01')
  await a.page.refresh()
  assert.equal(self().uncapWin,0)
  assert.equal(self().settlementScore,'-919.99')
  assert.deepEqual(targets(),[0,1,0,0])
})

test('旧设备曾开启隐藏本人，重新进房仍显示全部在桌成员和本人分数',async t=>{
  const table=await localTable(t),[a,b]=await table.four()
  await a.pay(b.page.profile.id,'1200')
  a.storage.set('score985-opponents-only',true)
  const restored=table.device(a.storage)
  await restored.boot()
  const seats=current(restored).seats
  assert.equal(seats.length,4)
  assert.equal(seats.filter(s=>s.isMe).length,1)
  assert.equal(seats.find(s=>s.isMe).settlementScore,'-920')
})
