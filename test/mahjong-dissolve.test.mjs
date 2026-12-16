import assert from 'node:assert/strict'
import test from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {setTimeout as delay} from 'node:timers/promises'
import {localTable} from './local-room.mjs'

async function friends(t,{n=4,start=true,blood=false}={}) {
  const h=await localTable(t)
  const devices=Array.from({length:5},()=>h.device())
  await Promise.all(devices.map(d=>d.boot()))
  const raw=(i,a,b={})=>devices[i].page.call(a,b)
  const {room:{id,number}}=await raw(0,'mjcreate',blood?{variant:'sichuan',bloodVersion:2}:{})
  const call=(i,a,b)=>raw(i,a,{id,...b})
  const join=i=>raw(i,'mjjoin',{number,supportsSichuan:true,bloodVersion:2})
  for(let i=1;i<n;i++)await join(i)
  const state=async i=>(await call(i,'mjstate')).room
  if(start){
    for(let i=0;i<n;i++)await call(i,'mjready')
    await call(0,'mjstart',{version:(await state(0)).version,confirmedBots:4-n})
  }
  const ask=async(i,revision=0)=>(await call(i,'mjdissolverequest',{revision})).room.dissolveConsent
  const vote=(i,proposal,agree=true)=>call(i,'mjdissolvevote',{proposal,agree})
  const gone=async()=>{for(let i=0;i<n;i++)assert.equal((await raw(i,'mjcurrent')).room,null)}
  return {h,id,number,raw,call,join,state,ask,vote,gone}
}

test('房主和牌友都不能直接解散，申请人一票，四个不同座位同意立即解散',async t=>{
  const {call,raw,state,ask,vote,gone,id,number}=await friends(t)
  for (const i of [0,1]) {
    assert.ok(!('canDissolve' in await state(i)))
    await assert.rejects(call(i,'mjdissolve'),e=>[403,404,410].includes(e.status))
  }
  await assert.rejects(ask(4),e=>e.status===403)
  const {version}=await state(0)
  const waiting=call(0,'mjstate',{version,wait:true,dissolveConsent:true})
  await delay(40)
  const mine=await ask(2)
  const result=await waiting
  assert.equal(result.unchanged,true)
  assert.equal(result.dissolveConsent.proposal,mine.proposal)
  assert.equal(result.dissolveConsent.mine,false)
  assert.equal(mine.mine,true)
  assert.equal(mine.requester,(await state(0)).seats[2].name)
  assert.equal(mine.remainingMs,180000)
  assert.equal(mine.agreed,1)
  await assert.rejects(ask(0),e=>e.status===409)
  await assert.rejects(vote(4,mine.proposal),e=>e.status===403)
  await assert.rejects(vote(1,mine.proposal,'true'))
  await vote(0,mine.proposal)
  await vote(0,mine.proposal)
  const third=await vote(1,mine.proposal)
  assert.equal(third.room.dissolveConsent.agreed,3)
  assert.equal(third.room.version,version)
  assert.equal((await vote(3,mine.proposal)).room,null)
  await gone()
  assert.equal((await raw(4,'mjcurrent',{includeTables:true})).tables[number],undefined)
  const {room:fresh}=await raw(0,'mjcreate')
  assert.notEqual(fresh.id,id)
  await assert.rejects(vote(0,mine.proposal))
  assert.equal((await raw(0,'mjcurrent')).room.id,fresh.id)
})

test('任意座位拒绝，本局原样继续，迟到的同意不影响下一次，重启后拒绝仍有效',async t=>{
  const {h,ask,call,state,vote}=await friends(t)
  const before=await state(2)
  let revision=0,previous
  for(const i of [0,1,2,3]){
    const {proposal}=await ask(1,revision)
    if(previous)await assert.rejects(vote(2,previous),e=>e.status===409)
    await vote(2,proposal)
    h.advance(179999)
    const {room}=await vote(i,proposal,false)
    assert.equal(room.dissolveConsent.rejected,true)
    assert.ok(!room.dissolveConsent.proposal)
    assert.equal(room.version,before.version)
    await assert.rejects(vote(0,proposal),e=>e.status===409)
    await assert.rejects(ask(1,revision),e=>e.status===409)
    h.advance(2)
    assert.deepEqual((await state(2)).game,before.game)
    revision=room.dissolveConsent.revision
    previous=proposal
  }
  await h.restart()
  assert.equal((await state(0)).dissolveConsent.revision,revision)
  await call(0,'mjdrawrequest',{round:1,revision:0})
})

