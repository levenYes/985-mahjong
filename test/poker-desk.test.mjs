import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {deal,perspective,act,options} from '../server/poker/engine.mjs'
const {describe,raiseMenu,rates}=createRequire(import.meta.url)('../miniprogram/poker/view.js')
const roomOf=(h,me=0)=>({
  id:'desk',edition:3,players:h.stacks.map((_,i)=>({name:'玩家'+i,place:i,total:0})),
  phase:h.result?'settled':'playing',mode:'friends',me,hand:perspective(h,me),options:h.actor===me?options(h):null
})

test('新桌翻前按池计算，前注已收且不抵跟注，第三盲局半池 6.5 BB',()=>{
  const h=deal(Array(7).fill(10000),3,{ante:true,straddle:true,freeFold:true})
  const room=roomOf(h),v=describe(room,true)
  assert.equal(v.modern,true)
  assert.equal(v.pot,'7 BB')
  assert.equal(v.banked,'3.5 BB')
  assert.equal(v.self.bet,0)
  assert.equal(v.call,200)
  assert.deepEqual(v.quick.map(q=>q.main),['1/3','1/2','2/3','1','1.2'])
  assert.deepEqual(v.quick.map(q=>q.n),[500,650,800,1100,1300])
  assert.equal(v.history.filter(row=>row.move==='前注 0.5 BB').length,7)
  assert.equal(raiseMenu(room,true).value,650)
  const h2=deal(Array(8).fill(10000),4,{ante:true,straddle:true,postStraddle:true,posts:[3]})
  assert.equal(raiseMenu(roomOf(h2),true).quick[1].n,800)
})
test('小档不足不挪位，超过余量不能偷偷按全下发送，恰好到上限要单独确认',()=>{
  const menu=(lo,hi,pot=2150)=>raiseMenu({edition:3,me:0,options:{toCall:1400,minRaiseTo:lo,maxRaiseTo:hi},hand:{pot,street:0,streetBets:[200,1600],history:[]}},true)
  const a=menu(3000,10000)
  assert.equal(a.quick.length,5)
  assert.equal(a.quick[0].disabled,true)
  assert.equal(a.quick[1].main,'1/2')
  assert.equal(a.quick[1].n,3400)
  assert.equal(a.quick[2].n,3950)
  for(const hi of [3000,3375,3376,5150]){
    const q=menu(3000,hi).quick
    assert.equal(q.length,5)
    assert.equal(q.filter(x=>x.all).length,1)
    assert.equal(q.find(x=>x.all).n,hi)
    assert.ok(q.every(x=>x.disabled || (x.all||x.confirmAll)&&x.n===hi || x.n>=3000&&x.n<hi))
  }
})
test('加注后强制注标签收起，已付的盲注仍显示，等候者显示封顶差额',()=>{
  const h=deal(Array(8).fill(10000),4,{straddle:true,posts:[3]})
  const r=roomOf(h)
  assert.equal(describe(r).seats[3].label,'补盲')
  act(h,0,{action:'raise',raiseTo:1200})
  const next=roomOf(h,3);next.price=1100
  const v=describe(next,true)
  assert.equal(v.seats[3].wager,'1')
  assert.equal(v.seats[7].wager,'2')
  assert.equal(v.seats[3].label,'')
  assert.equal(v.seats[7].label,'')
  assert.equal(v.self.blind,'')
  assert.equal(v.seats[0].label,'加注')
  assert.equal(v.priceText,'11')
  assert.equal(v.canPre,true)
})
test('物理座号不随候补改动，围观视角没有自己、预选和隐藏手牌',()=>{
  const h=deal([10000,10000],0)
  const r=roomOf(h,1);r.players[1].place=4
  r.queue=[{place:2,name:'候补甲',balance:10000},{place:6,name:'候补乙',balance:10000}]
  assert.deepEqual(describe(r).reserved.map(p=>p.slot),[6,2])
  assert.equal(describe(r).others[0].slot,4)
  const next=roomOf(deal(Array(4).fill(10000),2),2)
  next.players.forEach((p,i)=>p.place=i*2)
  assert.deepEqual(describe(next).seats.map(p=>p.slot),[4,6,0,2])
  const view=describe({...next,me:-1,watching:true,options:null})
  assert.equal(view.others.length,4)
  assert.equal(view.canPre,false)
  assert.ok(view.others.every(o=>!o.cards.length))
  assert.equal(view.self.cards.length,0)
})
test('高级统计分母、平分、零跟注和未开放的旧数据',()=>{
  const base={hands:6,vpip:3,pfr:1,cbet:0,cbetOpp:1,threeBet:0,threeBetOpp:0}
  assert.equal(rates(base).rows.length,4)
  const extra={sawFlop:5,showdowns:3,showdownWins:1,showdownTies:1,postflopRaises:6,postflopCalls:4}
  const p=rates({...base,...extra})
  assert.deepEqual(p.rows.slice(4).map(x=>x.rate),['60%','33%','1.5'])
  assert.equal(p.ties,1)
  assert.equal(rates({...base,...extra,postflopCalls:0}).rows[6].rate,'—')
})

test('暂离倒计时不能盖住本手公开的两张牌。非摊牌赢家仍须自己决定是否亮牌',()=>{
  const h=deal([10000,10000],0,{ante:true})
  act(h,0,{action:'call'})
  while(!h.result)act(h,h.actor,{action:'check'})
  const room=roomOf(h,1)
  room.players[0].awayUntil=90000
  const other=describe(room,true).others[0]
  assert.equal(other.awayUntil,90000)
  assert.equal(other.cards.length,2)
  const second=deal([10000,10000],0)
  act(second,0,{action:'fold'})
  const privateRoom=roomOf(second)
  privateRoom.players[1].awayUntil=90000
  assert.equal(describe(privateRoom).others[0].cards.length,0)
  privateRoom.hand.shown=1
  privateRoom.hand.holes[1]=second.holes[1]
  assert.equal(describe(privateRoom).others[0].cards.length,2)
  const folded=roomOf(second,1)
  folded.players[0].awayUntil=90000
  assert.equal(describe(folded).others[0].cards.length,0)
})
