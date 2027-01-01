import test from 'node:test'
import assert from 'node:assert/strict'
import {act,deal,perspective,spectator} from '../server/poker/engine.mjs'
import {createTableTimeline} from '../miniprogram/poker/motion.js'
import {createTableSound} from '../miniprogram/poker/sound.js'

const cues=plan=>plan.sounds.map(s=>s.name)
const chips=(plan,kind)=>plan.motion.transfers.filter(t=>t.kind===kind).map(t=>[t.seat,t.amount])
const idle={motion:null,sounds:[]}
function snapshot(hand,me,version,extra={}) {
  const view=me===-1?spectator(hand):perspective(hand,me)
  return {id:'table',edition:3,number:1,phase:hand.result?'settled':'playing',me,version,hand:view,
    players:hand.stacks.map((_,i)=>({place:i*2})),watching:me===-1,...extra}
}

test('每席一颗前注先飞到池，随后第三盲和补盲落桌，换街仅扫一次活注',()=>{
  const timeline=createTableTimeline()
  const hand=deal(Array(4).fill(2000),0,{ante:true,straddle:true,posts:[1],postStraddle:true})
  timeline.advance(null)
  const start=timeline.advance(snapshot(hand,0,1))
  assert.deepEqual(cues(start),['sweep','deal','turn'])
  const {anteUntil,anteTotal,transfers,holes}=start.motion
  assert.ok(anteUntil>=190 && anteUntil<=240)
  assert.equal(anteTotal,200)
  assert.deepEqual(chips(start,'ante'),[[1,50],[2,50],[3,50],[0,50]])
  assert.ok(transfers.slice(0,4).every(t=>t.kind==='ante' && t.at===0 && t.pieces.length===1))
  assert.equal(start.sounds[0].at,0)
  assert.equal(start.sounds[1].at,holes[0].at)
  assert.ok(holes[0].at>=254,'收筹声完整播完再响发牌声')
  assert.deepEqual(chips(start,'bet'),[[1,50],[2,100],[3,200],[1,150]])
  assert.deepEqual(transfers.slice(4).map(t=>t.at-anteUntil),[0,24,48,72])
  assert.ok(transfers.at(-1).at<holes[0].at)
  assert.deepEqual(holes.map(c=>c.seat),[1,2,3,0])
  assert.ok(start.motion.selfAt<start.sounds[2].at && start.sounds[2].at<start.motion.until)
  assert.equal(timeline.advance(snapshot(hand,0,2)),undefined)
  act(hand,0,{action:'call'})
  act(hand,1,{action:'check'})
  act(hand,2,{action:'call'})
  act(hand,3,{action:'check'})
  const flop=timeline.advance(snapshot(hand,0,6))
  assert.deepEqual(cues(flop),['check','call','check','sweep','board'])
  assert.deepEqual(chips(flop,'ante'),[])
  assert.equal(flop.motion.anteTotal,undefined)
  assert.deepEqual(chips(flop,'sweep'),[[0,200],[1,200],[2,200],[3,200]])
  assert.deepEqual(flop.motion.collection.map(t=>t.amount),[200,200,200,200])
  assert.equal(hand.pot,1000)
  assert.equal(flop.motion.sweepAt,flop.motion.board[0].at)
  assert.equal(flop.sounds.at(-1).at,flop.motion.board[0].flip)
})

test('翻前弃牌结算，前注参与派奖却不二次收筹，未跟注金额与主池一起送回',()=>{
  const timeline=createTableTimeline()
  const hand=deal([1000,1000],0,{ante:true})
  timeline.advance(snapshot(hand,0,1))
  act(hand,0,{action:'raise',raiseTo:300})
  act(hand,1,{action:'fold'})
  const end=timeline.advance(snapshot(hand,0,3))
  assert.deepEqual(cues(end),['raise','fold','sweep','win'])
  assert.deepEqual(chips(end,'bet'),[[0,250]])
  assert.deepEqual(hand.result.pots,[{amount:300,winners:[0],refund:false},{amount:200,winners:[0],refund:true}])
  assert.equal(end.motion.bankedBefore,100)
  assert.deepEqual(chips(end,'refund'),[])
  assert.deepEqual(chips(end,'sweep'),[[0,300],[1,100]])
  assert.deepEqual(chips(end,'payout'),[[0,500]])
  assert.equal(end.motion.youWin,true)
})

