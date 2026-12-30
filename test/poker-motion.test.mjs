import test from 'node:test'
import assert from 'node:assert/strict'
import {act,deal,perspective} from '../server/poker/engine.mjs'
import {createTableTimeline} from '../miniprogram/poker/motion.js'
import {createTableSound} from '../miniprogram/poker/sound.js'

function play(stacks=[10000,10000],me=0,button=0) {
  const hand=deal(stacks,button), timeline=createTableTimeline()
  const room=(extra={})=>({id:'here',me,number:1,version:hand.history.length,
    hand:perspective(hand,me),...extra})
  const move=(action,raiseTo)=>{
    act(hand,hand.actor,{action,raiseTo})
    return room()
  }
  timeline.advance(null)
  return {hand,timeline,room,move}
}
const chips=(m,kind)=>m.transfers.filter(t=>t.kind===kind).map(x=>[x.seat,x.amount])
const cues=p=>p.sounds.map(s=>s.name)
const at=(p,key)=>p.sounds.find(s=>s.name===key).at

test('发牌按庄左顺序只向在局座位送两张暗牌，盲注与提示同一时序',()=>{
  const {timeline,room}=play([10000,0,10000,10000],3)
  const r=room()
  const {motion:m,sounds}=timeline.advance(r)
  assert.deepEqual(m.holes.map(c=>c.seat),[2,3,0])
  assert.deepEqual(chips(m,'bet'),[[2,50],[3,100]])
  assert.deepEqual(sounds.map(s=>s.name),['deal'])
  assert.equal(sounds[0].at,0)
  assert.ok(m.until<680)
  assert.deepEqual(m.board,[])
  assert.ok(!JSON.stringify(m).includes('rank')&&!JSON.stringify(m).includes('suit'))
  assert.equal(timeline.advance(r),undefined)
  assert.equal(timeline.advance(room({version:1})),undefined)
  assert.equal(timeline.advance(room({version:3})),undefined)
  assert.equal(timeline.advance(room({id:'other'})).motion,null)
})

test('跟注只飞实际补入额，换街从所有投入位置收拢，翻牌三张依序翻，转河不翻旧牌',()=>{
  const {timeline,room,move}=play()
  const first=timeline.advance(room())
  assert.ok(at(first,'turn')>=first.motion.selfAt)
  const call=timeline.advance(move('call'))
  assert.deepEqual(chips(call.motion,'bet'),[[0,50]])
  assert.equal(at(call,'call'),call.motion.transfers[0].at)
  const flop=timeline.advance(move('check'))
  assert.deepEqual(cues(flop),['check','sweep','deal'])
  assert.deepEqual(chips(flop.motion,'sweep'),[[0,100],[1,100]])
  assert.equal(at(flop,'sweep'),flop.motion.transfers[0].at)
  const cards=flop.motion.board
  assert.equal(cards.length,3)
  assert.equal(cards[0].at,at(flop,'deal'))
  assert.ok(cards[0].flip<cards[1].flip && cards[1].flip<cards[2].flip)
  for(const i of [3,4]) {
    assert.equal(timeline.advance(move('check')).motion,null)
    const next=timeline.advance(move('check'))
    assert.deepEqual(cues(next),['check','deal'])
    assert.equal(next.motion.board.length,i+1)
    assert.ok(next.motion.board.slice(0,i).every(x=>x===null))
    assert.equal(next.motion.board[i].at,at(next,'deal'))
  }
  timeline.advance(move('check'))
  const end=timeline.advance(move('check'))
  assert.deepEqual(cues(end),['check','win'])
  assert.ok(end.motion.transfers.every(t=>t.kind==='payout'))
  assert.equal(end.motion.transfers[0].at,at(end,'win'))
})

test('弃牌结束时未跟的差额退回，不记作中奖，不把本街有投入的弃牌者漏掉',()=>{
  const {timeline,room,move}=play()
  timeline.advance(room())
  const raise=timeline.advance(move('raise',580))
  assert.deepEqual(chips(raise.motion,'bet'),[[0,530]])
  const closed=move('fold')
  const end=timeline.advance(closed)
  assert.deepEqual(chips(end.motion,'sweep'),[[0,100],[1,100]])
  assert.deepEqual(chips(end.motion,'refund'),[[0,480]])
  assert.deepEqual(chips(end.motion,'payout'),[[0,200]])
  assert.equal(end.motion.board.length,0)
  assert.ok(at(end,'win')>at(end,'sweep')+200)
  assert.equal(timeline.advance({...closed,version:20}),undefined)
})

