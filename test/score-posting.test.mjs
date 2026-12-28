import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import vm from 'node:vm'
import {event,idle,localTable} from './local-room.mjs'
import {compiler,mini} from './wechat-page.mjs'

const options={skip:existsSync(compiler)?false:'未安装微信开发者工具编译器'}
const transfer='score985-cloud-transfer-v1'
const id=d=>d.page.profile.id
const text=node=>typeof node==='string'?node:(node.children||[]).map(text).join('')
function nodes(node,match){
  const hits=match(node.attr||{})?[node]:[]
  for(const child of node.children||[])hits.push(...nodes(child,match))
  return hits
}
const byClass=(ui,cls)=>nodes(ui,attr=>attr.class?.split(/\s+/).includes(cls))
const sendButton=ui=>nodes(ui,attr=>attr.bindtap==='send')[0]
const highlights=ui=>byClass(ui,'postedLine').map(row=>row.attr['data-id'])
const transfers=d=>d.requests.filter(action=>action==='transfer').length

function render(page){
  const template='pages/table/table.wxml',context={window:{},console}
  vm.runInNewContext(execFileSync(compiler,[template],{cwd:mini,encoding:'utf8'}),context)
  const draw=context.$gwx(template)
  return ()=>draw(page.data)
}

async function players(t){
  const table=await localTable(t)
  t.mock.timers.enable({apis:['setTimeout']})
  const devices=await table.four()
  return {table,devices,draw:render(devices[0].page)}
}

async function whileSending(device,action,start,check){
  const gate=Promise.withResolvers()
  device.faults.push({action,hold:gate.promise})
  const payment=start()
  try {
    await new Promise(setImmediate)
    assert.equal(device.requests.at(-1),action)
    await check()
  } finally {
    gate.resolve()
    await payment
  }
}

function assertChecking(ui){
  assert.match(text(ui),/结果待确认/)
  assert.match(text(ui),/正在核对/)
  assert.doesNotMatch(text(ui),/重试/)
  assert.deepEqual(highlights(ui),[])
  assert.equal(byClass(ui,'postedNotice').length,0)
}

test('记分请求等待回包时显示记分中，不出现重试，重复点按不会多记一笔',options,async t=>{
  const {devices:[a,b],draw}=await players(t)
  await whileSending(a,'transfer',()=>a.pay(id(b),'26'),async()=>{
    const ui=draw(),button=sendButton(ui)
    assert.doesNotMatch(text(ui),/重试|结果待确认/)
    assert.match(text(button),/记分中/)
    assert.ok(button.attr.disabled)
    assert.equal(byClass(ui,'postedNotice').length,0)
    await a.page.send(event({mode:'give'}))
    await a.page.refresh()
  })
  assert.equal(transfers(a),1)
  await b.page.refresh()
  assert.equal(b.page.lastSnapshot.entries.length,1)
  assert.deepEqual(highlights(draw()),[b.page.lastSnapshot.entries[0].id])
  assert.deepEqual(highlights(render(b.page)()),[])
})

test('未送达时先核对，再按原收分人、金额和流水号重试，后续记分另算',options,async t=>{
  const {devices:[a,b,c],draw}=await players(t)
  a.fail('transfer','before')
  await a.pay(id(b),'12.50')
  const {key}=a.storage.get(transfer)
  assertChecking(draw())
  await b.page.refresh()
  assert.equal(b.page.lastSnapshot.entries.length,0)
  await a.page.refresh()
  const retry=sendButton(draw())
  assert.match(text(retry),/重试这笔/)
  assert.ok(!retry.attr.disabled)
  assert.equal(a.page.data.amount,'12.50')
  assert.equal(a.page.data.selected,id(b))
  assert.equal(transfers(a),1)
  await whileSending(a,'transfer',()=>a.page.send(event({mode:'give'})),async()=>{
    assert.match(text(sendButton(draw())),/记分中/)
    assert.doesNotMatch(text(draw()),/重试/)
    assert.equal(a.storage.get(transfer).key,key)
  })
  assert.equal(transfers(a),2)
  assert.equal(a.storage.has(transfer),false)
  assert.deepEqual(highlights(draw()),[key])
  await a.pay(id(c),'3')
  await b.page.refresh()
  const entries=b.page.lastSnapshot.entries
  assert.deepEqual(entries.map(e=>[e.sender,e.recipient,e.value]),[[id(a),id(c),300],[id(a),id(b),1250]])
  assert.equal(entries[1].id,key)
  assert.deepEqual(highlights(draw()),[entries[0].id])
})

