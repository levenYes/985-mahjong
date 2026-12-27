import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {mini,compiler,mounted} from './wechat-page.mjs'
import game from '../miniprogram/mahjong/engine/table.js'
import {localTable} from './local-room.mjs'

function symbolPath(tile) {
  return (['9m','5p','8s'].includes(tile)?'/assets/tiles/':'/mahjong/assets/tiles/')+tile+'.png'
}
function ceramicPath(tile) {
  if(tile==='9m') return '/assets/hand/9m.png'
  const painted=tile.endsWith('m') || ['9s','9p','white'].includes(tile)
  return painted?'/mahjong/assets/hand/'+tile+'.png':'/assets/hand/blank.png'
}

test('大厅点历史回放，逐步还原换牌，拖到结算并返回，整个回放只读', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  const call=(a,b={})=>me.page.call(a,b)
  let {room}=await call('mjcreate')
  const {id}=room
  ;({room}=await call('mjready',{id}))
  ;({room}=await call('mjstart',{id,version:room.version}))
  const hand=room.game.players[0].hand,indices=[]
  for(const tile of game.suggestExchange(hand)) indices.push(hand.findIndex((v,i)=>v===tile&&!indices.includes(i)))
  await call('mjexchange',{id,round:1,indices})
  for(let i=0;i<500;i++){
    h.advance(3000);({room}=await call('mjstate',{id}))
    if(room.game.phase==='ended')break
    if(room.game.actor===0){
      const g=room.game,answer=g.phase!=='turn'
      await call(answer?'mjrespond':'mjturn',{id,version:room.version,kind:g.options.some(o=>o.kind==='win')?'win':answer?'pass':'discard',index:g.players[0].hand.length-1})
    }
  }
  assert.equal(room.game.phase,'ended')
  const requests=[],api={call:(a,b)=>{requests.push(a);return call(a,b)}}
  let route,back=false
  const wx={navigateTo:o=>{route=o.url},getStorageSync:()=>'',navigateBack:()=>{back=true}}
  const lobby=mounted('lobby',api,wx)
  lobby.page.active=true;lobby.page.setData({loaded:true})
  await lobby.use('history')
  assert.equal(route,'/mahjong/pages/history/history')
  const matches=mounted('history',api,wx)
  await matches.page.onLoad({})
  const signed=n=>(n>0?'+':'')+n+' 分'
  assert.ok(!matches.find(matches.draw(),'bindtap','shareImage'))
  assert.ok(!matches.find(matches.draw(),'id','history-image'))
  assert.equal(matches.page.data.items[0].amount,signed(room.game.players[0].score))
  assert.ok(!matches.find(matches.draw(),'bindtap','replay'))
  await matches.use('selectMatch')
  const matchURL=new URL(route,'https://test.invalid')
  assert.equal(matchURL.searchParams.get('id'),id)
  const rounds=mounted('history',api,wx,matches.page)
  await rounds.page.onLoad(Object.fromEntries(matchURL.searchParams))
  assert.equal(rounds.page.data.items[0].round,1)
  assert.deepEqual(Array.from(rounds.page.data.matchScores,p=>Number(p.amount)),
    room.game.players.map((p,i)=>p.score-room.game.openingScores[i]).sort((a,b)=>b-a))
  assert.ok(!rounds.find(rounds.draw(),'bindtap','shareImage'))
  assert.ok(!rounds.find(rounds.draw(),'id','history-image'))
  assert.equal(rounds.page.data.items[0].amount,signed(room.game.players[0].score-room.game.openingScores[0]))
  await rounds.use('replay')
  const dest=new URL(route,'https://test.invalid')
  t.mock.timers.enable({apis:['setTimeout']})
  const table=mounted('table',api,wx)
  table.page.onLoad(Object.fromEntries(dest.searchParams))
  table.page.active=true
  await table.page.loadReplay()
  assert.deepEqual(Array.from(table.page.data.hand,c=>c.tile),hand)
  const racks=()=>table.page.data.players.slice(1).map(p=>p.reveal.map(t=>t.tile))
  assert.ok(racks().every(row=>!row.length))
  const original=JSON.stringify(table.page.frames)
  await table.use('toggleReplayHands')
  assert.equal(table.page.data.godMode,true)
  assert.ok(racks().every(row=>row.length>=13))
  const firstHands=structuredClone(racks())
  const drawn=table.page.replayDraws.findIndex(seat=>seat>0)
  if(drawn>=0){
    await table.use('seekReplay',{event:'bindchange',value:drawn})
    const seat=table.page.replayDraws[drawn]
    assert.equal(table.page.data.players[seat].reveal.at(-1).drawn,true)
    assert.equal(table.page.data.players.flatMap(p=>p.reveal.filter(t=>t.drawn)).length,1)
    await table.use('seekReplay',{event:'bindchange',value:0})
  }
  await table.use('stepReplay',{match:{'data-delta':'1'}})
  assert.equal(table.page.data.replayIndex,1)
  assert.deepEqual(structuredClone(racks()),table.page.replayHands[1].slice(1))
  await table.use('toggleReplayHands')
  assert.equal(table.page.data.replayIndex,1)
  assert.ok(racks().every(row=>!row.length))
  await table.use('toggleReplayHands')
  await table.use('seekReplay',{event:'bindchange',value:0})
  assert.deepEqual(structuredClone(racks()),firstHands)
  await table.use('toggleReplayHands')
  assert.equal(JSON.stringify(table.page.frames),original)
  const counter = () => table.find(table.draw(), 'class', 'wall-count')?.children.join('')
  assert.equal(counter(), String(table.page.g.wallCount))
  await table.use('togglePlayback');assert.equal(table.page.data.playing,true)
  await table.use('toggleReplayHands')
  assert.equal(table.page.data.playing,true)
  assert.equal(table.page.data.replayIndex,0)
  await table.use('toggleReplayHands')
  await table.use('togglePlayback');assert.equal(table.page.data.playing,false)
  assert.equal(table.page.data.canJumpBack,false)
  const marks=table.page.landmarks
  assert.equal(marks[0].index,0)
  assert.equal(marks[0].label,'换三张')
  const forwards=table.find(table.draw(),'ariaLabel','下一个关键动作')
  assert.equal(forwards.attr.bindtap,'jumpReplay')
  assert.equal(Number(forwards.attr['data-delta']),1)
  await table.page.jumpReplay({currentTarget:{dataset:{delta:1}}})
  assert.equal(table.page.data.replayIndex,marks[1].index)
  assert.equal(table.page.data.replayCaption,'下一步 · '+marks[1].label)
  await table.use('jumpReplay')
  assert.equal(table.page.data.replayIndex,0)
  await table.use('seekReplay',{event:'bindchange',value:1})
  assert.match(table.page.data.replayCaption,/换入/)
  await table.use('seekReplay',{event:'bindchange',value:table.page.data.replayLast})
  assert.equal(counter(), String(room.game.wallCount))
  assert.deepEqual(Array.from(table.page.data.players,p=>Number(p.score)),room.game.players.map(p=>p.score))
  if (room.game.results.length) {
    assert.equal(table.page.data.sheet,'winReveal')
    if(room.game.dealerMa?.cards.length) {
      t.mock.timers.tick(room.game.results.length > 1 ? 4000 : 3500)
      for (const [i] of table.page.data.extraIndicators.entries()) {
        assert.equal(table.page.data.sheet,'indicatorReveal')
        t.mock.timers.tick(i+1 < table.page.data.extraIndicators.length ? 420 : 2000)
      }
      assert.equal(table.page.data.sheet,'maReveal')
      await table.use('openMaResult')
    }
    assert.equal(table.page.data.sheet,'')
  }
  await table.page.showSheet({currentTarget:{dataset:{sheet:'result'}}})
  const wind=['东','南','西','北'][(2-room.game.dealer+4)%4]
  const seat=table.find(table.draw(),'ariaLabel','查看'+wind+'家 '+room.game.names[2]+'的本局账单')
  assert.equal(seat.attr.bindtap,'inspectWinner')
  await table.page.inspectWinner({currentTarget:{dataset:{seat:seat.attr['data-seat']}}})
  assert.equal(table.page.data.billSeat,2)
  assert.match(table.page.data.bills[2].summary,/合计/)
  await table.page.closeSheet()
  await table.use('toggleMenu')
  await table.use('returnToScore');assert.equal(back,true)
  assert.deepEqual(requests,['mjmatches','mjmatchrounds','mjreplay'])
})

test('开房先选局数再确认，加入直接进桌，所有真人在桌上准备后原地换牌', {skip:!existsSync(compiler)}, async t=>{
  // Required modules in the mounted page execute in Node's context.
  const receipts=new Map()
  globalThis.wx={getStorageSync:k=>structuredClone(receipts.get(k)),
    setStorageSync:(k,v)=>receipts.set(k,structuredClone(v))}
  t.after(()=>delete globalThis.wx)
  const h=await localTable(t), host=h.device(), guest=h.device()
  await Promise.all([host.boot(),guest.boot()])
  const screens=[]
  t.after(()=>screens.forEach(s=>s.page.onHide()))
  async function enter(device, number) {
    let route,events,back=false
    const wx={
      createInnerAudioContext:()=>({onEnded(){},onError(){},play(){},destroy(){}}),
      navigateTo:o=>{route=o.url;events=o.events},
      redirectTo:o=>{route=o.url},
      navigateBack:()=>{back=true},
      getStorageSync:()=>'',
    }
    const api={call:(a,b)=>device.page.call(a,b)}
    const lobby=mounted('lobby',api,wx)
    screens.push(lobby)
    lobby.page.active=true
    lobby.page.setData({loaded:true})
    if(number) {
      await lobby.page.refresh()
      await lobby.use('selectRoom',{match:{'data-number':number}})
    }
    await lobby.use(number?'join':'create')
    if (!number) {
      assert.equal(route,'/mahjong/pages/setup/setup')
      assert.equal((await api.call('mjcurrent')).room,null)
      const cancel=mounted('setup',api,wx)
      await cancel.use('cancel')
      assert.equal(back,true)
      assert.equal((await api.call('mjcurrent')).room,null)
      const setup=mounted('setup',api,wx)
      setup.page.getOpenerEventChannel=()=>({emit:(name,data)=>events[name](data)})
      setup.page.onShow()
      assert.equal(setup.page.data.roundLimit,8)
      assert.equal(setup.page.data.minDealerMa,20)
      await setup.use('openMaWheel')
      await setup.use('changeMa',{event:'bindchange',value:[136]})
      await setup.use('cancelMa')
      assert.equal(setup.page.data.minDealerMa,20)
      await setup.use('openMaWheel')
      assert.equal(setup.page.data.wheelValue[0],20)
      for (const value of [0,136,9]) {
        await setup.use('changeMa',{event:'bindchange',value:[value]})
        await setup.use('confirmMa')
        assert.equal(setup.page.data.minDealerMa,value)
        if (value!==9) await setup.use('openMaWheel')
      }

      await setup.use('chooseRoundLimit')
      assert.equal(setup.page.data.roundLimit,4)
      assert.equal((await api.call('mjcurrent')).room,null)
      await Promise.all([setup.use('confirmCreate'),setup.use('confirmCreate')])
      assert.equal(lobby.page.data.room.roundLimit,4)
      assert.equal(lobby.page.data.room.minDealerMa,9)
      assert.equal(device.requests.filter(a=>a==='mjcreate').length,1)
    }
    assert.match(route,/^\/mahjong\/pages\/table\/table\?id=/)
    lobby.page.onHide()
    const table=mounted('table',api,wx)
    screens.push(table)
    table.page.onLoad({id:lobby.page.data.room.id})
    // This scenario advances both devices with explicit refresh calls.
    table.page.schedule=()=>{}
    table.page.active=true
    await table.page.refresh()
    assert.equal(table.page.data.waitSeats[0].self,true)
    return table
  }
  const first=await enter(host), second=await enter(guest,first.page.data.number)
  assert.equal(second.page.data.waitSeats[3].host,true)
  await first.use('prepare')
  assert.equal(first.page.data.allReady,false)
  await second.use('prepare')
  await first.page.refresh()
  assert.equal(first.page.data.allReady,true)
  await first.use('startRoom')
  assert.match(first.page.data.choiceCard.content,/2 位真人和 2 位机器人/)
  await first.use('closeChoice')
  assert.equal((await host.page.call('mjcurrent')).room.started,false)
  await first.use('startRoom')
  await first.page.submitChoice({currentTarget:{dataset:{id:first.page.data.choiceCard.id}}})
  await second.page.refresh()
  const roomLobby=screens[0]
  assert.ok(roomLobby.find(roomLobby.draw(),'bindtap','leave'))
  roomLobby.page.setData({room:(await host.page.call('mjcurrent')).room})
  assert.ok(!roomLobby.find(roomLobby.draw(),'bindtap','leave'))
  assert.ok(roomLobby.find(roomLobby.draw(),'bindtap','enter'))
  assert.equal(first.page.data.phase,'exchange')
  assert.equal(second.page.data.phase,'exchange')
  assert.equal(second.page.data.dealerMaCount,9)
  assert.equal(first.page.data.minDealerMa,9)
  assert.equal(first.page.data.waiting,false)
  assert.deepEqual(Array.from(first.page.data.exchangeSlots,s=>s.tile),['','',''])
  const usable=first.page.data.hand.findIndex(t=>!t.dim)
  const chooseUsable=()=>first.use('pick',{match:{'data-index':usable}})
  await chooseUsable()
  assert.equal(first.page.data.exchangeSlots[0].tile,first.page.data.hand[usable].tile)
  const blocked=first.page.data.hand.findIndex(t=>t.dim)
  if (blocked>=0) {
    await first.use('pick',{match:{'data-index':blocked}})
    assert.equal(first.page.data.picked,1)
  }
  await first.use('removeExchangeTile',{match:{'data-index':usable}})
  assert.ok(first.page.data.exchangeSlots.every(s=>!s.tile))
  function chooseThree(screen) {
    const notice=screen.find(screen.draw(),'class','swap-notice')
    assert.ok(notice)
    const button=screen.find(notice,'bindtap','confirmExchange')
    assert.ok(button,'桌心提示框内包含确认换牌')
    assert.ok(button.attr.disabled)
    assert.ok(!screen.find(screen.draw(),'bindtap','suggest'))
    const hand=Array.from(screen.page.data.hand,t=>t.tile), chosen=[]
    for(const tile of game.suggestExchange(hand)) {
      const index=hand.findIndex((t,i)=>t===tile && !chosen.includes(i))
      chosen.push(index)
      screen.page.pick({currentTarget:{dataset:{index}}})
    }
    assert.ok(!screen.find(screen.draw(),'bindtap','confirmExchange').attr.disabled)
  }
  chooseThree(first)
  assert.equal(first.page.data.canExchange,true)
  assert.deepEqual(Array.from(first.page.data.exchangeSlots,s=>s.tile),Array.from(first.page.picks,i=>first.page.data.hand[i].tile))
  await first.use('confirmExchange')
  assert.equal(first.page.data.submitted,true)
  chooseThree(second)
  await second.use('confirmExchange')
  await first.page.refresh()
  assert.notEqual(first.page.data.phase,'exchange')
})

