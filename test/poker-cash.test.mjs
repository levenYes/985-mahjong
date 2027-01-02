import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {createPoker} from '../server/poker/rooms.mjs'
import {createBots} from '../server/poker/bots.mjs'
import {deal, act, options, perspective} from '../server/poker/engine.mjs'

const hand = 50000
const create = {op:'create', mode:'solo', edition:3, turnSeconds:12, buyIn:hand}
const roster = () => Array.from({length:7}, (_,i) => ({name:'Z4-T·'+(i+1), model:'z4t'}))
function setup(t, bots = {roster, decide:async model => ({model, action:'fold'})}) {
  let stamp=100000, key=0
  const db = new DatabaseSync(':memory:')
  const open = () => createPoker({db,now:()=>stamp,bots})
  let game = open()
  t.after(()=>{game.close(); db.close(); bots.close?.()})
  const me={id:'test',name:'我'}
  const send = body => game.request(me,{key:'req'+ ++key,...body})
  const write = async body => (await send(body)).room
  const play = (r,op,args={}) => write({op,id:r.id,version:r.version,...args})
  const poll = async () => {
    stamp+=2500
    return (await game.request(me,{op:'state',cashVersion:1})).room
  }
  function saveStacks(stacks) {
    const r=JSON.parse(db.prepare('select data from poker_rooms').get().data)
    assert.equal(r.phase,'settled')
    r.hand.stacks=stacks
    db.prepare('update poker_rooms set data=?').run(JSON.stringify(r))
  }
  function fixture(stacks,remaining=0) {
    const r=JSON.parse(db.prepare('select data from poker_rooms').get().data)
    assert.equal(r.phase,'settled')
    r.hand.stacks=stacks
    r.players.forEach((p,i)=>{
      p.invested=(i===1?10-remaining:10)*hand
      p.total=stacks[i]-p.invested
    })
    db.prepare('update poker_rooms set data=?').run(JSON.stringify(r))
  }
  return {send,write,play,poll,saveStacks,fixture,reopen(){game.close(); game=open()}}
}
const initial = r => r.hand.stacks.map((n,i)=>n+r.hand.committed[i])
test('单人练习只接受整手，开局 5/10/20，七席 Z4-T，盈利超过上限不截断',async t=>{
  const {write,play,poll,send}=setup(t)
  for (const buyIn of [0,-hand,hand-1,hand+50,11*hand,null,'50000']) {
    await assert.rejects(write({...create,buyIn}),{status:400})
  }
  await assert.rejects(write({...create,mode:'friends'}),{status:400})
  const body={...create,buyIn:10*hand,key:'first'}
  let r=await write(body)
  assert.equal(r.cash,true)
  assert.equal(r.straddle,true)
  assert.equal(r.ante,false)
  assert.equal(r.hand.actor,0)
  assert.deepEqual(r.hand.history.map(x=>[x.action,x.paid]),[['sb',250],['bb',500],['straddle',1000]])
  assert.deepEqual([r.options.toCall,r.options.minRaiseTo,r.options.maxRaiseTo],[1000,2000,10*hand])
  assert.ok(initial(r).every(n=>n%hand===0 && n>=hand && n<=10*hand))
  assert.ok(r.players.slice(1).every(p=>p.model==='z4t'))
  assert.deepEqual(await write(body),r)
  await assert.rejects(write({...body,buyIn:hand}),{status:409})
  await assert.rejects(send({op:'state'}),{status:409})
  await assert.rejects(play(r,'straddle',{enabled:false}))
  await assert.rejects(play(r,'topup',{amount:hand}))
  r=await play(r,'act',{action:'raise',raiseTo:2000})
  for (let i=0;i<7;i++) r=await poll()
  assert.equal(r.phase,'settled')
  assert.equal(r.hand.history.filter(h=>h.model==='z4t').length,7)
  assert.equal(r.players[0].total,1750)
  assert.equal(r.topUpMax,0)
  await assert.rejects(play(r,'topup',{amount:hand}))
  const next=await play(r,'next')
  assert.deepEqual(initial(next),r.hand.stacks)
  assert.equal(initial(next)[0],10*hand+1750)
  assert.equal(next.hand.button,(r.hand.button+1)%8)
})

