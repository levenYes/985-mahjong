import assert from 'node:assert/strict'
import test from 'node:test'
import {localTable} from './local-room.mjs'

test('管理个人战绩：本人范围、重复删除、并发结场、同桌隔离、重启持久化',async t=>{
  const table=await localTable(t)
  const [a,b,c,d]=await table.four()
  const call=(device,action,body={})=>table.post(action,body,device.page.profile.token)
  const history=async device=>(await call(device,'history')).data
  const code=a.page.data.room.code
  await a.pay(b.page.profile.id,'7')
  assert.equal((await call(a,'deletehistory',{code})).status,409)
  await call(a,'end',{code})
  const first=await history(a)
  assert.equal(first.list.length,1)
  assert.equal(typeof first.version,'string')
  assert.equal((await table.post('clearhistory',{version:first.version})).status,401)
  const outsider=table.device();await outsider.boot()
  assert.equal((await call(outsider,'deletehistory',{code})).status,403)
  for(let i=0;i<2;i++){
    const reply=await call(a,'deletehistory',{code,person:b.page.profile.id})
    assert.equal(reply.status,200);assert.equal(reply.data.list.length,0)
  }
  for(const other of [b,c,d]) assert.equal((await history(other)).list[0].code,code)
  await table.restart()
  assert.equal((await history(a)).list.length,0)
  const before=await history(b)
  const next=(await call(a,'create',{key:'personal-history-race'})).data.code
  await call(b,'join',{code:next})
  await call(b,'transfer',{code:next,to:a.page.profile.id,key:'history-score-two',amount:'3'})
  await call(a,'end',{code:next})
  assert.equal((await call(b,'clearhistory',{version:before.version})).status,409)
  const updated=await history(b)
  assert.equal(updated.list.length,2)
  const ongoing=(await call(b,'create',{key:'personal-history-active'})).data.code
  await call(a,'join',{code:ongoing})
  await call(b,'transfer',{code:ongoing,to:a.page.profile.id,key:'personal-history-score',amount:'1'})
  const cleared=await call(b,'clearhistory',{version:updated.version})
  assert.equal(cleared.status,200);assert.equal(cleared.data.list.length,0)
  assert.equal((await history(a)).list[0].code,next)
  assert.equal((await history(c)).list[0].code,code)
  await call(b,'end',{code:ongoing})
  assert.equal((await call(b,'clearhistory',{version:updated.version})).status,409)
  assert.deepEqual((await history(b)).list.map(r=>r.code),[ongoing])
})

test('自动结束与重启后的旧场次按结算分汇总，舍入到零也不计胜场',async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  // Three winners share a capped loss. A tiny positive raw score rounds down to zero.
  for(const [winner,amount] of [[a,'0.01'],[b,'1000'],[c,'1000']]) await d.pay(winner.page.profile.id,amount)
  table.advance(3600000)
  await table.restart()
  const next=(await table.post('create',{key:'history-settled-second'},a.page.profile.token)).data
  await b.join(next.code)
  await b.pay(a.page.profile.id,'3')
  await table.post('end',{code:next.code},a.page.profile.token)
  for(const [player,total,wins,expected] of [[a,'+3',1,['+3','0']],[b,'+457',1,['-3','+460']],[c,'+460',1,['+460']],[d,'-920',0,['-920']]]){
    await player.page.loadHistory()
    assert.deepEqual(Array.from(player.page.data.history,r=>r.score),expected)
    assert.equal(player.page.data.total,total)
    assert.equal(player.page.data.wins,wins)
  }
})

test('战绩分批补充同桌，慢请求不阻塞查分，关闭后迟到数据不会回填',async t=>{
  const table=await localTable(t),[a]=await table.four()
  const page=a.page
  const list=Array.from({length:14},(_,i)=>({code:String(100000+i),number:'28',stamp:Date.UTC(2026,11,13,12)-i*60000,points:i%2?100:-200}))
  const requests=[]
  let release
  const hold=new Promise(resolve=>{release=resolve})
  page.call=async(action,{code}={})=>{
    if(action==='history')return {list,version:'v1'}
    assert.equal(action,'state')
    requests.push(code)
    if(code==='100000')throw Error('离线')
    if(code==='100006')await hold
    return {code,closed:true,seats:[{id:page.profile.id},{id:'b',name:'牌友'+code}],entries:[{handId:1},{handId:1}]}
  }
  await page.home()
  assert.equal(requests.length,0)
  await page.openSheet({currentTarget:{dataset:{sheet:'history'}}})
  await page.historyLoading
  assert.equal(requests.length,6)
  assert.equal(page.data.historyRows[0].score,'-2')
  assert.equal(page.data.historyRows[1].peers,'牌友100001')
  assert.equal(page.data.historyRows[1].handCount,1)
  assert.equal(page.data.historyRows[0].dayTotal,'-7')
  assert.equal(page.data.recentResults.length,12)
  page.moreRecords()
  assert.equal(page.data.historyRows.length,12)
  assert.equal(page.data.busy,false)
  page.closeSheet()
  release()
  await page.historyLoading
  assert.equal(page.data.historyRows.length,0)
  assert.equal(page.data.sheet,'')
  assert.ok(requests.length<=8)
})