test('默认直达横屏麻将馆，线下记分入口在有无牌局时都能使用',()=>{
  const app=JSON.parse(readFileSync(new URL('app.json',mini),'utf8'))
  assert.equal(app.entryPagePath,'hall/pages/lobby/lobby')
  const scoreConfig=JSON.parse(readFileSync(new URL('pages/table/table.json',mini),'utf8'))
  assert.equal(scoreConfig.pageOrientation,'portrait')
  assert.equal(scoreConfig.navigationStyle,'default')
  assert.equal(scoreConfig.disableScroll,true)
  const lobby=mounted('lobby',{}, {})
  for (const room of [null,{number:'18'}]) {
    lobby.page.setData({room,loaded:true})
    assert.ok(lobby.find(lobby.draw(),'url','/pages/table/table'))
  }
  for(const page of ['lobby','setup','table']){
    const config=JSON.parse(readFileSync(new URL((page==='lobby'?'hall':'mahjong')+'/pages/'+page+'/'+page+'.json',mini),'utf8'))
    assert.equal(config.pageOrientation,'landscape',page)
  }
})

test('准备桌与对局从同一个菜单进入声音设置，关闭后恢复桌面操作', {skip:!existsSync(compiler)}, async ()=>{
  let saved
  const table=mounted('table',{}, {setStorageSync:(key,value)=>{saved=[key,value]}})
  for (const waiting of [true,false]) {
    table.page.setData({waiting,phase:waiting?'':'turn',sound:true})
    assert.ok(!table.find(table.draw(),'bindtap','chooseSpeaker'))
    await table.use('toggleMenu')
    assert.equal(table.page.data.sheet,'menu')
    assert.ok(table.find(table.draw(),'bindtap',waiting?'leaveWaitingRoom':'returnToScore'))
    await table.use('openSettings')
    for (const channel of ['musicVolume','effectsVolume']) {
      const slider=table.find(table.draw(),'data-channel',channel)
      assert.equal(slider.attr.bindchanging,'adjustVolume')
      assert.equal(slider.attr.bindchange,'adjustVolume')
      await table.page[slider.attr.bindchange]({type:'change',currentTarget:{dataset:{channel}},detail:{value:42}})
      assert.equal(table.page.data[channel],42)
    }
    await table.use('toggleSound')
    assert.deepEqual(saved,['practice-sound',false])
    assert.ok(table.find(table.draw(),'bindtap','chooseSpeaker'))
    await table.use('toggleMenu')
    assert.equal(table.page.data.sheet,'')
    assert.ok(!table.find(table.draw(),'bindtap','toggleSound'))
  }
})

test('胡牌与流局四席原位核对，点炮标在末张，抢杠不误标牌河，重收快照留在桌面', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  let {room}=await me.page.call('mjcreate')
  const id=room.id
  ;({room}=await me.page.call('mjready',{id}))
  ;({room}=await me.page.call('mjstart',{id,version:room.version}))
  const concealed=['1m','1m','3m','3m','4m','4m','5m','5m','6m','6m','8m','8m','east','east']
  const {scoreWinningHand}=createRequire(import.meta.url)('../miniprogram/mahjong/engine/scoring')
  const result=scoreWinningHand({concealedTiles:concealed,winTile:'east'})
  assert.ok(result.legal)
  for(const [seats,source] of [[[3],null],[[1],0],[[0,2,3],1],[[],null]]){
    const g={...room.game, phase:'ended',actor:null,event:{seat:seats[0]||0,fromDiscard:true,voice:seats.length?'win':null},
      players:room.game.players.map((p,i)=>({...p,revealedHand:p.hand||['1m','east'],river:i===source?['east','east']:[]})),results:seats.map(seat=>({seat,source,tile:'east',concealed,result,extra:[]}))}
    const table=mounted('table',{},{});table.page.onLoad({id})
    const calls=[]
    table.page.playWin=summary=>calls.push(summary.callCue)
    table.page.accept({...room,game:g})
    assert.equal(calls.length,0)
    assert.equal(table.page.data.sheet,seats.length?'winReveal':'')
    const announcement=table.find(table.draw(),'class','win-announcement')
    if (announcement) assert.equal(table.find(table.draw(),'class','win-receipt'),undefined)
    assert.equal(!!announcement,!!seats.length)
    if(announcement){
      const word=table.find(announcement,'data-win-call',source===null?'self-draw':'discard-win')
      assert.equal(word.children.join(''),source===null?'自摸':'吃胡')
      const shown=JSON.stringify(announcement.children)
      for(const seat of seats)assert.ok(shown.includes(g.names[seat]))
      if(source!==null)assert.ok(shown.includes(g.names[source]))
      assert.ok(shown.includes(source===null?'自摸':'点炮'))
      assert.ok(shown.includes('七对'))
      assert.ok(shown.includes('混一色'))
      assert.ok(shown.includes('东'))
    }
    assert.ok(table.page.data.players.every(p=>p.showReveal && p.reveal.length))
    const rightRack=table.find(table.draw(),'data-sheet','result')
    assert.match(rightRack.attr.class,/rack-1 revealed-rack/)
    assert.equal(rightRack.children.length,table.page.data.players[1].reveal.length)
    assert.ok(table.find(table.draw(),'data-sheet','result'))
    for (const p of table.page.data.players) {
      assert.equal(p.reveal.filter(c=>c.winning).length,seats.includes(p.seat)?1:0)
      assert.equal(p.river.filter(c=>c.losing).length,p.seat===source?1:0)
    }
    if (!seats.length) continue
    assert.equal(table.page.data.winReveal.tileName,'东')
    assert.deepEqual(Array.from(table.page.data.results,r=>r.seat),seats)
    assert.equal(table.page.data.winReveal.sourceName,source===null?'':g.names[source])
    table.page.accept({...room,game:g})
    assert.equal(table.page.data.sheet,'winReveal')
    table.page.accept({...room,game:{...g,event:{...g.event,fromDiscard:false}}})
    assert.ok(table.page.data.players.every(p=>p.river.every(c=>!c.losing)))
    if(source!==null)assert.equal(table.page.data.winReveal.sourceAction,'被抢杠')
    table.page.showSheet({currentTarget:{dataset:{sheet:'result'}}})
    assert.equal(table.page.data.sheet,'result')
    await table.use('closeSheet')
    assert.ok(table.find(table.draw(),'class','win-receipt'))
    table.page.accept({...room,game:g})
    assert.equal(calls.length,0)
    assert.equal(table.page.data.sheet,'')
    table.page.replayRound=1
    table.page.frames=[room.game,g]
    table.page.showReplayFrame(1)
    assert.equal(calls.length,0)
    table.page.setData({playing:true,sound:false})
    table.page.showReplayFrame(1)
    assert.equal(calls.length,1)
    table.page.setData({sound:true})
    table.page.showReplayFrame(1)
    assert.deepEqual(calls,[source===null?'self-draw':'discard-win',source===null?'self-draw':'discard-win'])
  }
})

test('宝牌角标随当前帧指示牌变化，数字和字牌循环，同牌只标一次', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  let {room}=await me.page.call('mjcreate')
  const id=room.id
  ;({room}=await me.page.call('mjready',{id}))
  ;({room}=await me.page.call('mjstart',{id,version:room.version}))
  const table=mounted('table',{},{})
  table.page.onLoad({id})
  const g=room.game
  g.players[0].hand=['9m','1m','east','white']
  g.players[1].melds=[{kind:'concealedKan'}]
  g.players[2].melds=[{kind:'pon',tile:'1m'}]
  g.players[2].river=['9m','1m','east']
  function count(node){
    return Number(node?.attr?.class==='dora-badge')+(node?.children||[]).reduce((n,c)=>n+count(c),0)
  }
  function expect(indicators, hand, river, melds){
    table.page.accept({...room,game:{...g,indicators}})
    const root=table.draw()
    assert.equal(count(table.find(root,'class','hand')),hand)
    assert.equal(count(table.find(root,'class','river river-2')),river)
    assert.equal(count(table.find(root,'class','melds melds-2')),melds)
    assert.equal(count(table.find(root,'class','melds melds-1')),0)
    assert.equal(count(table.find(root,'class','indicator')),0)
  }
  expect([],0,0,0)
  expect(['9m'],1,1,3)
  expect(['9m','white','9m'],2,2,3)
  expect(['white'],1,1,0)
})

test('多响亮牌后所有码同时翻开，逐张标记胡杠净分，自动收起后可点庄码查看', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  let {room}=await me.page.call('mjcreate')
  const {id}=room
  await me.page.call('mjready',{id})
  ;({room}=await me.page.call('mjstate',{id}))
  ;({room}=await me.page.call('mjstart',{id,version:room.version}))
  t.mock.timers.enable({apis:['setTimeout']})
  const table=mounted('table',{},{}), p=table.page
  p.onLoad({id})
  const cards=[{tile:'8s',seat:1},{tile:'east',seat:2},{tile:'8s',seat:1},{tile:'6m',seat:3},{tile:'7p',seat:0}]
  const concealed=['1m','1m','3m','3m','4p','4p','5p','5p','6s','6s','8s','8s','east','east']
  const {scoreWinningHand}=createRequire(import.meta.url)('../miniprogram/mahjong/engine/scoring')
  const result=scoreWinningHand({concealedTiles:concealed,winTile:'east'})
  const n=result.pointsPerPayer
  const g={...room.game,phase:'ended',actor:null,dealer:2,results:[1,2].map(seat=>({seat,source:3,tile:'east',concealed,result,extra:[]})),
    dealerMa:{cards,delta:[0,n-3,2*n+3,-3*n],fresh:true},kongPayments:[{kind:'openKan',to:2,payers:[1],amount:3}]}
  p.accept({...room,game:g})
  const labels=['赢 +'+n,'赢 +'+(n+3),'赢 +'+n,'输 -'+n,'平 0']
  const sum=Array.from(p.data.dealerMa.cards,c=>Number(c.scoreLabel.split(' ')[1])).reduce((a,b)=>a+b,0)
  assert.equal(sum,g.dealerMa.delta[g.dealer])
  assert.deepEqual(Array.from(p.data.dealerMa.cards,c=>c.scoreLabel),labels)
  p.replayRound=1
  p.frames=[g]
  p.onShow()
  t.mock.timers.tick(1900)
  p.onHide()
  t.mock.timers.tick(6000)
  assert.equal(p.data.sheet,'winReveal')
  p.onShow()
  t.mock.timers.tick(4000)
  assert.equal(p.data.sheet,'maReveal')
  function verifyCards(row){
    assert.equal(row.children.length,cards.length)
    row.children.forEach((child,i)=>{
      const badge=table.find(child,'class','ma-card-face')
      assert.ok(badge)
      assert.equal(table.find(child,'src',symbolPath(cards[i].tile)).tag,'wx-image')
      assert.ok(JSON.stringify(badge.children).includes(labels[i]))
    })
  }
  verifyCards(table.find(table.draw(),'class','ma-reveal-grid '))
  t.mock.timers.tick(1800)
  assert.equal(p.data.sheet,'')
  assert.ok(!table.find(table.draw(),'class','ma-reveal-grid '))
  assert.ok(table.find(table.draw(),'data-sheet','maReveal'))
  p.showSheet({currentTarget:{dataset:{sheet:'maReveal'}}})
  verifyCards(table.find(table.draw(),'class','ma-reveal-grid '))
  await table.use('openMaResult')
  p.replayRound=0
  p.setData({replayMode:false})
  assert.ok(table.find(table.draw(),'class','ma-summary'))
  p.accept({...room,game:{...room.game,round:g.round+1}})
  assert.ok(!table.find(table.draw(),'class','ma-summary'))
})

test('牌友确认后进入空牌桌，统一就绪提示随快照更新，重进后恢复等待并在开局时发牌', {skip:!existsSync(compiler)},async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  const {room:{id}}=await me.page.call('mjcreate')
  const ready=(await me.page.call('mjready',{id})).room
  const {room}=await me.page.call('mjstart',{id,version:ready.version})
  const ended={...room,host:false,replayAvailable:true,selfNextReady:false,nextReadyCount:2,
    game:{...room.game,phase:'ended',actor:null,players:room.game.players.map((p,i)=>({...p,progress:i===1||i===3?'ready':'unready'}))}}
  const routes=[]
  const table=mounted('table',{},{navigateTo:({url})=>routes.push(url)}),{page}=table
  page.onLoad({id})
  page.accept(ended)
  const sent=[]
  page.send=action=>sent.push(action)
  for(const sheet of ['', 'result']){
    page.setData({sheet})
    const surface=table.find(table.draw(),'class',sheet?'result-footer':'actions end-actions')
    assert.ok(!table.find(table.draw(),'bindtap','openReplay'))
    const statusSurface=sheet?table.find(table.draw(),'class','scoreboard'):table.draw()
    for(let seat=0;seat<4;seat++) {
      const label=room.game.names[seat]+'，'+(seat%2?'已就绪':'未就绪')
      assert.ok(!table.find(statusSurface,'ariaLabel',label),label)
    }
    const next=table.find(surface,'bindtap','next')
    assert.equal(next.tag,'wx-button')
    assert.equal(next.attr.ariaLabel,'下一局，2/4 就绪')
  }
  page.openReplay()
  assert.deepEqual(routes,[])
  page.closeSheet()
  await table.use('next')
  assert.deepEqual(sent,['mjnext'])
  assert.ok(table.find(table.draw(),'class','actions end-actions'))
  const seats=['甲','乙','丙',''].map((name,i)=>({name,self:i===1,host:i===0}))
  const waiting={...ended,seats,selfNextReady:true,nextReadyCount:2,nextReadySeats:[false,true,false,true]}
  page.accept(waiting)
  function check(screen, label) {
    const tree=screen.draw()
    assert.ok(!screen.find(tree,'class','settlement'))
    assert.ok(!screen.find(tree,'class','hand'))
    assert.ok(!screen.find(tree,'bindtap','prepare'))
    assert.ok(!screen.find(tree,'bindtap','openReplay'))
    for(let i=0;i<4;i++) {
      const seat=screen.find(tree,'class','wait-seat wait-seat-'+i+' occupied')
      assert.ok(seat)
      assert.match(JSON.stringify(seat),new RegExp(['乙','丙','机器人4','甲'][i]))
      assert.doesNotMatch(JSON.stringify(seat),/已就绪|未就绪/)
    }
    assert.match(JSON.stringify(screen.find(tree,'class','wait-hint')),new RegExp(label))
  }
  check(table,'2/4 就绪')
  const updated={...waiting,nextReadyCount:3,nextReadySeats:[true,true,false,true]}
  page.accept(updated)
  check(table,'等丙')
  const rejoin=mounted('table',{},{});rejoin.page.onLoad({id});rejoin.page.accept(updated)
  check(rejoin,'等丙')
  await page.next()
  assert.equal(sent.length,1)
  page.accept({...room,game:{...room.game,round:2}})
  assert.ok(table.find(table.draw(),'class','hand'))
  assert.equal(page.data.phase,'exchange')
  for(let i=0;i<4;i++) {
    assert.ok(table.find(table.draw(),'ariaLabel',room.game.names[i]+'，'+(i?'自动换牌':'未选好')))
  }
  const progress=room.game.names[2]+'，自动换牌'
  const inline=node=>node?.attr?.class?.startsWith('seat-identity') && table.find(node,'ariaLabel',progress) ||
    node?.children?.some(inline)
  assert.ok(!inline(table.draw()),'对家换牌状态不可放在头像右侧的微信胶囊下')
  const final={...ended,game:{...ended.game,round:8,matchFinished:true}}
  page.accept(final)
  page.setData({sheet:'result'})
  await table.use('openReplay')
  assert.deepEqual(routes,['/mahjong/pages/table/table?id='+id+'&replay=8'])
  page.accept({...final,replayAvailable:false})
  assert.ok(!table.find(table.draw(),'bindtap','openReplay'))
})

