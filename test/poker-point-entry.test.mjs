import assert from 'node:assert/strict'
import test from 'node:test'
import {createRequire} from 'node:module'
import {deal,act,options,perspective} from '../server/poker/engine.mjs'
const require=createRequire(import.meta.url)
const {describe,raiseMenu,format,parseAmount,units}=require('../miniprogram/poker/view')
const {sliderActions}=require('../miniprogram/poker/slider')

test('只按积分或 BB 报价，所有可下注刻度可逆，非法输入不能被抬高或截断',()=>{
  assert.equal(format(10000,false),'200 积分')
  assert.equal(format(10000,true),'100 BB')
  for(const mode of [true,false]) {
    for(let n=50;n<=160000;n+=50)assert.equal(parseAmount(units(n,mode),mode),n)
    for(const raw of ['','00.01','5.02','2.51','5.','2.499',' 5','5e2','-1','NaN','＋1','1,000','5\n'])
      assert.equal(parseAmount(raw,mode),null,raw)
  }
  assert.equal(parseAmount('5.0',false),null)
  assert.equal(parseAmount('2.50',true),250)
  assert.equal(parseAmount('2.5',true),250)
  assert.equal(parseAmount('5',false),250)
})

test('旧桌跟注及全下精确到余额，最小非全下整分向上找，不能丢最后一档',()=>{
  for(const hi of [299,300,301]) {
    const h=deal([151,hi,1000],0)
    act(h,0,{action:'raise',raiseTo:151})
    const room={edition:3,players:h.stacks.map((_,place)=>({name:'玩家'+place,place,total:0})),
      me:1,mode:'friends',phase:'playing',hand:perspective(h,1),options:options(h)}
    const v=describe(room,false), menu=raiseMenu(room,false)
    assert.equal(v.call,101)
    assert.equal(v.callText,'2.02')
    assert.equal(menu.hi,hi)
    assert.equal(menu.lo,Math.min(300,hi))
    assert.equal(menu.value,Math.min(300,hi))
    assert.equal(v.onlyAllIn,hi<=300)
    assert.ok(v.quick.every(q=>q.disabled||q.n%50===0||q.all&&q.n===hi))
    assert.ok(v.quick.some(q=>q.all&&q.n===hi))
  }
})

test('滑动逐积分报价，拇指拖动和放手都不产生碎分，末端保留确切全下',()=>{
  for(const hi of [301,10000,10001]){
    const menu=raiseMenu({edition:3,me:0,options:{minRaiseTo:200,maxRaiseTo:hi,toCall:50},hand:{street:0,streetBets:[50,100],pot:150}})
    const p={...sliderActions({}),active:true,rail:{left:0,width:400,sheet:'raise',id:1},data:{sheet:'raise',menu,amount:200},
      changeSize(n){this.data.amount=n}}
    const event=x=>({currentTarget:{dataset:{slide:1}},touches:[{identifier:0,clientX:x}],changedTouches:[{identifier:0,clientX:x}]})
    p.beginSlide(event(0))
    let last=200
    for(let x=0;x<=400;x++){
      p.moveSlide(event(x))
      const n=p.data.amount
      assert.ok(n>=last && n<=hi && (n===hi||n%50===0),'拖到 '+x+'px 时金额 '+n)
      last=n
    }
    p.endSlide(event(400))
    assert.equal(p.data.amount,hi)
  }
})

test('Z4-T 桌 1 BB 是 10 积分，逐分往返，前注、盲注和历史跟随单位',()=>{
  const h=deal(Array(4).fill(50000),0,{cash:true,ante:true})
  const room={cash:true,edition:3,players:h.stacks.map((_,place)=>({name:'玩家'+place,place,total:0})),
    me:0,mode:'solo',phase:'playing',hand:perspective(h,0)}
  assert.equal(describe(room).stakes,'5/10/20(5)')
  const v=describe(room,true)
  assert.equal(v.stakes,'0.5/1/2(0.5)')
  assert.equal(v.pot,'5.5 BB')
  assert.equal(v.banked,'2 BB')
  assert.deepEqual(v.history.slice(-3).map(m=>m.move),['小盲 0.5 BB','大盲 1 BB','第三盲 2 BB'])
  assert.equal(format(50000,true,room),'100 BB')
  for(const bb of [true,false]){
    for(let n=50;n<=500000;n+=50)assert.equal(parseAmount(units(n,bb,room),bb,room),n)
  }
  assert.equal(parseAmount('2.30',true,room),1150)
  assert.equal(parseAmount('2.31',true,room),null)
  assert.equal(parseAmount('2.30',true),null)
})
