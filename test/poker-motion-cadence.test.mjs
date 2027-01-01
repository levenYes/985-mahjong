import assert from 'node:assert/strict'
import test from 'node:test'
import {act,deal,perspective} from '../server/poker/engine.mjs'
import {stageActions} from '../miniprogram/poker/stage.js'
import {createTableTimeline} from '../miniprogram/poker/motion.js'

// Operate on the public snapshots used by the page, including batched polls.
function table(stacks,button,hero,board=[],rules={},me=0) {
  const hand=deal(stacks,button,rules)
  const spare=[...'23456789TJQKA'].flatMap(r=>[...'hcsd'].map(s=>r+s))
    .filter(card=>!hero.includes(card) && !board.includes(card))
  hand.holes=stacks.map((_,i)=>i===me?hero:spare.splice(0,2))
  hand.runout=[...board,...spare.slice(0,5-board.length)]
  const timeline=createTableTimeline()
  timeline.advance(null)
  const snapshot=()=>({id:'pace',edition:3,number:1,me,version:hand.history.length,hand:perspective(hand,me)})
  function poll(...actions) {
    for(const a of actions)act(hand,hand.actor,typeof a==='number'?{action:'raise',raiseTo:a}:{action:a})
    return timeline.advance(snapshot())
  }
  return {poll,snapshot,hand,timeline}
}
const forced={ante:true,straddle:true,freeFold:true,postStraddle:true}
const chips=(m,kind)=>m.transfers.filter(t=>t.kind===kind).map(x=>[x.seat,x.amount])

test('Q♦9♠ 前注盲注先行，底牌即将翻面时恢复操作，整桌发牌不截断末席',()=>{
  const {poll,hand}=table([4550,34050,64300,12350,18750,72250,32700],3,['Qd','9s'],[],forced)
  const {motion:m,sounds}=poll()
  assert.equal(hand.actor,0)
  assert.equal(hand.pot,700)
  assert.equal(m.anteTotal,350)
  assert.equal(m.selfAt,m.holes.find(h=>h.seat===0).at+204)
  assert.equal(m.controlsAt,m.selfAt-40)
  assert.ok(m.controlsAt>m.holes.at(-1).at)
  assert.ok(m.holes.slice(1).every((h,i)=>h.at-m.holes[i].at>=16))
  const prompt=sounds.find(s=>s.name==='turn')
  assert.ok(prompt.at>m.selfAt && prompt.at>=sounds.find(s=>s.name==='deal').at+387)
  for(let me=0;me<8;me++) {
    const {motion}=table(Array(8).fill(5000),0,['As','Kc'],[],forced,me).poll()
    assert.equal(motion.controlsAt,motion.selfAt-40)
    assert.ok(motion.until>=motion.selfAt+136 && motion.until>=motion.holes.at(-1).at+232)
  }
})

test('A♠J♦ 三张翻牌相隔 125ms，预选在首张翻面恢复，下注额从第一刻可见',()=>{
  const {poll,hand}=table([7200,34100,60700,12450,18900,72150,33400],2,['As','Jd'],['Jc','Ks','7c','3d','Kd'],forced)
  poll(650,'call','fold','call','fold','fold')
  const {motion:m,sounds}=poll('fold')
  assert.equal(m.bankedBefore,350)
  assert.equal(m.poolAt,m.sweepAt+249)
  const [a,b,c]=m.board
  assert.deepEqual([b.flip-a.flip,c.flip-b.flip],[125,125])
  assert.ok(c.at+174<=a.flip-65 && m.poolAt<=a.flip)
  assert.equal(sounds.find(s=>s.name==='board').at,a.flip)
  assert.equal(m.controlsAt,a.flip)
  assert.ok(m.faceAt>c.flip && m.faceAt<m.until)
  assert.equal(hand.pot,2650)
  poll('check','check')
  const wager=poll(1950).motion
  assert.deepEqual(chips(wager,'bet'),[[2,1950]])
  assert.equal(wager.landed[2],0)
  assert.equal(wager.controlsAt,0)
  poll('fold')
  const turn=poll('call').motion
  assert.equal(turn.bankedBefore,2650)
  assert.equal(turn.controlsAt,turn.board[3].flip)
  assert.ok(turn.controlsAt<turn.faceAt)
  poll('check')
  const river=poll('check').motion
  assert.equal(river.poolAt,undefined)
  assert.equal(river.bankedBefore,undefined)
  assert.ok(river.controlsAt>river.board[4].at && river.controlsAt<river.faceAt)
})