test('前注扣光仍发牌，前注按实付各飞一次，无街注，只跑一次公共牌和结算',()=>{
  const timeline=createTableTimeline()
  const hand=deal([35,20],0,{ante:true})
  timeline.advance({id:'table',phase:'waiting',number:0,version:1,me:0,players:[{place:0}],hand:null})
  const end=timeline.advance(snapshot(hand,0,2))
  assert.deepEqual(cues(end),['sweep','deal','board','board','board','win'])
  assert.ok(end.motion.reveals.every(at=>at>end.motion.selfAt && at<end.motion.board[0].at))
  assert.equal(end.motion.controlsAt,end.motion.awardAt)
  assert.deepEqual(chips(end,'ante'),[[1,20],[0,35]])
  assert.equal(end.motion.anteTotal,55)
  assert.equal(end.motion.sweepAt,undefined)
  assert.deepEqual(end.motion.holes.map(c=>c.seat),[1,0])
  assert.deepEqual(chips(end,'bet'),[])
  assert.deepEqual(chips(end,'sweep'),[])
  assert.deepEqual(chips(end,'refund'),[[0,15]])
  assert.equal(chips(end,'payout').reduce((sum,[,n])=>sum+n,0),40)
  assert.equal(timeline.advance(snapshot(hand,0,3)),undefined)
})

test('固定座换数组下标仍能接住新手，已过期的旧手和不同物理位置不补播',()=>{
  const timeline=createTableTimeline()
  const first=deal([5000,5000],0)
  const old=snapshot(first,1,1)
  timeline.advance(old)
  const hand=deal([5000,5000,5000],0,{ante:true})
  const players=[{place:0},{place:1},{place:2}]
  const start=snapshot(hand,2,2,{players,number:2})
  const next=timeline.advance(start)
  assert.deepEqual(cues(next),['sweep','deal'])
  assert.equal(next.motion.selfAt,next.motion.holes.find(c=>c.seat===2).at+204)
  assert.equal(timeline.advance(old),undefined)
  assert.equal(timeline.advance(start),undefined)
  const moved=snapshot(hand,2,3,{players:[{place:0},{place:1},{place:4}],number:3})
  assert.deepEqual(timeline.advance(moved),idle)
})

test('旁观切入和回座不追播本手，仍看得到公开的下一手和派奖',()=>{
  const timeline=createTableTimeline()
  const hand=deal([5000,5000],0,{ante:true})
  timeline.advance(snapshot(hand,0,1))
  assert.deepEqual(timeline.advance(snapshot(hand,-1,2)),idle)
  const watch=snapshot(hand,-1,3,{number:2})
  const next=timeline.advance(watch)
  assert.deepEqual(cues(next),['sweep','deal'])
  assert.equal(next.motion.selfAt,undefined)
  assert.equal(timeline.advance({...watch,version:4}),undefined)
  act(hand,0,{action:'fold'})
  const settled=timeline.advance(snapshot(hand,-1,5,{number:2}))
  assert.equal(settled.motion.youWin,false)
  assert.deepEqual(chips(settled,'sweep'),[[0,50],[1,100]])
  assert.deepEqual(chips(settled,'payout'),[[1,250]])
  assert.deepEqual(chips(settled,'refund'),[])
  assert.equal(settled.motion.victoryAt,undefined)
  assert.deepEqual(timeline.advance({...watch,number:2,me:1,watching:false,phase:'queued',hand:null,version:6}),idle)
  const joined=deal([4000,4000,4000],0,{ante:true,posts:[1]})
  const r=snapshot(joined,1,7,{number:3})
  assert.deepEqual(cues(timeline.advance(r)),['sweep','deal'])
  assert.equal(timeline.advance({...r,version:8}),undefined)
})

