import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createPoker } from '../server/poker/rooms.mjs'

const denied = err => [400,403,404,409].includes(err.status)
const bots = {
  roster:()=>Array.from({length:7},(_,i)=>({model:'honest',name:'陪练'+i})),
  decide:async()=>({model:'honest',action:'fold'})
}

function setup(t) {
  const db=new DatabaseSync(':memory:')
  let clock=1000, serial=0
  const open=()=>createPoker({db,now:()=>clock,bots})
  let service=open()
  t.after(()=>{service.close();db.close()})
  const send=(i,body)=>service.request({id:'private-'+i,name:'同名'},body)
  const state=async i=>(await send(i,{op:'state'})).room
  const push=async (i,op,extra,key='k'+(++serial))=>(await send(i,{op,key,...extra})).room
  const move=async (i,op,extra={},base,key)=>{
    const {id,version}=base || await state(i)
    return push(i,op,{id,version,...extra},key)
  }
  const join=(i,r,edition=3)=>push(i,'join',{code:r.code,invite:r.id,edition})
  const create=(i=0,mode='friends',edition=3)=>push(i,'create',{mode,edition})
  async function headsUp() {
    const r=await create()
    await join(1,r)
    return move(0,'start')
  }
  return {db,send,state,push,move,join,create,headsUp,advance:ms=>{clock+=ms},reopen:()=>{service.close();service=open()}}
}

test('v3 新客可进无版本和 v2 老房，老客不能进新房，老房协议及权限不扩大',async t=>{
  const x=setup(t)
  const old=await x.push(0,'create',{mode:'friends'})
  const v2=await x.create(2,'friends',2)
  const v3=await x.create(4)
  await x.join(1,old)
  await x.join(3,v2)
  await assert.rejects(x.join(5,v3,2),denied)
  await assert.rejects(x.push(5,'join',{code:v3.code}),denied)
  await assert.rejects(x.join(5,v3,4),denied)
  await x.join(5,v3)
  for(const i of [0,2]) {
    await assert.rejects(x.move(i,'ante',{enabled:true}),denied)
    const a=await x.move(i,'start')
    assert.equal(a.hand.pot,150)
    assert.equal(a.edition,i===2 ? 2 : undefined)
    assert.equal(a.players[0].place,undefined)
    assert.equal(a.price,undefined)
    assert.equal(a.social,undefined)
    await x.move(i,'act',{action:'fold'})
    await assert.rejects(x.move(i,'awayNext',{enabled:true}),denied)
    await assert.rejects(x.move(i,'watch'),denied)
    await assert.rejects(x.move(i,'away',{enabled:true}),denied)
    await assert.rejects(x.move(i,'react',{number:1,seat:1,kind:'like'}),denied)
  }
  assert.equal((await x.move(4,'start')).hand.pot,250)
})

test('前注、第三盲、补盲分别验证身份、布尔和版本，非行动位跟注差额随加注变化',async t=>{
  const x=setup(t)
  const lobby=await x.create()
  assert.deepEqual([lobby.edition,lobby.ante,lobby.straddle,lobby.postStraddle],[3,true,true,true])
  await x.join(1,lobby)
  for(const op of ['ante','straddle','postStraddle']) {
    await assert.rejects(x.move(1,op,{enabled:false}),denied)
    await assert.rejects(x.move(0,op,{enabled:false},lobby),denied)
    for(const enabled of [null,1,'true',undefined]) await assert.rejects(x.move(0,op,{enabled}),denied)
  }
  const a=await x.move(0,'start')
  assert.deepEqual(a.hand.history.map(h=>h.action),['ante','ante','sb','bb'])
  assert.equal(a.hand.pot,250)
  assert.equal(a.price,a.options.toCall)
  assert.equal((await x.state(1)).price,0)
  for(const op of ['ante','straddle','postStraddle']) await assert.rejects(x.move(0,op,{enabled:false}),denied)
  const b=await x.move(0,'act',{action:'raise',raiseTo:400})
  assert.equal(b.price,0)
  assert.equal((await x.state(1)).price,300)
  await x.move(1,'act',{action:'raise',raiseTo:1200})
  assert.equal((await x.state(0)).price,800)
  const end=await x.move(0,'act',{action:'fold'})
  assert.equal(end.price,0)
  assert.deepEqual(end.players.map(p=>p.total),[-450,450])
})

