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
  await call(b,'transfer',{code:ongoing,to:'tea',key:'personal-history-tea',amount:'1'})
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