test('轮内轮外点手牌均可查弃牌和碰牌，轮外查牌不会触发出牌', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  let {room}=await me.page.call('mjcreate')
  const id=room.id
  ;({room}=await me.page.call('mjready',{id}))
  ;({room}=await me.page.call('mjstart',{id,version:room.version}))
  const table=mounted('table',{},{}), page=table.page
  page.onLoad({id})
  const g={...room.game,phase:'turn',actor:0}
  g.players[0].hand=['5m','5p','east','white']
  g.players[0].river=['east','5m']
  g.players[1].river=['5m',...Array.from({length:18},(_,i)=>(i%9+1)+(i<9?'p':'s'))]
  g.players[2].river=['5m']
  g.players[3].river=['east']
  g.players[3].melds=[{kind:'pon',tile:'white'}]
  page.accept({...room,game:g})
  const tree=table.draw()
  for(const player of page.data.players){
    const river=table.find(tree,'class','river river-'+player.seat+(player.river.length>2*page.data.riverLineSize?' river-deep':''))
    assert.ok(river,'牌河已渲染')
    assert.equal(table.find(river,'data-sheet','record'),undefined,'点牌河不能打开牌桌记录')
    assert.equal(table.find(river,'bindtap','showSheet'),undefined)
    assert.equal(table.find(river,'catchtap','showSheet'),undefined)
  }
  const pick=index=>page.pick({currentTarget:{dataset:{index}}})
  function marked(node) {
    return Number((node?.attr?.class || '').split(' ').includes('river-match'))+
      (node?.children||[]).reduce((n,c)=>n+marked(c),0)
  }
  for(const [index,count,pon,visible] of [[0,3,0,3],[1,1,0,1],[2,2,0,2],[3,0,3,3]]){
    pick(index)
    assert.ok(page.data.riverMatchLabel.endsWith('牌河 '+count+' 张 · 碰牌 '+pon+' 张'))
    const drawn=table.draw()
    assert.equal(marked(drawn),visible)
    for(let i=0;i<4;i++){
      const stone=table.find(drawn,'bindtap','pick',{'data-index':i})
      const classes=stone.attr.class.split(' ')
      assert.equal(classes.includes('picked'),i===index)
      assert.equal(classes.includes('leftmost'),i===0)
    }
  }
  pick(0)
  page.showSheet({currentTarget:{dataset:{sheet:'record'}}})
  assert.equal(page.data.sheet,'')
  assert.equal(marked(table.draw()),3)
  page.accept({...room,game:{...g,actor:1}})
  assert.equal(marked(table.draw()),0)
  assert.equal(page.data.riverMatchLabel,'')
  const sent=[]
  page.send=(action,payload)=>sent.push([action,payload.kind,payload.index])
  for(const phase of ['turn','response','rob']){
    page.accept({...room,game:{...g,phase,pending:{source:2,tile:'south'},actor:phase==='turn'?1:0}})
    pick(0)
    assert.equal(marked(table.draw()),3)
    pick(3)
    pick(3)
    assert.equal(marked(table.draw()),3)
    assert.equal(page.data.hand[3].picked,true)
    assert.equal(sent.length,0)
  }
  page.accept({...room,game:g})
  assert.equal(marked(table.draw()),0)
  pick(3)
  assert.equal(sent.length,0)
  pick(3)
  assert.deepEqual(sent,[['mjturn','discard',3]])
})

test('牌桌显示当前快照的余牌，耗尽时仍显示零张', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  let {room}=await me.page.call('mjcreate')
  const id=room.id
  const table=mounted('table',{},{}), page=table.page
  page.onLoad({id})
  page.accept(room)
  const counter=()=>table.find(table.draw(),'class','wall-count')?.children.join('')
  assert.equal(counter(),undefined)
  ;({room}=await me.page.call('mjready',{id}))
  ;({room}=await me.page.call('mjstart',{id,version:room.version}))
  for(const wallCount of [room.game.wallCount,3,1,0]){
    page.accept({...room,game:{...room.game,wallCount}})
    assert.equal(counter(),String(wallCount))
    const count=table.find(table.draw(),'ariaLabel','牌墙剩余 '+wallCount+' 张')
    assert.ok(count,'余牌数不再提示查看记录')
    assert.equal(count.attr.bindtap,undefined)
    assert.equal(count.attr['data-sheet'],undefined)
    assert.equal(count.attr.ariaRole,undefined)
  }
})

test('碰杠跟随四家牌架，暗杠各家都看见顶上一张，另三张盖着', {skip:!existsSync(compiler)},async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  let {room}=await me.page.call('mjcreate')
  const id=room.id
  ;({room}=await me.page.call('mjready',{id}))
  ;({room}=await me.page.call('mjstart',{id,version:room.version}))
  const table=mounted('table',{},{});table.page.onLoad({id})
  for(const phase of ['turn','ended']){
    const players=room.game.players.map(p=>({...p,handCount:7,revealedHand:p.hand,
      melds:[{kind:'pon',tile:'white'},{kind:'concealedKan',tile:'9p'}]}))
    table.page.accept({...room,game:{...room.game,players,phase}})
    const tree=table.draw()
    for(let seat=0;seat<4;seat++){
      const rack=table.find(tree,'data-rack-seat',seat)
      const melds=table.find(rack,'class','melds melds-'+seat)
      assert.ok(melds,'seat '+seat+' in '+phase)
      assert.deepEqual(Array.from(melds.children,set=>set.children.length),[3,4])
      assert.match(melds.children[1].children[3].attr.class,/stacked-piece/)
      const kong=melds.children[1].children
      assert.deepEqual(Array.from(kong,c=>c.attr.class.includes('covered')),[true,true,true,false])
      for(const cover of kong.slice(0,3)) assert.equal(table.find(cover,'class','tile-art'),undefined)
      assert.ok(table.find(kong[3],'src','/mahjong/assets/hand/9p.png'))
      assert.ok(table.find(kong[3],'src','/mahjong/assets/tiles/9p.png'))
      assert.equal(melds.children[0].children.some(c=>c.attr.class.includes('covered')),false)
      assert.equal(table.find(rack,'catchtap','showSheet'),undefined)
      assert.equal(table.find(rack,'bindtap','showSheet'),undefined)
      assert.equal(melds.attr['data-sheet'],undefined)
      assert.equal(melds.attr.catchtap,'noop')
    }
  }
})

test('四席牌河逢七换行，第二十二张起保留所有早期弃牌且不重复占格', {skip:!existsSync(compiler)},async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  let {room}=await me.page.call('mjcreate')
  const id=room.id
  ;({room}=await me.page.call('mjready',{id}))
  ;({room}=await me.page.call('mjstart',{id,version:room.version}))
  const table=mounted('table',{},{}), {page}=table
  page.onLoad({id})
  page.data.sound=false
  const g={...room.game,phase:'turn',actor:0,event:{seat:3,tile:'east',voice:'east'}}
  const start=[[1,1],[7,1],[3,7],[1,3]], next=[[2,1],[7,2],[2,7],[1,2]]
  let prior=[], initialTableClass
  for(let n=1;n<=31;n++){
    for(const p of g.players)p.river.push(n===1?'west':'east')
    page.accept({...room,game:g})
    const felt=table.find(table.draw(),'class','frame').children[0]
    if(n===1) initialTableClass=felt.attr.class
    if(n<=21)assert.equal(felt.attr.class,initialTableClass)
    else assert.match(felt.attr.class,/wide-rivers/)
    // Measure from the anchored end on seats whose river grows up or to the left.
    const layout=page.data.players.map(p=>new Map(p.river.map(c=>[c.key,[
      p.seat===2 ? c.row-p.riverGroups+3 : c.row,
      p.seat===3 ? c.column-p.riverGroups+3 : c.column,
    ]])))
    for(let i=0;i<4;i++){
      assert.equal(layout[i].size,n,'第 '+n+' 张落牌后应保留全部弃牌')
      assert.equal(page.data.players[i].river[0].tile,'west')
      assert.equal(new Set([...layout[i].values()].map(cell=>cell.join(','))).size,n)
      for(const [key,cell] of layout[i]){
        if(prior[i]?.has(key))assert.deepEqual(cell,prior[i].get(key))
      }
      const group=Math.floor((n-1)/7), slot=(n-1)%7
      const expected=[[group+1,slot+1],[7-slot,group+1],[3-group,7-slot],[slot+1,3-group]]
      assert.deepEqual(Array.from(layout[i].get(n-1)),expected[i])
      if(n===1 || n===8)assert.deepEqual(Array.from(layout[i].get(n-1)),(n===1?start:next)[i])
    }
    assert.equal(page.data.players[3].river.at(-1).latest,true)
    prior=layout
  }
})

test('终局为本家和对家的牌河行数、余墙单独预留空间', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  const {room:{id}}=await me.page.call('mjcreate')
  const ready=(await me.page.call('mjready',{id})).room
  const {room}=await me.page.call('mjstart',{id,version:ready.version})
  const table=mounted('table',{},{}), page=table.page
  page.onLoad({id})
  const g={...room.game,phase:'ended',viewSeat:0,wallCount:30}
  g.players[0].river=Array(10).fill('east')
  g.players[2].river=Array(19).fill('south')
  for(const [viewSeat,nearWall,farWall] of [[0,0,1],[2,1,0]]) {
    page.accept({...room,game:{...g,viewSeat}})
    const felt=table.find(table.draw(),'class','frame').children[0]
    assert.match(felt.attr.style,/--near-rows:2;/)
    assert.match(felt.attr.style,/--far-rows:3;/)
    assert.ok(felt.attr.style.includes('--near-wall:'+nearWall+';'))
    assert.ok(felt.attr.style.includes('--far-wall:'+farWall+';'))
  }
})

test('出牌从所点手牌或出牌者牌架飞到对应牌河的最新一格，过期测量不覆盖新事件', {skip:!existsSync(compiler)}, ()=>{
  const selectors=[]
  let measured
  const query={
    in(){return this},
    select(name){selectors.push(name);return this},
    boundingClientRect(){return this},
    exec(callback){measured=callback},
  }
  const {page}=mounted('table',{}, {createSelectorQuery:()=>query})
  const rack={left:10,top:20,width:100,height:60},river={left:90,top:50,width:20,height:30}
  page.setData({flashTile:'7p'})
  for(const seat of [0,1,2,3]){
    const g={round:1,eventNumber:9,event:{seat,tile:'7p',voice:'7p'}}
    page.g=g
    page.discardTouch={x:30,y:20,round:1,number:8,tile:'7p'}
    page.animateDiscard(g)
    assert.deepEqual(selectors.splice(0),[seat?'.rack-'+seat:'.hand','.river-'+seat+' .last-discard'])
    measured([rack,river])
    assert.match(page.data.discardFlight[0].style,/left:100px;top:65px;/)
    if(seat===0)assert.match(page.data.discardFlight[0].style,/--dx:-70px;--dy:-45px;/)
    page.g={...g,eventNumber:10}
    page.setData({discardFlight:[]})
    measured([rack,river])
    assert.equal(page.data.discardFlight.length,0)
  }
})

test('单人入口选局数发牌，重复请求回到同一局，已有朋友房不被开局', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device(), guest=h.device()
  await Promise.all([me.boot(),guest.boot()])
  const call=(a,b)=>me.page.call(a,b)
  let url
  const lobby=mounted('lobby',{call},{navigateTo:o=>{url=o.url;o.complete?.()}})
  lobby.page.active=true;lobby.page.setData({loaded:true})
  t.after(()=>lobby.page.onHide())
  await lobby.use('openPractice')
  await lobby.use('submitChoice',{match:{'data-value':'985'}})
  const choice={currentTarget:{dataset:{id:lobby.page.data.choiceCard.id,value:4}}}
  await Promise.all([lobby.use('submitChoice',{match:{'data-value':4}}),lobby.page.submitChoice(choice)])
  const {room}=await call('mjcurrent')
  assert.equal(room.game.phase,'exchange');assert.equal(room.roundLimit,4)
  assert.ok(url.endsWith(room.id));assert.equal((await call('mjsolo')).room.id,room.id)
  await assert.rejects(guest.page.call('mjjoin',{number:room.number}),/开局/)
  await call('mjleave',{id:room.id})
  const friends=(await call('mjcreate',{roundLimit:8})).room
  const kept=(await call('mjsolo')).room
  assert.equal(kept.id,friends.id);assert.equal(kept.started,false)
})

