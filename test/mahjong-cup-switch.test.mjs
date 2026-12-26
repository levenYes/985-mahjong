import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'

const ui={skip:!existsSync(compiler)}
const visible=node=>typeof node==='object'?(node.children||[]).map(visible).join(''):String(node)
const query=url=>Object.fromEntries(new URL(url,'https://local.invalid').searchParams)
async function replay(params,wx,previous,events){
  const api={async call(action){
    assert.ok(['mjkingreplay','mjweekendreplay','mjreplay'].includes(action))
    return {frames:[{phase:'ended',round:3,players:[{score:24}],openingScores:[15]}]}
  }}
  const v=mounted('table',api,{getStorageSync:()=>false,...wx},previous)
  if(events)v.page.getOpenerEventChannel=()=>({emit:(name,score)=>events[name](score)})
  v.page.active=true
  v.page.showReplayFrame=()=>{}
  v.page.onLoad(params)
  await v.page.loadReplay()
  assert.equal(v.page.data.syncError,'')
  return v
}

for(const mode of ['weekend','king']){
  test(mode+' 点赛事局号暂停并返回本期原分组，保留对局分，可继续选另一局',ui,async()=>{
    const king=mode==='king',event=king?3:Date.UTC(2026,11,25,10),round=king?64:72
    const item={event,score:42,rounds:[1,17,round-1,round],...(king?{slot:5}:{})}
    const routes=[],backs=[]
    const cup=mounted('cup',{profile:{id:'owner'},call:async()=>({items:[{event:event+1,score:0,rounds:[1]},item]})},
      {navigateTo:o=>routes.push(o)})
    cup.page.route='pages/cup/cup'
    cup.page.onLoad({mode,event:String(event)})
    await cup.page.onShow()
    await cup.use('jump',{match:{'data-index':2}})
    await cup.use('play',{match:{'data-round':round}})
    const opened=routes[0]
    opened.success()
    cup.page.onHide()
    const table=await replay(query(opened.url),{navigateBack:o=>backs.push(o)},cup.page,opened.events)
    // The opened hand may be number 3 at the table but number 64/72 in the event.
    const button=table.find(table.draw(),'bindtap','pickCupRound')
    assert.ok(button,'赛事回放局号可点')
    assert.match(visible(button),new RegExp('第'+round+'局.*换局'))
    assert.match(button.attr.ariaLabel,/换局/)
    assert.ok(!table.find(table.draw(),'bindtap','pickReplayRound'))
    assert.ok(!table.find(table.draw(),'bindtap','toggleReplayHands'))
    table.page.setData({playing:true})
    await table.use('pickCupRound')
    await table.use('pickCupRound')
    assert.equal(table.page.data.playing,false)
    assert.equal(backs.length,1)
    const refreshing=cup.page.onShow()
    assert.equal(cup.page.data.lastRound,round,'列表刷新完成前已标出上次选局')
    await refreshing
    assert.equal(cup.page.data.selected.event,event)
    assert.equal(cup.find(cup.draw(),'class','games').attr.current,2)
    const chosen=cup.find(cup.draw(),'data-round',round)
    assert.match(chosen.attr.class,/recent/)
    assert.match(visible(chosen),/\+9/)
    await cup.use('play',{match:{'data-round':round-1}})
    assert.equal(routes[1].url,opened.url.replace('replay='+round,'replay='+(round-1)))
  })
}

test('赛事回放没有来源列表时按届次、席位和整期局号定位，导航失败可以重试',ui,async()=>{
  const routes=[],errors=[]
  const table=await replay({king:'3',slot:'5',replay:'64'},{
    redirectTo:o=>routes.push(o),showToast:o=>errors.push(o.title)
  },{route:'hall/pages/lobby/lobby'})
  await table.use('pickCupRound')
  routes[0].fail()
  assert.match(errors[0],/重试/)
  await table.use('pickCupRound')
  assert.equal(routes.length,2)
  assert.ok(routes[1].url.startsWith('/pages/cup/cup?'))
  const item={event:3,slot:5,rounds:[2,63,64],score:0}
  const api={profile:{id:'owner'},call:async()=>({items:[{...item,event:4},item]})}
  const cup=mounted('cup',api,{})
  cup.page.onLoad(query(routes[1].url))
  await cup.page.onShow()
  assert.equal(cup.page.data.selected.event,3)
  assert.equal(cup.page.data.lastRound,64)
  assert.equal(cup.page.data.bandIndex,1)
  item.slot=6
  await cup.page.onShow()
  assert.equal(cup.page.data.lastRound,0)
})

test('普通回放仍可同房选局，分享码保持只读，两者均无赛事换局入口',ui,async()=>{
  for(const options of [{id:'normal',replay:'3'},{code:'share'}]){
    const table=await replay(options)
    assert.ok(!table.find(table.draw(),'bindtap','pickCupRound'))
    assert.equal(!!table.find(table.draw(),'bindtap','pickReplayRound'),!!options.id)
    if(options.code)assert.match(visible(table.draw()),/分享 · 第3局/)
  }
})

