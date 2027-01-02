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
  return {send,write,play,poll,saveStacks,reopen(){game.close(); game=open()}}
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

test('输光后可反复补足，未送达与回包丢失不多扣，重连后余额、补入与净额分开',async t=>{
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
    assert.equal(r.topUpMax,10*hand)
    await assert.rejects(play(r,'next'),{status:409})
    for(const amount of [50,hand-50,11*hand])await assert.rejects(play(r,'topup',{amount}))
    const key='reload'+i
    const check={op:'state',cashVersion:1,resolve:true,key}
    assert.equal((await send(check)).accepted,false)
    await assert.rejects(play(r,'topup',{amount:hand,key}),{status:409})
    const add={amount:10*hand,key:key+'ok'}
    const paid=await play(r,'topup',add)
    reopen()
    assert.equal((await send({...check,key:add.key})).accepted,true)
    assert.deepEqual(await play(r,'topup',add),paid)
    assert.equal(paid.players[0].pending,10*hand)
    await assert.rejects(play(paid,'topup',{amount:hand}))
    r=await play(paid,'next')
    assert.equal(initial(r)[0],10*hand)
    assert.equal(r.players[0].added,10*hand*i)
    assert.equal(r.players[0].total,net)
    assert.ok(initial(r)[1]>=hand && initial(r)[1]<=10*hand && initial(r)[1]%hand===0)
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