test('个人账单核对自摸、买码、杠分和一炮多响的付款方',()=>{
  const {roundBills}=createRequire(import.meta.url)('../miniprogram/mahjong/pages/table/round-bills.js')
  const base={openingScores:[10,20,30,40],names:['甲','乙','丙','丁'],dealer:3}
  const players=delta=>delta.map((n,i)=>({score:base.openingScores[i]+n}))
  const draw=roundBills({...base,players:players([-14,-14,126,-98]),
    results:[{seat:2,source:null,result:{pointsPerPayer:14}}],
    dealerMa:{cards:Array(6).fill({seat:3}),delta:[0,0,84,-84]}})
  assert.match(draw[2].summary,/胡牌 \+42.*买码 \+84.*合计 \+126 分/)
  assert.match(draw[2].peers,/甲净收 14 分.*乙净收 14 分.*丁净收 98 分/)
  assert.match(draw[3].peers,/向丙净付 98 分/)
  const multi=roundBills({...base,players:players([-5,7,4,-6]),
    results:[{seat:1,source:0,result:{pointsPerPayer:3}},{seat:2,source:0,result:{pointsPerPayer:2}}],
    kongPayments:[{to:1,payers:[3],amount:1}],dealerMa:{cards:[{seat:0}],delta:[0,3,2,-5]}})
  assert.match(multi[0].peers,/向乙净付 3 分.*向丙净付 2 分/)
  assert.match(multi[2].summary,/胡牌 \+2.*买码 \+2.*合计 \+4 分/)
  const legacy=roundBills({...base,players:players([3,-3,0,0]),results:[]})
  assert.match(legacy[0].summary,/其他已记分 \+3.*合计 \+3 分/);assert.equal(legacy[0].peers,'')
})

test('碰杠胡响应期间，箭头和头像停在打牌人，等候提示不点名', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  const {room}=await me.page.call('mjsolo')
  const table=mounted('table',{},{}), p=table.page
  p.onLoad({id:room.id})
  for(const phase of ['response','rob']) for(const actor of [null,0,2]){
    // actor=2 also exercises replays recorded before responders were private.
    const pending=actor===0?{source:3,tile:'4m'}:null
    const options=pending?[{kind:phase==='rob'?'win':'pon'},{kind:'pass'}]:[]
    const g={...room.game,phase,turn:3,actor,pending,options}
    p.accept({...room,game:g})
    assert.equal(p.data.activeSeat,3)
    assert.deepEqual(Array.from(p.data.players,x=>x.active),[false,false,false,true])
    assert.ok(table.find(table.draw(),'src','/mahjong/assets/table/dial-3.png'))
    assert.equal(p.data.hasChoices,actor===0)
    assert.equal(p.data.hint,actor===0?g.names[3]+'的4万，请选择响应':'等待响应')
  }
})

test('牌桌确认只提交一次，过期流局申请失效，两处退房取消后留在原房间', {skip:!existsSync(compiler)}, async () => {
  const table=mounted('table',{},{}), page=table.page, sent=[]
  page.active=true
  page.g={round:3}
  page.setData({waiting:true,dissolveConsent:{revision:2},mySpeaker:'serena',drawConsent:{round:3,revision:4}})
  page.send=(...args)=>sent.push(args)
  page.chooseSpeaker()
  assert.match(table.find(table.draw(),'data-value','serena').attr.class,/choice-selected/)
  assert.deepEqual(Array.from(page.data.choiceCard.options,option=>option.value),['serena','dylan'])
  await table.use('submitChoice',{match:{'data-value':'dylan'}})
  page.requestDraw()
  const stale=page.data.choiceCard.id
  page.setData({drawConsent:{round:3,revision:6}})
  await table.use('submitChoice')
  page.requestDraw()
  page.submitChoice({currentTarget:{dataset:{id:stale}}})
  assert.ok(page.data.choiceCard)
  await table.use('submitChoice')
  page.leaveWaitingRoom()
  await table.use('closeChoice')
  page.requestDissolve()
  assert.equal(table.find(table.draw(),'bindtap','submitChoice').attr.class,'choice-danger')
  await table.use('submitChoice')
  page.leaveWaitingRoom()
  await table.use('submitChoice')
  assert.deepEqual(sent.map(([action,body])=>[action,{...body}]),[
    ['mjvoice',{speaker:'dylan'}],['mjdrawrequest',{revision:6}],['mjdissolverequest',{revision:2}],['mjleave',{}]])
  const lobby=mounted('lobby',{},{}), l=lobby.page, left=[]
  l.active=true
  l.send=(action,body)=>left.push([action,body.id])
  l.setData({room:{id:'old'}})
  l.leave()
  await lobby.use('closeChoice')
  l.leave()
  l.setData({room:{id:'new'}})
  await lobby.use('submitChoice')
  l.leave()
  await lobby.use('submitChoice')
  assert.deepEqual(left,[['mjleave','new']])
})

test('放弃吃胡或自摸前确认，取消可改选胡牌，过碰直接生效', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  const {room}=await me.page.call('mjsolo')
  const sent=[]
  const table=mounted('table',{},{}), {page}=table
  page.onLoad({id:room.id})
  page.send=(action,body)=>sent.push([action,body.kind,body.index])
  const show=(phase,options)=>{
    page.active=false
    const g={...room.game,phase,turn:phase==='turn'?0:2,actor:0,submitted:false,
      drawn:phase==='turn'?'east':null,options:options.map(kind=>({kind})),pending:phase==='turn'?null:{source:2,tile:'4m'}}
    page.accept({...room,version:page.version+1,game:g})
    page.active=true
  }
  const tap=index=>({currentTarget:{dataset:{index}}})
  const action=kind=>page.action(tap(page.data.actions.findIndex(o=>o.kind===kind)))
  const answer=confirm=>{
    const dialog=page.data.passWinDialog
    assert.ok(dialog)
    const self=page.g.phase==='turn'
    assert.equal(dialog.title,self?'放弃这次自摸？':'放弃这次胡牌？')
    assert.equal(dialog.tile,self?'east':'4m')
    assert.equal(dialog.context,self?'自己摸到 · 东':page.g.phase==='rob'?'对家杠牌 · 4万':'对家打出 · 4万')
    const root=table.draw()
    const method=confirm?'submitPassWin':'closePassWin'
    assert.ok(table.find(root,'bindtap',method))
    const event={currentTarget:{dataset:{id:dialog.id}}}
    page[method](event)
    page.submitPassWin(event)
    assert.equal(page.data.passWinDialog,null)
  }
  for (const phase of ['response','rob','turn']) {
    const self=phase==='turn'
    show(phase,self?['win']:['win','pass'])
    sent.length=0
    const abandon=()=>self?page.pick(tap(1)):action('pass')
    if(self) {page.pick(tap(1));assert.equal(page.data.passWinDialog,null)}
    abandon();abandon()
    assert.equal(sent.length,0)
    answer(false)
    assert.equal(sent.length,0)
    if(self) assert.equal(page.highlight,1)
    action('win')
    assert.deepEqual(sent,[[self?'mjturn':'mjrespond','win',undefined]])
    if(self) page.pick(tap(1))
    abandon()
    answer(true)
    assert.deepEqual(sent.at(-1),self?['mjturn','discard',1]:['mjrespond','pass',undefined])
  }
  for (const kind of ['concealedKan','addedKan']) {
    show('turn',['win',kind])
    sent.length=0
    action(kind)
    assert.deepEqual(sent,[])
    answer(false)
    assert.deepEqual(sent,[])
    action(kind)
    answer(true)
    assert.deepEqual(sent,[['mjturn',kind,undefined]])
    show('turn',[kind])
    sent.length=0
    action(kind)
    assert.equal(page.data.passWinDialog,null)
    assert.equal(sent.length,1)
  }
  show('response',['win','pass'])
  page.g.meldsAfterWin=['pon']
  page.render()
  assert.deepEqual(Array.from(page.data.actions,o=>o.kind),['win','pon','pass'])
  sent.length=0
  action('pon')
  assert.equal(page.data.passWinDialog.confirmText,'过胡并碰')
  answer(false)
  assert.deepEqual(sent,[])
  action('pon')
  answer(true)
  assert.deepEqual(sent,[['mjrespond','pon',undefined]])
  show('response',['pon','pass'])
  action('pon')
  assert.equal(page.data.passWinDialog,null)
  action('pass')
  assert.equal(page.data.passWinDialog,null)
  assert.equal(sent.at(-1)[1],'pass')
  show('turn',[])
  page.pick(tap(2));page.pick(tap(2))
  assert.equal(page.data.passWinDialog,null)
  assert.deepEqual(sent.at(-1),['mjturn','discard',2])
  show('response',['win','pass'])
  action('pass')
  const stale=page.data.passWinDialog.id
  show('turn',[])
  sent.length=0
  assert.equal(page.data.passWinDialog,null)
  page.submitPassWin({currentTarget:{dataset:{id:stale}}})
  assert.equal(sent.length,0)
})

test('横屏观战申请、本人同意、观看、收回和邀请卡使用真实页面绑定', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t),owner=h.device(),viewer=h.device()
  await Promise.all([owner.boot(),viewer.boot()])
  const hostApi={call:(a,b)=>owner.page.call(a,b)},watchApi={call:(a,b)=>viewer.page.call(a,b)}
  const {room}=await hostApi.call('mjcreate',{})
  const {room:ready}=await hostApi.call('mjready',{id:room.id})
  await hostApi.call('mjstart',{id:room.id,version:ready.version})
  let route,back=0
  const wx={getStorageSync:()=>false,navigateTo:o=>{route=o.url},redirectTo:o=>{route=o.url},navigateBack:()=>back++,showToast(){}}
  const lobby=mounted('lobby',watchApi,wx)
  lobby.page.active=true
  t.after(()=>lobby.page.onHide())
  await lobby.page.refresh()
  await lobby.use('selectRoom',{match:{'data-number':room.number}})
  await lobby.use('watch')
  assert.ok(route.includes('watch?number='+room.number))
  const application=mounted('watch',watchApi,wx)
  application.page.onLoad(Object.fromEntries(new URLSearchParams(route.split('?')[1])))
  application.page.active=true
  await application.page.refresh()
  await application.use('choose')
  await application.use('request')
  assert.equal(application.page.data.status,'pending')
  const player=mounted('table',hostApi,wx)
  player.page.onLoad({id:room.id});player.page.active=true
  t.after(()=>{player.page.onHide();application.page.onHide()})
  await player.page.refresh()
  assert.equal(player.page.data.watchPending.length,1)
  const invite=player.page.onShareAppMessage()
  assert.ok(invite.path.includes('/mahjong/pages/watch/watch?id='+room.id+'&target='+owner.page.profile.id))
  await player.use('showSheet')
  assert.equal(player.page.data.sheet,'watch')
  const allow=findDecision(player.draw(),'allow')
  assert.ok(allow)
  await player.page.decideWatch({currentTarget:{dataset:{request:allow.attr['data-request'],decision:'allow'}}})
  await application.page.refresh()
  assert.equal(route,'/mahjong/pages/table/table?id='+room.id+'&watch=1&request='+encodeURIComponent(allow.attr['data-request']))
  const audience=mounted('table',watchApi,wx)
  audience.page.onLoad(Object.fromEntries(new URLSearchParams(route.split('?')[1])));audience.page.active=true
  t.after(()=>audience.page.onHide())
  await audience.page.refresh()
  assert.deepEqual(Array.from(audience.page.data.hand,c=>c.tile),Array.from(player.page.data.hand,c=>c.tile))
  assert.ok(audience.page.data.watchVisible)
  const rendered=audience.draw()
  assert.ok(!audience.find(rendered,'bindtap','confirmExchange'))
  assert.ok(!audience.find(rendered,'bindtap','action'))
  const remove=findDecision(player.draw(),'remove')
  await player.page.decideWatch({currentTarget:{dataset:{request:remove.attr['data-request'],decision:'remove'}}})
  await audience.page.refresh()
  assert.equal(audience.page.data.watchVisible,false)
  assert.equal(audience.page.data.hand.length,0)
  assert.equal(back,1)
})
function findDecision(node,decision) {
  if (node?.attr?.['data-decision']===decision) return node
  for (const child of node?.children || []) {
    const match=findDecision(child,decision)
    if (match) return match
  }
}

test('胡牌亮牌后逐张翻本局实际的立直指示，标明来源后才开庄码', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  let {room}=await me.page.call('mjcreate')
  const {id}=room
  await me.page.call('mjready',{id})
  ;({room}=await me.page.call('mjstate',{id}))
  ;({room}=await me.page.call('mjstart',{id,version:room.version}))
  t.mock.timers.enable({apis:['setTimeout']})
  const concealed=['1m','1m','3m','3m','4p','4p','5p','5p','6s','6s','8s','8s','east','east']
  const {scoreWinningHand}=createRequire(import.meta.url)('../miniprogram/mahjong/engine/scoring')
  const result=scoreWinningHand({concealedTiles:concealed,winTile:'east'})
  const win=(seat,source,extra)=>({seat,source,extra,result,concealed,tile:'east'})
  for(const [results,ready,expected,hasMa] of [
    [[win(1,null,['9m','3m'])],[0,1,2,3],[[1,'9m','胡家立直',1],[1,'3m','四家立直自摸',1]],true],
    [[win(0,null,['9m'])],[0],[[0,'9m','胡家立直',0]],true],
    [[win(2,0,['3m'])],[0],[[2,'3m','放铳者立直',0]],false],
    [[win(3,2,['9m'])],[2,3],[[3,'9m','胡家立直',3]],true],
    [[win(2,0,['9m','9m']),win(1,0,['3m'])],[2,0],[[2,'9m','胡家立直',2],[2,'9m','放铳者立直',0],[1,'3m','放铳者立直',0]],true],
    [[win(0,null,[])],[0],[],true],
  ]){
    const ui=mounted('table',{call:async()=>({})},{}), p=ui.page
    p.onLoad({id}); p.active=true
    const g={...room.game,phase:'ended',actor:null,results,indicators:['south'],
      players:room.game.players.map((v,i)=>({...v,riichi:ready.includes(i)})),
      dealerMa:hasMa?{cards:[{tile:'8s',seat:0}],delta:[0,0,0,0]}:null}
    p.accept({...room,game:g})
    const cornerTiles=()=>Array.from(ui.find(ui.draw(),'class','indicator').children,face=>face.children.find(n=>n.attr?.class?.includes('standing-symbol')).attr.src.split('/').pop().replace('.png',''))
    const revealed=['south']
    assert.deepEqual(cornerTiles(),revealed)
    assert.equal(p.data.sheet,'winReveal')
    t.mock.timers.tick(results.length>1?4000:3500)
    for(const [winner,tile,reason,actor] of expected){
      assert.equal(p.data.sheet,'indicatorReveal')
      const stage=ui.find(ui.draw(),'class','indicator-stage')
      assert.ok(ui.find(stage,'src',symbolPath(tile)))
      assert.ok(ui.find(stage,'src',ceramicPath(tile)))
      const shown=JSON.stringify(stage.children)
      for(const label of [reason,g.names[actor],tile==='9m'?'1万':'4万'])assert.ok(shown.includes(label),shown)
      if(results.length>1)assert.ok(shown.includes(g.names[winner]))
      p.accept({...room,game:g})
      assert.deepEqual(cornerTiles(),revealed)
      assert.equal(p.data.revealingIndicator.length,revealed.length)
      assert.deepEqual(Array.from(p.data.revealingIndicator,c=>c.tile),expected.slice(0,revealed.length).map(c=>c[1]))
      t.mock.timers.tick(revealed.length < expected.length ? 420 : 2000)
      revealed.push(tile)
      assert.deepEqual(cornerTiles(),revealed)
    }
    assert.equal(p.data.sheet,hasMa?'maReveal':'')
    if(hasMa)t.mock.timers.tick(1800)
    assert.deepEqual(cornerTiles(),revealed)
    const indicators=ui.find(ui.draw(),'class','indicator')
    assert.deepEqual(Array.from(indicators.children.slice(1),tile=>tile.attr.ariaLabel.split('，')[0]),expected.map(row=>row[2]))
    p.accept({...room,game:{...room.game,phase:'turn',actor:null,round:g.round+1,indicators:['1s']}})
    assert.deepEqual(cornerTiles(),['1s'])
    p.onHide()
  }
})

