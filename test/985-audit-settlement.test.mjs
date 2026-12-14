import assert from 'node:assert/strict'
import test from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {settlementScores} from '../server/settlement.mjs'
import {localTable} from './local-room.mjs'
import {seats, threeWay} from '../tools/985-audit/fixtures.mjs'

test('同一组分数，抢杠双响保留原分，线下记分按整场亏损 920 封顶', async t => {
  let file
  const h = await localTable(t, path => { file = path })
  const users = await h.four()
  const call = (i,op,data={}) => users[i].page.call(op,data)
  const {room:{id,number}} = await call(0,'mjcreate',{minDealerMa:8})
  for (const i of [1,2,3]) await call(i,'mjjoin',{number})
  for (const i of seats) await call(i,'mjready',{id})
  const state = async i => (await call(i,'mjstate',{id})).room
  const {room:start} = await call(0,'mjstart',{id,version:(await state(0)).version})
  // Synthetic position in the disposable test database only. This exercises
  // settlement and readback through the room API, not a sealed-wall proof.
  const db = new DatabaseSync(file)
  try {
    const data = JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(id).data)
    data.game = threeWay(true)
    db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify(data),id)
  } finally { db.close() }
  const {room:{version}} = await call(0,'mjturn',{id,version:start.version,kind:'addedKan',tile:'3m'})
  const win = i => call(i,'mjrespond',{id,version,kind:'win'})
  await assert.rejects(win(1),e=>e.status===403)
  await win(3)
  await assert.rejects(win(3),e=>[403,409].includes(e.status))
  await h.restart()
  assert.deepEqual((await state(2)).game.players.map(p=>p.score),[0,0,0,0])
  await win(2)
  await assert.rejects(win(2),e=>e.status===409)

  const raw = [-994,0,238,756]
  for (const i of seats) {
    const {game:g} = await state(i)
    const rel = x => (x+4-i)%4
    assert.deepEqual(g.players.map(p=>p.score),raw.slice(i).concat(raw.slice(0,i)))
    assert.deepEqual(g.results.map(w=>[w.seat,w.source,w.liability.payer,w.payers]),
      [2,3].map(w=>[rel(w),rel(0),rel(0),[rel(0)]]))
    for (const byRound of [true,false]) {
      const {items} = await call(i,'mjmatches',{byRound})
      assert.equal(items.find(m=>m.id===id).total,raw[i])
    }
  }

  // The two products are separate. Manually enter the same two transfers in
  // hundredths. 920 × 238/994 = 220.28169…, leaving 699.72 for seat 3.
  const {code} = users[0].page.data.room
  for (const i of [2,3]) await call(0,'transfer',{
    code,key:'985-audit-transfer-'+i,to:users[i].page.profile.id,amount:String(raw[i]),
  })
  const final = await call(0,'end',{code})
  const capped = [-92000,0,22028,69972]
  assert.deepEqual(final.seats.map(s=>s.points),raw.map(n=>n*100))
  assert.deepEqual(final.seats.map(s=>s.settledPoints),capped)
  for (const i of seats) {
    const {list} = await call(i,'history')
    assert.equal(list.find(m=>m.code===code).points,capped[i])
  }
})

test('先均分茶水补至零，再按整场封顶，尾差按余数和座次分配到 0.01 分', () => {
  for (const [raw,tea,expected] of [
    [[-91999,0,0,91999],0,[-91999,0,0,91999]],
    [[-92000,0,0,92000],0,[-92000,0,0,92000]],
    [[-92001,0,0,92001],0,[-92000,0,0,92000]],
    [[-99400,0,23800,65600],10000,[-89400,0,23800,65600]],
    [[-100002,-1,60000,35000],5003,[-92000,0,58105,33895]],
    [[-120000,40000,40000,40000],0,[-92000,30667,30667,30666]],
    [[-130000,-100000,172500,57500],0,[-92000,-92000,138000,46000]],
  ]) {
    const settled = settlementScores(raw.map(points=>({points})),tea)
    assert.deepEqual(settled,expected)
    assert.equal(settled.reduce((a,b)=>a+b),0)
  }
})

test('成杠仅记账，重连后四席都能定位放杠者，旧版验牌摘要保持一致',async t=>{
  const {default:engine}=await import('../miniprogram/mahjong/engine/table.js')
  const {default:audit}=await import('../miniprogram/mahjong/fair/verify.js')
  let file
  const h=await localTable(t,path=>{file=path}),users=await h.four()
  const call=(i,op,body={})=>users[i].page.call(op,body)
  const {room:{id,number}}=await call(0,'mjcreate')
  for(const i of [1,2,3])await call(i,'mjjoin',{number})
  for(const i of seats)await call(i,'mjready',{id})
  const {room}=await call(0,'mjstate',{id})
  await call(0,'mjstart',{id,version:room.version})
  const db=new DatabaseSync(file)
  const data=JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(id).data)
  const g=data.game=threeWay(false)
  g.openingScores=[5,0,10,-15]
  g.players.forEach((p,i)=>{p.score=g.openingScores[i]})
  engine.takeTurn(g,{kind:'discard',tile:'3m'})
  while(g.pending){
    const i=engine.actor(g)
    engine.respond(g,engine.responseOptions(g,i).includes('openKan')?'openKan':'pass',i)
  }
  assert.equal(g.kongPayments.length,1)
  db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify(data),id)
  db.close()
  await h.restart()
  for(const i of seats){
    const rel=n=>(n+4-i)%4
    const {room:{game:view}}=await call(i,'mjstate',{id,deferKongs:true})
    assert.deepEqual(view.players.map(p=>p.score),view.openingScores)
    assert.equal(view.players[rel(1)].melds.at(-1).from,rel(0))
    const {room:{game:old}}=await call(i,'mjstate',{id})
    assert.equal(old.players[rel(0)].score,2)
    assert.equal(old.players[rel(1)].score,3)
    assert.equal(audit.stateDigest(view,i,false),audit.stateDigest(old,i,false))
    assert.equal(audit.stateDigest(view,i,false),audit.stateDigest(g,i,true))
  }
})
