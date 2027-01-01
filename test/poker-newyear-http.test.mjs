import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {localTable} from './local-room.mjs'

const read={op:'newYear',step:'state'}
const begin=(version=0)=>({...read,step:'start',key:randomUUID(),version})
const turn=(r,step,params={})=>({...read,step,id:r.id,version:r.version,key:randomUUID(),...params})
const check=({key,version})=>({...read,key,version,resolve:true})

async function fixture(t) {
  const table=await localTable(t)
  const a=table.device(), b=table.device()
  await Promise.all([a.boot(),b.boot()])
  const call=async(body=read,expected=200,d=a)=>{
    const {data,status}=await table.post('poker',body,d?.page.profile.token)
    assert.equal(status,expected,JSON.stringify({status,step:body.step,error:data.error}))
    assert.doesNotMatch(JSON.stringify(data),/"(?:references|runout|command|person|digest|token|seed|botAt|actedAt|private)":/)
    return data
  }
  return {table,call,b}
}

test('元旦赛沿用登录，另存进度，与其他账号、常规桌和麻将隔开',async t=>{
  const {table,call,b}=await fixture(t)
  await call(read,401,null)
  const desk=(await call({op:'create',mode:'friends',key:randomUUID()})).room
  const empty=await call()
  assert.equal(empty.phase,'ready')
  assert.equal(empty.room,null)
  const start=begin(), first=await call(start)
  assert.equal(first.phase,'playing')
  assert.equal(first.version,1)
  assert.equal(first.room.hand.actor,0)
  assert.equal(first.room.deadline,null)
  assert.deepEqual(first.room.hand.holes.map(a=>a.length),[2,0,0,0,0,0,0,0])
  assert.equal(first.standings,null)
  assert.equal((await call({op:'state'})).room.id,desk.id)
  assert.equal((await call(read,200,b)).phase,'ready')
  const other=await call(start,200,b)
  assert.notEqual(other.id,first.id)
  await call(turn(first,'act',{action:'fold'}),409,b)
  await call(begin(),409)
  await call(begin(first.version),409)
  table.advance(7200_000)
  await table.restart()
  const resumed=await call()
  assert.equal(resumed.id,first.id)
  assert.deepEqual(resumed.room,first.room)
  assert.deepEqual((await call(read,200,b)).room,other.room)
})

test('未送达的开赛或行动在核对后失效，丢回包和并发写都只计一次',async t=>{
  const {call}=await fixture(t)
  const lost=begin()
  const untouched=await call(check(lost))
  assert.equal(untouched.accepted,false)
  assert.equal(untouched.phase,'ready')
  await call(lost,409)
  const start=begin(untouched.version)
  const r=await call(start)
  assert.equal((await call(check(start))).accepted,true)
  assert.equal((await call(start)).id,r.id)
  const late=turn(r,'act',{action:'fold'})
  const same=await call(check(late))
  assert.equal(same.accepted,false)
  assert.deepEqual(same.room.hand,r.room.hand)
  await call(late,409)
  const fold=turn(same,'act',{action:'fold'})
  const [a,b]=await Promise.all([call(fold),call(fold)])
  assert.deepEqual(a.room,b.room)
  assert.equal(a.completed,1)
  const status=await call(check(fold))
  assert.equal(status.accepted,true)
  assert.equal(status.score,0)
  assert.equal(status.completed,1)
  await call({...fold,action:'call'},409)
  await call({...fold,key:randomUUID()},409)
  const n=await call(turn(a,'next'))
  assert.equal(n.room.number,2)
  assert.equal((await call(fold)).room.number,2)
})

test('禁止伪造成绩、篡改玩法、提前揭榜、跳过决策和普通桌指令串入',async t=>{
  const {call}=await fixture(t)
  for(const extra of [{person:7},{score:100},{hands:1},{button:3},{key:[]},{key:''},{version:null},{id:'x'},{step:'join'}])
    await call({...begin(),...extra},400)
  for(const extra of [{key:'no'},{resolve:true},{version:0},{resolve:false}])await call({...read,...extra},400)
  const r=await call(begin())
  for(const step of ['next','reveal'])await call(turn(r,step),409)
  for(const p of [{},{action:'check'},{action:'call',raiseTo:1},{action:'raise',raiseTo:1},{action:'raise',raiseTo:201},{action:'raise',raiseTo:null},{action:'raise',raiseTo:2.5},{action:'fold',seat:1}])
    await call(turn(r,'act',p),400)
  await call({op:'act',id:r.id,version:r.version,action:'fold',key:randomUUID()},409)
  assert.deepEqual((await call()).room,r.room)
  assert.equal((await call({op:'state'})).room,null)
})

test('完赛即揭榜，重复或重启后仍是同一份 20 人结果',async t=>{
  const {call,table}=await fixture(t)
  let r=await call(begin()), total=0
  for(let n=1;n<=64;n++) {
    assert.equal(r.room.number,n)
    if(r.phase==='playing')r=await call(turn(r,'act',{action:'fold'}))
    assert.equal(r.completed,n)
    total+=r.room.hand.result.net[0]
    assert.equal(r.score,total)
    assert.equal(r.standings,null)
    if(n<64)r=await call(turn(r,'next'))
  }
  assert.equal(r.phase,'complete')
  await call(turn(r,'next'),409)
  const reveal=turn(r,'reveal')
  const result=await call(reveal)
  assert.equal(result.phase,'revealed')
  assert.equal(result.room,null)
  assert.equal(result.standings.length,20)
  assert.equal(result.standings.find(x=>x.me).score,total)
  assert.equal((await call(check(reveal))).accepted,true)
  assert.ok(Math.abs(result.standings.reduce((s,x)=>s+(x.prize?x.prize.n/x.prize.d:0),0)-1)<1e-12)
  await table.restart()
  assert.deepEqual((await call(reveal)).standings,result.standings)
  assert.deepEqual((await call()).standings,result.standings)
  await call(begin(result.version),409)
  await call(turn(result,'reveal'),409)
})

test('两台设备同一决策并发选择不同动作，只有一个结果写入，另一份失效',async t=>{
  const {table,call}=await fixture(t)
  const identity=randomUUID(), first=table.device(new Map(),identity), second=table.device(new Map(),identity)
  await first.boot()
  await second.boot()
  assert.equal(first.page.profile.id,second.page.profile.id)
  const r=await call(begin(),200,first)
  assert.deepEqual((await call(read,200,second)).room,r.room)
  const attempts=[turn(r,'act',{action:'fold'}),turn(r,'act',{action:'raise',raiseTo:10000})]
  const results=await Promise.all([first,second].map((d,i)=>table.post('poker',attempts[i],d.page.profile.token)))
  assert.deepEqual(results.map(x=>x.status).sort(),[200,409])
  for(let i=0;i<2;i++) {
    const confirmed=await call(check(attempts[i]),200,second)
    assert.equal(confirmed.accepted,results[i].status===200)
    assert.equal(confirmed.version,r.version+1)
    assert.equal(confirmed.completed,1)
    assert.equal(confirmed.room.hand.history.filter(x=>x.seat===0).length,1)
    assert.equal(confirmed.room.hand.history[2].action,attempts[results.findIndex(x=>x.status===200)].action)
  }
  assert.deepEqual((await call(read,200,first)).room,(await call(read,200,second)).room)
})
