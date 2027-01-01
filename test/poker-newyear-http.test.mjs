import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {localTable} from './local-room.mjs'
import {grantTrial,setTrial,read,poll,hands,setSize} from './newyear-fixture.mjs'
const begin=(version=0)=>({...read,step:'start',key:randomUUID(),version})
const turn=(r,step,params={})=>({...read,step,id:r.id,version:r.version,key:randomUUID(),...params})
const check=({key,version})=>({...read,key,version,resolve:true})

async function fixture(t) {
  const table=await localTable(t)
  const identity=randomUUID(), a=table.device(new Map(),identity), b=table.device()
  await Promise.all([a.boot(),b.boot()])
  await grantTrial(table,a)
  const call=async(body=read,expected=200,d=a)=>{
    const {data,status}=await table.post('poker',body,d?.page.profile.token)
    assert.equal(status,expected,JSON.stringify({status,step:body.step,error:data.error}))
    assert.doesNotMatch(JSON.stringify(data),/"(?:references|referenceStacks|runout|command|person|digest|token|seed|botAt|actedAt|private)":/)
    return data
  }
  return {table,call,a,b,identity}
}

async function finish(table,call,r) {
  while(r.phase==='playing') {
    if(r.room.options)r=await call(turn(r,'act',{action:'fold'}))
    else {
      table.advance(2500)
      const {version,room}=r
      r=await call(poll(r))
      assert.equal(r.version,version+1)
      assert.equal(r.room.hand.history.length,room.hand.history.length+1)
    }
  }
  return r
}

test('仅服务器指定的账号可参赛，同名、旧链接、伪造字段、撤销和回执不能越权',async t=>{
  const {table,call,a,b}=await fixture(t)
  const auth=new DatabaseSync(table.file)
  auth.prepare("UPDATE people SET name='同名牌友' WHERE id IN (?,?)").run(a.page.profile.id,b.page.profile.id)
  auth.close()
  assert.equal((await call({op:'state'})).newYearAvailable,true)
  assert.equal((await call({op:'state'},200,b)).newYearAvailable,undefined)
  await call({op:'newYear',step:'state'},409)
  await call({...begin(),protocol:undefined},409)
  await call(read,401,null)
  const desk=(await call({op:'create',mode:'friends',key:randomUUID()})).room
  const empty=await call()
  assert.equal(empty.phase,'ready')
  assert.equal(empty.room,null)
  assert.deepEqual([empty.hands,empty.setSize,empty.setScore],[hands,setSize,0])
  const start=begin(), first=await call(start)
  assert.equal(first.phase,'playing')
  assert.equal(first.version,1)
  assert.equal(first.room.hand.actor,0)
  assert.equal(first.room.deadline,first.serverTime+12000)
  assert.equal(first.room.turnSeconds,12)
  assert.equal(first.paused,false)
  assert.deepEqual(first.room.hand.holes.map(a=>a.length),[2,0,0,0,0,0,0,0])
  assert.equal(first.standings,null)
  assert.equal((await call({op:'state'})).room.id,desk.id)
  for(const body of [read,{op:'newYear',step:'state'},start,check(start),check(begin()),poll(first),
      {...read,person:a.page.profile.id,newYearAvailable:true},turn(first,'act',{action:'fold'}),
      ...['pause','resume','next','nextSet','reveal'].map(step=>turn(first,step))]) {
    const result=await call(body,403,b)
    assert.deepEqual(Object.keys(result).sort(),['code','error'])
    assert.equal(result.code,'NY_PRIVATE')
    assert.match(result.error,/暂未向此账号开放/)
  }
  const db=new DatabaseSync(table.file+'.poker')
  for(const name of ['poker_ny2027','poker_ny2027_actions']) {
    assert.equal(db.prepare('SELECT count(*) AS n FROM '+name).get().n,1)
  }
  assert.throws(()=>db.prepare('INSERT INTO poker_ny2027_access VALUES (?,?)').run(2,b.page.profile.id))
  db.close()
  setTrial(table,null)
  await call(read,403)
  await call(check(start),403)
  await call(turn(first,'act',{action:'fold'}),403)
  assert.equal((await call({op:'state'})).newYearAvailable,undefined)
  setTrial(table,a.page.profile.id)
  await call(begin(),409)
  await call(begin(first.version),409)
  table.advance(7200_000)
  await table.restart()
  const resumed=await call()
  assert.equal(resumed.id,first.id)
  assert.deepEqual(resumed.room,first.room)
  await call(read,403,b)
  assert.equal((await call(poll(resumed))).room.hand.history[2].timeout,true)
})

