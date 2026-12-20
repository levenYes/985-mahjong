import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {localTable,event} from './local-room.mjs'
import {series,bounds,refreshTrend} from '../miniprogram/pages/table/score-trend.js'
import {settlementScores} from '../server/settlement.mjs'

test('曲线逐把结算和服务端同源，封顶、茶水和尾差分配保持一致',()=>{
  const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8')
  const server=read('server/settlement.mjs').replace('export function','function')
  const client=read('miniprogram/pages/table/settlement.js')
  assert.equal(client.slice(client.indexOf('\n')+1),server+'module.exports = {settlementScores,settlementBase}\n')
})

test('曲线补交归原把，退款归操作把，回看前一把不被新一把抢走，转观战保留旧账',async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  const code=a.page.data.room.code
  await a.pay(b.page.profile.id,'50.25')
  const handId=a.page.data.room.hands[0].id
  table.advance(140001)
  await c.pay(b.page.profile.id,'1200')
  await a.page.refresh()
  a.page.openTrend()
  a.page.trendMode(event({mode:'raw'}))
  a.page.trendStep(event({step:-1}))
  await b.page.call('quicktea',{code,handId,key:randomUUID(),to:'tea',amount:'5'})
  await a.page.refresh()
  assert.deepEqual(a.page.trendRows,[[0,0,0,0],[-5025,4525,0,0],[-5025,124525,-120000,0]])
  assert.equal(a.page.data.trend.index,1)
  table.advance(140001)
  await table.legacyTea(b,'1.25','refund')
  await a.page.call('spectate',{code,target:c.page.profile.id})
  await c.page.refresh()
  c.page.openTrend()
  await c.page.refresh()
  assert.equal(c.page.data.sheet,'trend')
  await a.page.refresh()
  assert.equal(a.page.data.trend.index,1)
  assert.equal(a.page.data.trend.last,3)
  assert.deepEqual(a.page.trendRows.at(-1),[-5025,124650,-120000,0])
  a.page.trendMode(event({mode:'settled'}))
  assert.deepEqual(a.page.trendRows[1],[-4525,4525,0,0])
  assert.deepEqual(a.page.trendRows.at(-1),Array.from(a.page.lastSnapshot.seats,p=>p.settledPoints))
})

test('一千把每把结算都对齐，同把多笔、零分和小数坐标不会丢失',()=>{
  const seats=['a','b','c','d'].map(id=>({id,points:0}))
  const entries=[],expected=[[0,0,0,0]]
  let tea=0
  for(let n=0;n<1000;n++){
    const from=n%4,to=(n+1)%4,value=100001+n
    entries.push({handId:n,sender:seats[from].id,recipient:seats[to].id,value},
      {handId:n,sender:seats[to].id,recipient:'tea',value:3})
    seats[from].points-=value
    seats[to].points+=value-3
    tea+=3
    expected.push(settlementScores(seats,tea))
  }
  assert.deepEqual(series({seats,entries:entries.reverse()},'settled'),expected)
  for(const rows of [[[0,0]],[[0,0],[-1,1]],expected]){
    const {low,high,step}=bounds(rows)
    assert.ok(low<high && step>0 && (high-low)/step<=6)
    assert.ok(rows.every(row=>row.every(v=>low<=v && v<=high)))
  }
})