test('回包丢失时，同人同额的旧账和他人的新账都不能冒充本笔，核实后不重发',options,async t=>{
  const {devices:[a,b,c],draw}=await players(t)
  await a.pay(id(b),'26')
  t.mock.timers.tick(4000)
  a.fail('transfer','after')
  await a.pay(id(b),'26')
  const {key}=a.storage.get(transfer)
  assertChecking(draw())
  await c.pay(id(b),'26')
  a.fail('state','before')
  await a.page.refresh()
  const offline=draw()
  assert.match(text(sendButton(offline)),/重新核对/)
  assert.doesNotMatch(text(offline),/重试/)
  assert.equal(a.storage.get(transfer).key,key)
  await a.page.send(event({mode:'give'}))
  const ui=draw()
  assert.equal(sendButton(ui),undefined)
  assert.doesNotMatch(text(ui),/重试|结果待确认|正在核对/)
  assert.deepEqual(highlights(ui),[key])
  const notice=text(byClass(ui,'postedNotice')[0])
  assert.match(notice,/第\s*1\s*把/)
  assert.ok(notice.includes(a.page.data.room.seats.find(s=>s.id===id(b)).displayName))
  assert.match(notice,/26\s*分/)
  assert.equal(a.storage.has(transfer),false)
  assert.equal(transfers(a),2)
  await b.page.refresh()
  const entries=b.page.lastSnapshot.entries
  assert.deepEqual(entries.map(e=>[e.sender,e.recipient,e.value]),[
    [id(c),id(b),2600],[id(a),id(b),2600],[id(a),id(b),2600]])
  assert.equal(entries[1].id,key)
})

test('第四笔也能看到高亮，旧计时不清掉新反馈，反馈消失后刷新不会重亮',options,async t=>{
  const {devices:[a,b,c],draw}=await players(t)
  for(const amount of ['1','2','3'])await c.pay(id(b),amount)
  await a.pay(id(b),'4')
  const first=a.page.lastSnapshot.entries[0].id
  assert.deepEqual(highlights(draw()),[first])
  t.mock.timers.tick(2000)
  await a.pay(id(b),'5')
  const second=a.page.lastSnapshot.entries[0].id
  t.mock.timers.tick(1200)
  await a.page.refresh()
  assert.deepEqual(highlights(draw()),[second])
  t.mock.timers.tick(2000)
  assert.deepEqual(highlights(draw()),[])
  assert.equal(byClass(draw(),'postedNotice').length,0)
  await a.page.refresh()
  assert.deepEqual(highlights(draw()),[])
  assert.equal(a.page.lastSnapshot.entries.length,5)
})

test('补记丢回包后迟到的再次点击只核对原把，不重发或标到新一把',options,async t=>{
  const {table,devices:[a,b,c],draw}=await players(t)
  await c.pay(id(b),'20')
  const hand=c.page.data.room.hands[0].id
  table.advance(140001)
  await c.pay(id(b),'20')
  await a.page.refresh()
  a.page.handMenu(event({id:hand}))
  a.page.openAddition()
  a.fail('addscore','after')
  await a.pay(id(b),'20')
  const {key}=a.storage.get(transfer)
  assertChecking(draw())
  await a.page.send(event({mode:'give'}))
  assert.equal(a.requests.filter(action=>action==='addscore').length,1)
  const ui=draw()
  assert.deepEqual(highlights(ui),[key])
  assert.equal(byClass(ui,'postedLine')[0].attr['data-hand'],hand)
  assert.match(text(byClass(ui,'postedNotice')[0]),/第\s*1\s*把/)
  await b.page.refresh()
  assert.deepEqual(b.page.lastSnapshot.entries.filter(e=>e.late).map(e=>[e.id,e.handId]),[[key,hand]])
})

test('报销提交中也不提示重试，核实后仍进入明细，不标亮普通流水',options,async t=>{
  const {devices:[a,b,c],draw}=await players(t)
  await c.pay(id(b),'20')
  await a.page.refresh()
  a.page.openSheet(event({sheet:'expense'}))
  a.page.input({...event({field:'amount'}),detail:{value:'20'}})
  await whileSending(a,'expense',()=>a.page.send(event({mode:'expense'})),()=>{
    const button=sendButton(draw())
    assert.ok(button.attr.disabled)
    assert.doesNotMatch(text(button),/重试/)
  })
  assert.equal(a.page.data.sheet,'bill')
  assert.equal(a.page.lastSnapshot.expenses.length,1)
  assert.deepEqual(highlights(draw()),[a.page.lastSnapshot.expenses[0].id])
  a.page.closeSheet()
  assert.deepEqual(highlights(draw()),[])
  assert.equal(byClass(draw(),'sourceLine').length,1)
})

test('重开时两人给同一人同额记分，一人未送达、一人只丢回包，各自恢复原笔',async t=>{
  const table=await localTable(t)
  t.mock.timers.enable({apis:['setTimeout']})
  const [a,b,c]=await table.four()
  a.fail('transfer','before')
  b.fail('transfer','after')
  await a.pay(id(c),'8')
  await b.pay(id(c),'8')
  const [missing,recorded]=[a,b].map(d=>d.storage.get(transfer).key)
  a.page.onUnload()
  b.page.onUnload()
  const x=table.device(a.storage),y=table.device(b.storage)
  await x.boot()
  await y.boot()
  assert.ok(x.page.data.pending)
  assert.ok(!x.page.data.posted)
  assert.equal(y.page.data.pending,false)
  assert.equal(y.page.data.posted?.id,recorded)
  assert.deepEqual([transfers(x),transfers(y)],[0,0])
  await x.page.send(event({mode:'give'}))
  assert.equal(x.page.data.posted?.id,missing)
  assert.deepEqual([transfers(x),transfers(y)],[1,0])
  await c.page.refresh()
  assert.deepEqual(c.page.lastSnapshot.entries.map(e=>[e.id,e.sender,e.recipient,e.value]),[
    [missing,id(a),id(c),800],[recorded,id(b),id(c),800]])
})

