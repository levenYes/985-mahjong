import assert from 'node:assert/strict'
import test from 'node:test'
import {duelAward,duelRound,reserveLeaders} from '../server/peak-duel-rules.mjs'

const player=(person,rating,picks=[],completed=5)=>({person,rating,picks,completed})
const issued=(round,attacker,defender)=>({round,attacker,defender})
const match=(attacker,defender,stake)=>({attacker,defender,stake})

test('按榜上名次固定前二含并列，尚未满五场的上榜者保留名次但暂不能参战',()=>{
  const p=[{...player('early',1100,[],4),played:16},player('second',1010),player('third',1005)]
  assert.deepEqual(reserveLeaders([]),[])
  assert.deepEqual(reserveLeaders(p.slice(0,2)),['early','second'])
  assert.deepEqual(reserveLeaders([...p,player('other',1010)]),['early','second','other'])
  assert.deepEqual(reserveLeaders([...p,player('other',1100)]),['early','other'])
  assert.deepEqual(reserveLeaders([...p,{...player('hidden',1200,[],0),played:3}]),['early','second'])
})

test('双方都须满五场，只能选更高分，未报名也可被选，名额与意向无关',()=>{
  const players=[player('a',1000,['old','b']),player('old',999),player('same',1000,['a']),
    player('b',1001),player('early',1010,['top'],4),player('top',1033)]
  const {candidates,counts,pairs}=duelRound({round:8,players,history:[]})
  assert.deepEqual(candidates.get('early'),[])
  assert.deepEqual(candidates.get('a'),['b','top'])
  assert.deepEqual(candidates.get('same'),['b','top'])
  assert.deepEqual(candidates.get('top'),[])
  assert.deepEqual(counts.get('a'),{sent:0,received:0})
  assert.deepEqual(pairs,[match('a','b',1)])
})

test('已报名的中间分选手先守，不能抢先挑战高分躲守，另一名可接着配',()=>{
  const players=[player('a',1000,['c','b']),player('b',1007,['c']),player('c',1050),player('d',1010,['c'])]
  const {pairs}=duelRound({round:8,players,history:[],draw:['b','c','d','a']})
  assert.deepEqual(pairs,[match('a','b',7),match('d','c',20)])
})

test('同分收信人按抽签处理，无首备之分，争抢失败者仍可挑战另一人',()=>{
  const players=[player('a',1000,['c','b']),player('b',1010),player('c',1010),player('d',1002,['b','c'])]
  const pairs=draw=>duelRound({round:9,players,draw,history:[]}).pairs
  assert.deepEqual(pairs(['b','c','a','d']),[match('a','b',10),match('d','c',8)])
  assert.deepEqual(pairs(['c','b','d','a']),[match('d','c',8),match('a','b',10)])
  assert.deepEqual(pairs(),pairs())
})

test('争夺同一人优先已发较少者，已发相同才看抽签，不看分差或报名顺序',()=>{
  const players=[player('a',1000,['d']),player('b',1001,['d']),player('c',1002,['d']),player('d',1010)]
  const history=[issued(8,'a','b'),issued(9,'a','c')]
  const {pairs,counts}=duelRound({round:10,players,history,draw:['a','c','b','d']})
  assert.deepEqual(pairs,[match('c','d',8)])
  assert.deepEqual(counts.get('a'),{sent:2,received:0})
  assert.deepEqual(counts.get('b'),{sent:0,received:1})
  assert.deepEqual(counts.get('c'),{sent:0,received:1})
})

test('发满三次不能再攻，仍可守，同两人即使交换攻守也不可再战',()=>{
  const players=[player('a',1005,['top']),player('b',1000,['a']),player('c',1010),player('d',1020),
    player('e',1001,['a']),player('top',1050)]
  const history=[issued(8,'a','b'),issued(9,'a','c'),issued(10,'a','d')]
  const {pairs,candidates,counts}=duelRound({round:11,players,history})
  assert.deepEqual(candidates.get('a'),[])
  assert.deepEqual(candidates.get('b'),['e','c','top'])
  assert.deepEqual(counts.get('a'),{sent:3,received:0})
  assert.deepEqual(pairs,[match('e','a',4)])
})

test('守擂分两段各一次，跨段仍要隔一轮，历史不依赖传入顺序',()=>{
  const players=[player('a',1000,['b']),player('b',1007)]
  const first=issued(8,'c','b'), last=issued(10,'d','b'), second=issued(11,'e','b')
  const play=(round,history)=>duelRound({round,players,history})
  assert.deepEqual(play(10,[first]).pairs,[])
  assert.deepEqual(play(11,[first]).pairs,[match('a','b',7)])
  assert.deepEqual(play(11,[last]).pairs,[])
  assert.deepEqual(play(12,[last]).pairs,[match('a','b',7)])
  const end=play(13,[second,first])
  assert.deepEqual(end.pairs,[])
  assert.deepEqual(end.counts.get('b'),{sent:0,received:2})
})