test('轮到本人也在首张翻面恢复操作，牌背阶段不会提前开放，轮次声在末张之后',()=>{
  const {poll}=table([5000,5000],0,['2c','Kc'],[],{},1)
  poll('call')
  const {motion:m,sounds}=poll('check')
  assert.equal(m.controlsAt,m.board[0].flip)
  assert.ok(m.controlsAt>m.board[2].at+174 && m.controlsAt<m.board[2].flip)
  assert.ok(sounds.find(s=>s.name==='turn').at>m.board[2].flip)
})

test('已弃牌者仍看到三张依次翻面，不因别家的换街锁住自己的入口',()=>{
  const {poll}=table([5000,5000,5000],0,['Ac','Qs'])
  poll()
  poll('fold')
  poll('call')
  const {motion:m}=poll('check')
  assert.equal(m.board.length,3)
  assert.ok(m.faceAt>m.board[2].flip)
  assert.equal(m.controlsAt,0)
})

test('A♣Q♥ 收齐 2050 + 1350，先报喜、再随声派全额，最后一枚抵达再开放结算',()=>{
  const {poll,snapshot,timeline}=table([9850,41600,75950,15000,25500,23600,6400,32500],4,
    ['Ac','Qh'],['Ah','8h','Js'],{...forced,posts:[3]})
  poll(600,'fold','fold','fold','fold','fold','call','fold','check',1350)
  const before=snapshot()
  assert.equal(before.hand.stacks[0],7850)
  const {motion:m,sounds}=poll('fold')
  const closed=snapshot()
  assert.deepEqual(closed.hand.result.pots,[
    {amount:2050,winners:[0],refund:false},{amount:1350,winners:[0],refund:true}
  ])
  assert.equal(closed.hand.stacks[0],11250)
  assert.equal(closed.hand.result.net[0],1400)
  assert.equal(m.bankedBefore,2050)
  assert.deepEqual(chips(m,'sweep'),[[0,1350]])
  assert.deepEqual(chips(m,'refund'),[])
  assert.deepEqual(chips(m,'payout'),[[0,3400]])
  assert.ok(m.youWin && m.victoryAt>m.poolAt)
  const pay=m.transfers.find(t=>t.kind==='payout')
  assert.ok(pay.at>=m.victoryAt+350)
  assert.equal(sounds.find(s=>s.name==='win').at,pay.at)
  assert.equal(m.awardAt,pay.at+309+(pay.pieces.length-1)*36)
  assert.equal(m.controlsAt,m.awardAt)
  assert.ok(m.until>=m.victoryAt+1160 && m.until<2200)
  assert.equal(timeline.advance({...closed,version:closed.version+1}),undefined)
  assert.deepEqual(snapshot(),closed)
})

test('多人仍在局时，唯一赢家的未跟注金额也要单独退回，转牌和河牌不能抢先出现',()=>{
  const {poll,hand,snapshot}=table([500,200],0,['As','Ac'],['2d','4h','7c','9s','Jd'])
  hand.holes[1]=['Qs','Qh']
  poll(500)
  const {motion:m,sounds}=poll('call')
  assert.equal(snapshot().hand.result.showdown,true)
  assert.deepEqual(chips(m,'refund'),[[0,300]])
  assert.deepEqual(chips(m,'payout'),[[0,400]])
  assert.deepEqual(chips(m,'sweep'),[[0,200],[1,200]])
  assert.ok(m.reveals.every(at=>at>m.poolAt))
  assert.equal(sounds.some(s=>s.name==='showdown'),false)
  assert.deepEqual(m.board.slice(1,3).map((b,i)=>b.flip-m.board[i].flip),[125,125])
  assert.ok(m.board[3].flip>m.board[2].flip && m.board[4].at>=m.board[3].flip+126)
  assert.ok(m.controlsAt>m.board[4].at && m.controlsAt===m.awardAt)
})

test('只有退款时不播胜利音、不亮胜字、不派第二笔',()=>{
  // Synthetic boundary: the only contribution is returned in full.
  const {snapshot,timeline}=table([1000,1000],0,['Ac','Qh'])
  const r=snapshot()
  Object.assign(r.hand,{actor:1,stacks:[400,1000],pot:600,committed:[600,0],streetBets:[600,0],
    history:[{seat:0,action:'post',street:0,paid:600}]})
  timeline.advance(r)
  r.version++
  r.hand.actor=null
  r.hand.stacks[0]=1000
  r.hand.folded[1]=true
  r.hand.history.push({action:'fold',seat:1,paid:0,street:0})
  r.hand.result={showdown:false,pots:[{amount:600,winners:[0],refund:true}],payouts:[600,0],net:[0,0]}
  const {motion:m,sounds}=timeline.advance(r)
  assert.deepEqual(chips(m,'refund'),[[0,600]])
  assert.deepEqual(chips(m,'sweep'),[])
  assert.deepEqual(chips(m,'payout'),[])
  assert.equal(m.poolAt,undefined)
  assert.equal(m.youWin,false)
  assert.equal(m.victoryAt,undefined)
  assert.ok(!m.rewards.some(Boolean))
  assert.equal(sounds.some(s=>s.name==='win'),false)
})