test('输光后按剩余本金补入，未送达与回包丢失不多扣，重连后余额、补入与净额分开',async t=>{
  const {write,play,poll,send,saveStacks,reopen}=setup(t)
  let r=await write(create)
  for(let i=1;i<=3;i++){
    if(r.hand.actor===0) r=await play(r,'act',{action:'fold'})
    for(let j=0;j<8 && r.phase==='playing';j++) {
      r=r.hand.actor===0?await play(r,'act',{action:'fold'}):await poll()
    }
    const net=r.players[0].total
    // 在已结算桌注入两席空栈，单独测试下一手入场与回执。
    saveStacks([0,0,...r.hand.stacks.slice(2)])
    r=await poll()
    assert.equal(r.topUpMax,(12-3*i)*hand)
    await assert.rejects(play(r,'next'),{status:409})
    for(const amount of [50,hand-50,11*hand])await assert.rejects(play(r,'topup',{amount}))
    const key='reload'+i
    const check={op:'state',cashVersion:1,resolve:true,key}
    assert.equal((await send(check)).accepted,false)
    await assert.rejects(play(r,'topup',{amount:hand,key}),{status:409})
    const add={amount:3*hand,key:key+'ok'}
    const paid=await play(r,'topup',add)
    reopen()
    assert.equal((await send({...check,key:add.key})).accepted,true)
    assert.deepEqual(await play(r,'topup',add),paid)
    assert.equal(paid.players[0].pending,3*hand)
    await assert.rejects(play(paid,'topup',{amount:hand}))
    r=await play(paid,'next')
    assert.equal(initial(r)[0],3*hand)
    assert.equal(r.players[0].added,3*hand*i)
    assert.equal(r.players[0].total,net)
    assert.ok(initial(r)[1]>=0 && r.players[1].invested<=10*hand && initial(r)[1]%hand===0)
  }
})

test('三盲短码仍按 20 起跟，翻后最小开注 10，好友桌维持旧规则',()=>{
  const h=deal([hand,hand,hand,100,hand],0,{cash:true,straddle:true,wholePoints:true})
  assert.equal(h.stacks[3],0)
  assert.equal(h.actor,4)
  assert.equal(options(h).toCall,1000)
  assert.equal(options(h).minRaiseTo,2000)
  while(h.street===0)act(h,h.actor,{action:'call'})
  assert.equal(options(h).minRaiseTo,500)
  assert.equal(options(deal([hand,hand],0)).minRaiseTo,200)
})

test('无模型拒开新练习，推理失败不能暗中换成 Honest',async t=>{
  const bots=createBots()
  const {write}=setup(t,bots)
  await assert.rejects(write(create),{status:503})
  const h=deal(Array(8).fill(hand),0,{cash:true,straddle:true})
  await assert.rejects(bots.decide('z4t',perspective(h,h.actor),options(h)))
})

test('中途买入不改手牌、行动期限或跟注，首买、补入、待到账共用一桌额度',async t=>{
  const {write,play,poll,reopen}=setup(t)
  const r=await write({...create,buyIn:3*hand})
  assert.equal(r.topUpMax,7*hand)
  const add={amount:2*hand,key:'during'}
  const paid=await play(r,'topup',add)
  assert.deepEqual([paid.hand,paid.deadline,paid.options,paid.actionVersion],[r.hand,r.deadline,r.options,r.actionVersion])
  assert.equal(paid.players[0].pending,2*hand)
  assert.equal(paid.players[0].invested,3*hand)
  reopen()
  assert.deepEqual(await play(r,'topup',add),paid)
  await assert.rejects(play(paid,'topup',{amount:hand}),{status:409})
  let s=await play(r,'act',{action:'raise',raiseTo:2000})
  while(s.phase==='playing')s=await poll()
  assert.equal(s.topUpMax,0)
  const next=await play(s,'next')
  assert.equal(initial(next)[0],5*hand+1750)
  assert.equal(next.players[0].invested,5*hand)
  assert.equal(next.topUpMax,5*hand)
  await assert.rejects(play(next,'topup',{amount:6*hand}),{status:409})
  assert.equal((await play(next,'topup',{amount:5*hand})).players[0].pending,5*hand)
})

test('只剩两席按单挑盲注，耗尽的机器人不再复活，剩一份额度只补一份',async t=>{
  const {write,play,poll,fixture}=setup(t)
  const r=await write({...create,buyIn:10*hand})
  await play(r,'act',{action:'fold'})
  let s
  do{s=await poll()}while(s.phase==='playing')
  fixture([20*hand,10*hand,0,0,0,0,0,0])
  const duel=await play(s,'next')
  assert.deepEqual(duel.hand.history.map(a=>a.paid),[250,500])
  assert.equal(duel.hand.button,1)
  assert.equal(duel.hand.actor,1)
  assert.equal(duel.hand.stacks.filter(Boolean).length,2)
  assert.equal((await poll()).phase,'settled')
  fixture([30*hand,0,0,0,0,0,0,0],1)
  const last=await poll()
  const all=await play(last,'next')
  assert.equal(initial(all)[1],hand)
  assert.equal(all.players[1].invested,10*hand)
  assert.equal(all.hand.actor,0)
  assert.equal(all.options.toCall,250)
  assert.equal(all.options.minRaiseTo,1000)
  await play(all,'act',{action:'raise',raiseTo:all.options.maxRaiseTo})
  const end=await poll()
  assert.equal(end.phase,'settled')
  assert.equal(end.players[1].invested,10*hand)
})