test('点头像发表情或发互动，微信模板按两位牌手的视角播放', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t)
  const devices=[h.device(),h.device()]
  await Promise.all(devices.map(d=>d.boot()))
  const [host,guest]=devices.map(d=>d.page)
  const {room:{id,number}}=await host.call('mjcreate')
  await guest.call('mjjoin',{number})
  await host.call('mjready',{id})
  const {room:ready}=await guest.call('mjready',{id})
  await host.call('mjstart',{id,version:ready.version})
  const rects=[{left:10,top:200},{left:450,top:100},{left:300,top:10},{left:10,top:100}]
    .map(point=>({...point,width:40,height:40}))
  const screens=devices.map(d=>{
    const played=[], stored=new Map()
    const wx={createInnerAudioContext:()=>({
      onEnded(){},onError(){},destroy(){},play(){played.push(this.src)},
    }), getStorageSync:key=>stored.get(key) || '', setStorageSync:(key,value)=>stored.set(key,value), createSelectorQuery:()=>({
      in(){return this},select(){return this},selectAll(selector){this.avatars=selector==='.avatar';return this},
      boundingClientRect(){return this},exec(cb){cb?.(this.avatars?[rects,{left:270}]:[null,null])},
    })}
    const screen=mounted('table',{call:(a,b)=>d.page.call(a,b)},wx)
    screen.page.onLoad({id})
    screen.page.active=true
    screen.page.schedule=()=>{}
    t.after(()=>screen.page.onHide())
    return {...screen,played,stored}
  })
  async function advanceCooldown() {
    h.advance(4000)
    await Promise.all(screens.map(s=>s.page.refresh()))
  }
  const [a,b]=screens
  await Promise.all(screens.map(s=>s.page.refresh()))
  const ownPanel=()=>{
    const panel=a.draw()
    for(const kind of ['bad-swap','inspect','pass-hu'])
      assert.ok(a.find(panel,'bindtap','sendEmote',{'data-kind':kind}))
    assert.equal(a.page.data.emoteOptions.length,12)
    for(const item of a.page.data.emoteOptions) {
      const button=a.find(panel,'bindtap','sendEmote',{'data-kind':item.kind})
      assert.ok(button,'一次点头像可选 '+item.kind)
      assert.ok(a.find(button,'src','/effects/emotes/'+item.kind+'.png'))
      assert.equal(button.attr.ariaLabel,item.label)
      for(const ext of ['png','gif'])assert.ok(existsSync(new URL('../miniprogram/effects/emotes/'+item.kind+'.'+ext,import.meta.url)))
    }
    assert.ok(!a.find(panel,'data-kind','bomb'))
  }
  const table=a.draw()
  for(const badge of ['emote-hint','gift-hint'])assert.ok(!a.find(table,'class',badge),badge)
  for(const seat of [0,1,2,3])assert.ok(a.find(table,'bindtap','openEmotes',{'data-seat':seat}))
  await a.use('openEmotes',{match:{'data-seat':0}})
  ownPanel()
  await a.use('sendEmote',{match:{'data-kind':'clap'}})
  await a.use('openEmotes',{match:{'data-seat':0}})
  assert.equal(a.page.data.emoteCooldownSeconds,4)
  ownPanel()
  for(const kind of ['pass-hu','clap']) assert.ok(a.find(a.draw(),'data-kind',kind).attr.disabled)
  await a.use('sendEmote',{match:{'data-kind':'pass-hu'}})
  assert.equal(a.page.data.sheet,'emotes')
  await a.use('closeSheet')
  await b.page.refresh()
  assert.equal(b.page.data.emoteEffects[0].travel,false)
  // Sticker and caption stay inside the table, away from the notch and seat labels.
  assert.equal(b.page.data.emoteEffects[0].style,'left:clamp(34px,87px,calc(100vw - 34px));top:104px')
  assert.ok(b.find(b.draw(),'src','/effects/emotes/clap.gif'))
  assert.deepEqual(b.played,['/effects/emotes/clap.mp3'])
  await b.page.refresh()
  assert.equal(b.played.length,1)
  await b.use('openEmotes',{match:{'data-seat':3}})
  assert.equal(b.page.data.emoteName,b.page.g.names[3])
  assert.equal(b.page.data.emoteOptions.length,8)
  assert.ok(!b.find(b.draw(),'data-kind','clap'))
  assert.ok(!b.find(b.draw(),'data-kind','inspect'))
  await b.use('sendEmote',{match:{'data-kind':'flower'}})
  await a.page.refresh()
  const effect=a.page.data.emoteEffects.find(e=>e.kind==='flower')
  assert.equal(effect.travel,true)
  // 54px gift stops at the right edge of the 10–50px portrait, same origin.
  assert.match(effect.style,/left:77px;top:220px;--emote-dx:393px;--emote-dy:-100px/)
  assert.ok(a.find(a.draw(),'class','emote-glyph glyph-flower'))
  await advanceCooldown()
  await b.use('openEmotes',{match:{'data-seat':3}})
  await b.use('sendEmote',{match:{'data-kind':'bomb'}})
  await a.page.refresh()
  assert.ok(a.find(a.draw(),'class','bomb-flash'))
  assert.equal(a.played.at(-1),'/effects/emotes/bomb.mp3')
  assert.ok(a.find(a.draw(),'class','bomb-smoke smoke-left'))
  await b.page.refresh()
  for (const [screen,target] of [[a,0],[b,3]]) {
    const table=screen.draw()
    for (let seat=0;seat<4;seat++) {
      const avatar=screen.find(table,'bindtap','openEmotes',{'data-seat':seat})
      assert.equal(!!screen.find(avatar,'class','bomb-soot'),seat===target,'soot follows the recipient')
    }
  }
  await advanceCooldown()
  await b.use('openEmotes',{match:{'data-seat':0}})
  assert.ok(b.find(b.draw(),'data-kind','key-tile'))
  assert.ok(b.find(b.draw(),'data-kind','chocolate'))
  await b.use('sendEmote',{match:{'data-kind':'mystery-code'}})
  await a.page.refresh()
  assert.equal(a.page.data.quickBubble.seat,1)
  assert.equal(a.page.data.quickBubble.label,'这牌那么好？我写的代码都不知道')
  assert.ok(a.find(a.draw(),'class','quick-bubble quick-seat-1'))
  assert.equal(a.played.at(-1),'/table-audio/quick-voice/dylan/mystery-code.mp3')
  for (const [kind,label] of [['inspect','我要验牌'],['all-clear','牌没有问题'],['shine-shoes','给我擦皮鞋']]) {
    await advanceCooldown()
    await b.use('openEmotes',{match:{'data-seat':0}})
    await b.use('sendEmote',{match:{'data-kind':kind}})
    await a.page.refresh()
    // Advance the local playback queue independently of the room's test clock.
    if (a.page.data.quickBubble?.kind!==kind) {
      clearTimeout(a.page.phraseTimer)
      a.page.nextQuickPhrase()
    }
    assert.equal(a.page.data.quickBubble.label,label)
    assert.equal(a.page.data.quickBubble.seat,1)
    assert.equal(a.played.at(-1),'/table-audio/quick-voice/movie/'+kind+'.mp3')
  }
  for(const kind of ['angry','speechless','ponder','startled','wish','confident','peek','sweat','giggle','incense','rose']) {
    await advanceCooldown()
    await a.use('openEmotes',{match:{'data-seat':0}})
    await a.use('sendEmote',{match:{'data-kind':kind}})
    await b.page.refresh()
    const sticker=b.page.data.emoteEffects.at(-1)
    assert.equal(sticker.kind,kind)
    assert.equal(sticker.target,3)
    const effect=b.find(b.draw(),'ariaLabel',sticker.label)
    for (const ext of ['gif','png']) {
      const src='/effects/emotes/'+kind+'.'+ext
      assert.ok(b.find(effect,'src',src))
    }
    assert.equal(b.find(effect,'class','emote-caption').children.join(''),sticker.label)
    assert.equal(b.played.at(-1),'/effects/emotes/'+kind+'.mp3')
  }
  for (const kind of ['tea','high-five','clover','trophy']) {
    await advanceCooldown()
    await b.use('openEmotes',{match:{'data-seat':3}})
    await b.use('sendEmote',{match:{'data-kind':kind}})
    await a.page.refresh()
    const received=a.page.data.emoteEffects.find(e=>e.kind===kind)
    assert.equal(received.travel,true)
    assert.equal(received.target,0)
    assert.equal(a.played.at(-1),'/effects/emotes/'+kind+'.mp3')
  }
  // Guest mutes host while their expression is still on screen.
  for (const {page} of screens) page.clearQuickPhrases()
  await b.use('openEmotes',{match:{'data-seat':3}})
  await b.use('togglePlayerMute')
  assert.equal(b.page.data.emoteMuted,true)
  assert.equal(b.page.data.emoteEffects.some(effect=>effect.sender===host.profile.id),false)
  assert.equal(Array.from(b.page.socialAudio.values()).includes(host.profile.id),false)
  assert.deepEqual(Array.from(b.stored.get('mahjong-muted-'+guest.profile.id)),[host.profile.id])
  await b.use('closeSheet')
  const before=b.played.length
  for (const [kind,seat] of [['bomb',1],['inspect',0]]) {
    await advanceCooldown()
    await a.use('openEmotes',{match:{'data-seat':seat}})
    await a.use('sendEmote',{match:{'data-kind':kind}})
    await b.page.refresh()
  }
  assert.equal(b.played.length,before)
  assert.equal(b.page.data.quickBubble?.sender===host.profile.id,false)
  assert.equal(a.page.data.quickBubble.sender,host.profile.id)
  await b.use('openEmotes',{match:{'data-seat':3}})
  await b.use('togglePlayerMute')
  assert.equal(b.page.data.emoteMuted,false)
  await b.use('closeSheet')
  await advanceCooldown()
  await a.use('openEmotes',{match:{'data-seat':0}})
  await a.use('sendEmote',{match:{'data-kind':'shine-shoes'}})
  await b.page.refresh()
  assert.equal(b.page.data.quickBubble.kind,'shine-shoes')
  await b.use('openEmotes',{match:{'data-seat':3}})
  await b.use('togglePlayerMute')
  assert.equal(b.page.data.quickBubble,null)

  await b.use('closeSheet')
  await advanceCooldown()
  b.page.setData({winOffered:true})
  await b.use('openEmotes',{match:{'data-seat':0}})
  assert.equal(b.page.data.sheet,'')
  b.page.setData({winOffered:false})
  b.page.showEmoteEffects([{kind:'giggle',from:2,to:2,id:b.page.emoteAfter+1,round:b.page.g.round}])
  assert.equal(b.page.data.emoteEffects.at(-1).style,'left:clamp(34px,233px,calc(100vw - 34px));top:34px')
})

test('换牌和出牌时的34种手牌都有本地PNG牌身，牌河单独显示手牌实际可见的同张牌面，宝牌保留整张手牌', {skip:!existsSync(compiler)}, ()=>{
  const ui=mounted('table',{},{}), codes=['m','p','s'].flatMap(s=>Array.from({length:9},(_,i)=>(i+1)+s))
  codes.push('east','south','west','north','white','green','red')
  for(const phase of ['exchange','turn']){
    for(const tile of codes){
      const card={key:0,tile,label:tile}
      ui.page.setData({phase,players:[{seat:0,melds:[],river:[card]}],indicators:[card],hand:[card],handDora:{},publicDora:{}})
      const board=ui.draw(), rack=ui.find(board,'class','hand')
      const body=ui.find(rack,'class','ceramic-standing')
      assert.equal(body.attr.src,ceramicPath(tile))
      assert.equal(readFileSync(new URL(body.attr.src.slice(1),mini)).subarray(0,8).toString('hex'),'89504e470d0a1a0a')
      assert.ok(ui.find(rack,'class','standing-base'),tile)
      assert.ok(ui.find(rack,'src',symbolPath(tile)),tile)
      const river=ui.find(board,'class','river river-0')
      const face=ui.find(river,'class','discard-art')
      assert.ok(face,tile)
      const indicator=ui.find(board,'class','tiny')
      assert.equal(ui.find(indicator,'class','ceramic-standing')?.attr.src,body.attr.src,tile)
      assert.ok(ui.find(indicator,'src',symbolPath(tile)),tile)
      const images=node=>node.tag==='wx-image'?[node]:(node.children||[]).flatMap(images)
      const painted=body.attr.src!=='/assets/hand/blank.png'
      const visibleSrc=painted?body.attr.src:symbolPath(tile)
      assert.deepEqual(Array.from(images(face),img=>img.attr.src),[visibleSrc],tile)
      const print=ui.find(face,'src',visibleSrc)
      assert.equal(print.attr.mode,painted?'scaleToFill':'aspectFit',tile)
      assert.equal(print.attr.class,painted?'discard-print':'standing-symbol',tile)
      assert.ok(ui.find(face,'class','discard-ink discard-'+tile+(painted?' discard-painted':'')),tile)
    }
  }
})