test('线下战绩只查北京时间含今天15日，边界整场保留，旧房号与请求重放不可回读',async t=>{
  const table=await localTable(t),[a,b]=await table.four()
  const day=86400000
  const call=(action,body={})=>a.page.call(action,body)
  table.advance(6*3600000-1) // 初始时间为北京时间 1 月 1 日 18 点
  const createKey='ledger-expiry-first-room'
  const {code:old}=await call('create',{key:createKey})
  await b.join(old)
  const transfer={code:old,to:b.page.profile.id,amount:'7',key:'ledger-expiry-transfer'}
  await call('transfer',transfer)
  await call('end',{code:old})
  const {code}=await call('create',{key:'ledger-expiry-second-room'})
  await b.join(code)
  await call('transfer',{...transfer,code,amount:'4'})
  table.advance(1)
  await call('end',{code}) // 1 月 2 日 00:00，保留上一日的流水
  table.advance(14*day-1)
  const before=await call('history')
  assert.deepEqual(before.list.map(r=>r.code),[code,old])
  assert.equal(before.historyExpiry,before.serverTime+1)
  table.advance(1) // 1 月 16 日，最早可查 1 月 2 日
  const after=await call('history',{since:0})
  assert.deepEqual(after.list.map(r=>r.code),[code])
  assert.equal(after.list[0].points,-400)
  assert.equal((await call('state',{code})).entries.length,1)
  await assert.rejects(call('clearhistory',{version:before.version}),e=>e.status===409)
  for(const [action,body] of [['state',{code:old}],['join',{code:old}],['end',{code:old}],['create',{key:createKey}],
      ['transfer',transfer],['deletehistory',{code:old}],['invite',{code:old}]]){
    await assert.rejects(call(action,body),e=>e.status===404 && /近 15 天/.test(e.message),action)
  }
  await a.page.loadHistory()
  assert.equal(a.page.data.total,'-4')
  assert.equal(a.page.data.history[0].time,'00:00')
  assert.equal((await call('clearhistory',{version:after.version})).list.length,0)
  assert.equal((await b.page.call('history')).list.length,1)
  const {DatabaseSync}=await import('node:sqlite')
  const db=new DatabaseSync(table.file,{readOnly:true})
  try {
    assert.equal(db.prepare('SELECT COUNT(*) n FROM entries WHERE code=?').get(old).n,1)
    assert.equal(db.prepare('SELECT COUNT(*) n FROM hidden_history WHERE code=?').get(old).n,0)
  }finally{db.close()}
})

test('自动结束以最后流水归日，过期后已打开的详情和列表不保留旧分',async t=>{
  const table=await localTable(t),[a,b]=await table.four()
  const page=a.page,code=page.data.room.code
  await a.pay(b.page.profile.id,'8')
  table.advance(14*86400000)
  await page.refresh()
  await page.home()
  await page.openSheet({currentTarget:{dataset:{sheet:'history'}}})
  await page.historyLoading
  assert.equal(page.data.total,'-8')
  await page.past({currentTarget:{dataset:{code}}})
  table.advance(6*3600000)
  await page.refresh(true)
  assert.equal(page.data.room,null)
  assert.equal(page.data.history.length,0)
  assert.equal(page.data.total,'0')
})

test('战绩列表跨过北京零点后清除到期的缓存与统计，即使刷新时断网',async t=>{
  const table=await localTable(t),[a,b]=await table.four()
  await a.pay(b.page.profile.id,'6')
  await a.page.call('end',{code:a.page.data.room.code})
  await a.page.refresh()
  await a.page.home()
  await a.page.openSheet({currentTarget:{dataset:{sheet:'history'}}})
  await a.page.historyLoading
  assert.equal(a.page.data.historyRows.length,1)
  assert.equal(a.page.data.total,'-6')
  assert.ok(a.page.historyDeadline>Date.now())
  a.page.historyDeadline=Date.now()-1
  a.fail('history','before')
  await a.page.refresh()
  assert.equal(a.page.data.historyRows.length,0)
  assert.equal(a.page.data.history.length,0)
  assert.equal(a.page.data.total,'0')
  assert.equal(a.page.historyCache.size,0)
})

test('近15天每场、每日合计、总分和柱图均取最终实结，胜负按战绩，撤销不计',async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  const p=a.page,code=p.data.room.code
  await a.pay(b.page.profile.id,'5')
  const add=(key,amount)=>p.call('expense',{code,key,category:'房费',amount,to:p.profile.id})
  await add('history-expense-01','20')
  await add('history-expense-02','80')
  await p.call('cancelexpense',{code,key:'history-expense-02'})
  const done=await p.call('end',{code})
  for(const [i,user] of [a,b,c,d].entries()){
    const [row]=(await user.page.call('history')).list
    assert.equal(row.points,done.seats[i].settledPoints)
    assert.equal(row.finalPoints,done.seats[i].finalPoints)
  }
  table.advance(1000)
  const next=await p.call('create',{key:'history-final-next'})
  await b.page.call('join',{code:next.code})
  await p.call('transfer',{code:next.code,key:'history-final-pay',to:b.page.profile.id,amount:'1.01'})
  await p.call('end',{code:next.code})
  await p.home()
  assert.equal(p.data.total,'+8.99')
  await p.openSheet({currentTarget:{dataset:{sheet:'history'}}})
  await p.historyLoading
  assert.deepEqual(Array.from(p.data.historyRows,r=>[r.score,r.dayTotal,r.badge,r.tone]),[
    ['-1.01','+8.99','负','loss'],['+10','+8.99','负','win']])
  assert.deepEqual(Array.from(p.data.recentResults,r=>[r.result,r.height]),[['win',20],['loss',2]])
  assert.equal(p.data.wins,0)
  await b.page.loadHistory()
  assert.equal(b.page.data.history[1].score,'0')
  assert.equal(b.page.data.total,'+1.01')
  p.showHistory(await p.call('deletehistory',{code:next.code}))
  assert.equal(p.data.total,'+10')
  assert.equal(p.data.historyRows[0].dayTotal,'+10')
})
