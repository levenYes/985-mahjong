import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'

const ui={skip:!existsSync(compiler)}
const right='2m 2m 3m 4m 5m 7p 8p 9p 1s 2s 3s south white'.split(' ')
const far='1m 3m 2p 4p 4p 5p 1s 1s 6s west north red white'.split(' ')
const hands=[right,right,far,far]
const event=seat=>({currentTarget:{dataset:{seat,sheet:'result'}}})

async function replay(t,query={id:'room',replay:'1'}) {
  const names=['我','小满','小雪','立冬']
  const frames=[0,1,2,3].map(i=>({
    round:1,viewSeat:0,dealer:0,phase:i===3?'ended':'turn',actor:i===3?null:1,turn:1,
    dice:[1,2],wallCount:44-i,received:[],marks:[],indicators:['1m'],options:[],
    openingScores:[0,0,0,0],names,results:[],eventNumber:i,event:{seat:1,text:'摸牌'},
    players:names.map((_,seat)=>({score:0,melds:[],river:[],handCount:seat===1&&i===1?14:13,
      ...(!seat?{hand:right}:{}),...(i===3?{revealedHand:far}:{})}))
  }))
  const api={call:async a=>a==='mjmatchrounds'?{items:[{round:1},{round:2}]}:{frames}}
  const {page:p,use,draw,find}=mounted('table',api,{getStorageSync:()=>false,redirectTo(){}})
  p.onLoad(query)
  p.active=true
  t.after(()=>p.onUnload())
  await p.loadReplay()
  // The replay verifier supplies a separate seat-ordered snapshot and draw flag per frame.
  p.replayHands=[hands,[right,[...right,'south'],far,far],[right,[...right.slice(1),'south'],far,far],hands]
  p.replayDraws=[-1,1,-1,-1]
  const panel=()=>find(draw(),'class','replay-rack-view')
  const tap=seat=>use('showRevealedHand',{match:{'data-rack-seat':seat}})
  return {p,use,find,panel,tap,draw}
}

test('暂停上帝模式点侧家，跟随进退和拖动，宝牌与刚摸的同名牌分别按标记显示',ui,async t=>{
  const {p,use,find,panel,tap}=await replay(t)
  const check=seat=>{
    const view=panel()
    assert.ok(view,'展开当前回放手牌')
    assert.equal(view.attr['data-seat'],seat)
    const row=find(view,'class','replay-rack-row')
    assert.deepEqual(Array.from(row.children,t=>t.attr['data-tile']),p.replayHands[p.data.replayIndex][seat])
    return Array.from(row.children)
  }
  await use('toggleReplayHands')
  await tap(1)
  assert.equal(check(1).filter(c=>find(c,'class','dora-badge')).length,2)
  const marked=()=>check(1).map(c=>c.attr.class.includes('replay-rack-drawn'))
  assert.equal(marked().some(Boolean),false)
  await use('stepReplay',{match:{'data-delta':'1'}})
  assert.deepEqual(marked(),right.map(()=>false).concat(true))
  await use('stepReplay',{match:{'data-delta':'-1'}})
  assert.equal(marked().some(Boolean),false)
  await use('seekReplay',{event:'bindchange',value:2})
  assert.equal(marked().some(Boolean),false)
  await tap(2)
  check(2)
  await use('closeReplayRack')
  assert.ok(!panel())
  await tap(3)
  check(3)
  await use('seekReplay',{event:'bindchange',value:3})
  assert.ok(!panel())
  await tap(3)
  assert.equal(p.data.sheet,'result')
  assert.equal(p.data.billSeat,3)
})

test('播放、换局、退出上帝模式和失去当前手牌均清除放大，不能靠迟到的点击重新显示',ui,async t=>{
  const {p,use,panel,tap,find,draw}=await replay(t)
  await use('toggleReplayHands')
  for(const [start,stop] of [['togglePlayback','togglePlayback'],['pickReplayRound','closeReplayPicker'],['toggleReplayHands','toggleReplayHands']]){
    await tap(1)
    assert.ok(panel())
    await use(start)
    p.showRevealedHand(event(1))
    assert.ok(!panel())
    await use(stop)
    assert.ok(!panel())
  }
  await tap(1)
  p.frames[1].players[1].openHand=right
  p.replayHands[1]=null
  await use('stepReplay',{match:{'data-delta':'1'}})
  assert.ok(p.data.players[1].showReveal)
  p.showRevealedHand(event(1))
  assert.ok(!panel())
  assert.ok(!find(draw(),'bindtap','showRevealedHand',{'data-rack-seat':1}).attr.ariaLabel)
  await use('stepReplay',{match:{'data-delta':'-1'}})
  assert.ok(!panel())
  await tap(1)
  p.onHide()
  assert.ok(!panel())
})