test('未送达的开赛或行动在核对后失效，丢回包和并发写都只计一次',async t=>{
  const {call,table}=await fixture(t)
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
  assert.equal(a.room.hand.actor,null)
  assert.equal(a.version,same.version+1)
  assert.equal(a.phase,'settled')
  assert.ok(a.room.hand.history.length>3)
  const status=await call(check(fold))
  assert.equal(status.accepted,true)
  assert.equal(status.score,0)
  assert.equal(status.completed,1)
  await call({...fold,action:'call'},409)
  await call({...fold,key:randomUUID()},409)
  const end=await finish(table,call,a)
  assert.equal(end.completed,1)
  const n=await call(turn(end,'next'))
  assert.equal(n.room.options,null)
  assert.equal(n.room.hand.actor,1)
  assert.equal(n.room.price,0)
  table.advance(2399)
  assert.equal((await call(poll(n))).version,n.version)
  table.advance(1)
  assert.equal((await call(poll(n))).version,n.version+1)
  assert.equal(n.room.number,2)
  assert.equal((await call(fold)).room.number,2)
})

test('禁止伪造成绩、篡改玩法、提前揭榜、跳过决策和普通桌指令串入',async t=>{
  const {call}=await fixture(t)
  for(const extra of [{person:7},{score:100},{hands:1},{setScore:0},{setSize:1},{referenceStacks:[]},{button:3},{key:[]},{key:''},{version:null},{id:'x'},{step:'join'}])
    await call({...begin(),...extra},400)
  for(const extra of [{key:'no'},{resolve:true},{version:0},{resolve:false}])await call({...read,...extra},400)
  const r=await call(begin())
  for(const step of ['next','nextSet','reveal'])await call(turn(r,step),409)
  for(const p of [{},{action:'check'},{action:'call',raiseTo:1},{action:'raise',raiseTo:1},{action:'raise',raiseTo:201},{action:'raise',raiseTo:null},{action:'raise',raiseTo:2.5},{action:'fold',seat:1}])
    await call(turn(r,'act',p),400)
  await call({op:'act',id:r.id,version:r.version,action:'fold',key:randomUUID()},409)
  assert.deepEqual((await call()).room,r.room)
  assert.equal((await call({op:'state'})).room,null)
})

test('25 场每场 8 手，各场须手动开始，完赛揭榜后重启仍是同一份 20 人结果',async t=>{
  const {call,table}=await fixture(t)
  let r=await call(begin()), total=0, base=0
  for(let n=1;n<=hands;n++) {
    if((n-1)%setSize===0)base=total
    assert.deepEqual([r.room.number,r.hands,r.setSize,r.setScore],[n,hands,setSize,total-base])
    r=await finish(table,call,r)
    assert.equal(r.completed,n)
    total+=r.room.hand.result.net[0]
    assert.equal(r.score,total)
    assert.equal(r.standings,null)
    assert.equal(r.setScore,total-base)
    if(n===64) {
      assert.equal(r.phase,'settled')
      await call(turn(r,'reveal'),409)
    }
    if(n<hands) {
      const boundary=n%setSize===0
      await call(turn(r,boundary?'next':'nextSet'),409)
      r=await call(turn(r,boundary?'nextSet':'next'))
    }
  }
  assert.equal(r.phase,'complete')
  await call(turn(r,'next'),409)
  await call(turn(r,'nextSet'),409)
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
  await call(turn(result,'nextSet'),409)
})

test('两台设备同一决策并发选择不同动作，只有一个结果写入，另一份失效',async t=>{
  const {table,call,a:first,identity}=await fixture(t)
  const second=table.device(new Map(),identity)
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
    assert.equal(confirmed.completed,Number(confirmed.room.hand.folded[0]))
    assert.equal(confirmed.room.hand.history.filter(x=>x.seat===0).length,1)
    assert.equal(confirmed.room.hand.history[2].action,attempts[results.findIndex(x=>x.status===200)].action)
  }
  assert.deepEqual((await call(read,200,first)).room,(await call(read,200,second)).room)
})

