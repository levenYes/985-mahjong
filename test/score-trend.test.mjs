import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {localTable,event} from './local-room.mjs'
import {series,bounds} from '../miniprogram/pages/table/score-trend.js'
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
  await a.pay(b.page.profile.id,'100')
  await a.pay(c.page.profile.id,'60')
  const first=p.data.room.hands[0].id
  await send(b,'quicktea',first,'10')
  await a.pay(b.page.profile.id,'30')
  await send(b,'quicktea',p.data.room.hands[0].id,'3')
  await p.refresh()
  p.openTrend()
  assert.deepEqual(wins(),[0,2,0,0])
  p.trendStep(event({step:-1}))
  assert.deepEqual(wins(),[0,1,0,0])
  await send(c,'supplementtea',first,'6')
  await p.refresh()
  assert.deepEqual(wins(),[0,1,1,0])
  p.trendMode(event({mode:'raw'}))
  assert.deepEqual(wins(),[0,1,1,0])
  p.trendStep(event({step:1}))
  assert.deepEqual(wins(),[0,2,1,0])
  await send(b,'addscore',first,'100',a.page.profile.id)
  await p.refresh()
  assert.deepEqual(wins(),[0,1,1,0])
})