test('大厅 985 依次在空白牌身上等比显示九万、八索、五筒', {skip:!existsSync(compiler)}, ()=>{
  const lobby=mounted('lobby',{},{}), hero=lobby.find(lobby.draw(),'class','tile-still')
  for(const [seat,code] of [['nine','9m'],['eight','8s'],['five','5p']]){
    const tile=lobby.find(hero,'class','display-tile tile-'+seat)
    const art=lobby.find(tile,'class','tile-art')
    const layers=Array.from(art.children.filter(node=>node.tag==='wx-image'),node=>[node.attr.src,node.attr.mode])
    assert.deepEqual(layers,[['/assets/hand/blank.png','scaleToFill'],[symbolPath(code),'aspectFit']],code)
  }
})

test('换牌、听牌和结算中的明牌使用手牌的牌身与牌字', {skip:!existsSync(compiler)}, ()=>{
  const ui=mounted('table',{},{}), tile='9s'
  const card={tile,label:'九索',key:0}
  const face=(node,code=tile)=>{
    assert.ok(node)
    assert.ok(ui.find(node,'src',symbolPath(code)))
    assert.ok(ui.find(node,'src',ceramicPath(code)))
  }
  ui.page.setData({phase:'exchange',exchangeSlots:[card],hand:[card],motionStage:'flight',flightTiles:[{face:tile}]})
  const verify=cls=>face(ui.find(ui.draw(),'class',cls))
  verify('swap-tile')
  verify('sent-face')
  ui.page.setData({motionStage:'flip',arrivals:[card]})
  verify('arrival-face')
  ui.page.setData({replayMode:true,replayReady:true,exchangeFaces:[card]})
  verify('face exchange-face')
  ui.page.setData({replayMode:false,phase:'turn',motionStage:'',sheet:'waits',readyHint:{cards:[card]}})
  verify('wait-face')
  ui.page.setData({phase:'ended',sheet:'winReveal',winStage:'claim',winFlights:[card],winReveal:card})
  const turn=ui.find(ui.draw(),'class','win-turn')
  assert.ok(turn,'手和牌共用翻腕动作')
  face(ui.find(turn,'class','face win-flight-face'))
  assert.ok(ui.find(turn,'src','/effects/win-grip.png'))
  ui.page.setData({winStage:''})
  verify('face win-call-tile')
  ui.page.setData({sheet:'result',results:[{tile,groups:[{cards:[card]}]}],dealerMa:{groups:[{cards:[card]}]}})
  verify('face win-face')
  for(const cls of ['group-cards','ma-cards']) verify(cls)
})

test('回放场次按日期归组，零分可见，空的逐局列表可正常打开', {skip:!existsSync(compiler)}, async ()=>{
  const at=(day,hour)=>new Date(2026,11,day,hour).getTime()
  const rows=[at(8,20),at(8,18),at(7,19)].map((finished,i)=>({
    id:'room-'+i,finished,round:1,total:[-2,0,2][i],names:['我','东','南','西']
  }))
  const list=mounted('history',{call:async()=>({historyNow:at(8,23),items:rows})},{})
  await list.page.onLoad({})
  assert.deepEqual(Array.from(list.page.data.items,i=>i.dayHeading),['2026/12/08','','2026/12/07'])
  assert.deepEqual(Array.from(list.page.data.items,i=>i.amount),['-2 分','0 分','+2 分'])
  const empty=mounted('history',{call:async()=>({items:[]})},{})
  await empty.page.onLoad({id:'empty'})
  assert.equal(empty.page.data.error,'')
  assert.equal(empty.page.data.loading,false)
  assert.ok(JSON.stringify(empty.draw()).includes('暂无可回放的牌局'))
})

async function pickHistoryRange(screen, edge, value) {
  await screen.use('openRangeWheel',{match:{'data-edge':edge}})
  const wheel=screen.page.data.rangeWheel
  const parts=value.split(wheel.isTime?':':'-').map(Number)
  const indices=wheel.isTime?parts:[wheel.columns[0].values.indexOf(value)]
  await screen.use('changeRangeWheel',{event:'bindchange',value:indices})
  await screen.use('confirmRangeWheel')
}

test('自选滚轮最多30个北京时间日期，跨闰日且取消保留原选', {skip:!existsSync(compiler)}, async () => {
  const historyNow=Date.parse('2024-03-01T00:00:00+08:00')
  const h=mounted('history',{call:async()=>({historyNow,items:[]})},{})
  await h.page.onLoad({})
  assert.equal(h.page.data.range,'month')
  assert.match(JSON.stringify(h.draw()),/近30天/)
  assert.deepEqual([h.page.data.start,h.page.data.end],['2024-02-01','2024-03-01'])
  assert.ok(!h.find(h.draw(),'bindtap','selectRange',{'data-range':'all'}))
  h.page.applyRange('custom',{start:'1970-01-01',end:'2030-01-01',startTime:'00:00',endTime:'23:59'})
  await h.use('openRangeWheel',{match:{'data-edge':'start'}})
  const dates=h.page.data.rangeWheel.columns[0].values
  assert.deepEqual([dates.length,dates[0],dates[28],dates[29]],[30,'2024-02-01','2024-02-29','2024-03-01'])
  await h.use('changeRangeWheel',{event:'bindchange',value:[28]})
  await h.use('cancelRangeWheel')
  assert.deepEqual([h.page.data.start,h.page.data.end],['2024-02-01','2024-03-01'])
})

test('场次筛选按本地自然日含首尾，按同一批场次统计净分和胜负平', {skip:!existsSync(compiler)}, async ()=>{
  const now = new Date()
  const stamp = (offset,hour) => new Date(now.getFullYear(),now.getMonth(),now.getDate()+offset,hour).getTime()
  const rows = [[0,0,12],[-6,23,-5],[-7,12,0],[-29,0,10],[-30,23,-4]].map(([day,hour,total],i)=>({
    finished:stamp(day,hour),total,round:i+1,id:String(i),names:['我','东','南','北']
  }))
  const h = mounted('history',{call:async()=>({items:rows})},{})
  await h.page.onLoad({})
  const d=h.page.data
  const range=key=>h.use('selectRange',{match:{'data-range':key}})
  const date=(edge,value)=>pickHistoryRange(h,edge,value)
  assert.deepEqual([d.net,d.rounds,d.wins,d.losses,d.ties],['+17 分',10,2,1,1])
  await range('today');assert.equal(d.net,'+12 分')
  await range('week');assert.deepEqual([d.net,d.gained,d.lost,d.items.length],['+7 分','+12 分','-5 分',2])
  const weekStart=d.start
  await range('month');assert.deepEqual([d.net,d.items.length],['+17 分',4])
  await range('custom');await date('end',weekStart)
  assert.deepEqual([d.net,d.items.length],['-5 分',1])
  const emptyDay=new Date(stamp(-5,12)+8*3600000).toISOString().slice(0,10)
  await date('start',emptyDay);await date('end',emptyDay)
  assert.deepEqual([d.net,d.rounds,d.items.length],['0 分',0,0])
  await range('month');await range('custom');assert.equal(d.end,emptyDay)
})

test('四个视角都从相邻桌角续摸，杠从尾取，第八张弃牌不移动牌山', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  let {room}=await me.page.call('mjcreate')
  const id=room.id
  ;({room}=await me.page.call('mjready',{id}))
  ;({room}=await me.page.call('mjstart',{id,version:room.version}))
  const table=mounted('table',{},{}), page=table.page
  page.onLoad({id})
  // Screen order is left-to-right for horizontal walls and top-to-bottom for vertical ones.
  const entry=[16,0,0,16], exit=[0,16,16,0]
  function snapshot(viewSeat,wallCount,changes={}) {
    page.accept({...room,game:{...room.game,indicators:['1m'],viewSeat,wallCount,...changes}})
    const rows=[]
    for(const row of page.data.wallRows) rows[row.seat]=Array.from(row.stacks,stack=>stack.layers)
    assert.equal(rows.flat().reduce((a,b)=>a+b),wallCount)
    return rows
  }
  for(let viewer=0;viewer<4;viewer++){
    const before=(4-viewer)%4, after=(before+3)%4
    assert.equal(snapshot(viewer,68)[before][exit[before]],1)
    assert.equal(snapshot(viewer,67)[before][exit[before]],0)
    assert.equal(snapshot(viewer,67)[after][entry[after]],2)
    assert.equal(snapshot(viewer,66)[after][entry[after]],1)
    const tail=(2-viewer+4)%4
    const players=room.game.players.map((p,i)=>i===0?{...p,melds:[{kind:'openKan',tile:'2m',from:1}]}:p)
    const old=snapshot(viewer,68)
    const changed=snapshot(viewer,66,{indicators:['1m','3m'],players})
    const next=exit[tail]===0?1:15
    assert.equal(old[tail][exit[tail]],1)
    assert.equal(changed[tail][exit[tail]],0)
    assert.equal(changed[tail][next],1)
    assert.equal(changed[before][exit[before]],1)
    assert.ok(snapshot(viewer,0).flat().every(n=>n===0))
  }
  for(const riverLength of [7,8]){
    const players=room.game.players.map(p=>({...p,river:Array(riverLength).fill('1m')}))
    snapshot(0,48,{players})
    const tree=table.draw()
    for(let seat=0;seat<4;seat++) assert.ok(table.find(tree,'class','wall-row wall-row-'+seat))
  }
})

test('回放只给实际出牌的那一步标来源，旧帧保留原文，末张流局也能复盘', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  const {room}=await me.page.call('mjsolo')
  const {page}=mounted('table',{}, {})
  page.onLoad({id:room.id,replay:'1'})
  const event={seat:0,tile:'1s',voice:'1s',text:'1索'}
  const g={...room.game,phase:'response',actor:null,turn:0,eventNumber:8,event}
  const caption=(source,extra={})=>{
    page.frames=[{...g,eventNumber:7},{...g,...extra,...(source?{ownDiscard:{source,tile:'1s'}}:{})},g]
    page.showReplayFrame(1)
    return page.data.replayCaption
  }
  assert.equal(caption(),g.names[0]+'打出1索')
  for (const [source,label] of [['manual','手动出牌'],['fold','弃胡自动舍牌'],['autoDraw','自动摸打'],['riichiAuto','立直后自动摸打']]) {
    assert.equal(caption(source),'我 · '+label+' · 1索')
    page.showReplayFrame(2)
    assert.equal(page.data.replayCaption,'等待响应')
  }
  assert.equal(caption('manual',{event:{...event,text:'明牌立直'}}),'我 · 手动明牌立直 · 1索')
  assert.equal(caption('fold',{phase:'ended',wallCount:0,event:{seat:1,text:'流局'}}),'我 · 弃胡自动舍牌 · 1索 · 流局')
})

test('回放双响响应帧只在真正出牌时播一次小鸡，倒回可重播', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  const {room}=await me.page.call('mjsolo')
  const {page}=mounted('table',{}, {})
  page.onLoad({id:room.id,replay:'1'})
  const event={seat:1,tile:'1s',voice:'1s',text:'1索'}
  const g={...room.game,phase:'response',actor:null,turn:1,eventNumber:8,event}
  page.frames=[{...g,eventNumber:7},g,{...g}]
  for (const [frame,discard] of [[1,true],[2,false],[1,true]]) {
    page.showReplayFrame(frame)
    assert.equal(page.data.flashTile,discard?'1s':null)
    assert.equal(page.data.replayCaption,discard?g.names[1]+'打出1索':'等待响应')
  }
})

test('观战首次断网后自动重查，离开页面停止重试，也可手动重试', {skip:!existsSync(compiler)},async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let calls=0
  const {page,use,draw,find}=mounted('watch',{call:async()=>{
    if(++calls<3) throw new Error('网络不可用')
    return {id:'room',number:'42',status:'',targets:[{id:'friend',name:'牌友'}]}
  }},{})
  page.onLoad({number:'42'})
  page.onShow()
  await new Promise(resolve=>setImmediate(resolve))
  assert.ok(find(draw(),'bindtap','refresh'))
  t.mock.timers.tick(10_000)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(calls,2)
  page.onHide()
  t.mock.timers.tick(10_000)
  assert.equal(calls,2)
  page.active=true
  await use('refresh')
  assert.ok(find(draw(),'bindtap','choose'))
  assert.ok(!find(draw(),'bindtap','refresh'))
  page.onUnload()
})

test('自选时间跨午夜，包含结束分钟的最后一毫秒，切换快捷范围后保留选择', {skip:!existsSync(compiler)},async ()=>{
  const timestamps=[[1,23,58,59],[1,23,59,0],[2,0,0,59],[2,0,1,0]]
  const items=timestamps.map(([day,hour,minute,second],index)=>({
    id:String(index),names:['我','同桌'],round:1,total:index+1,
    finished:new Date(2020,0,day,hour,minute,second,second===59?999:0).getTime()
  }))
  const h=mounted('history',{call:async()=>({historyNow:Date.parse('2020-01-03T00:00:00+08:00'),items})},{})
  await h.page.onLoad({})
  const range=key=>h.use('selectRange',{match:{'data-range':key}})
  const pick=(edge,value)=>pickHistoryRange(h,edge,value)
  await range('custom')
  await pick('start','2020-01-01')
  await pick('end','2020-01-02')
  await pick('startTime','23:59')
  await pick('endTime','00:00')
  assert.deepEqual(Array.from(h.page.data.items,row=>row.id),['1','2'])
  assert.equal(h.page.data.net,'+5 分')
  await range('month')
  assert.equal(h.page.data.items.length,4)
  await range('custom')
  assert.deepEqual([h.page.data.startTime,h.page.data.endTime],['23:59','00:00'])
  await pick('start','2020-01-02')
  assert.deepEqual([h.page.data.end,h.page.data.endTime],['2020-01-02','23:59'])
  await pick('endTime','00:00')
  assert.equal(h.page.data.startTime,'00:00')
  assert.equal(h.page.data.net,'+3 分')
})