test('胡牌次数只计交茶水的人，补交追溯原把，补记全退后同步扣回',async t=>{
  const table=await localTable(t),[a,b,c]=await table.four()
  const p=a.page,code=p.data.room.code
  const send=(d,action,handId,amount,to='tea')=>d.page.call(action,{code,key:randomUUID(),to,handId,amount})
  const wins=()=>Array.from(p.data.trend.players,s=>s.wins)
  const deals=()=>p.data.trend.players.map(s=>s.dealIns)
  const byWinner=()=>p.data.trend.players[0].dealInDetails.map(x=>[x.winner,x.count])
  await a.pay(b.page.profile.id,'100')
  await a.pay(c.page.profile.id,'60')
  const first=p.data.room.hands[0].id
  await send(b,'quicktea',first,'10')
  await a.pay(b.page.profile.id,'30')
  await send(b,'quicktea',p.data.room.hands[0].id,'3')
  await p.refresh()
  p.openTrend()
  assert.deepEqual(wins(),[0,2,0,0])
  assert.deepEqual(deals(),[2,0,0,0])
  assert.deepEqual(byWinner(),[[b.page.profile.id,2]])
  p.trendStep(event({step:-1}))
  assert.deepEqual(wins(),[0,1,0,0])
  assert.deepEqual(deals(),[1,0,0,0])
  assert.deepEqual(byWinner(),[[b.page.profile.id,1]])
  await send(c,'supplementtea',first,'6')
  await p.refresh()
  assert.deepEqual(wins(),[0,1,1,0])
  assert.deepEqual(p.data.trend.players.map(s=>s.unknownWins),[0,1,1,0])
  assert.deepEqual(deals(),[0,0,0,0])
  assert.deepEqual(byWinner(),[])
  p.trendMode(event({mode:'raw'}))
  assert.deepEqual(wins(),[0,1,1,0])
  p.trendStep(event({step:1}))
  assert.deepEqual(wins(),[0,2,1,0])
  assert.deepEqual(deals(),[1,0,0,0])
  await send(b,'addscore',first,'100',a.page.profile.id)
  await p.refresh()
  assert.deepEqual(wins(),[0,1,1,0])
  assert.deepEqual(p.data.trend.players.map(s=>s.unknownWins),[0,0,0,0])
  assert.deepEqual(p.data.trend.players.map(s=>s.discardWins),[0,1,1,0])
  assert.deepEqual(deals(),[2,0,0,0])
  assert.deepEqual(new Map(byWinner()),new Map([[b.page.profile.id,1],[c.page.profile.id,1]]))
})

test('推算按每把个人净输赢，先排除茶水，再判两家和三家临界比例',()=>{
  const seats=['a','b','c','d','e'].map(id=>({id,name:id}))
  const tea=id=>[id,'tea',100]
  const prior=[['a','b',1000],tea('b')]
  function counts(...hands){
    const entries=hands.flatMap((hand,handId)=>hand.map(([sender,recipient,value])=>({handId,sender,recipient,value}))).reverse()
    const p=refreshTrend({profile:seats[0]},{seats,entries},'raw').players[0]
    return [p.wins,p.selfDraws,p.discardWins,p.unknownWins]
  }
  const self=[1,1,0,0],discard=[1,0,1,0],unknown=[1,0,0,1]
  const two=[['c','a',2000],['d','a',1000],tea('a')]
  assert.deepEqual(counts(two),discard)
  assert.deepEqual(counts(prior,two),self)
  assert.deepEqual(counts(prior,[...two,['a','d',1]]),discard)
  assert.deepEqual(counts(prior,[['b','a',2000],['d','a',1000],tea('a')]),discard)
  assert.deepEqual(counts(prior,[['a','d',1]],two),discard)
  assert.deepEqual(counts([...prior,tea('c')],two),discard)
  assert.deepEqual(counts(two,two),[2,0,2,0])
  assert.deepEqual(counts([...two,['b','a',400]]),self)
  assert.deepEqual(counts([...two,['b','a',399]]),discard)
  assert.deepEqual(counts([...two,['b','a',400],['e','a',400]]),unknown)
  assert.deepEqual(counts([['b','a',999],tea('a')]),unknown)
  assert.deepEqual(counts([['b','a',1000],tea('a')]),discard)
  assert.deepEqual(counts([tea('a')]),unknown)
  assert.deepEqual(counts([['b','a',1000]]),[0,0,0,0])
})

test('合计前按人推算，家内转账仍影响自摸，补记上一把会重算下一把',()=>{
  const seats=['a','b','c','d'].map(id=>({id,name:id}))
  const groups=[{id:'a',ids:['a','b']},{id:'c',ids:['c']},{id:'d',ids:['d']}]
  const entries=[
    {handId:2,sender:'c',recipient:'tea',value:200},
    {handId:2,sender:'b',recipient:'c',value:1000},
    {handId:2,sender:'d',recipient:'c',value:1000},
    {handId:1,sender:'a',recipient:'tea',value:300},
    ...['b','c','d'].map(sender=>({handId:1,sender,recipient:'a',value:1000}))
  ]
  const view=()=>refreshTrend({profile:seats[0]},{seats,groups,entries},'settled')
  assert.deepEqual(view().players.map(p=>p.selfDraws),[1,1,0])
  entries.push({handId:1,sender:'b',recipient:'tea',value:100})
  assert.deepEqual(view().players.map(p=>p.unknownWins),[2,0,0])
  assert.deepEqual(view().players.map(p=>p.discardWins),[0,1,0])
})

