import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import sichuan from '../miniprogram/mahjong/sichuan.js'

const ui={skip:!existsSync(compiler)}
const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join('')
const names=['小满','小满','小满','小满']
function frame(dealer=2) {
  const hand='1m 1m 2m 2m 3m 3m 4m 4m 5m 5m 6m 6m 7m 7m'.split(' ')
  return {round:2,roundLimit:4,viewSeat:3,dealer,phase:'turn',actor:0,turn:0,drawn:'7m',
    dice:[1,2],wallCount:22,eventNumber:17,event:{seat:0,text:'摸牌'},
    received:[],marks:[],indicators:['6p'],options:[],openingScores:[0,0,0,0],names,results:[],
    players:names.map((_,i)=>({score:0,melds:[],river:[],handCount:i?13:14,...(i?{}:{hand})}))}
}
function open(query) {
  const table=mounted('table',{}, {getStorageSync:k=>k==='mahjong-show-exchange-order'})
  const {page}=table
  page.onLoad(query)
  page.setData({watchVisible:true,replayReady:true,sound:false})
  page.g=frame()
  return table
}
const watch={id:'table',watch:'1'}, shared={code:'example'}
const own=[{id:'table'},{id:'table',replay:2},{weekend:'3',replay:'2'},{king:'2',slot:'1',replay:'2'}]

test('观战及持码以座风显示收牌与送牌，轮庄不重排视角，红骰点数与实收一致',ui,()=>{
  for(const query of [watch,shared]){
    const {page,find,draw}=open(query)
    // The four relative orders start at the bottom. Seat 1 is the next player,
    // seat 3 the previous one. A change of dealer rotates winds, not the seats.
    for(const [dealer,order] of ['东南西北','北东南西','西北东南','南西北东'].entries()){
      page.g=frame(dealer)
      for(const [die,source] of [1,1,2,2,3,3].entries()){
        page.g.dice=[die+1,6-die]
        page.render()
        const wind=i=>order[i]+'家'
        const expected=source===2?wind(0)+'⇄'+wind(2):[source,0,4-source].map(wind).join('→')
        assert.equal(page.data.direction,wind(source))
        assert.equal(text(find(draw(),'class','exchange-order')),expected)
        assert.equal(page.data.players[dealer].wind,'东')
      }
    }
    page.g.dice=[]
    page.render()
    assert.ok(!find(draw(),'class','exchange-order'))
  }
})
test('旁观时立直、包牌预警和手牌读屏均指向实际牌手',ui,t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  for(const query of [watch,shared]){
    const {page,find,draw}=open(query)
    page.g.players[1].melds=['red','green'].map(tile=>({tile,kind:'pon'}))
    page.render()
    assert.match(find(draw(),'data-rack-seat',0).attr.ariaLabel,/西家.*小满.*手牌/)
    const warning=page.data.players[1].warning.details[0].text
    assert.doesNotMatch(warning,/你|我/)
    assert.match(warning,/北家碰或明杠.*由供牌人包三份/)
    if(query===watch){
      const next=structuredClone(page.g)
      next.players[0].riichi=true
      page.announceRiichi(page.g,next)
      assert.equal(text(find(draw(),'class','riichi-callers')),'西家 · 小满')
      const more=structuredClone(next)
      more.players[1].riichi=more.players[3].riichi=true
      page.announceRiichi(next,more)
      assert.equal(text(find(draw(),'class','riichi-callers')),'西家 · 小满、北家 · 小满、南家 · 小满')
    }
  }
})
test('血战首胡和多人胡的临时提示沿用视角，不给持码回放和旁观者记“我”',ui,async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  await sichuan.load()
  for(const query of [watch,shared,{id:'table',replay:2}]){
    const {page,find,draw}=open(query)
    const g=Object.assign(page.g,{variant:'sichuan',cap:6,indicators:[],bloodVersion:2,adjustments:[]})
    const next=structuredClone(g)
    next.players[0].won=true
    next.actor=1
    next.results=[{seat:0,source:null,tile:'7m',payers:[1,2,3],extra:[],
      result:{qualifications:[],bonuses:[],totalFan:2,totalIncome:12,pointsPerPayer:4}}]
    if(query===watch) {
      page.g=next
      page.render()
      page.showBloodWin(next,next.results)
    } else {
      page.frames=[g,next]
      page.setData({playing:true})
      page.showReplayFrame(1)
    }
    const other=query===watch || query===shared
    assert.equal(text(find(draw(),'class','blood-win')),other?'西家自摸 · +12':'我自摸 · +12')
    if(other) assert.doesNotMatch(page.data.hint,/你|我/)
    page.showBloodWin(next,[0,3].map(seat=>({seat,source:1,result:{totalIncome:4}})))
    assert.equal(page.data.bloodWin,other?'西家胡 · +4　南家胡 · +4':'我胡 · +4　上家胡 · +4')
  }
})
test('本人实战、本人回放和两种赛事回放继续用我、上家、下家和对家',ui,()=>{
  for(const query of own){
    const {page,find,draw}=open(query)
    for(const [i,order] of ['下家→我→上家','我⇄对家','上家→我→下家'].entries()){
      page.g.dice=[1+i*2,1]
      page.render()
      assert.equal(text(find(draw(),'class','exchange-order')),order)
      assert.equal(page.data.direction,['下家','对家','上家'][i])
      if(!query.replay) assert.match(find(draw(),'data-rack-seat',0).attr.ariaLabel,/出牌/)
    }
  }
})