test('关前注及补第三盲后，新人补到 1 BB，原人筹码不因物理排序串席',async t=>{
  const x=setup(t)
  const a=await x.create()
  await x.join(1,a)
  await x.move(0,'ante',{enabled:false})
  await x.move(0,'postStraddle',{enabled:false})
  const first=await x.move(0,'start')
  assert.equal(first.hand.pot,150)
  const end=await x.move(0,'act',{action:'fold'})
  for(const i of [2,3]) await x.join(i,a)
  await x.move(1,'next',{},end)
  const next=await x.move(0,'next',{},end)
  assert.equal(next.hand.history.some(h=>h.action==='straddle'),true)
  for(const i of [0,1,2,3]) {
    const r=await x.state(i)
    const paid=r.hand.committed[r.me]
    assert.equal(r.hand.stacks[r.me]+paid,i<2?end.hand.stacks[i]:10000)
    if(i>=2) assert.equal(paid,100)
  }
})

test('练习保留首手入口和轮庄，切换前注只影响下一手，禁用好友桌角色和互动',async t=>{
  const x=setup(t)
  const a=await x.create(0,'solo')
  assert.equal(a.ante,false)
  assert.equal(a.straddle,false)
  assert.equal(a.hand.pot,150)
  assert.equal(a.hand.actor,0)
  assert.equal(a.social,undefined)
  assert.equal(a.price,100)
  assert.deepEqual(a.players.map(p=>p.place),[0,1,2,3,4,5,6,7])
  assert.equal(a.canAwayNext,false)
  await assert.rejects(x.move(0,'awayNext',{enabled:true}),denied)
  const updated=await x.move(0,'ante',{enabled:true})
  assert.deepEqual(updated.hand,a.hand)
  await x.move(0,'act',{action:'raise',raiseTo:300},a)
  for(let i=0;i<7;i++){x.advance(500);await x.state(0)}
  const end=await x.state(0)
  assert.equal(end.phase,'settled')
  await assert.rejects(x.move(0,'watch'),denied)
  await assert.rejects(x.move(0,'away',{enabled:true}),denied)
  await assert.rejects(x.move(0,'react',{number:1,seat:1,kind:'gg'}),denied)
  const next=await x.move(0,'next')
  assert.equal(next.hand.button,6)
  assert.equal(next.hand.pot,550)
  assert.equal(next.hand.history.filter(h=>h.action==='ante').length,8)
})

test('补入失败回滚、未到封键及回包丢失，带未到账补入不能暂离，下手只多加一次',async t=>{
  const x=setup(t)
  const a=await x.headsUp()
  const body={op:'topup',amount:1000,id:a.id,version:a.version,key:'chip'}
  assert.equal((await x.send(0,{op:'state',key:'late',resolve:true})).accepted,false)
  await assert.rejects(x.send(0,{...body,key:'late'}),denied)
  x.db.exec("CREATE TEMP TRIGGER fail_ack BEFORE INSERT ON poker_receipts BEGIN SELECT RAISE(ABORT,'test'); END")
  await assert.rejects(x.send(0,body),{status:503})
  x.db.exec('DROP TRIGGER fail_ack')
  assert.deepEqual(await x.state(0),a)
  await Promise.all([x.send(0,body),x.send(0,body)])
  x.reopen()
  const verified=await x.send(0,{op:'state',key:body.key,resolve:true})
  assert.equal(verified.accepted,true)
  assert.equal(verified.room.players[0].pending,1000)
  assert.equal(verified.room.deadline,a.deadline)
  assert.equal(verified.room.actionVersion,a.actionVersion)
  const end=await x.move(0,'act',{action:'fold'},a)
  assert.equal(end.canAway,false)
  await assert.rejects(x.move(0,'away',{enabled:true}),denied)
  await x.move(1,'next',{},end)
  const b=await x.move(0,'next',{},end)
  assert.equal(b.hand.stacks[0]+b.hand.committed[0],10900)
  assert.equal(b.players[0].total,-100)
  assert.equal(b.players[0].added,1000)
  assert.equal(b.players[0].pending,0)
  assert.deepEqual((await x.send(0,body)).room,b)
})

