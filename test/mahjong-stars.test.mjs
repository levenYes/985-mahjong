import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {localTable} from './local-room.mjs'

const hour=3600000, friday=Date.UTC(2026,11,11,10)
async function dissolve(call,id) {
  const {room}=await call(0,'mjdissolverequest',{id,revision:0})
  for (const seat of [1,2,3]) if (room.seats[seat].playerId)
    await call(seat,'mjdissolvevote',{id,proposal:room.dissolveConsent.proposal,agree:true})
}
async function setup(t) {
  let file
  const h=await localTable(t,path=>{file=path})
  const db=new DatabaseSync(file)
  t.after(()=>db.close())
  const devices=Array.from({length:4},()=>h.device())
  await Promise.all(devices.map(d=>d.boot()))
  const call=(i,a,b)=>devices[i].page.call(a,b)
  h.advance(friday-Date.UTC(2026,0,1,10))
  async function start(n){
    const {room:{id,number}}=await call(0,'mjcreate')
    for(let i=1;i<n;i++) await call(i,'mjjoin',{number})
    let ready
    for(let i=0;i<n;i++) ready=(await call(i,'mjready',{id})).room
    return (await call(0,'mjstart',{id,version:ready.version})).room
  }
  function entry(event,person,played,score,order){
    db.prepare('INSERT INTO mahjong_weekend_entries(event,person,name,sequence,played,score,finish_order) VALUES(?,?,?,?,?,?,?)')
      .run(event,person,'同名','[]',played,score,order)
  }
  return {h,db,call,start,entry}
}

test('结榜后仅冠军首把全真人局颁星，按视角定位，重连和重启不重发',async t=>{
  const {h,call,start,entry}=await setup(t)
  const first=await start(4)
  const ids=first.seats.map(s=>s.playerId)
  entry(friday,ids[0],47,500,null)
  entry(friday,ids[1],48,386,2)
  entry(friday,ids[2],48,386,1)
  await dissolve(call,first.id)
  h.advance(54*hour-1)
  const early=await start(4)
  assert.ok(!early.ceremony)
  h.advance(1)
  assert.ok(!(await call(0,'mjstate',{id:early.id})).room.ceremony)
  await dissolve(call,early.id)
  const mixed=await start(3)
  assert.ok(!mixed.ceremony)
  await dissolve(call,mixed.id)
  const solo=(await call(2,'mjsolo')).room
  assert.ok(!solo.ceremony)
  await call(2,'mjleave',{id:solo.id})
  const {id}=await start(4)
  for(let i=0;i<4;i++){
    const {room}=await call(i,'mjstate',{id})
    assert.equal(room.ceremony?.awards.length,1)
    assert.deepEqual(room.ceremony.awards[0],{seat:(6-i)%4,score:386,played:48,stars:1,added:1})
    assert.equal(room.ceremony.age,0)
    assert.equal(room.game.players[(6-i)%4].stars,1)
  }
  await assert.rejects(call(1,'mjexchange',{id,round:1,indices:[0,1,2]}),/颁奖/)
  h.advance(1800)
  await h.restart()
  assert.equal((await call(2,'mjstate',{id})).room.ceremony.age,1800)
  h.advance(1800)
  assert.ok(!(await call(2,'mjstate',{id})).room.ceremony)
  await dissolve(call,id)
  const after=await start(4)
  assert.ok(!after.ceremony)
  assert.deepEqual(after.game.players.map(p=>p.stars||0),[0,0,1,0])
})

test('同桌多位历史冠军一次颁完，跨周累计；未完赛不发星',async t=>{
  const {h,db,call,start,entry}=await setup(t)
  h.advance(54*hour-1000)
  const room=await start(4)
  const ids=room.seats.map(s=>s.playerId)
  entry(friday,ids[0],47,120,null)
  for(let n=1;n<=5;n++)entry(friday-n*168*hour,ids[n===1?1:3],48,-n,1)
  h.advance(1000)
  db.prepare("UPDATE mahjong_rooms SET data=json_set(data,'$.game.phase','ended') WHERE id=?").run(room.id)
  let next
  for(let i=3;i>=0;i--)next=(await call(i,'mjnext',{id:room.id,round:1})).room
  assert.equal(next.game.round,2)
  assert.deepEqual(next.ceremony.awards.map(a=>[a.seat,a.stars,a.added,a.score]),[[1,1,1,-1],[3,4,4,-2]])
  h.advance(7200)
  await dissolve(call,room.id)
  const later=await start(4)
  assert.ok(!later.ceremony)
  assert.deepEqual(later.game.players.map(p=>p.stars||0),[0,1,0,4])
})

test('64 局专场不会给只完成 48 局的最高分玩家发星',async t=>{
  const {h,call,start,entry}=await setup(t)
  const {seats,id}=await start(4)
  await dissolve(call,id)
  entry(friday+168*hour,seats[0].playerId,48,999,null)
  entry(friday+168*hour,seats[1].playerId,64,30,1)
  h.advance((168+54)*hour)
  const result=await start(4)
  assert.deepEqual(result.ceremony.awards,[{seat:1,played:64,score:30,stars:1,added:1}])
})

test('第三期周日 18 点起可在四人真人桌颁星',async t=>{
  const {h,start,entry,call}=await setup(t)
  h.advance((2*168+48)*hour-1)
  const before=await start(4)
  entry(friday+2*168*hour,before.seats[0].playerId,64,999,null)
  entry(friday+2*168*hour,before.seats[1].playerId,72,38,1)
  await dissolve(call,before.id)
  const early=await start(4)
  assert.ok(!early.ceremony)
  await dissolve(call,early.id)
  h.advance(1)
  assert.equal((await start(4)).ceremony.awards[0].seat,1)
})