test('跨多街直接结算时，先收齐筹码和翻公共牌，再按服务器边池、平分、退还结果派发',()=>{
  const {timeline,room,move,hand}=play([300,601,1000,1000],0)
  timeline.advance(room())
  move('raise',1000)
  move('call')
  move('call')
  const r=move('fold')
  assert.ok(hand.result && hand.result.pots.length>=3)
  const end=timeline.advance(r)
  assert.deepEqual(cues(end),['fold','sweep','deal','win'])
  assert.equal(end.motion.board.length,5)
  assert.ok(at(end,'win')>end.motion.board[4].flip)
  const incoming=hand.stacks.map(()=>0)
  for(const t of end.motion.transfers)if(t.kind==='payout'||t.kind==='refund')incoming[t.seat]+=t.amount
  assert.deepEqual(incoming,r.hand.result.payouts)
  assert.ok(end.motion.until<2300)
  const split=play()
  split.timeline.advance(split.room())
  split.move('raise',10000)
  const last=split.move('call')
  last.hand.result.pots=[{amount:20000,winners:[1,0],refund:false}]
  last.hand.result.payouts=[10000,10000]
  const p=split.timeline.advance(last)
  assert.deepEqual(chips(p.motion,'payout'),[[0,10000],[1,10000]])
  assert.equal(p.sounds.filter(a=>a.name==='win').length,1)
})

test('静音、坏解码器、恢复旧桌、切换账号与下一手都能给出正确画面',()=>{
  const {room,move}=play()
  const sound=createTableSound({})
  try {
    sound.update(null)
    sound.setEnabled(false)
    const start=sound.update(room())
    assert.equal(start.holes.length,2)
    sound.setEnabled(true)
    assert.deepEqual(chips(sound.update(move('call')),'bet'),[[0,50]])
    sound.pause()
    const flop=move('check')
    assert.equal(sound.update(flop),null)
    assert.equal(sound.update({...flop,me:1}),null)
    assert.equal(sound.update({...flop,me:0}),null)
    const next=play().room({version:9,number:2})
    assert.equal(sound.update(next).holes.length,2)
    assert.equal(sound.update(null),null)
    assert.equal(sound.update(flop),null)
  } finally { sound.destroy() }
})

test('延迟两街的刷新只收历史投入一次，本街新下注跟在翻牌后，不吃进旧底池',()=>{
  const {timeline,room,move}=play()
  timeline.advance(room())
  move('call')
  move('check')
  move('raise',300)
  move('call')
  const p=timeline.advance(move('raise',250))
  assert.deepEqual(chips(p.motion,'sweep'),[[0,400],[1,400]])
  assert.deepEqual(p.motion.collection.map(m=>m.amount),[400,400])
  const bets=p.motion.transfers.filter(t=>t.kind==='bet')
  assert.deepEqual(bets.filter(a=>a.at>at(p,'sweep')).map(t=>t.amount),[250])
  assert.ok(bets.at(-1).at>p.motion.board[3].flip)
  const e=timeline.advance(move('fold'))
  assert.deepEqual(chips(e.motion,'sweep'),[])
  assert.deepEqual(chips(e.motion,'refund'),[[1,250]])
  assert.deepEqual(chips(e.motion,'payout'),[[1,800]])
})

test('连续快速迎来下一手，中断旧收池且不重复播牌，结算刷新不重新发奖',()=>{
  const {timeline,room,move}=play()
  timeline.advance(room())
  const p=timeline.advance(move('fold'))
  const next=play([9950,10050],0,1)
  const r=next.room({version:17,number:2})
  const opening=timeline.advance(r)
  assert.deepEqual(cues(opening),['deal'])
  assert.ok(opening.motion.transfers.every(t=>t.kind==='bet'))
  assert.equal(timeline.advance(room()),undefined)
  assert.equal(timeline.advance(r),undefined)
  assert.ok(p.motion.transfers.every(t=>!opening.motion.transfers.some(s=>s.key===t.key)))
})