test('一席一动，未到点、双端并发、丢回包和长时间后台都不会跳过下一位',async t=>{
  const {table,call}=await fixture(t)
  const first=await call(begin())
  const r=await call(turn(first,'act',{action:'call'}))
  assert.equal(r.room.hand.actor,1)
  assert.equal(r.room.options,null)
  assert.equal(r.room.deadline,null)
  assert.equal(r.room.hand.history.length,3)
  await call(turn(r,'act',{action:'fold'}),409)
  await call({...poll(r),seat:1},400)
  await call({...poll(r),key:'k'},400)
  table.advance(1499)
  assert.deepEqual((await call(poll(r))).room,r.room)
  table.advance(1)
  const [a,b]=await Promise.all([call(poll(r)),call(poll(r))])
  assert.deepEqual(a,b)
  assert.equal(a.version,r.version+1)
  assert.equal(a.room.hand.history.at(-1).seat,1)
  assert.equal(a.room.hand.actor,2)
  table.advance(8*3600_000)
  assert.deepEqual((await call()).room,a.room)
  assert.deepEqual((await call(poll(r))).room,a.room)
  assert.equal((await call(poll(a))).room.hand.history.length,5)
})

test('人类与陪练均可明确暂停，恢复同手且不返还已用时间，暂停回包可核对',async t=>{
  const {table,call}=await fixture(t)
  const first=await call(begin())
  table.advance(4197)
  const stop=turn(first,'pause'), paused=await call(stop)
  assert.equal(paused.paused,true)
  assert.equal(paused.room.deadline,null)
  assert.equal(paused.room.options,null)
  assert.equal((await call(check(stop))).accepted,true)
  await call(turn(paused,'act',{action:'fold'}),409)
  table.advance(86400_000)
  await table.restart()
  assert.deepEqual((await call(poll(paused))).room,paused.room)
  const play=turn(paused,'resume'), r=await call(play)
  assert.deepEqual(r.room.hand,first.room.hand)
  assert.equal(r.room.deadline-r.serverTime,7803)
  table.advance(500)
  assert.equal((await call(play)).room.deadline,r.room.deadline)
  const folding=await call(turn(r,'act',{action:'call'}))
  table.advance(700)
  const stopped=await call(turn(folding,'pause'))
  table.advance(99999)
  assert.equal((await call(poll(stopped))).version,stopped.version)
  const bots=await call(turn(stopped,'resume'))
  table.advance(799)
  assert.equal((await call(poll(bots))).version,bots.version)
  table.advance(1)
  assert.equal((await call(poll(bots))).version,bots.version+1)
})

test('截止瞬间迟到的操作或暂停都不能覆盖超时决定，丢失核对不重置时钟',async t=>{
  for(const step of ['act','pause','poll']) {
    const {table,call}=await fixture(t)
    const first=await call(begin())
    table.advance(11999)
    assert.equal((await call(poll(first))).version,first.version)
    const absent=await call(check(turn(first,'act',{action:'call'})))
    assert.equal(absent.accepted,false)
    assert.equal(absent.room.deadline,first.room.deadline)
    table.advance(1)
    const late=step==='poll'?poll(absent):turn(absent,step,step==='act'?{action:'call'}:{})
    await call(late,step==='poll'?200:409)
    const current=await call()
    assert.equal(current.version,absent.version+1)
    assert.equal(current.phase,'settled')
    assert.equal(current.completed,1)
    assert.ok(current.room.hand.history.length>3)
    const move=current.room.hand.history[2]
    assert.equal(move.timeout,true)
    assert.equal(move.action,'fold')
    assert.equal(move.seat,0)
    if(late.key)assert.equal((await call(check(late))).accepted,false)
    assert.equal((await call(poll(absent))).version,current.version)
  }
})

