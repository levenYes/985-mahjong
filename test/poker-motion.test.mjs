import test from 'node:test'
import assert from 'node:assert/strict'
import {act,deal,perspective} from '../server/poker/engine.mjs'
import {createTableTimeline} from '../miniprogram/poker/motion.js'
import {createTableSound} from '../miniprogram/poker/sound.js'
import {describe} from '../miniprogram/poker/view.js'

function play(stacks=[10000,10000],me=0,button=0,rules) {
  const hand=deal(stacks,button,rules), timeline=createTableTimeline()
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

test('第三盲、补盲随开局落筹，弃牌者的补盲与小盲仍从各自座位收回',()=>{
  const {timeline,room,move}=play(Array(5).fill(10000),4,0,{straddle:true,posts:[4]})
  const r=room()
  const first=timeline.advance(r)
  assert.deepEqual(cues(first),['deal','turn'])
  assert.deepEqual(chips(first.motion,'bet'),[[1,50],[2,100],[3,200],[4,100]])
  assert.ok(first.motion.transfers.every(t=>t.at<first.motion.holes[0].at))
  assert.equal(timeline.advance(r),undefined)
  assert.deepEqual(cues(timeline.advance(move('fold'))),['fold'])
  timeline.advance(move('call'))
  timeline.advance(move('fold'))
  timeline.advance(move('call'))
  const flop=timeline.advance(move('check'))
  assert.deepEqual(chips(flop.motion,'sweep'),[[0,200],[1,50],[2,200],[3,200],[4,100]])
  assert.equal(flop.motion.sweepAt,flop.motion.board[0].at)
})

test('排队者下手补空座，以正式座位发牌补盲，错过开局和普通换座均不追播',()=>{
  const {timeline,room,move}=play(Array(5).fill(10000),1,1,{straddle:true,posts:[1]})
  const queue=room({phase:'queued',me:4,hand:null,version:8})
  const start=room({phase:'playing',number:2,version:9})
  assert.equal(timeline.advance(queue).motion,null)
  const p=timeline.advance(start)
  assert.deepEqual(cues(p),['deal'])
  assert.deepEqual(chips(p.motion,'bet'),[[2,50],[3,100],[4,200],[1,100]])
  assert.equal(p.motion.selfAt,p.motion.holes.find(c=>c.seat===1).at+204)
  assert.equal(timeline.advance(start),undefined)
  const late={...move('call'),number:2,version:10}
  for(const first of [queue,{...queue,me:1}]) {
    timeline.reset()
    timeline.advance(first)
    assert.equal(timeline.advance(late).motion,null)
  }
  timeline.reset()
  timeline.advance({...queue,phase:'waiting'})
  assert.equal(timeline.advance(start).motion,null)
})

test('跟注只飞实际补入额，收筹同时发三张牌背，翻面声与首张翻面同步',()=>{
  const {timeline,room,move}=play()
  const first=timeline.advance(room())
  assert.ok(at(first,'turn')>=first.motion.selfAt)
  const call=timeline.advance(move('call'))
  assert.deepEqual(chips(call.motion,'bet'),[[0,50]])
  assert.equal(at(call,'call'),call.motion.transfers[0].at)
  const flop=timeline.advance(move('check'))
  assert.deepEqual(cues(flop),['check','sweep','board'])
  assert.deepEqual(chips(flop.motion,'sweep'),[[0,100],[1,100]])
  assert.equal(at(flop,'sweep'),flop.motion.transfers[0].at)
  const cards=flop.motion.board
  assert.equal(cards.length,3)
  assert.equal(cards[0].at,flop.motion.sweepAt)
  assert.ok(cards.every(c=>!c.faceUp && c.at+174<flop.motion.sweepAt+249),'第三张落桌时仍有筹码在飞')
  assert.equal(cards[0].flip,at(flop,'board'))
  assert.ok(cards[0].flip>=cards[2].at+174+65,'三张都落桌后才开始翻面')
  assert.ok(cards[0].flip<cards[1].flip && cards[1].flip<cards[2].flip)
  for(const i of [3,4]) {
    const tapped=timeline.advance(move('check'))
    assert.deepEqual(cues(tapped),['check','turn'])
    const [tap]=tapped.motion.actions
    assert.deepEqual([tap.kind,tap.seat,tap.at,tap.echo],['check',1,0,190])
    assert.ok(tapped.motion.until>=tap.echo+140 && at(tapped,'turn')>tap.echo+125)
    const next=timeline.advance(move('check'))
    assert.deepEqual(cues(next),['check','board'])
    assert.equal(next.motion.board.length,i+1)
    assert.ok(next.motion.board.slice(0,i).every(x=>x===null))
    assert.equal(next.motion.board[i].at,at(next,'board'))
  }
  timeline.advance(move('check'))
  const end=timeline.advance(move('check'))
  assert.deepEqual(cues(end),['check','win'])
  const show=end.motion.reveals[0]
  assert.ok(end.motion.actions[0].echo+120<show)
  assert.deepEqual(end.motion.reveals,[380,380])
  assert.ok(at(end,'win')>=show+330)
  assert.ok(end.motion.transfers.every(t=>t.kind==='payout'))
  assert.equal(end.motion.transfers[0].at,at(end,'win'))
})

test('第四张背面落桌再翻，第五张正面飞入，快速刷新和全下补牌都先公开转牌',()=>{
  for(const batch of [false,true]) {
    const {timeline,room,move}=play()
    timeline.advance(room())
    move('call')
    timeline.advance(move('check'))
    if(batch) {
      timeline.advance(move('raise',9900))
    } else {
      move('check')
      const turn=timeline.advance(move('check'))
      assert.equal(turn.motion.board.length,4)
      assert.ok(!turn.motion.board[3].faceUp && turn.motion.board[3].flip>turn.motion.board[3].at)
      timeline.advance(move('check'))
    }
    const end=timeline.advance(move(batch?'call':'check'))
    const {board,faceAt}=end.motion
    const river=board[4]
    assert.equal(river.faceUp,true)
    assert.equal(river.flip,undefined)
    assert.ok(river.at<faceAt && faceAt<end.motion.until)
    if(batch) {
      assert.ok(!board[3].faceUp && board[3].flip+126<=river.at)
      assert.ok(at(end,'win')>=river.at+240)
    } else {
      assert.ok(board.slice(0,4).every(c=>c===null))
      assert.equal(river.at,at(end,'board'))
    }
  }
})

test('弃牌结束时未跟的差额一起收派但账本仍列退款，不漏掉有投入的弃牌者',()=>{
  const {timeline,room,move}=play()
  timeline.advance(room())
  const raise=timeline.advance(move('raise',580))
  assert.deepEqual(chips(raise.motion,'bet'),[[0,530]])
  const closed=move('fold')
  const ledger=structuredClone(closed.hand.result)
  const end=timeline.advance(closed)
  assert.deepEqual(cues(end),['fold','sweep','win'])
  const [discard]=end.motion.actions
  assert.deepEqual([discard.kind,discard.seat,discard.at],['fold',1,at(end,'fold')])
  assert.ok(end.motion.sweepAt>discard.at+270)
  assert.equal(end.motion.reveals,undefined)
  assert.deepEqual(chips(end.motion,'sweep'),[[0,580],[1,100]])
  assert.deepEqual(chips(end.motion,'refund'),[])
  assert.deepEqual(chips(end.motion,'payout'),[[0,680]])
  assert.deepEqual(closed.hand.result,ledger)
  assert.deepEqual(ledger.pots,[{amount:200,winners:[0],refund:false},{amount:480,winners:[0],refund:true}])
  assert.equal(ledger.net[0],100)
  assert.equal(end.motion.youWin,true)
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
  assert.deepEqual(cues(end),['fold','sweep','board','board','board','win'])
  assert.equal(end.motion.reveals[2],0,'弃牌座位不亮')
  assert.equal(end.motion.reveals.filter(Boolean).length,3)
  assert.ok(Math.min(...end.motion.reveals.filter(Boolean))>end.motion.poolAt)
  assert.ok(at(end,'board')>=Math.max(...end.motion.reveals)+300)
  assert.equal(end.motion.board.length,5)
  assert.equal(end.motion.board[4].faceUp,true)
  assert.ok(at(end,'win')>=end.motion.board[4].at+240)
  const incoming=hand.stacks.map(()=>0)
  for(const t of end.motion.transfers)if(t.kind==='payout'||t.kind==='refund')incoming[t.seat]+=t.amount
  assert.deepEqual(incoming,r.hand.result.payouts)
  assert.ok(end.motion.runout && end.motion.board[3].at>end.motion.board[2].flip+1200)
  assert.ok(end.motion.board[4].at>end.motion.board[3].flip+1500)
  assert.ok(end.motion.until<8500 && end.motion.controlsAt<8000)
  const split=play()
  split.timeline.advance(split.room())
  split.move('raise',10000)
  const last=split.move('call')
  last.hand.result.pots=[{amount:20000,winners:[1,0],refund:false}]
  last.hand.result.payouts=[10000,10000]
  last.hand.result.net=[0,0]
  const p=split.timeline.advance(last)
  assert.deepEqual(chips(p.motion,'payout'),[[0,10000],[1,10000]])
  assert.equal(p.sounds.filter(a=>a.name==='win').length,1)
  assert.equal(p.motion.youWin,false)
})

test('自己赢得非退款底池且本手净胜才亮 YOU WIN，净负边池仍正常派彩',()=>{
  // 固定主池归短码，深码仅赢边池，收到 160 却净负 20。另测深码仅收退款。
  for(const [stacks,me,net,prize] of [
    [[180,180,100],0,-20,160],[[180,180,100],2,200,300],[[180,100,40],0,-100,0]
  ]) {
    const {timeline,room,move,hand}=play(stacks,me)
    hand.holes=prize?[['Ks','Kc'],['Qs','Qc'],['As','Ac']]:[['Qs','Qc'],['Ks','Kc'],['As','Ac']]
    hand.runout=['2s','3d','7h','9s','Tc']
    timeline.advance(room())
    timeline.advance(move('raise',180))
    const closed=move('call')
    assert.equal(closed.hand.result.net[me],net)
    const {motion}=timeline.advance(closed)
    assert.equal(motion.transfers.find(t=>t.kind==='payout' && t.seat===me)?.amount||0,prize)
    assert.equal(motion.rewards[me],prize>0)
    assert.equal(motion.youWin,net>0 && prize>0)
    assert.equal(timeline.advance({...closed,version:20}),undefined)
    timeline.reset()
    assert.deepEqual(timeline.advance(closed),{motion:null,sounds:[]})
  }
})

test('结算后只有刚公开的对手翻牌一次，零号座位也有效，不重放收筹或派奖',()=>{
  const {timeline,room,move,hand}=play([10000,10000],1)
  timeline.advance(room())
  timeline.advance(move('raise',500))
  const closed=move('fold')
  const first=timeline.advance(closed)
  assert.equal(first.motion.reveals,undefined)
  const shown={...closed,version:10,hand:{...closed.hand,shown:0,holes:hand.holes}}
  const open=timeline.advance(shown)
  assert.ok(open?.motion,'只补一次对手的公开牌')
  assert.equal(first.motion.youWin,false)
  assert.deepEqual(cues(open),['showdown'])
  assert.equal(open.motion.controlsAt,0)
  assert.deepEqual(open.motion.reveals,[at(open,'showdown'),0])
  assert.ok(open.motion.reveals[0]>0 && open.motion.until>open.motion.reveals[0]+286)
  assert.deepEqual(open.motion.transfers,[])
  assert.ok(!open.motion.awardAt && !open.motion.youWin && !open.motion.rewards.some(Boolean))
  assert.equal(timeline.advance(shown),undefined)
  assert.equal(timeline.advance({...shown,version:11}),undefined)
  assert.equal(timeline.advance(closed),undefined)
  timeline.reset()
  assert.deepEqual(timeline.advance(shown),{motion:null,sounds:[]})
})

test('本人确认亮牌抬起底牌并响一次；同一轮询带回弃牌和亮牌时也只摊牌和派奖各一次',()=>{
  const {room,move,hand}=play()
  const started=room()
  const raised=move('raise',500)
  const closed=move('fold')
  const shown={...closed,version:10,hand:{...closed.hand,shown:0}}
  const self=createTableTimeline()
  self.advance(started)
  self.advance(raised)
  self.advance(closed)
  const voluntary=self.advance(shown)
  assert.deepEqual(cues(voluntary),['showdown'])
  assert.ok(voluntary.motion.reveals[0]>0)
  assert.equal(voluntary.motion.rewards.some(Boolean),false)
  assert.equal(voluntary.motion.youWin,undefined)
  assert.equal(self.advance({...shown,version:11}),undefined)
  const observer=createTableTimeline()
  observer.advance({...raised,me:1})
  const both=observer.advance({...shown,me:1,hand:{...shown.hand,holes:hand.holes}})
  assert.deepEqual(cues(both),['fold','sweep','showdown','win'])
  assert.equal(both.motion.reveals[1],0)
  assert.ok(both.motion.reveals[0]>0)
  assert.equal(both.motion.youWin,false)
})

test('未结算、弃牌者、缺底牌或普通摊牌均不补播自愿亮牌',()=>{
  const {room,move,hand}=play()
  const start=room()
  move('raise',500)
  const closed=move('fold')
  for(const [r,me,shown,holes] of [
    [start,1,0,hand.holes],[closed,0,1,hand.holes],
    [closed,1,0,[[],hand.holes[1]]],
    [{...closed,hand:{...closed.hand,result:{...closed.hand.result,showdown:true}}},1,0,hand.holes]
  ]) {
    const t=createTableTimeline()
    t.advance({...r,me})
    assert.equal(t.advance({...r,me,version:99,hand:{...r.hand,shown,holes}}),undefined)
  }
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
  assert.equal(p.motion.bankedBefore,0)
  assert.deepEqual(p.motion.collection.map(m=>m.amount),[400,400])
  const bets=p.motion.transfers.filter(t=>t.kind==='bet')
  assert.deepEqual(bets.filter(a=>a.at>at(p,'sweep')).map(t=>t.amount),[250])
  assert.ok(bets.at(-1).at>p.motion.board[3].flip)
  assert.equal(p.motion.landed[bets.at(-1).seat],bets.at(-1).at)
  const e=timeline.advance(move('fold'))
  assert.equal(e.motion.bankedBefore,800)
  assert.deepEqual(chips(e.motion,'sweep'),[[1,250]])
  assert.deepEqual(chips(e.motion,'refund'),[])
  assert.deepEqual(chips(e.motion,'payout'),[[1,1050]])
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

test('自己弃牌、对手全下、短码跟注全下只在对应座位出现，摊牌从不翻已弃的自己',()=>{
  const {timeline,room,move}=play([3000,8000,3000],0)
  timeline.advance(room())
  const dropped=timeline.advance(move('fold'))
  assert.deepEqual(cues(dropped),['fold'])
  assert.deepEqual(dropped.motion.actions.map(a=>[a.seat,a.kind,a.at]),[[0,'fold',0]])
  assert.ok(dropped.motion.until>=290 && dropped.motion.botAfter>=300)
  const push=timeline.advance(move('raise',8000))
  const end=timeline.advance(move('call'))
  for(const [p,seat,paid] of [[push,1,7950],[end,2,2900]]) {
    assert.deepEqual(p.motion.actions.map(a=>[a.seat,a.kind,a.at]),[[seat,'allin',at(p,'allin')]])
    const bet=p.motion.transfers.find(t=>t.kind==='bet')
    assert.deepEqual([bet.at,bet.seat,bet.amount,bet.pieces.length],[at(p,'allin'),seat,paid,4])
  }
  assert.equal(push.motion.reveals,undefined)
  assert.equal(end.motion.reveals[0],0)
  assert.deepEqual(end.motion.reveals,[0,end.motion.sweepAt+287,end.motion.sweepAt+287])
  assert.ok(!cues(end).includes('showdown'))
  assert.deepEqual(chips(end.motion,'refund'),[[1,5000]])
  assert.ok(!JSON.stringify(end.motion).includes('suit'))
  assert.equal(timeline.advance(room({version:10})),undefined)
  timeline.reset()
  assert.deepEqual(timeline.advance(room({version:11})),{motion:null,sounds:[]})
})

test('同次刷新收到连续全下先分别落筹，只有一次亮牌和一次派奖',()=>{
  const {timeline,room,move}=play()
  timeline.advance(room())
  move('raise',10000)
  const p=timeline.advance(move('call'))
  assert.deepEqual(cues(p),['allin','allin','sweep','board','board','board','win'])
  assert.deepEqual(p.motion.reveals,[p.motion.sweepAt+287,p.motion.sweepAt+287])
  assert.deepEqual(p.motion.actions.map(a=>a.at),p.sounds.slice(0,2).map(s=>s.at))
  assert.equal(new Set(p.motion.actions.map(a=>a.key)).size,2)
  assert.ok(p.sounds[1].at>=275)
  assert.ok(p.motion.sweepAt>=p.sounds[1].at+500)
  assert.ok(p.motion.awardAt>p.motion.board.at(-1).at+240+400)
  assert.ok(p.motion.board[0].at-p.motion.reveals[0]>=1200)
  assert.ok(p.motion.board[4].at-p.motion.board[0].flip>=3500)
  assert.ok(p.motion.until<9100 && p.motion.controlsAt<8600)
})

test('同次刷新多人过牌的第二次敲击留在相应声段，换街后不重播',()=>{
  const {timeline,room,move}=play([4000,4000,4000])
  timeline.advance(room())
  timeline.advance(move('call'))
  timeline.advance(move('call'))
  timeline.advance(move('check'))
  move('check')
  move('check')
  const p=timeline.advance(move('check'))
  assert.deepEqual(cues(p),['check','check','check','board'])
  assert.deepEqual(p.motion.actions.map(a=>a.seat),[1,2,0])
  p.motion.actions.forEach((tap,i)=>{
    assert.equal(tap.at,p.sounds[i].at)
    assert.equal(tap.echo,tap.at+190)
    assert.ok(tap.echo+70<p.sounds[i+1].at)
  })
  assert.equal(timeline.advance(room({version:20})),undefined)
})

test('即使快照夹有多余底牌，显示层也不画弃牌者和未摊牌的对手正面',()=>{
  const players=[0,1,2].map(i=>({name:'玩家'+i,total:0}))
  const visible=r=>describe({...r,players},true).seats.map(s=>s.cards.length)
  const {room,move,hand}=play([1000,1000,1000])
  const unsafe=r=>({...r,hand:{...r.hand,holes:hand.holes}})
  assert.deepEqual(visible(unsafe(room())),[2,0,0])
  move('raise',1000)
  move('fold')
  const r=move('call')
  assert.deepEqual(visible(unsafe(r)),[2,0,2])
  assert.deepEqual(visible(unsafe({...r,hand:{...r.hand,result:{...r.hand.result,showdown:false}}})),[2,0,0])
})

test('机器人最后的跟注可看清后才收筹，声音同步。好友动作不增加额外停顿',()=>{
  for(const bot of [true,false]){
    const {move,timeline,room}=play()
    timeline.advance(room())
    timeline.advance(move('raise',600))
    const flop=move('call')
    if(bot)flop.hand.history.at(-1).model='evo'
    const plan=timeline.advance(flop)
    const {motion:m}=plan
    assert.deepEqual(cues(plan),['call','sweep','board'])
    assert.equal(m.sweepAt,at(plan,'sweep'))
    assert.equal(m.board[0].at,m.sweepAt)
    assert.equal(m.board[0].flip,at(plan,'board'))
    if(bot) {
      assert.ok(m.sweepAt-m.landed[1]>=500)
      assert.ok(m.botAfter<=1800,'留给下一家至少 600 ms 看清翻牌')
    } else assert.equal(m.sweepAt,270)
  }
})