test('时段内按玩家身份累计赢分、输分和净分，同名、改名、零分及空时段', {skip:!existsSync(compiler)},async ()=>{
  const match=(id,day,people)=>({id,round:2,finished:new Date(2020,0,day,12).getTime(),
    names:people.map(p=>p[1]),total:people[0][2],participants:people.map(([key,name,score])=>({key,name,score}))})
  const items=[match('b',2,[['me','自己',-2],['a','新名',5],['c','同名',0],['r','机器人4',-3]]),
    match('a',1,[['me','自己',10],['d','同名',-9],['r','机器人4',2],['a','旧名',-3]])]
  const h=mounted('history',{call:async()=>({historyNow:Date.parse('2020-01-03T00:00:00+08:00'),items})},{})
  await h.page.onLoad({})
  const player=key=>h.page.data.standings.find(p=>p.key===key)
  assert.equal(h.page.data.standings.length,5)
  assert.deepEqual([player('a').name,player('a').gainLabel,player('a').lossLabel,player('a').netLabel],['新名','+5 分','-3 分','+2 分'])
  assert.equal(player('c').netLabel,'0 分')
  await h.use('toggleStandings')
  assert.ok(h.find(h.draw(),'ariaLabel','新名，赢分 +5 分，输分 -3 分，净得失 +2 分'))
  h.page.applyRange('custom',{start:'2020-01-01',end:'2020-01-01',startTime:'12:00',endTime:'12:00'})
  assert.equal(h.page.data.standings.length,4)
  assert.equal(player('a').netLabel,'-3 分')
  h.page.applyRange('today')
  assert.equal(h.page.data.standings.length,0)
})

test('战绩按每局真人数区分桌型，记住桌型并与玩法、回放联动', {skip:!existsSync(compiler)},async()=>{
  const storage=new Map()
  let url
  const wx={getStorageSync:key=>storage.get(key),setStorageSync:(key,value)=>storage.set(key,value),
    navigateTo:o=>{url=o.url}}
  function round(id,n,people,total,variant='985') {
    const names=['我','机器人2','丙','丁']
    const participants=names.map((name,i)=>({
      name,key:i<people?'person'+i:'bot:'+i,score:[total,-total,0,0][i]
    }))
    return {id,round:n,names,participants,total,variant,humansOnly:people===4,finished:Date.now(),outcome:'流局'}
  }
  const unknown=round('old',1,1,10)
  unknown.participants[1].key='seat:old:1'
  const items=[round('a',3,4,20),round('a',2,3,3),round('a',1,1,5),round('b',1,2,-7,'sichuan'),unknown]
  const mount=async(byRound=true)=>{
    const ui=mounted('history',{call:async()=>({byRound,items})},wx)
    await ui.page.onLoad({})
    return ui
  }
  const ui=await mount()
  await ui.use('toggleFilters')
  const choose=type=>ui.use('selectTableType',{match:{'data-type':type}})
  const data=ui.page.data
  assert.deepEqual([data.rounds,data.net],[5,'+31 分'])
  await choose('solo')
  assert.deepEqual([data.rounds,data.net],[1,'+5 分'])
  await choose('mixed')
  assert.deepEqual([data.rounds,data.net,data.wins,data.losses],[2,'-4 分',1,1])
  assert.equal(data.standings.find(p=>p.key==='person1').net,4)
  await ui.use('selectMatch',{match:{'data-id':'a'}})
  assert.deepEqual(Array.from(data.expandedRounds,r=>r.round),[2])
  await ui.use('replay',{match:{'data-round':2}})
  assert.match(url,/id=a&replay=2$/)
  await ui.use('filterVariant',{match:{'data-variant':'sichuan'}})
  assert.deepEqual([data.rounds,data.net,data.expandedId],[1,'-7 分',''])
  const reopened=await mount()
  assert.deepEqual([reopened.page.data.tableType,reopened.page.data.rounds],['mixed',2])
  assert.equal((await mount(false)).page.data.items.length,items.length)
  await choose('human')
  assert.equal(data.rounds,0)
  await ui.use('filterVariant',{match:{'data-variant':'sichuan'}})
  assert.deepEqual([data.rounds,data.net],[1,'+20 分'])
  await choose('all')
  assert.equal(data.rounds,5)
  storage.set('985-history-table-type','invalid')
  assert.equal((await mount()).page.data.tableType,'all')
})

test('跨午夜按末局结算分钟整场归属，同桌牌友按场统计并保留逐局分数和回放', {skip:!existsSync(compiler)},async()=>{
  const round=(id,n,stamp,score,humansOnly)=>({
    id,round:n,finished:new Date(stamp).getTime(),total:score,humansOnly,outcome:'流局',
    names:['我','阿琪','东','北'],
    participants:['me','peer','east',humansOnly?'north':'bot:4'].map((key,i)=>({
      key,name:['我','阿琪','东','北'][i],score:[score,-score,0,0][i]
    }))
  })
  const items=[round('practice',1,'2026-12-09T00:09:00',100,false),
    round('human',2,'2026-12-09T00:02:59',-6,true),round('human',1,'2026-12-08T23:59:58',9,true)]
  let url
  const ui=mounted('history',{call:async()=>({historyNow:Date.parse('2026-12-10T10:00:00+08:00'),byRound:true,items})},{navigateTo:o=>{url=o.url}})
  await ui.page.onLoad({})
  await ui.use('toggleFilters')
  await ui.use('selectTableType',{match:{'data-type':'human'}})
  await ui.use('toggleStandings')
  await ui.use('selectPlayer',{match:{'data-key':'peer'}})
  const data=ui.page.data
  assert.deepEqual([data.gained,data.lost,data.net,data.wins,data.losses,data.ties,data.rounds],
    ['0 分','-3 分','-3 分',0,1,0,2])
  assert.deepEqual(Array.from(data.items,row=>row.amount),['-3 分'])
  assert.equal(data.standings.find(p=>p.key==='me').gainLabel,'+3 分')
  await ui.use('toggleStandings')
  await ui.use('selectPlayer',{match:{'data-key':'me'}})
  await ui.use('toggleFilters')
  await ui.use('selectTableType',{match:{'data-type':'all'}})
  ui.page.applyRange('custom',{start:'2026-12-09',end:'2026-12-09',startTime:'00:00',endTime:'00:09'})
  await ui.use('selectTableType',{match:{'data-type':'human'}})
  await ui.use('toggleStandings')
  await ui.use('selectPlayer',{match:{'data-key':'peer'}})
  assert.deepEqual([ui.page.data.net,ui.page.data.rounds,ui.page.data.items.length],['-3 分',2,1])
  await ui.use('selectMatch',{match:{'data-id':'human'}})
  assert.deepEqual(Array.from(ui.page.data.expandedRounds,r=>[r.round,r.amount]),[[2,'+6 分'],[1,'-9 分']])
  await ui.use('replay',{match:{'data-round':2}})
  assert.match(url,/id=human&replay=2$/)
  ui.page.applyRange('custom',{start:'2026-12-08',end:'2026-12-08',startTime:'00:00',endTime:'23:59'})
  assert.deepEqual([data.net,data.rounds,data.items.length,data.standings.length],['0 分',0,0,0])
  ui.page.applyRange('custom',{start:'2026-12-09',end:'2026-12-09',startTime:'00:02',endTime:'00:02'})
  assert.deepEqual([data.net,data.rounds,data.items[0].clock],['-3 分',2,'00:02'])
})

test('末局跨近30天边界仍可查看整场，胜负平、得失与同桌按场算', {skip:!existsSync(compiler)},async()=>{
  const now=Date.parse('2026-12-14T02:00:00+08:00'), day=86400000
  const round=(id,n,ago,total)=>({id,round:n,finished:now-ago,total,delta:total,names:['我','甲'],
    participants:[{key:'me',name:'我',score:total},{key:'a',name:'甲',score:-total}]})
  const items=[round('win',2,1,-20),round('win',1,day,30),round('tie',2,6*day,-5),
    round('tie',1,7*day,5),round('loss',2,29*day,2),round('loss',1,30*day,-8),round('old',1,31*day,11)]
  const ui=mounted('history',{call:async()=>({historyNow:now,byRound:true,items})},{})
  await ui.page.onLoad({})
  const d=ui.page.data
  assert.deepEqual([d.net,d.gained,d.lost,d.wins,d.losses,d.ties,d.rounds],['+4 分','+10 分','-6 分',1,1,1,6])
  assert.deepEqual(Array.from(d.items,r=>[r.id,r.amount,r.round]),[['win','+10 分',2],['tie','0 分',2],['loss','-6 分',2]])
  const peer=d.standings.find(x=>x.key==='a')
  assert.deepEqual([peer.gain,peer.loss,peer.net],[6,-10,-4])
  ui.page.applyRange('week')
  assert.deepEqual([d.net,d.wins,d.losses,d.ties,d.rounds],['+10 分',1,0,1,4])
  ui.page.applyRange('today')
  assert.deepEqual([d.net,d.wins,d.losses,d.ties,d.rounds],['+10 分',1,0,0,2])
  const detail=mounted('history',{call:async()=>({historyNow:now,items:[items[5],{...items[4],total:-6}]})},{})
  await detail.page.onLoad({id:'loss'})
  assert.deepEqual([detail.page.data.items.length,detail.page.data.total,detail.page.data.partial],[2,'-6 分',false])
})

test('换牌前协商流局的回放、关键步和读屏提示均显示流局', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  const call=(action,body)=>me.page.call(action,body)
  const {room:{id}}=await call('mjcreate')
  const {room:ready}=await call('mjready',{id})
  await call('mjstart',{id,version:ready.version})
  await call('mjdrawrequest',{id,round:1,revision:0})
  const {page}=mounted('table',{call},{getStorageSync:()=>''})
  page.onLoad({id,replay:'1'})
  await page.loadReplay()
  page.showReplayFrame(1)
  assert.equal(page.data.replayCaption,'协商流局')
  assert.equal(page.landmarks[0].label,'协商流局')
  assert.match(page.data.hint,/协商流局/)
  assert.equal(page.data.exchangeFaces,null)

  // A discard may occupy several consecutive frames while multiple players respond.
  const first=page.frames[0]
  const discard={...first,phase:'response',eventNumber:first.eventNumber+1,event:{seat:1,tile:'3m',voice:'3m',text:'3万'}}
  page.frames=[first,discard,discard]
  const calls=[]
  page.play=(voice,seat)=>calls.push([voice,seat])
  page.setData({playing:true})
  page.showReplayFrame(1)
  page.showReplayFrame(2)
  page.setData({playing:false})
  page.showReplayFrame(1)
  assert.deepEqual(calls,[['3m',1]])
})

test('选牌即展开全部听张，可收起、换选、立直和二次确认弃牌', {skip:!existsSync(compiler)}, async t => {
  const h = await localTable(t), me = h.device()
  await me.boot()
  const {room:{id}} = await me.page.call('mjcreate')
  const {room:ready} = await me.page.call('mjready',{id})
  const {room} = await me.page.call('mjstart',{id,version:ready.version})
  const ui = mounted('table',{},{}), page = ui.page
  page.onLoad({id})
  const g = {...room.game, phase:'turn', actor:0, turn:0, drawn:'west', indicators:[], options:[]}
  g.players[0].hand = ['1m','1m','1m','5m','5m','5m','9m','9m','9m','north','north','north','east','west']
  g.players[1].melds = [{kind:'pon',tile:'west'}]
  page.accept({...room,game:g})
  const pick = index => page.pick({currentTarget:{dataset:{index}}})
  const sent = []
  page.send = (action,payload) => sent.push([action,payload])
  assert.deepEqual(Array.from(page.data.hand.slice(-2), x => x.waitBadge), ['empty','live'])
  const rack=()=>ui.find(ui.draw(),'data-rack-seat',0)
  for (const [index,state,description] of [[12,'empty','东，打出后听牌，听张已耗尽'],[13,'live','西，打出后听牌']]) {
    const stone=ui.find(rack(),'data-index',index)
    assert.equal(stone.attr.ariaLabel,description)
    const marker=ui.find(stone,'class','discard-wait '+state)
    assert.ok(marker)
    assert.equal(marker.children.join(''),'听')
    assert.ok(!ui.find(ui.find(stone,'class','tile-body'),'class','discard-wait '+state))
  }
  assert.ok(page.data.hasWaitMarkers)
  const panel=()=>ui.find(ui.draw(),'class','wait-panel')
  const caption=()=>ui.find(panel(),'class','wait-heading')?.children.join('')
  assert.ok(!panel(),'未选牌时不自动展开')
  await ui.use('toggleWaits')
  assert.ok(panel(),'仍可手动查看摸切听牌')
  await ui.use('toggleWaits')
  pick(12)
  assert.equal(page.data.sheet,'')
  assert.equal(caption(),'打东后听')
  assert.ok(ui.find(panel(),'class','wait-face'))
  assert.equal(page.data.readyHint.total,0)
  pick(13)
  assert.equal(caption(),'打西后听')
  assert.equal(page.data.readyHint.total,3)
  assert.ok(!ui.find(ui.draw(),'class','wait-dismiss'),'选牌预览不遮住其他操作')
  await ui.use('toggleWaits')
  page.render()
  assert.ok(!panel())
  assert.ok(ui.find(ui.draw(),'class','wait-inline'))
  await ui.use('toggleWaits')
  assert.ok(panel())
  page.setData({pendingDiscard:{index:13}})
  assert.ok(!panel())
  page.setData({pendingDiscard:null})
  await ui.use('toggleWaits')
  pick(12)
  assert.equal(caption(),'打东后听')
  pick(0)
  assert.equal(page.data.sheet,'')
  assert.equal(page.data.readyHint,null)
  assert.ok(!ui.find(ui.draw(),'class','wait-inline'))
  pick(13)
  assert.equal(sent.length,0)
  pick(13)
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [['mjturn',{kind:'discard',discardSource:'manual',index:13}]])
  g.options=['east','west'].map(tile=>({kind:'riichi',tile}))
  page.active=true
  page.render()
  const toggle=()=>ui.use('action',{match:{'data-index':0}})
  await toggle()
  assert.equal(page.data.actions[0].label,'取消立直')
  pick(13)
  assert.equal(caption(),'立直打西后听')
  const gesture=y=>({currentTarget:{dataset:{index:12}},touches:[{identifier:1,clientX:50,clientY:y}]})
  page.startSwipe(gesture(100))
  page.moveSwipe(gesture(40))
  assert.equal(caption(),'立直打东后听')
  assert.equal(page.data.swipeWait.total,0)
  page.moveSwipe(gesture(95))
  assert.equal(caption(),'立直打西后听')
  page.cancelSwipe()
  await toggle()
  assert.equal(page.data.actions[0].label,'立直')
  page.startSwipe(gesture(100))
  page.moveSwipe(gesture(40))
  assert.equal(caption(),'打东后听')
  page.cancelSwipe()
  assert.ok(!panel())
  g.players[0].melds=[{kind:'pon',tile:'north'}]
  g.players[0].hand=['1p','4p','5p','6p','7p','8p','east','east','white','white','white']
  page.g={...g,options:[],drawn:null}
  page.render()
  pick(0)
  assert.equal(caption(),'打1筒后听')
  for (const tile of ['3p','6p','9p']) assert.ok(ui.find(panel(),'src',symbolPath(tile)),tile)
  page.g={...page.g,phase:'turn',actor:1,turn:1,drawn:null}
  page.g.players[0].hand.shift()
  page.highlight=-1
  page.render()
  assert.equal(page.data.hasWaitMarkers,false)
  assert.ok(!ui.find(rack(),'class','discard-wait live'))
  assert.equal(sent.length,1)
})