test('第十天冻结前二后仅十一、十二免守，换位不换人，保护期间仍能进攻',()=>{
  const reserved=reserveLeaders([player('a',1000),player('b',1020),player('c',1030),player('d',1010)])
  const players=[player('a',1000,['b']),player('b',1010,['d']),player('c',1030),player('d',1020)]
  const play=round=>duelRound({round,players,reserved,history:[]})
  assert.deepEqual(play(10).pairs,[match('a','b',10)])
  for(const round of [11,12]){
    assert.deepEqual(play(round).candidates.get('a'),['d'])
    assert.deepEqual(play(round).pairs,[match('b','d',10)])
  }
  assert.deepEqual(play(13).pairs,[match('a','b',10)])
  assert.deepEqual(duelRound({round:13,players:players.slice(1,3),reserved,history:[]}).pairs,[])
})

test('无效、重复和未填的申请不增加次数，不因无效选项丢掉另一个有效对象',()=>{
  const players=[player('a',1000,['gone','b']),player('b',1007),player('c',1010,['c','b']),
    player('d',1020,['top','top']),player('e',1030,null),player('top',1040)]
  const {counts,pairs}=duelRound({round:8,players,history:[]})
  assert.deepEqual(pairs,[match('a','b',7),match('d','top',20)])
  for(const c of counts.values()) assert.deepEqual(c,{sent:0,received:0})
})

test('报名期外不发起，仍能读取已发次数，空榜无配对',()=>{
  const players=[player('a',1000,['b']),player('b',1007)]
  for(const round of [7,14]){
    const {pairs,candidates,counts}=duelRound({round,players,history:round===14?[issued(13,'a','c')]:[]})
    assert.deepEqual(pairs,[])
    assert.deepEqual(candidates.get('a'),[])
    assert.deepEqual(counts.get('a'),{sent:round===14?1:0,received:0})
  }
  assert.deepEqual(duelRound({round:8,players:[],history:[]}),{pairs:[],counts:new Map(),candidates:new Map()})
})

test('同轮增量传入的既有战书锁定双方，不重复使用名额，也不修改输入',()=>{
  const data={round:8,players:[player('a',1000,['b']),player('b',1007,['c']),player('c',1010),
    player('d',990,['a'])],history:[issued(8,'a','b')],draw:['c','a','b','d']}
  const before=structuredClone(data)
  const {pairs,counts}=duelRound(data)
  assert.deepEqual(pairs,[])
  assert.deepEqual(counts.get('b'),{sent:0,received:1})
  assert.deepEqual(data,before)
})

test('不限八人，超过百人的同分冲突也能按抽签配满且各仅一次',()=>{
  const players=Array.from({length:202},(_,i)=>i<101?
    player('a'+i,999,['d0','d'+i]):player('d'+(i-101),1000))
  const {pairs}=duelRound({round:8,players,draw:players.map(p=>p.person),history:[]})
  assert.deepEqual(pairs,Array.from({length:101},(_,i)=>match('a'+i,'d'+i,1)))
})

test('攻方没打完优先于守方的任何决定，守方零分也不加分',()=>{
  for(const reply of ['pending','refuse','accept']) for(const attackNet of [null,undefined]){
    assert.deepEqual(duelAward({stake:7,reply,attackNet,defenseNet:0}),
      {attackDelta:-7,defenseDelta:0,outcome:'forfeit'})
  }
})

test('攻方零分为完赛，拒绝与超时均转一半向上取整，接后未完转全部',()=>{
  for(const stake of [1,7,20]) for(const defenseNet of [null,undefined]){
    const award=reply=>duelAward({stake,reply,attackNet:0,defenseNet})
    const cost=Math.ceil(stake/2)
    assert.deepEqual(award('refuse'),{attackDelta:cost,defenseDelta:-cost,outcome:'refused'})
    assert.deepEqual(award('pending'),{attackDelta:cost,defenseDelta:-cost,outcome:'timeout'})
    assert.deepEqual(award('accept'),{attackDelta:stake,defenseDelta:-stake,outcome:'unfinished'})
  }
})

test('都完赛直接比较净分，败者扣分时守方不加分，含负数与零分平局',()=>{
  const award=(attackNet,defenseNet)=>duelAward({stake:7,reply:'accept',attackNet,defenseNet})
  assert.deepEqual(award(0,-5),{attackDelta:7,defenseDelta:-7,outcome:'won'})
  assert.deepEqual(award(-1,0),{attackDelta:-7,defenseDelta:0,outcome:'lost'})
  assert.deepEqual(award(0,0),{attackDelta:0,defenseDelta:0,outcome:'tie'})
})