test('放炮只从吃胡推算，庄家或庄家未知时两家净输须至少相差三倍',()=>{
  const seats=['a','b','c','d'].map(id=>({id,name:id}))
  const tea=id=>[id,'tea',100]
  const prior=id=>[['d',id,1000],tea(id)]
  const two=(b,c)=>[['b','a',b],['c','a',c],tea('a')]
  function latest(...hands){
    const entries=hands.flatMap((hand,handId)=>hand.map(([sender,recipient,value])=>({handId,sender,recipient,value}))).reverse()
    const page={profile:seats[0]}
    refreshTrend(page,{seats,entries},'settled')
    return page.trendWins.at(-1).map((p,i)=>p.dealIns-page.trendWins.at(-2)[i].dealIns)
  }
  const b=[0,1,0,0],c=[0,0,1,0],skip=[0,0,0,0]
  assert.deepEqual(latest(two(3000,1000)),b)
  assert.deepEqual(latest(two(2999,1000)),skip)
  assert.deepEqual(latest(prior('b'),two(2999,1000)),skip)
  assert.deepEqual(latest(prior('b'),two(3000,1000)),b)
  assert.deepEqual(latest(prior('b'),two(1000,1001)),c)
  assert.deepEqual(latest(prior('b'),two(1000,1000)),skip)
  assert.deepEqual(latest(prior('a'),two(1000,1000)),skip)
  assert.deepEqual(latest(prior('a'),[...two(4000,2000),['a','b',3000]]),c)
  assert.deepEqual(latest([...two(9000,1000),['d','a',1]]),skip)
  assert.deepEqual(latest(prior('b'),[['c','a',1100],['d','a',1000],tea('a')]),skip)
  assert.deepEqual(latest([['b','a',999],tea('a')]),skip)
  assert.deepEqual(latest([['b','a',1000]]),skip)
})

test('放炮按人判定后再合计，同一家既胡又放时两个计数都保留',()=>{
  const seats=['a','b','c','d'].map(id=>({id,name:id}))
  const groups=[{id:'a',ids:['a','b']},{id:'c',ids:['c']},{id:'d',ids:['d']}]
  const entries=[
    {handId:1,sender:'a',recipient:'tea',value:400},
    {handId:1,sender:'b',recipient:'a',value:3000},
    {handId:1,sender:'c',recipient:'a',value:1000}
  ]
  const view=refreshTrend({profile:seats[0]},{seats,groups,entries},'settled')
  assert.deepEqual(view.players.map(p=>[p.wins,p.discardWins,p.dealIns]),[[1,1,1],[0,0,0],[0,0,0]])
  const [detail]=view.players[0].dealInDetails
  assert.deepEqual([detail.fromName,detail.winnerName,detail.count],['b','我',1])
})

test('被吃胡按真实对手区分同名和合计牌友，按次数排列，回看不提前计入',()=>{
  const seats=['甲','小南','小南','阿杰'].map((name,id)=>({id:String(id),name}))
  const groups=[{id:'0',ids:['0','3']},{id:'1',ids:['1','2']}]
  const entries=['1','2','2','1'].flatMap((winner,handId)=>[
    {handId,sender:handId===3?'3':'0',recipient:winner,value:1000},
    {handId,sender:winner,recipient:'tea',value:100}
  ]).reverse()
  const page={profile:seats[0]}
  const view=refreshTrend(page,{seats,groups,entries},'raw')
  const pairs=row=>row.dealInDetails.map(d=>[d.fromName,d.winnerName,d.count])
  assert.deepEqual(pairs(view.players[0]),[['我','3·小南',2],['我','2·小南',1],['阿杰','2·小南',1]])
  assert.deepEqual(pairs(page.trendWins[1][0]),[['我','2·小南',1]])
  assert.deepEqual(pairs(view.players[1]),[])
  for(const row of page.trendWins)for(const p of row)assert.equal(p.dealInDetails.reduce((n,d)=>n+d.count,0),p.dealIns)
})