test('同桌互动不废旧投票，换人后旧签名不能落到新人，本桌和历史统计分别撤权',async t=>{
  const x=setup(t)
  const a=await x.headsUp()
  const end=await x.move(0,'act',{action:'fold'})
  const stats=(i,seat,number=1)=>x.send(i,{op:'stats',id:a.id,seat,number}).then(r=>r.profile)
  assert.equal((await stats(1,0)).history,null)
  assert.equal((await stats(1,0)).table.showdownWins,0)
  await x.move(0,'shareStats',{enabled:true})
  assert.equal((await stats(1,0)).history.sawFlop,0)
  await x.move(0,'shareStats',{enabled:false})
  assert.equal((await stats(1,0)).history,null)
  const reply=await x.move(1,'react',{number:1,seat:0,kind:'like'})
  assert.deepEqual(reply.social.likes,[1,0])
  await x.move(0,'next',{},end)
  const w=await x.move(1,'watch')
  assert.equal(w.social,undefined)
  assert.deepEqual((await x.state(0)).social.events,[])
  await x.join(2,a)
  const next=await x.move(0,'next')
  assert.equal(next.number,2)
  assert.deepEqual(next.social.likes,[0,0])
  await assert.rejects(x.move(0,'react',{seat:1,number:1,kind:'heart'},reply),denied)
  await assert.rejects(stats(0,1),denied)
  assert.equal((await stats(2,1,2)).history.hands,0)
  assert.equal((await stats(2,1,2)).table.hands,0)
  await x.move(1,'leave')
  assert.equal(await x.state(1),null)
  assert.equal((await x.state(0)).id,a.id)
})

test('零筹码落败仍可一致同意重开，站起不能利用再入座补满余额',async t=>{
  for(const watch of [false,true]) {
    const x=setup(t)
    const a=await x.headsUp()
    const data=JSON.parse(x.db.prepare('SELECT data FROM poker_rooms').get().data)
    Object.assign(data.hand,{holes:[['As','Ah'],['2c','3c']],runout:['Kd','Qs','Jh','9s','7d']})
    x.db.prepare('UPDATE poker_rooms SET data=?').run(JSON.stringify(data))
    await x.move(1,'awayNext',{enabled:true})
    await x.move(0,'act',{action:'raise',raiseTo:a.options.maxRaiseTo})
    const done=await x.move(1,'act',{action:'call'})
    assert.deepEqual(done.hand.stacks,[20000,0])
    assert.equal(done.phase,'finished')
    assert.equal(done.canRestart,true)
    assert.equal(done.awayNext,false)
    assert.equal(done.players[1].awayUntil,0)
    assert.equal(done.topUpMax,20000)
    if(watch) {
      const view=await x.move(1,'watch')
      assert.equal(view.canSit,false)
      assert.match(view.sitBlocked,/筹码已用完/)
      assert.deepEqual(view.hand.holes,done.hand.holes)
      await assert.rejects(x.move(1,'sit'),denied)
      await x.move(1,'leave')
      await assert.rejects(x.join(1,a),denied)
    } else {
      await x.move(0,'restart',{},done)
      const next=await x.move(1,'restart',{},done)
      for(const i of [0,1]) assert.equal(next.hand.stacks[i]+next.hand.committed[i],10000)
      assert.deepEqual(next.players.map(p=>p.total),[10000,-10000])
    }
  }
})