test('单挑两人均买满，全下后只剩一人即结束，重连不能补入或重启',async t=>{
  const bots={roster,decide:async model=>({model,action:'raise',raiseTo:10*hand})}
  const {write,play,poll,fixture,reopen}=setup(t,bots)
  const r=await write({...create,buyIn:10*hand})
  await play(r,'act',{action:'fold'})
  bots.decide=async model=>({model,action:'fold'})
  let s
  do{s=await poll()}while(s.phase==='playing')
  fixture([10*hand,10*hand,0,0,0,0,0,0])
  s=await play(s,'next')
  for(let attempts=0;attempts<20;attempts++){
    const first=s.hand.actor
    bots.decide=async model=>first===1?{model,action:'raise',raiseTo:10*hand}:{model,action:'call'}
    s=first===1?await poll():await play(s,'act',{action:'raise',raiseTo:10*hand})
    s=first===1?await play(s,'act',{action:'call'}):await poll()
    if(s.phase==='finished')break
    assert.deepEqual(s.hand.result.net.slice(0,2),[0,0])
    s=await play(s,'next')
  }
  reopen()
  const end=await poll()
  assert.equal(end.phase,'finished')
  assert.equal(end.canRestart,false)
  assert.equal(end.topUpMax,0)
  assert.deepEqual(end.hand.stacks.filter(Boolean),[20*hand])
  for(const op of ['next','restart','topup'])await assert.rejects(play(end,op,op==='topup'?{amount:hand}:{}),{status:409})
  assert.equal(await play(end,'leave'),null)
  assert.equal((await write(create)).topUpMax,9*hand)
})

test('真人出局后可观战，真实 Z4-T 跳过空座并从三盲切到单挑',{skip:!process.env.POKER_TEST_Z4T},async t=>{
  const {write,play,poll,fixture}=setup(t,createBots({directory:process.env.POKER_TEST_Z4T}))
  let r=await write({...create,buyIn:10*hand})
  r=await play(r,'act',{action:'fold'})
  while(r.phase==='playing')r=await poll()
  for(const seats of [[2,4,7],[2,7]]){
    fixture(Array.from({length:8},(_,i)=>seats.includes(i)?10*hand:0))
    r=await play(r,'next')
    assert.equal(r.hand.pot,seats.length===3?1750:750)
    assert.equal(r.options,null)
    assert.ok(r.hand.holes.every(h=>!h.length))
    for(let i=0;r.phase==='playing';i++){
      assert.ok(i<100)
      assert.ok(seats.includes(r.hand.actor))
      r=await poll()
      assert.equal(r.hand.history.at(-1).model,'z4t')
    }
    assert.equal(r.topUpMax,0)
    assert.equal(r.hand.stacks[0],0)
    assert.equal(r.hand.stacks.reduce((a,b)=>a+b),10*hand*seats.length)
    if(r.phase==='finished'){
      assert.equal(r.hand.stacks.filter(Boolean).length,1)
      if(seats.length===3){
        await play(r,'leave')
        r=await write(create)
        r=await play(r,'act',{action:'fold'})
        while(r.phase==='playing')r=await poll()
      }
    }
  }
})

test('弃牌后直接下一手正常结算 Z4-T、兑现买入，双击、并发和丢回包均只发一手',async t=>{
  const {write,play,send,poll,reopen}=setup(t)
  const r=await write(create)
  const skip={number:1,key:'fast'}
  await assert.rejects(play(r,'fastNext',skip),{status:409})
  const paid=await play(r,'topup',{amount:2*hand})
  const folded=await play(paid,'act',{action:'fold'})
  assert.equal(folded.hand.history.length,4)
  const [a,b]=await Promise.all([play(folded,'fastNext',skip),play(folded,'fastNext',skip)])
  assert.equal(a.number,2)
  assert.deepEqual(a,b)
  assert.equal(a.players[0].invested,3*hand)
  assert.equal(initial(a)[0],3*hand)
  assert.equal(a.players.reduce((n,p)=>n+p.total,0),0)
  assert.ok(a.players.some(p=>p.total>0))
  reopen()
  assert.equal((await send({op:'state',cashVersion:1,key:'fast',resolve:true})).accepted,true)
  assert.equal((await play(folded,'fastNext',skip)).number,2)
  await assert.rejects(play(folded,'fastNext',{...skip,key:'stale'}),{status:409})
  assert.equal((await poll()).number,2)
})

test('快进可与普通轮询衔接，未送达的操作不能再推进',async t=>{
  const {write,play,poll,send}=setup(t)
  const r=await write(create)
  const folded=await play(r,'act',{action:'fold'})
  const once=await poll()
  assert.equal(once.hand.history.length,5)
  assert.equal((await send({op:'state',cashVersion:1,key:'missing',resolve:true})).accepted,false)
  await assert.rejects(play(folded,'fastNext',{number:1,key:'missing'}),{status:409})
  const next=await play(folded,'fastNext',{number:1})
  assert.equal(next.number,2)
  assert.equal(next.hand.history.length,3)
})