test('赛事回放左上、底栏和结算统一用整期局号，本局对局分与场内累计分分开',ui,async()=>{
  // A losing last hand can still leave the player ahead for this table.
  const hand='1m 1m 2m 2m 3m 3m 4m 4m 5m 5m 6m 6m 7m'.split(' ')
  const result={totalFan:11,pointsPerPayer:22,totalIncome:22,bonuses:[],
    qualifications:[{label:'七对',code:'seven-pairs',fan:5},{label:'清一色',code:'full-flush',fan:6}],shape:'seven-pairs'}
  const frame={phase:'ended',round:3,roundLimit:3,matchFinished:true,
    viewSeat:0,dealer:2,actor:null,turn:0,dice:[1,2],wallCount:22,eventNumber:17,
    event:{seat:1,text:'胡牌',fromDiscard:true},received:[],marks:[],indicators:['6p'],options:[],
    openingScores:[46,-46,0,0],names:['甲','乙','丙','丁'],
    results:[{seat:1,source:0,tile:'7m',extra:[],concealed:hand.concat('7m'),result}],
    players:[24,-24,0,0].map((score,seat)=>({score,melds:[],river:seat===0?['7m']:[],handCount:13,
      ...(seat===0?{hand}:{}),revealedHand:hand}))}
  const open=async(params,wx={})=>{
    const v=mounted('table',{call:async()=>({frames:[frame]})},{getStorageSync:()=>false,...wx},{route:'pages/cup/cup'})
    v.page.onLoad(params)
    await v.page.loadReplay()
    assert.equal(v.page.data.phase,'ended')
    return v
  }
  for(const params of [{weekend:'123',replay:'67'},{king:'3',slot:'5',replay:'51'}]){
    const backs=[]
    const v=await open(params,{navigateBack:o=>backs.push(o)})
    const number=params.replay
    assert.equal(v.page.data.round,3)
    assert.equal(v.page.data.replayNumber,Number(number))
    assert.equal(v.find(v.draw(),'class','hand').attr.ariaLabel,'赛事第 '+number+' 局已结算')
    const top=v.find(v.draw(),'catchtap','pickCupRound')
    assert.ok(top,'左上角赛事局号可换局')
    assert.match(visible(top),new RegExp('第\\s*'+number+'\\s*局'))
    assert.match(visible(v.find(v.draw(),'bindtap','pickCupRound')),new RegExp('第'+number+'局.*换局'))
    await v.use('showSheet',{match:{'data-sheet':'result'}})
    const title=visible(v.find(v.draw(),'class','result-bar sheet-head'))
    assert.match(title,new RegExp('赛事第\\s*'+number+'\\s*局结算'))
    assert.doesNotMatch(title,/全场总成绩/)
    const me=v.find(v.draw(),'bindtap','inspectWinner',{'data-seat':0})
    assert.equal(visible(v.find(me,'class','round-change score-loss')),'-22')
    assert.match(visible(v.find(me,'class','score-detail')),/本场累计\s*\+24/)
    await v.use('closeSheet')
    await v.use('pickCupRound',{event:'catchtap'})
    assert.equal(backs.length,1)
  }
  const normal=await open({id:'room',replay:'3'})
  await normal.use('showSheet',{match:{'data-sheet':'result'}})
  assert.ok(!normal.find(normal.draw(),'catchtap','pickCupRound'))
  assert.match(visible(normal.find(normal.draw(),'class','result-bar sheet-head')),/全场总成绩 · 3局/)
  assert.equal(visible(normal.find(normal.draw(),'class','round-change score-gain')),'+24')
})

test('赛事换局返回时点分组或滑动，慢响应保留新分组，即使前面一整组录像消失',ui,async()=>{
  for(const gesture of ['jump','swipe']){
    const item={event:3,slot:5,score:0,rounds:[1,17,33,64]}
    let route,finish
    const api={profile:{id:'owner'},call:async()=>({items:[item]})}
    const cup=mounted('cup',api,{navigateTo:o=>{route=o}})
    cup.page.onLoad({mode:'king'})
    await cup.page.onShow()
    await cup.use('play',{match:{'data-round':64}})
    route.success()
    cup.page.onHide()
    route.events.cupRoundScore({delta:6})
    api.call=()=>new Promise(resolve=>{finish=resolve})
    const refresh=cup.page.onShow()
    assert.equal(cup.page.data.bandIndex,3)
    if(gesture==='jump')await cup.use('jump',{match:{'data-index':1}})
    else cup.page.swipe({detail:{source:'touch',current:1}})
    assert.equal(cup.page.data.bandIndex,1)
    finish({items:[{...item,rounds:[17,33,64]}]})
    await refresh
    const {selected,bandIndex,lastRound,scores}=cup.page.data
    assert.equal(selected.bands[bandIndex].first,17)
    assert.equal(cup.find(cup.draw(),'class','games').attr.current,0)
    assert.equal(lastRound,64)
    assert.equal(scores[64],'+6')
  }
})

test('赛事局号连点只打开一次，失败可重试，成功回到首个局号并保留分数',ui,async()=>{
  const routes=[],errors=[]
  const api={profile:{id:'owner'},call:async()=>({items:[{event:3,slot:1,score:0,rounds:[1,33,34]}]})}
  const cup=mounted('cup',api,{navigateTo:o=>routes.push(o),showToast:o=>errors.push(o.title)})
  cup.page.onLoad({mode:'king'})
  await cup.page.onShow()
  const play=n=>cup.use('play',{match:{'data-round':n}})
  await play(1)
  routes[0].fail()
  assert.match(errors[0],/重试/)
  await Promise.all([play(33),play(34)])
  assert.equal(routes.length,2)
  assert.match(routes[1].url,/replay=33$/)
  routes[1].success()
  cup.page.onHide()
  routes[1].events.cupRoundScore({delta:-7})
  await cup.page.onShow()
  assert.equal(cup.page.data.lastRound,33)
  assert.equal(cup.page.data.scores[33],'-7')
  assert.equal(cup.page.data.bandIndex,1)
  await play(34)
  assert.equal(routes.length,3)
})