test('周末赛牌桌预告下一次超时扣分，结算和旧赛期不预告', {skip:!existsSync(compiler)}, async()=>{
  const {recordWeekendTimeout}=await import('../server/mahjong-weekend.mjs')
  const ui=mounted('table',{},{}), event={timeouts:0,penalty:0}
  const label=()=>ui.find(ui.draw(),'class','next-timeout-cost')?.children.join('') || ''
  ui.page.setData({phase:'turn',weekend:{}})
  assert.equal(label(),'')
  for(let i=0;i<8;i++){
    ui.page.setData({weekend:{...event}})
    const before=event.penalty
    recordWeekendTimeout(event)
    const cost=event.penalty-before
    assert.equal(label(),cost?'下次扣 '+cost+' 分':'下次免扣')
  }
  ui.page.setData({phase:'ended'})
  assert.equal(label(),'')
})

test('国士出场展示十三种幺九字牌，只有胡家可摇，掷出后切换点数', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  const {room}=await me.page.call('mjsolo')
  const ui=mounted('table',{},{}), p=ui.page
  p.onLoad({id:room.id})
  const g={...room.game,phase:'kokushiRoll',actor:0,kokushiRoll:{seat:0,dice:null}}
  p.accept({...room,game:g})
  const find=(attr,value)=>ui.find(ui.draw(),attr,value)
  assert.equal(new Set(p.data.kokushiRoll.fan.map(card=>card.tile)).size,13)
  assert.ok(find('class','kokushi-calligraphy'))
  assert.ok(find('src','/mahjong/assets/table/kokushi-gold.png'))
  assert.ok(find('id','kokushi-light'))
  assert.ok(find('src','/effects/kokushi-dragon.jpg'))
  assert.ok(!find('class','kokushi-film'))
  assert.ok(find('bindtap','rollKokushi'))
  p.accept({...room,game:{...g,actor:1,kokushiRoll:{seat:1,dice:null}}})
  assert.ok(find('class','kokushi-wait'))
  assert.ok(!find('bindtap','rollKokushi'))
  p.accept({...room,game:{...g,actor:null,kokushiRoll:{seat:0,dice:[3,6]}}})
  assert.ok(!find('class','kokushi-calligraphy'))
  assert.ok(find('class','kokushi-equation'))
  assert.equal(p.data.kokushiRoll.fan,19)
  assert.ok(find('class','kokushi-award'))
  assert.ok(find('src','/effects/kokushi-dragon.jpg'))
  for(const [dice,choice,fan] of [[[6,1],'取红骰',19],[[1,1],'同点，取一次',14],[[2,4],'取白骰',17]]) {
    p.accept({...room,game:{...g,actor:null,kokushiRoll:{seat:0,dice}}})
    assert.equal(p.data.kokushiRoll.choice,choice)
    assert.equal(p.data.kokushiRoll.fan,fan)
    assert.ok(!find('bindtap','rollKokushi'))
  }
})

test('点选与上滑只标出可能供第三种明刻的字牌，滑回恢复原选择', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  const {room}=await me.page.call('mjsolo')
  const ui=mounted('table',{},{}), p=ui.page
  p.onLoad({id:room.id})
  const g={...room.game,phase:'turn',actor:0,turn:0,wallCount:16,indicators:[],options:[]}
  g.players[0].hand=['white','west','5p','north']
  g.players[1].melds=[{kind:'pon',tile:'east'},{kind:'addedKan',tile:'south'}]
  g.players[2].melds=[{kind:'pon',tile:'red'},{kind:'openKan',tile:'green'}]
  p.accept({...room,game:g})
  p.active=true
  const tap=index=>p.pick({currentTarget:{dataset:{index}}})
  const warning=()=>ui.find(ui.draw(),'class','honor-risk-text')?.children.join('')
  const swipe=y=>({currentTarget:{dataset:{index:1}},touches:[{identifier:1,clientX:50,clientY:y}]})
  tap(0)
  assert.equal(warning(),'对家 · 当心包大三元')
  p.startSwipe(swipe(100))
  p.moveSwipe(swipe(50))
  assert.equal(warning(),'下家 · 当心包四喜')
  p.moveSwipe(swipe(98))
  assert.equal(warning(),'对家 · 当心包大三元')
  p.cancelSwipe()
  tap(2)
  assert.equal(warning(),undefined)
  tap(3)
  assert.equal(warning(),'下家 · 当心包四喜')
  g.players[3].river=['north']
  g.wallCount=4
  p.render()
  assert.equal(warning(),undefined)
  tap(0)
  assert.equal(warning(),'对家 · 当心包大三元')
  g.players[3].river=['white','white']
  g.wallCount=5
  p.render()
  assert.equal(warning(),undefined)
  g.players[3].river=[]
  g.players[2].melds[1].kind='concealedKan'
  p.render()
  assert.equal(warning(),undefined)
})

test('明杠箭头按当前视角指向放杠人，免付也能看，公杠暗杠不标；旧帧不提前改分',{skip:!existsSync(compiler)},async t=>{
  const h=await localTable(t),me=h.device()
  await me.boot()
  const {room}=await me.page.call('mjsolo')
  const shown=[]
  const ui=mounted('table',{},{showToast:o=>shown.push(o.title)})
  const page=ui.page
  page.onLoad({id:room.id})
  t.after(()=>page.onUnload())
  const g=room.game
  Object.assign(g,{phase:'turn',dealer:2,names:['甲','乙','丙','丁'],openingScores:[7,-7,0,0],
    kongPayments:[{kind:'openKan',to:0,payers:[3],amount:3},{kind:'openKan',to:1,payers:[],amount:3},
      {kind:'openKan',to:1,payers:[3],amount:3}]})
  g.players[0].melds=[{kind:'openKan',tile:'3m'}]
  g.players[1].melds=[{kind:'openKan',tile:'east',from:0},{kind:'openKan',tile:'4p',from:3}]
  g.players[2].melds=[{kind:'addedKan',tile:'7s'},{kind:'concealedKan',tile:'8s'}]
  g.players[3].melds=[{kind:'openKan',tile:'6m'}]
  g.players.forEach((p,i)=>{p.score=[10,-4,0,-6][i]})
  page.accept(room)
  const players=page.data.players
  assert.deepEqual(Array.from(players,p=>Number(p.score)),g.openingScores)
  assert.deepEqual(Array.from(players[1].melds,m=>m.sourceDirection),['down','left'])
  assert.equal(players[0].melds[0].sourceDirection,'left')
  assert.ok(players[2].melds.every(m=>!m.sourceDirection))
  assert.ok(!players[3].melds[0].sourceDirection)
  assert.match(players[1].melds[0].label,/甲.*放杠/)
  const tree=ui.draw()
  assert.ok(ui.find(tree,'class','kong-source arrow-down',{'data-source':0}))
  assert.ok(ui.find(tree,'class','kong-source arrow-left',{'data-source':3}))
  await ui.use('showKongSource',{event:'catchtap',match:{'data-source':3}})
  assert.match(shown[0],/丁.*放杠/)
  page.watchMode=true
  page.render()
  assert.equal(page.data.players[1].melds[0].sourceDirection,'down')
  g.dealer=1
  g.players[0].melds[0].from=1
  g.players[3].melds[0].from=2
  page.render()
  const rotated=ui.draw()
  assert.ok(ui.find(rotated,'class','kong-source arrow-right',{'data-source':1}))
  assert.ok(ui.find(rotated,'class','kong-source arrow-up',{'data-source':2}))
  g.players[2].melds.push({kind:'openKan',tile:'8m',from:0})
  page.render()
  assert.equal(page.data.players[2].hasOpenKan,true)
})

test('上帝模式只在本人已结算回放开放，旧录像或记录不符时保留原视角',{skip:!existsSync(compiler)},async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  const {room:{id}}=await me.page.call('mjsolo')
  await me.page.call('mjdrawrequest',{id,round:1,revision:0})
  const {frames}=await me.page.call('mjreplay',{id,round:1})
  const messages=[]
  const wx={getStorageSync:()=>'',showToast:({title})=>messages.push(title)}
  const api={call:async()=>({frames})}
  for(const query of [{id},{id,watch:'1',replay:'1'}]){
    const ui=mounted('table',api,wx)
    ui.page.onLoad(query)
    assert.ok(!ui.find(ui.draw(),'bindtap','toggleReplayHands'))
    ui.page.toggleReplayHands()
    assert.equal(ui.page.data.godMode,false)
  }
  const ui=mounted('table',api,wx)
  ui.page.onLoad({id,replay:'1'})
  await ui.page.loadReplay()
  const proof=frames.at(-1).wallProof
  delete frames.at(-1).wallProof
  await ui.use('toggleReplayHands')
  assert.match(messages.pop(),/缺少完整记录/)
  frames.at(-1).wallProof=proof
  frames[0].players[1].handCount++
  await ui.use('toggleReplayHands')
  assert.match(messages.pop(),/校验未通过/)
  assert.equal(ui.page.data.godMode,false)
  assert.ok(ui.page.data.players.slice(1).every(p=>!p.showReveal))
  assert.equal(ui.page.data.replayIndex,0)
  frames[0].players[1].handCount--
  await ui.use('toggleReplayHands')
  assert.ok(ui.page.data.players.slice(1).every(p=>p.showReveal))
})

test('始终显示本局换牌顺序默认关闭，开启后按本局红骰显示收发方向，重进桌保留', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  const {room}=await me.page.call('mjsolo')
  // Finish both local HTTP sessions before freezing the UI timers.
  const sc=await createRequire(import.meta.url)('../miniprogram/mahjong/sichuan.js').load()
  const guest=h.device()
  await guest.boot()
  const solo=(await guest.page.call('mjsolo',{variant:'sichuan',cap:6})).room
  const hand=solo.game.players[0].hand, indices=[]
  for(const tile of sc.suggestExchange(hand)) indices.push(hand.findIndex((v,i)=>v===tile&&!indices.includes(i)))
  const {room:changed}=await guest.page.call('mjexchange',{id:solo.id,round:1,indices})
  t.mock.timers.enable({apis:['setTimeout']})
  const storage=new Map()
  const wx={getStorageSync:k=>storage.get(k)??'',setStorageSync:(k,v)=>storage.set(k,v)}
  function enter(){
    const ui=mounted('table',{},wx)
    ui.page.onLoad({id:room.id})
    ui.page.g=structuredClone(room.game)
    ui.page.render()
    return ui
  }
  const badge=ui=>ui.find(ui.draw(),'class','exchange-order')
  async function toggle(ui){
    await ui.use('toggleMenu')
    await ui.use('openSettings')
    await ui.use('toggleExchangeOrder')
    await ui.use('toggleMenu')
  }
  function dealt(ui,red){
    Object.assign(ui.page.g,{phase:'turn',dice:[red,7-red],eventNumber:1,actor:1})
    ui.page.render()
  }
  const ui=enter()
  dealt(ui,1)
  assert.equal(ui.page.data.showExchangeOrder,false)
  assert.ok(!badge(ui))
  await toggle(ui)
  for(const [i,label] of ['下家→我→上家','下家→我→上家','我⇄对家','我⇄对家','上家→我→下家','上家→我→下家'].entries()){
    dealt(ui,i+1)
    assert.equal(badge(ui).children.join(''),label)
  }
  ui.page.setData({motionStage:'dice'})
  assert.ok(!badge(ui))
  ui.page.setData({motionStage:''})
  ui.page.g=structuredClone(room.game)
  ui.page.g.round++
  ui.page.render()
  assert.ok(!badge(ui))
  const next=enter()
  assert.ok(!badge(next))
  dealt(next,3)
  assert.equal(badge(next).children.join(''),'我⇄对家')
  next.page.g=changed.game
  next.page.render()
  assert.equal(next.page.data.phase,'dingque')
  assert.equal(badge(next).children.join(''),['下家→我→上家','我⇄对家','上家→我→下家'][Math.floor((changed.game.dice[0]-1)/2)])
  assert.equal(next.find(next.draw(),'class','order-title').children.join(''),'血战 · 6番封顶')
  await toggle(next)
  assert.ok(!badge(next))
  assert.ok(next.find(next.draw(),'class','sc-label'))
  assert.equal(enter().page.data.showExchangeOrder,false)
})

test('设置内三种模式与七个中文曲名，静音选曲不会出声', {skip:!existsSync(compiler)}, async ()=>{
  const table=mounted('table',{}, {})
  table.page.setData({sheet:'settings',phase:'turn',sound:false,musicVolume:30})
  table.page.initMusic()
  const tap=(handler,value)=>table.use(handler,{match:{'data-value':value}})
  const d=table.page.data
  assert.equal(d.musicMode,'game')
  await tap('openMusic','mode')
  await tap('chooseMusicMode','fixed')
  assert.equal(new Set(d.musicTracks.map(t=>t.title)).size,7)
  for(const track of d.musicTracks){
    assert.match(track.title,/^[一-龥]{4}$/)
    assert.ok(table.find(table.draw(),'bindtap','fixMusic',{'data-value':track.file}))
  }
  assert.ok(!table.find(table.draw(),'bindtap','previewMusic'))
  table.page.setData({sound:true})
  assert.ok(table.find(table.draw(),'bindtap','previewMusic',{'data-value':'lemon'}))
  table.page.setData({sound:false})
  await tap('fixMusic','shenyang')
  assert.equal(d.musicMode,'fixed')
  assert.match(table.find(table.draw(),'class','music-credit').children.join(''),/Kevin MacLeod · CC BY 3.0/)
  await tap('openMusic','tracks')
  await table.use('backMusic')
  await tap('openMusic','mode')
  await tap('chooseMusicMode','shuffle')
  const before=d.musicTrack.file
  await table.use('nextMusic')
  assert.notEqual(d.musicTrack.file,before)
  assert.equal(d.sound,false)
  assert.equal(d.musicVolume,30)
  assert.ok(!table.page.musicAudio)
})