test('血战按每笔和牌判定被抢杠和点炮，牌桌、账单、胡牌来源一致',ui,async()=>{
  await sichuan.load()
  const {page,draw,find}=open(shared)
  const g=Object.assign(page.g,{variant:'sichuan',cap:6,indicators:[],bloodVersion:2,adjustments:[],
    phase:'ended',actor:null,drawn:null,event:{seat:1,text:'牌墙摸完',drawReason:'wall'}})
  const hand=g.players[0].hand
  const win=(seat,rob)=>({seat,source:0,tile:'7m',payers:[0],extra:[],concealed:hand,
    result:{qualifications:[{code:'seven-pairs',label:'七对',fan:2}],shape:'seven-pairs',
      bonuses:rob?[{code:'robbing-kan',label:'抢杠胡',fan:1}]:[],
      totalFan:rob?3:2,totalIncome:rob?8:4,pointsPerPayer:rob?8:4}})
  g.results=[{...win(1,true),riverIndex:0}]
  g.players[0].river=['7m']
  g.players[0].score=-8
  g.players[1].score=8
  page.render()
  page.setData({sheet:'result'})
  assert.equal(text(find(draw(),'class','score-payer')),'被抢杠')
  assert.equal(page.data.players[0].resultRole,'被抢杠')
  assert.equal(page.data.bills[0].summary,'被抢杠 -8　合计 -8 分')
  assert.equal(page.data.results[0].sourceLabel,'西家 小满被抢杠')
  g.results.push({...win(2,false),riverIndex:1})
  g.players[0].river.push('7m')
  g.players[0].score=-12
  g.players[2].score=4
  page.render()
  assert.match(page.data.players[0].resultRole,/被抢杠.*点炮/)
  assert.equal(page.data.bills[0].summary,'被抢杠 -8　点炮 -4　合计 -12 分')
  assert.equal(page.data.results[1].sourceLabel,'西家 小满点炮')
  page.setData({sheet:''})
  const [robbed,discarded]=find(draw(),'class','river river-0').children
  assert.match(robbed.attr.ariaLabel,/被抢杠$/)
  assert.match(discarded.attr.ariaLabel,/点炮$/)
})

test('旧帧自带本人弃牌标记时只在本人回放显示操作来源',ui,()=>{
  for(const query of [shared,...own.slice(1)]){
    const {page}=open(query)
    const g=frame()
    g.ownDiscard={source:'fold',tile:'7m'}
    g.event={seat:0,text:'打出',voice:'7m',tile:'7m'}
    page.frames=[g]
    page.showReplayFrame(0)
    assert.equal(page.data.replayCaption,query===shared?'小满打出7万':'我 · 弃胡自动舍牌 · 7万')
  }
})

test('985 同一张加杠牌被两人抢胡，结算标题沿用抢杠多响',ui,()=>{
  const {page,draw,find}=open(shared)
  const g=Object.assign(page.g,{phase:'ended',actor:null,drawn:null,event:{seat:1,text:'胡牌',fromDiscard:false}})
  g.results=[1,2].map(seat=>({seat,source:0,tile:'7m',payers:[0],extra:[],concealed:g.players[0].hand,
    liability:{payer:0,reason:'rob'},result:{qualifications:[],shape:'seven-pairs',bonuses:[],
      totalFan:5,totalIncome:30,pointsPerPayer:10}}))
  g.players.forEach((p,i)=>p.score=[-60,30,30,0][i])
  page.render()
  page.setData({sheet:'result'})
  assert.equal(page.data.winReveal.method,'抢杠多响')
  assert.match(text(find(draw(),'class','result-bar sheet-head')),/抢杠多响/)
  assert.equal(page.data.bills[0].summary,'被抢杠 -60　合计 -60 分')
})
