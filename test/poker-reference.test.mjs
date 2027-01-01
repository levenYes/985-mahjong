import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {deal,perspective,options} from '../server/poker/engine.mjs'
const require=createRequire(import.meta.url)
const {describe,format,parseAmount,units}=require('../miniprogram/poker/view.js')
const {clockActions}=require('../miniprogram/poker/clock.js')

function example(ante=true) {
  const h=deal(Array(7).fill(4550),3,{ante,straddle:true,freeFold:true})
  return {id:'table',edition:3,mode:'friends',me:0,phase:'playing',ante:!ante,number:1,
    players:h.stacks.map((_,place)=>({name:'玩家'+place,place,total:0})),hand:perspective(h,0),options:options(h)}
}

test('积分与 BB 可逆。旧桌非整分余额显示精确值，不能手输为新下注',()=>{
  assert.equal(format(50,false),'1 积分')
  for(const mode of [false,true]) {
    for(const n of [0,50,100,250,5000,65500,100000,9999950])
      assert.equal(parseAmount(units(n,mode),mode),n)
    for(const n of [1,2,49,51,99,228,4999,65535,100001,9999999])
      assert.equal(parseAmount(units(n,mode),mode),null)
  }
  assert.equal(units(251,false),'5.02')
  assert.equal(units(251,true),'2.51')
})

test('同牌 14、7、4、90 分别为总池、已收、跟注和余额，前注取自本手',()=>{
  const room=example(),v=describe(room,false)
  assert.deepEqual([v.poolValue,v.bankedValue,v.callText,v.self.stack],['14','7','4','90'])
  assert.equal(v.stakes,'1/2/4(1)')
  assert.equal(describe(example(false),false).stakes,'1/2/4')
  assert.equal(describe(room,true).stakes,'0.5/1/2(0.5)')
  assert.equal(room.hand.pot,700)
  assert.equal(room.options.toCall,200)
  for(const unit of [true,false])assert.deepEqual(describe(room,unit).quick.map(q=>q.n),v.quick.map(q=>q.n))
})

test('前一人加注后比弃牌后多留约四百毫秒，重复轮询不延长',t=>{
  t.mock.timers.enable({apis:['Date'],now:30000})
  const page=clockActions(),room=example(),prev=structuredClone(room)
  const wait=action=>{
    page.botUntil=0
    room.hand.history=[...prev.hand.history,{seat:0,action}]
    page.pace(room,prev,{botTurn:true})
    const target=page.botUntil
    t.mock.timers.tick(350)
    page.pace(room,room,{botTurn:true})
    assert.equal(page.botUntil,target)
    return target-Date.now()+350
  }
  assert.equal(wait('raise'),1900)
  assert.equal(wait('fold'),1500)
  assert.ok(wait('call')>1500)
})

const {stageActions,clearStage}=require('../miniprogram/poker/stage.js')
const {tableActions}=require('../miniprogram/poker/actions.js')

function timeline(t){
  t.mock.timers.enable({apis:['Date','setTimeout'],now:5000})
  const page={...stageActions(),active:true,armed:0,played:0,turnUntil:17000,
    data:{...clearStage(),room:example(),v:{made:'高牌'}},
    setData(p,cb){Object.assign(this.data,p);cb?.()},
    armNext(){this.armed++}}
  page.show=(motion,v={made:'一对'})=>page.paint({room:page.data.room,v},motion,()=>page.played++)
  return page
}
test('发牌最后一帧前无法出手，换街先收筹，牌型没有空窗，同版刷新不续动画',t=>{
  const page=timeline(t),d=page.data
  page.show({controlsAt:504,selfAt:544,until:680},{made:'高牌'})
  assert.ok(d.controlsPending)
  t.mock.timers.tick(503)
  page.paint({loading:false})
  assert.ok(d.controlsPending)
  t.mock.timers.tick(1)
  assert.ok(!d.controlsPending)
  assert.equal(page.played,1)
  page.show({poolAt:589,bankedBefore:350,controlsAt:613,faceAt:964,until:1073})
  t.mock.timers.tick(588)
  assert.equal(d.previousMade,'高牌')
  assert.equal(d.banking,true)
  assert.ok(d.controlsPending)
  t.mock.timers.tick(1)
  assert.ok(!d.banking)
  t.mock.timers.tick(24)
  assert.ok(!d.controlsPending)
  assert.equal(d.previousMade||d.v.made,'高牌')
  t.mock.timers.tick(351)
  assert.equal(d.previousMade||d.v.made,'一对')
  t.mock.timers.tick(109)
  assert.equal(d.motion,null)
})
test('派彩最后一枚落地后才开始下一手倒数，中途切后台清理，缓慢返回先保决策',t=>{
  const page=timeline(t),timer=t.mock.timers
  page.show({awardAt:1529,controlsAt:1529,until:1974},{done:true})
  timer.tick(1528)
  assert.equal(page.armed,0)
  assert.ok(page.data.controlsPending)
  timer.tick(1)
  assert.equal(page.armed,1)
  assert.ok(!page.data.controlsPending)
  page.show({awardAt:2000,controlsAt:2000,until:2450},{done:true})
  timer.tick(100)
  page.stopMotion()
  page.setData(clearStage())
  timer.tick(4000)
  assert.equal(page.armed,1)
  assert.deepEqual([page.data.motion,page.data.controlsPending],[null,false])
  page.turnUntil=Date.now()+3200
  page.show({controlsAt:504,until:680})
  assert.equal(page.data.motion,null)
  assert.equal(page.data.controlsPending,false)
})

test('灰档与邻档同价也不可提交，所有封顶路径都先弹出确认',()=>{
  const account={profile:{id:'local'}}
  const room=example(),v=describe(room,false)
  room.options.maxRaiseTo=6500
  v.quick=[{main:'1/2',n:400},{main:'2/3',n:400,disabled:true},
    {main:'1',n:6500,confirmAll:true},{main:'All-in',n:6500,all:true}]
  const calls=[]
  const page={...tableActions(()=>account,{}),data:{room,v},owner:'local',active:true,
    matchesTurn:()=>true,open:e=>calls.push(['confirm',e.currentTarget.dataset.n]),
    send:(op,a)=>calls.push([op,a.raiseTo])}
  for(const {main,n} of v.quick)page.quick({currentTarget:{dataset:{main,n}}})
  assert.deepEqual(calls,[['act',400],['confirm',6500],['confirm',6500]])
})

test('十二秒表盘每步向前，六秒约四成，最后三秒不跳帧，旧时钟仍匀速',()=>{
  const {sweepAngle}=require('../miniprogram/poker/clock.js')
  const angles=Array.from({length:13},(_,i)=>sweepAngle(12,12-i))
  assert.deepEqual([angles[0],angles[6],angles[12]],[0,150,360])
  for(let i=1;i<angles.length;i++)assert.ok(angles[i]-angles[i-1]>=20&&angles[i]-angles[i-1]<=40)
  assert.equal(sweepAngle(45,30),120)
})