test('旧版进行中的存档先冻结，打开入口不动牌，继续时才开始计秒',async t=>{
  const {table,call}=await fixture(t)
  const first=await call(begin())
  const db=new DatabaseSync(table.file+'.poker')
  db.exec("UPDATE poker_ny2027 SET game=json_remove(game,'$.deadline','$.botAt','$.remainingMs','$.hands','$.setScore')")
  db.close()
  table.advance(86400_000)
  const old=await call()
  assert.equal(old.paused,true)
  assert.equal(old.room.options,null)
  assert.equal((await call(poll(old))).version,old.version)
  const resumed=await call(turn(old,'resume'))
  assert.deepEqual(resumed.room.hand,first.room.hand)
  assert.equal(resumed.room.deadline,resumed.serverTime+12000)
})

test('场间不自动发牌，下一场未送达、双端争抢和回包丢失后都只开一手',async t=>{
  const {call,table,a}=await fixture(t)
  let r=await call(begin())
  for(let i=1;i<=setSize;i++) {
    r=await finish(table,call,r)
    if(i<setSize)r=await call(turn(r,'next'))
  }
  table.advance(7200000)
  await table.restart()
  assert.deepEqual((await call(poll(r))).room,r.room)
  await call(turn(r,'next'),409)
  const lost=turn(r,'nextSet'), checked=await call(check(lost))
  assert.equal(checked.accepted,false)
  await call(lost,409)
  const cmds=[turn(checked,'nextSet'),turn(checked,'nextSet')]
  const result=await Promise.all(cmds.map(body=>table.post('poker',body,a.page.profile.token)))
  assert.deepEqual(result.map(x=>x.status).sort(),[200,409])
  const winner=result.findIndex(x=>x.status===200)
  const next=await call(cmds[winner])
  assert.equal((await call(check(cmds[winner]))).accepted,true)
  assert.equal((await call(check(cmds[1-winner]))).accepted,false)
  assert.deepEqual(next.room,result[winner].data.room)
  assert.deepEqual([next.version,next.id,next.completed,next.score,next.setScore,next.room.number],
    [checked.version+1,r.id,setSize,r.score,0,setSize+1])
  assert.deepEqual(next.room.hand.stacks.map((n,i)=>n+next.room.hand.committed[i]),Array(8).fill(10000))
  assert.equal(next.room.deadline,next.serverTime+12000)
  await call({...cmds[winner],step:'next'},409)
})

const v2=body=>({...body,protocol:2})
function stored(table,legacy=false) {
  const db=new DatabaseSync(table.file+'.poker')
  try {
    if(legacy)db.exec("UPDATE poker_ny2027 SET game=json_remove(game,'$.hands','$.setScore','$.referenceStacks')")
    const {version,game}=db.prepare("SELECT version,game FROM poker_ny2027").get()
    return {version,game:JSON.parse(game)}
  } finally {db.close()}
}

test('v2 可续旧档，v3 只读或核对不换赛制，继续时保留旧牌、时钟、净赢和模拟对手',async t=>{
  const {call,table}=await fixture(t)
  const legacy=body=>call(v2(body))
  const command=v2(begin()), start=await call(command)
  assert.equal(start.hands,64)
  assert.equal(start.setScore,undefined)
  assert.equal(start.setSize,undefined)
  const first=stored(table,true)
  assert.equal((await call(check(command))).accepted,true)
  assert.equal((await call(command)).hands,64)
  assert.equal((await call({...command,protocol:3})).hands,hands)
  assert.deepEqual(stored(table),first)
  const fold=v2(turn(start,'act',{action:'fold'}))
  let r=await call(fold)
  assert.deepEqual([r.room.hand.actor,r.completed],[1,0])
  assert.equal((await call(check(fold))).accepted,true)
  for(let n=1;n<=setSize+2;n++) {
    r=await finish(table,legacy,r)
    if(n===setSize)await call(v2(turn(r,'nextSet')),400)
    const next=await legacy(turn(r,'next'))
    assert.deepEqual(next.room.hand.stacks.map((v,i)=>v+next.room.hand.committed[i]),Array(8).fill(10000))
    r=next
  }
  table.advance(500)
  const stop=v2(turn(r,'pause')), paused=await call(stop)
  const old=stored(table,true)
  table.advance(90000)
  const view=await call()
  assert.deepEqual([view.hands,view.setSize,view.setScore,view.id,view.version,view.score,view.paused],
    [hands,setSize,null,paused.id,paused.version,paused.score,true])
  assert.deepEqual(view.room,paused.room)
  assert.equal((await call(check(stop))).accepted,true)
  assert.equal((await call(poll(view))).version,view.version)
  assert.deepEqual(stored(table),old)
  const missing=v2(turn(paused,'resume'))
  const resolved=await call(check(missing))
  assert.equal(resolved.accepted,false)
  await call(missing,409)
  assert.deepEqual(stored(table).game,old.game)
  const resumed=await call(turn(resolved,'resume'))
  assert.deepEqual(resumed.room.hand,view.room.hand)
  assert.equal(resumed.version,resolved.version+1)
  assert.equal(resumed.setScore,null)
  const current=stored(table)
  assert.equal(current.game.hands,hands)
  assert.deepEqual(current.game.totals,old.game.totals)
  assert.deepEqual(current.game.references,old.game.references)
  assert.equal(current.game.botAt,resumed.serverTime+1900)
  for(const req of [read,poll(resumed),turn(resumed,'pause'),stop,check(stop),check(turn(resumed,'pause'))]) {
    assert.match((await call(v2(req),409)).error,/更新/)
  }
  assert.deepEqual(stored(table),current)
  assert.equal((await call(check(stop))).accepted,true)
  r=resumed
  while(r.completed<setSize*2) {
    r=await finish(table,call,r)
    assert.equal(r.setScore,null)
    if(r.completed<setSize*2)r=await call(turn(r,'next'))
  }
  assert.equal((await call(turn(r,'nextSet'))).setScore,0)
})