test('翻前、翻牌后和转牌后锁定，逐街看完才发下一张，亮完河牌才结算',()=>{
  for(const [passed,first] of [[[],0],[['call','check'],3],[['call','check','check','check'],4]]){
    const {poll,hand}=table([10000,10000],0,['As','Ac'],['2d','4h','7c','9s','Jd'])
    hand.holes[1]=['Qs','Qh']
    poll(...passed)
    poll(hand.stacks[hand.actor]+hand.streetBets[hand.actor])
    const {motion:m,sounds}=poll('call')
    const cards=m.board
    assert.ok(cards.slice(0,first).every(c=>c===null))
    const hole=Math.max(...m.reveals)
    assert.ok(cards[first].at>=hole+1200,'底牌翻完后要留出辨认双方手牌的时间')
    if(first===0) {
      assert.deepEqual([cards[1].flip-cards[0].flip,cards[2].flip-cards[1].flip],[125,125])
      assert.ok(cards[3].at>=cards[2].flip+1200,'看完三张翻牌再发转牌背面')
    }
    if(first<4)assert.ok(cards[4].at>=cards[3].flip+1500,'转牌看清后河牌才起飞')
    assert.equal(m.runout,true)
    assert.deepEqual(sounds.filter(s=>s.name==='board').map(s=>s.at),
      [0,3,4].filter(i=>i>=first).map(i=>cards[i].at))
    assert.ok(m.victoryAt>=cards[4].at+245+700,'河牌落定后再报喜')
    assert.equal(m.controlsAt,m.awardAt)
    assert.ok(m.controlsAt>m.victoryAt && m.until<9300)
  }
})

test('一人全下仍有两人能行动，或河牌后才全下，不能触发自动跑牌的等待',()=>{
  const live=table([300,10000,10000],0,['Ah','Kh'])
  live.poll(300,'call')
  const flop=live.poll('call')
  assert.equal(live.hand.actor,1)
  assert.ok(!flop.motion.runout && flop.motion.board.length===3)
  assert.equal(flop.sounds.filter(s=>s.name==='board').length,1)
  assert.ok(flop.motion.until<1500)
  const river=table([10000,10000],0,['Ah','Kh'])
  river.poll('call','check','check','check','check','check')
  river.poll(9900)
  const end=river.poll('call')
  assert.ok(!end.motion.runout && !end.motion.board.length && end.motion.until<3000)
  assert.ok(!end.sounds.some(s=>s.name==='board'))
})

test('全下时当前牌型逐街更新。同手刷新不跳到河牌，派彩后才允许自动准备',t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000})
  const {poll,hand,snapshot}=table([10000,10000],0,['As','Kc'],['Ah','3s','2c','Kh','Ad'])
  hand.holes[1]=['Qh','Qs']
  poll(10000)
  const before=snapshot(), {motion:m}=poll('call')
  const page={...stageActions(),active:true,armed:0,data:{room:before,v:{made:'高牌'}},
    setData(p,cb){Object.assign(this.data,p);cb?.()},armNext(){this.armed++}}
  page.paint({room:snapshot(),v:{done:true,made:'葫芦'}},m,()=>{})
  let at=0
  for(const [ms,n,made] of [[m.board[0].at,0,'高牌'],[m.board[2].flip+130,3,'一对'],
      [m.board[3].flip+130,4,'两对'],[m.board[4].at+255,5,'葫芦']]){
    t.mock.timers.tick(ms-at)
    at=ms
    page.paint({room:snapshot()})
    assert.equal(page.data.runout.count,n)
    assert.equal(page.data.previousMade||page.data.v.made,made)
    assert.equal(page.data.controlsPending,true)
    assert.equal(page.armed,0)
  }
  t.mock.timers.tick(m.awardAt-at)
  assert.equal(page.data.runout,null)
  assert.equal(page.data.controlsPending,false)
  assert.equal(page.armed,1)
  t.mock.timers.tick(m.until)
  assert.equal(page.data.motion,null)
  assert.equal(page.armed,1)
})