test('川麻解散倒计时不因同意、重复申请或重启重置，满三分钟不再接受迟到的拒绝',async t=>{
  const {h,id,ask,state,vote,gone}=await friends(t,{blood:true})
  const {proposal}=await ask(0)
  h.advance(90000)
  await vote(3,proposal)
  await assert.rejects(ask(2),e=>e.status===409)
  await h.restart()
  h.advance(89999)
  assert.equal((await state(2)).dissolveConsent.remainingMs,1)
  h.advance(1)
  const last=await vote(1,proposal,false).catch(e=>{assert.ok([403,404].includes(e.status));return {room:null}})
  assert.equal(last.room,null)
  await gone()
  const db=new DatabaseSync(h.file,{readOnly:true})
  try{
    for(const [table,key] of [['mahjong_rooms','id'],['mahjong_members','room'],['mahjong_frames','room']])
      assert.equal(db.prepare('SELECT COUNT(*) n FROM '+table+' WHERE '+key+'=?').get(id).n,0)
  }finally{db.close()}
})

test('全部离线也按时解散，重启时恢复剩余时间，重连不需要任何人主动发请求',async t=>{
  const {h,id,ask,gone}=await friends(t)
  await ask(1)
  h.advance(179940)
  await h.restart()
  h.advance(60)
  const db=new DatabaseSync(h.file,{readOnly:true})
  try{
    for(let n=0;n<80&&db.prepare('SELECT 1 FROM mahjong_rooms WHERE id=?').get(id);n++)await delay(25)
    assert.equal(db.prepare('SELECT 1 FROM mahjong_rooms WHERE id=?').get(id),undefined)
  }finally{db.close()}
  await gone()
})

test('准备中换人后票作废，旧座位不能替新人同意；单人练习没有申请入口',async t=>{
  const {ask,raw,call,join,state,vote}=await friends(t,{start:false})
  const {proposal}=await ask(1)
  await call(3,'mjleave')
  await join(4)
  assert.ok(!(await state(4)).dissolveConsent.proposal)
  await assert.rejects(vote(4,proposal),e=>e.status===409)
  const practice=(await raw(3,'mjsolo')).room
  assert.ok(!practice.dissolveConsent)
  await assert.rejects(raw(3,'mjdissolverequest',{id:practice.id,revision:0}))
})

test('在流局未表决时也能申请解散。流局旧票不会结算，解散不随换牌或下一局重新计时',async t=>{
  const {h,call,state,ask,vote}=await friends(t,{n:2})
  const draw=(await call(1,'mjdrawrequest',{round:1,revision:0})).room.drawConsent
  const v=await ask(0)
  assert.equal(v.agreed,3)
  assert.ok(!(await state(1)).drawConsent?.proposal)
  await assert.rejects(call(0,'mjdrawvote',{round:1,proposal:draw.proposal,agree:true}))
  h.advance(20000)
  await vote(1,v.proposal,false)
  assert.equal((await state(0)).game.phase,'exchange')
  const current=(await state(0)).drawConsent
  const v2=await call(0,'mjdrawrequest',{round:1,revision:current.revision})
  await call(1,'mjdrawvote',{round:1,proposal:v2.room.drawConsent.proposal,agree:true})
  const next=await ask(1,(await state(1)).dissolveConsent.revision)
  h.advance(5000)
  for(const i of [0,1])await call(i,'mjnext',{round:1})
  const r=await state(0)
  assert.equal(r.game.round,2)
  assert.equal(r.dissolveConsent.proposal,next.proposal)
  assert.equal(r.dissolveConsent.remainingMs,175000)
})