test('旧 64 手保留原榜，查看和揭榜不延长，仅显式开下一场接第 65 手',async t=>{
  const {call,table}=await fixture(t)
  const legacy=body=>call(v2(body))
  let r=await legacy(begin())
  for(let n=1;n<=64;n++) {
    r=await finish(table,legacy,r)
    if(n<64)r=await legacy(turn(r,'next'))
  }
  const old=stored(table,true)
  const complete=await call()
  assert.deepEqual([complete.phase,complete.hands,complete.completed,complete.setScore],['complete',64,64,null])
  assert.deepEqual(stored(table),old)
  await call(turn(complete,'next'),409)
  const result=await call(turn(complete,'reveal'))
  assert.equal(result.hands,64)
  assert.equal(result.phase,'revealed')
  assert.deepEqual((await legacy(read)).standings,result.standings)
  stored(table,true)
  await table.restart()
  assert.deepEqual((await call()).standings,result.standings)
  await call(turn(result,'next'),409)
  await call(v2(turn(result,'nextSet')),400)
  const command=turn(result,'nextSet')
  const next=await call(command)
  assert.deepEqual([next.id,next.version,next.hands,next.completed,next.score,next.setScore,next.room.number,next.phase],
    [old.game.id,result.version+1,hands,64,old.game.score,0,65,'playing'])
  assert.deepEqual(stored(table).game.references,old.game.references)
  assert.deepEqual(stored(table).game.totals,old.game.totals)
  assert.equal(next.standings,null)
  assert.deepEqual((await call(command)).room,next.room)
  assert.equal((await call(check(command))).accepted,true)
  await call(turn(next,'reveal'),409)
  await call(turn(next,'nextSet'),409)
  await call(v2(read),409)
})

test('旧局临近截止时打开新版不改倒计时，到点双端轮询仅结算一次并锁定新版',async t=>{
  const {call,table}=await fixture(t)
  const first=await call(v2(begin()))
  const original=stored(table,true)
  table.advance(11999)
  const view=await call(poll(first))
  assert.equal(view.hands,hands)
  assert.deepEqual(view.room,first.room)
  assert.deepEqual(stored(table),original)
  table.advance(1)
  const [a,b]=await Promise.all([call(poll(view)),call(poll(view))])
  assert.deepEqual(a,b)
  assert.deepEqual([a.completed,a.phase,a.version,a.room.hand.history[2].timeout],[1,'settled',first.version+1,true])
  assert.deepEqual(a.room.hand.holes[0],first.room.hand.holes[0])
  assert.equal(stored(table).game.hands,hands)
  await call(v2(poll(first)),409)
  const next=await call(turn(a,'next'))
  assert.deepEqual(next.room.hand.stacks.map((n,i)=>n+next.room.hand.committed[i]),a.room.hand.stacks.map(n=>n||10000))
})