test('本席暂离、等待补发、回座或转旁观时清旧画面，不把过期本人提示带到新角色',()=>{
  const hand=deal([5000,5000,5000],0,{ante:true})
  const current=snapshot(hand,0,1)
  const played=[]
  const sound=createTableSound({createInnerAudioContext:()=>({
    onEnded(){},onError(){},play(){played.push(this.src)},destroy(){}
  })})
  try {
    for(const change of [{watching:true},{waitingSeat:true},
      {players:[{place:0,awayUntil:9999},...current.players.slice(1)]}]) {
      sound.pause()
      let ready
      sound.update(current,(_,start)=>{ready=start})
      const changed={...current,version:2,...change}
      assert.equal(sound.update(changed),null)
      ready()
      assert.deepEqual(played,[])
      assert.equal(sound.update({...changed,version:3}),undefined)
    }
  } finally {sound.destroy()}
  const timeline=createTableTimeline()
  timeline.advance(current)
  const skip=deal([0,5000,5000],1,{ante:true})
  const players=[{place:0,awayUntil:9999},{place:2},{place:4}]
  const away=snapshot(skip,0,4,{number:2,players})
  const start=timeline.advance(away)
  assert.deepEqual(chips(start,'ante'),[[2,50],[1,50]])
  assert.equal(start.motion.anteTotal,100)
  assert.deepEqual(start.motion.holes.map(c=>c.seat),[2,1])
  assert.equal(start.motion.selfAt,undefined)
  const waiting={...away,version:5,waitingSeat:true,players:[{place:0,waiting:true},...players.slice(1)]}
  assert.deepEqual(timeline.advance(waiting),idle)
  assert.equal(timeline.advance({...waiting,version:6}),undefined)
  assert.deepEqual(cues(timeline.advance({...current,number:3,version:7})),['sweep','deal','turn'])
})

test('重连或排队错过开局不追播，后续首个真实行动有声，未知动作不取音效',()=>{
  const hand=deal([2000,2000],0,{ante:true})
  const timeline=createTableTimeline()
  timeline.advance(snapshot(hand,1,1,{phase:'queued',hand:null}))
  act(hand,0,{action:'call'})
  const late=snapshot(hand,1,2,{number:2})
  assert.deepEqual(timeline.advance(late),{motion:null,sounds:[{name:'turn',at:0}]})
  act(hand,1,{action:'check'})
  const flop=snapshot(hand,1,3,{number:2})
  assert.deepEqual(cues(timeline.advance(flop)),['check','sweep','board','turn'])
  const future={...flop,version:4,hand:{...flop.hand,history:[...flop.hand.history,{seat:0,action:'unknown',street:1,paid:0}]}}
  assert.equal(timeline.advance(future),undefined,'未知动作不打断或重复当前轮次提示')
})

test('候补按物理位置入座，另一物理位置的回包只同步现状。旁观直接入座可发新牌',()=>{
  const hand=deal([5000,5000],0,{ante:true})
  for(const place of [0,4]) {
    const timeline=createTableTimeline()
    timeline.advance({id:'table',number:1,version:8,me:1,players:[{place:2},{place}],phase:'queued',hand:null})
    const next=snapshot(hand,0,9,{number:2})
    const start=timeline.advance(next)
    assert.deepEqual(cues(start),place===0?['sweep','deal','turn']:['turn'])
    assert.equal(!!start.motion?.selfAt,place===0)
    assert.equal(timeline.advance({...next,version:10}),undefined)
  }
  const timeline=createTableTimeline()
  timeline.advance(snapshot(hand,-1,1))
  const next=snapshot(hand,0,2,{number:2})
  const joined=timeline.advance(next)
  assert.deepEqual(cues(joined),['sweep','deal','turn'])
  assert.ok(joined.motion.selfAt)
  assert.deepEqual(timeline.advance({...next,version:3,id:'other'}),{motion:null,sounds:[{name:'turn',at:0}]})
})