test('只看异常茶水时保留筛选，点已入账提示里的查看流水才退出筛选并定位到本笔',options,async t=>{
  const {table,devices:[a,b,c],draw}=await players(t)
  await c.pay(id(b),'20')
  await a.page.refresh()
  a.page.filterTea({detail:{value:true}})
  table.advance(140001)
  await a.pay(id(b),'5')
  const key=a.page.lastSnapshot.entries[0].id
  const filtered=draw()
  assert.ok(a.page.data.abnormalTeaOnly)
  assert.equal(byClass(filtered,'flow').length,1)
  assert.deepEqual(highlights(filtered),[])
  const [notice]=byClass(filtered,'postedNotice')
  assert.match(text(notice),/第\s*2\s*把/)
  const [view]=nodes(notice,attr=>attr.bindtap==='viewPosted')
  assert.match(text(view),/查看流水/)
  a.page[view.attr.bindtap]()
  const full=draw()
  assert.equal(a.page.data.abnormalTeaOnly,false)
  assert.equal(byClass(full,'flow').length,2)
  assert.deepEqual(highlights(full),[key])
  const [line]=byClass(full,'postedLine')
  assert.ok(line.attr.id)
  assert.equal(byClass(full,'roomContent')[0].attr.scrollIntoView,line.attr.id)
  assert.equal(nodes(full,attr=>attr.bindtap==='viewPosted').length,0)
  assert.equal(transfers(a),1)
})

test('核对期间散场，留在房内和重开都能看到已入账的原笔及最终结算入口',options,async t=>{
  const {table,devices:[a,b,c],draw}=await players(t)
  a.fail('transfer','after')
  await a.pay(id(c),'13')
  b.fail('transfer','after')
  await b.pay(id(c),'15')
  const [first,second]=[a,b].map(d=>d.storage.get(transfer).key)
  b.page.onUnload()
  await c.page.call('end',{code:c.page.data.room.code})
  await a.page.refresh()
  const restored=table.device(b.storage)
  await restored.boot()
  for(const [device,ui,key] of [[a,draw(),first],[restored,render(restored.page)(),second]]) {
    assert.equal(device.page.data.room?.closed,true)
    assert.equal(device.page.data.sheet,'')
    assert.deepEqual(highlights(ui),[key])
    assert.equal(byClass(ui,'closedResult').length,1)
    assert.equal(device.storage.has(transfer),false)
    assert.equal(device.page.lastSnapshot.entries.length,2)
  }
})

test('这笔收付出现在两组时只亮一次，净赢变化后跟随原流水且不延长提示',options,async t=>{
  const {devices:[a,b,c,d],draw}=await players(t)
  await c.pay(id(a),'15')
  await a.pay(id(b),'10')
  const key=a.page.lastSnapshot.entries[0].id
  assert.equal(byClass(draw(),'sourceLine').filter(n=>n.attr['data-id']===key).length,2)
  assert.deepEqual(highlights(draw()),[key])
  t.mock.timers.tick(2000)
  await b.pay(id(d),'20')
  await a.page.refresh()
  assert.deepEqual(highlights(draw()),[key])
  t.mock.timers.tick(1100)
  assert.deepEqual(highlights(draw()),[])
})

test('高亮期间撤销报销后不继续提示已入账',options,async t=>{
  const {devices:[a],draw}=await players(t)
  a.page.openSheet(event({sheet:'expense'}))
  a.page.setData({amount:'15'})
  await a.page.send(event({mode:'expense'}))
  const entry=a.page.data.room.bill.entries[0]
  assert.match(text(byClass(draw(),'postedNotice')[0]),/报销已入账/)
  a.page.cancelExpense(event({id:entry.id}))
  await idle(a.page)
  assert.ok(a.page.data.room.bill.entries[0].cancelled)
  assert.doesNotMatch(text(draw()),/报销已入账/)
  assert.deepEqual(highlights(draw()),[])
})

test('提交中重开，已卸载页面迟到的回包不能清走新页面的核对凭据',options,async t=>{
  const {table,devices:[a,b]}=await players(t)
  const gate=Promise.withResolvers()
  const call=a.page.call.bind(a.page)
  a.page.call=async (action,body)=>{
    if(action==='transfer')await gate.promise
    return call(action,body)
  }
  const payment=a.pay(id(b),'5')
  const {key}=a.storage.get(transfer)
  a.page.onUnload()
  const current=table.device(a.storage)
  try {
    await current.boot()
    assert.ok(current.page.data.pending)
  } finally {
    gate.resolve()
    await payment
  }
  await current.page.refresh()
  assert.deepEqual(highlights(render(current.page)()),[key])
  assert.ok(!current.page.data.pending)
  assert.equal(current.storage.has(transfer),false)
  assert.equal(current.page.lastSnapshot.entries.length,1)
  assert.equal(transfers(current),0)
})