test('分享码和赛事即使收到可用的手牌缓存，也不开放上帝模式和放大',ui,async t=>{
  for(const query of [{code:'code'},{king:'1',replay:'1'},{weekend:'1',replay:'1'}]){
    const {p,panel}=await replay(t,query)
    p.toggleReplayHands()
    assert.equal(p.data.godMode,false)
    p.g.players[1].openHand=right
    p.render()
    p.showRevealedHand(event(1))
    assert.ok(!panel())
  }
})

test('旧帧、错局和不一致的可见手牌不能用缓存补齐',ui,async t=>{
  const {p,use,panel,tap}=await replay(t)
  await use('toggleReplayHands')
  const displayed=p.g
  p.g=structuredClone(displayed)
  await tap(1)
  assert.ok(!panel())
  p.g=displayed
  p.replayRound=2
  await tap(1)
  assert.ok(!panel())
  p.replayRound=1
  p.data.players[1].reveal[0].tile='red'
  await tap(1)
  assert.ok(!panel())
})

test('空回放有可读提示，重试加载前不出现放大按钮',ui,async t=>{
  const {page:p,draw,find}=mounted('table',{call:async()=>({frames:[]})},{getStorageSync:()=>false})
  p.onLoad({id:'empty',replay:'1'})
  p.active=true
  t.after(()=>p.onUnload())
  await p.loadReplay()
  assert.match(p.data.syncError,/没有可回放的记录/)
  assert.ok(find(draw(),'bindtap','loadReplay'))
  assert.ok(!find(draw(),'bindtap','showRevealedHand'))
})

test('可操作的上帝视角暂停时提示点手牌，展开、播放或恢复本人视角时不再提示',ui,async t=>{
  const {use,tap,find,draw}=await replay(t)
  const hint=()=>find(draw(),'class','replay-rack-hint')?.children.join('')
  assert.ok(!hint())
  await use('toggleReplayHands')
  assert.equal(hint(),'点手牌放大')
  await tap(2)
  assert.ok(!hint())
  await use('togglePlayback')
  assert.ok(!hint())
  await use('togglePlayback')
  assert.equal(hint(),'点手牌放大')
  await use('toggleReplayHands')
  assert.ok(!hint())
})

test('本人回放拒绝同房错局或混局响应，重试仍请求原局，分享码沿用响应局号',ui,async t=>{
  const first=(await replay(t)).p.frames
  const correct=first.map(f=>({...f,round:2}))
  const mixed=[correct[0],...first.slice(1)]
  const replies=[first,mixed,correct,correct],requests=[]
  const {page:p,use,draw,find}=mounted('table',{call:async(_,args)=>{
    requests.push(args.round||args.code)
    return {frames:replies.shift()}
  }},{getStorageSync:()=>false})
  p.onLoad({id:'same-room',replay:'2'})
  p.active=true
  t.after(()=>p.onUnload())
  await p.loadReplay()
  for (let i=0;i<2;i++) {
    assert.equal(p.replayRound,2)
    assert.ok(!p.data.replayReady)
    assert.match(p.data.syncError,/局号/)
    assert.ok(!p.frames?.length)
    p.showReplayFrame(1)
    p.toggleReplayHands()
    assert.ok(!p.data.godMode)
    assert.ok(!find(draw(),'bindtap','toggleReplayHands'))
    await use('loadReplay')
  }
  assert.equal(p.data.replayNumber,2)
  assert.equal(p.data.syncError,'')
  p.onLoad({code:'viewer'})
  await p.loadReplay()
  assert.equal(p.data.replayNumber,2)
  assert.deepEqual(requests,[2,2,2,'viewer'])
})

test('上帝回放每次页面更新的步数、手牌、摸牌和换入提示来自同一帧',ui,async t=>{
  const {p,use,tap,draw,find,panel}=await replay(t)
  p.frames[0].phase='exchange'
  p.frames[1].received=['3m','1s','5s']
  await use('toggleReplayHands')
  await tap(1)
  const set=p.setData
  let steps=0
  p.setData=(patch,done)=>{
    set(patch,done)
    if (!('replayIndex' in patch)) return
    steps++
    const d=p.data,i=d.replayIndex
    assert.ok(panel())
    assert.deepEqual(Array.from(d.players[1].reveal,t=>t.tile),p.replayHands[i][1])
    assert.equal(!!d.players[1].reveal.at(-1).drawn,p.replayDraws[i]===1)
    assert.equal(!!find(draw(),'class','exchange-faces'),i===1)
  }
  for(const n of [1,1,-1,-1]) await use('stepReplay',{match:{'data-delta':String(n)}})
  assert.equal(steps,4)
})

test('点已亮出的回放手牌时同步收起座位详情',ui,async t=>{
  const {p,use,tap,panel}=await replay(t)
  await use('toggleReplayHands')
  p.setData({seatDetail:{id:42,seat:2,round:1}})
  await tap(1)
  assert.ok(panel())
  assert.equal(p.data.seatDetail,null)
})