test('旁观者只接收公开摊牌，观战时换手、暂离倒计时、换候补和点赞不会重复发牌或派奖',()=>{
  const hand=deal([5000,0,5000],0,{ante:true})
  const timeline=createTableTimeline()
  timeline.advance(snapshot(hand,-1,1))
  const players=[{place:0},{place:3,awayUntil:50000},{place:6}]
  const room=version=>snapshot(hand,-1,version,{number:2,players})
  const next=timeline.advance(room(2))
  assert.deepEqual(next.motion.holes.map(c=>c.seat),[2,0])
  assert.deepEqual(chips(next,'ante'),[[2,50],[0,50]])
  assert.equal(next.motion.selfAt,undefined)
  players[1].awayUntil=0
  players[1].waiting=true
  assert.equal(timeline.advance({...room(3),queue:[{place:4}]}),undefined)
  act(hand,0,{action:'raise',raiseTo:4950})
  const push=timeline.advance(room(4))
  assert.deepEqual(cues(push),['allin'])
  act(hand,2,{action:'call'})
  const end=timeline.advance(room(5))
  assert.deepEqual(cues(end),['allin','sweep','board','board','board','win'])
  assert.deepEqual(end.motion.reveals.map(Boolean),[true,false,true])
  assert.equal(end.motion.youWin,false)
  assert.equal(timeline.advance({...room(6),social:{likes:[1,0,0]}}),undefined)
})

test('只看本手实际前注，忽略空席、重复或无效条目，无前注仍按原时刻发牌',()=>{
  const timeline=createTableTimeline()
  const hand=deal([1000,0,1000],0,{ante:true})
  const room=snapshot(hand,0,1,{ante:false,deadline:987654})
  const first=room.hand.history[0]
  room.hand.history.unshift({...first,seat:1},{...first,seat:12},{...first,paid:-1},{...first,paid:0},first)
  const original=structuredClone(room)
  timeline.advance(null)
  const opening=timeline.advance(room)
  assert.deepEqual(chips(opening,'ante'),[[2,50],[0,50]])
  assert.equal(opening.motion.anteTotal,100)
  assert.deepEqual(room,original)
  const plain=snapshot(deal([1000,0,1000],0),0,2,{number:2,ante:true})
  const next=timeline.advance(plain)
  assert.deepEqual(next.sounds,[{name:'deal',at:0},{name:'turn',at:440}])
  assert.deepEqual(chips(next,'ante'),[])
  assert.equal(next.motion.anteTotal,undefined)
  assert.equal(next.motion.anteUntil,undefined)
  assert.equal(next.motion.holes[0].at,76)
})

test('前注阶段切后台或转为旁观，取消后续声音，恢复同手无需重复收筹',t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000})
  const events=[]
  const sound=createTableSound({createInnerAudioContext:()=>({
    onEnded(){},onError(){},play(){events.push(this.src)},destroy(){}
  })})
  try {
    const hand=deal([1000,1000],0,{ante:true})
    const first=snapshot(hand,0,1)
    sound.update(null)
    const motion=sound.update(first)
    t.mock.timers.tick(motion.anteUntil)
    assert.deepEqual(events,['/poker/sfx/sweep.mp3'])
    assert.equal(sound.update({...first,version:2}),undefined)
    assert.equal(sound.update(snapshot(hand,-1,3)),null)
    t.mock.timers.tick(1500)
    assert.deepEqual(events,['/poker/sfx/sweep.mp3'])
    const second=snapshot(hand,0,4,{number:2})
    assert.ok(sound.update(second).anteUntil)
    sound.pause()
    t.mock.timers.tick(1500)
    assert.equal(sound.update(second),null)
    assert.deepEqual(events,['/poker/sfx/sweep.mp3','/poker/sfx/sweep.mp3','/poker/sfx/turn.mp3'])
  } finally {sound.destroy()}
})
