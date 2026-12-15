import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mounted,compiler} from './wechat-page.mjs'
import {localTable} from './local-room.mjs'
import tiles from '../miniprogram/mahjong/engine/tiles.js'

test('默听摸打只作用于自己的下一次普通摸牌，保留选择和手动接管', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), client=h.device()
  await client.boot()
  const {room}=await client.page.call('mjsolo')
  t.mock.timers.enable({apis:['setTimeout']})
  const ui=mounted('table',{},{}), p=ui.page
  p.onLoad({id:room.id}); p.active=true;p.setData({sound:false})
  const calls=[]
  p.send=(action,body)=>calls.push([action,{...body}])
  const ready=tiles.parseCompactTiles('1122m 3344p 5566s E')
  let serial=2
  function show({hand=ready,drawn=null,phase='turn',actor=1,options=[],riichi=false,round=1,event={},advance=true}={}) {
    const g=structuredClone(room.game)
    Object.assign(g,{round,phase,actor,drawn,options,event,pending:phase==='response'?{source:1,tile:'east'}:null,eventNumber:advance?++serial:serial})
    Object.assign(g.players[0],{hand:hand.slice(),riichi})
    p.g=g;p.render()
  }
  const toggle=()=>ui.find(ui.draw(),'bindtap','toggleAutoDiscard')
  const hand=ready.concat('2m'), ordinary={hand,drawn:'2m',actor:0}
  show({hand:tiles.parseCompactTiles('123456m 123p 456s E')});assert.ok(!toggle())
  // Discarding 2m would tenpai, but the tile actually drawn was 1m.
  show({hand:ready.concat('2m'),drawn:'1m',actor:0})
  assert.ok(p.discardWaits.some(Boolean));assert.ok(!toggle())
  show(ordinary);assert.ok(toggle())
  await ui.use('toggleAutoDiscard');t.mock.timers.tick(3000);assert.deepEqual(calls,[])
  show();show({...ordinary,options:[{kind:'riichi',tile:'2m'}]})
  show({...ordinary,advance:false});t.mock.timers.tick(3000)
  assert.deepEqual(calls,[['mjturn',{kind:'discard',discardSource:'autoDraw',index:13}]])
  p.render();t.mock.timers.tick(3000);assert.equal(calls.length,1)
  for(const kind of ['win','addedKan','concealedKan']){
    show({...ordinary,options:[{kind}]});t.mock.timers.tick(3000)
  }
  show({phase:'response',actor:0,options:[{kind:'pon'},{kind:'pass'}]});t.mock.timers.tick(3000)
  show({...ordinary,event:{seat:0,voice:'kong'}});t.mock.timers.tick(3000)
  show(ordinary);p.pick({currentTarget:{dataset:{index:0}}});t.mock.timers.tick(3000)
  assert.equal(calls.length,1)
  p.highlight=-1;p.setData({sheet:''})
  show(ordinary);await ui.use('toggleAutoDiscard');t.mock.timers.tick(3000);assert.equal(calls.length,1)
  show();await ui.use('toggleAutoDiscard')
  show({hand:tiles.parseCompactTiles('123456m 123p 456s E')});assert.ok(!toggle())
  show();assert.equal(p.data.autoDiscardOn,false)
  for(const mode of ['watchMode','replayRound']){
    p[mode]=true;show();assert.ok(!toggle());p[mode]=false
  }
  show();await ui.use('toggleAutoDiscard')
  show({riichi:true});assert.ok(!toggle());assert.equal(p.data.autoDiscardOn,false)
  show();await ui.use('toggleAutoDiscard');show({round:2})
  assert.equal(p.data.autoDiscardOn,false)
  await ui.use('toggleAutoDiscard');show({...ordinary,round:2});p.onHide()
  t.mock.timers.tick(3000);assert.equal(calls.length,1)
})

async function foldTable(t) {
  const h=await localTable(t), client=h.device()
  await client.boot()
  const {room}=await client.page.call('mjsolo')
  t.mock.timers.enable({apis:['setTimeout']})
  const messages=[], calls=[]
  const ui=mounted('table',{}, {showToast:({title})=>messages.push(title)}), p=ui.page
  p.onLoad({id:room.id})
  p.active=true
  p.schedule=()=>{}
  p.syncTurnClock=()=>{}
  p.setData({sound:false,drawConsent:room.drawConsent})
  p.send=(action,body)=>calls.push([action,{...body}])
  const held=tiles.parseCompactTiles('12478m 1359p 36s ES')
  let serial=2
  function show({drawn=null, hand=held, actor=drawn?0:1, phase='turn', options=[], round=1,
    event={}, riichi=false, openHand, missing, won=false, opponents=[], melds=[], meldsAfterWin}={}) {
    const g=structuredClone(room.game)
    Object.assign(g,{round,phase,actor,turn:actor,drawn,event,eventNumber:++serial,meldsAfterWin,
      options:options.map(kind=>({kind})),pending:phase==='response'||phase==='rob'?{source:1,tile:'east',sinceVersion:serial}:null})
    if (missing) Object.assign(g,{variant:'sichuan',bloodVersion:2})
    Object.assign(g.players[0],{hand:drawn?hand.concat(drawn):hand.slice(),riichi,openHand,missing,won,melds})
    opponents.forEach((player,i)=>Object.assign(g.players[i+1],player))
    delete g.wallProof
    const snapshot={...room,game:g,version:serial}
    p.accept(snapshot)
    return snapshot
  }
  async function settings(){
    await ui.use('toggleMenu')
    await ui.use('openSettings')
  }
  const has=handler=>!!ui.find(ui.draw(),'bindtap',handler)
  const tick=()=>t.mock.timers.tick(1800)
  return {p,ui,calls,show,settings,has,tick,messages}
}

test('弃胡自动舍牌独立于流局和默听，从整手牌中挑低风险牌，每次只出一张，桌面随时可关', {skip:!existsSync(compiler)}, async t=>{
  const {p,ui,calls,show,settings,has,tick}=await foldTable(t)
  show()
  assert.ok(!p.defaultWait && !has('toggleAutoDiscard'))
  assert.ok(!has('toggleFoldDiscard'))
  await settings()
  assert.ok(has('setPrivateDraw'))
  assert.equal(p.data.foldDiscardOn,false)
  await ui.use('toggleFoldDiscard')
  assert.equal(p.data.drawConsent.privateDraw.enabled,false)
  assert.equal(p.data.foldDiscardOn,true)
  assert.ok(has('toggleFoldDiscard'))
  tick()
  assert.deepEqual(calls,[])
  show({drawn:'5m',opponents:[{riichi:true,river:['east']},{river:['east','east']}]})
  p.render()
  tick()
  p.render()
  tick()
  assert.deepEqual(calls,[['mjturn',{kind:'discard',discardSource:'fold',index:11}]])
  show({drawn:'5s'})
  await ui.use('toggleFoldDiscard')
  tick()
  assert.equal(p.data.foldDiscardOn,false)
  assert.equal(calls.length,1)
  assert.ok(!has('toggleFoldDiscard'))
})

test('防守舍牌避开明牌立直听口和三元包牌，不读取他家暗手', {skip:!existsSync(compiler)}, async t=>{
  const {p,ui,calls,show,settings,tick}=await foldTable(t)
  show()
  await settings()
  await ui.use('toggleFoldDiscard')
  const open={riichi:true,openHand:tiles.parseCompactTiles('111555999m NNN E')}
  // All four east tiles are visible, but the fourth would still complete the exposed hand.
  show({hand:tiles.parseCompactTiles('234678m 1359p 36s S'),drawn:'east',
    opponents:[open,{river:['east','east','south','south']}]})
  for(const opponent of p.g.players.slice(1))
    Object.defineProperty(opponent,'hand',{get(){throw Error('不能读取他家暗手')}})
  tick()
  assert.equal(p.g.players[0].hand[calls[0][1].index],'south')
  const dragons={melds:[{kind:'pon',tile:'green'},{kind:'pon',tile:'white'}]}
  const hand=tiles.parseCompactTiles('123456m 567p 247s 中')
  show({hand,drawn:'4s',opponents:[dragons,{river:['red']}]})
  assert.ok(p.data.hand[12].risk)
  tick()
  assert.notEqual(calls[1][1].index,12)
})

test('弃胡自动过碰、明杠和碰杠并列的机会，关闭后恢复手动选择，迟到的过牌无效', {skip:!existsSync(compiler)}, async t=>{
  const {p,ui,calls,show,settings,has,tick}=await foldTable(t)
  const offer={phase:'response',actor:0,options:['pon','openKan','pass']}
  show(offer)
  assert.ok(has('action'))
  await settings()
  await ui.use('toggleFoldDiscard')
  assert.ok(!has('action'))
  tick()
  for(const kind of ['pon','openKan']){
    show({...offer,options:[kind,'pass']})
    assert.ok(!has('action'))
    tick()
  }
  assert.deepEqual(calls,Array.from({length:3},()=>['mjrespond',{kind:'pass'}]))
  show(offer)
  await ui.use('toggleFoldDiscard')
  tick()
  assert.ok(has('action'))
  assert.deepEqual(Array.from(p.data.actions,o=>o.kind),offer.options)
  await settings()
  await ui.use('toggleFoldDiscard')
  show({...offer,options:['win','pass'],meldsAfterWin:['pon','openKan']})
  tick()
  assert.equal(calls.length,3)
  assert.deepEqual(Array.from(p.data.actions,o=>o.kind),['win','pass'])
  p.action({currentTarget:{dataset:{index:1}}})
  assert.ok(p.data.passWinDialog)
  assert.equal(calls.length,3)
  await ui.use('submitPassWin')
  assert.deepEqual(calls.at(-1),['mjrespond',{kind:'pass',passWin:true}])
  show(offer)
  p.onHide()
  tick()
  assert.equal(calls.length,4)
})

test('弃胡不做暗杠或加杠，继续择牌防守；摸到能胡的牌才停下', {skip:!existsSync(compiler)}, async t=>{
  const {p,ui,calls,show,settings,tick}=await foldTable(t)
  show()
  await settings()
  await ui.use('toggleFoldDiscard')
  for(const kind of ['addedKan','concealedKan']){
    show({drawn:'5m',options:[kind],opponents:[{river:['east','east','east']}]})
    assert.equal(p.data.actions.length,0)
    tick()
    assert.deepEqual(calls.at(-1),['mjturn',{kind:'discard',discardSource:'fold',index:11}])
  }
  show({drawn:'east',options:['win','concealedKan','riichi']})
  tick()
  assert.equal(calls.length,2)
  assert.deepEqual(Array.from(p.data.actions,o=>o.kind),['win'])
  await ui.use('action')
  assert.equal(calls[2][1].kind,'win')
})

test('弃胡自动舍牌保留自摸、吃胡、抢杠胡和手动操作，下一局和切后台停止', {skip:!existsSync(compiler)}, async t=>{
  const {p,ui,calls,show,settings,has,tick}=await foldTable(t)
  p.setData({showAutoDiscardButton:false})
  show()
  await settings()
  await ui.use('toggleFoldDiscard')
  show({drawn:'east', options:['win']})
  tick()
  assert.ok(has('action'))
  for(const phase of ['response','rob']) {
    show({phase,actor:0,options:['win','pass']})
    tick()
    assert.ok(has('action'))
  }
  show({drawn:'4p'})
  p.pick({currentTarget:{dataset:{index:0}}})
  tick()
  assert.deepEqual(calls,[])
  p.pick({currentTarget:{dataset:{index:0}}})
  tick()
  assert.deepEqual(calls.splice(0),[['mjturn',{kind:'discard',index:0,discardSource:'manual'}]])
  p.highlight=-1
  show({drawn:'4p'});tick()
  assert.equal(calls.length,1)
  show({drawn:'1s'})
  show({round:2,drawn:'8s'});tick()
  assert.equal(p.data.foldDiscardOn,false)
  await settings()
  await ui.use('toggleFoldDiscard')
  show({round:2,drawn:'4p'})
  p.onHide();tick()
  assert.equal(p.data.foldDiscardOn,false)
  assert.equal(calls.length,1)
})

for (const open of [false,true]) test((open?'明牌立直':'普通立直')+'后可开有胡必胡，自摸、吃胡、抢杠胡按机会只报一次', {skip:!existsSync(compiler)}, async t=>{
  const {p,ui,calls,show,has,tick}=await foldTable(t)
  const hand=tiles.parseCompactTiles('111555999m NNN E')
  const locked={riichi:true,hand,openHand:open?hand:undefined}
  const claim={...locked,phase:'response',actor:0,options:['win','pass']}
  show()
  assert.ok(!has('toggleAutoWin'))
  show(claim)
  assert.ok(has('toggleAutoWin') && has('action'))
  tick()
  assert.deepEqual(calls,[])
  await ui.use('toggleAutoWin')
  assert.equal(p.data.autoWinOn,true)
  tick()
  assert.deepEqual(calls,[['mjrespond',{kind:'win'}]])
  const next=show({...claim,phase:'rob'})
  p.accept({...next,game:structuredClone(next.game)})
  tick()
  p.accept({...next,game:structuredClone(next.game)})
  tick()
  assert.equal(calls.length,2)
  assert.deepEqual(calls[1],['mjrespond',{kind:'win'}])
  show({...locked,drawn:'1s',options:['concealedKan']});tick()
  assert.ok(has('action'))
  assert.equal(calls.length,2)
  show({...locked,drawn:'east',options:['win','concealedKan']})
  tick()
  assert.deepEqual(calls[2],['mjturn',{kind:'win'}])
  show({...locked,round:2,drawn:'east',options:['win']})
  tick()
  assert.equal(p.data.autoWinOn,false)
  assert.equal(calls.length,3)
})

test('有胡必胡仅限本人立直后，关闭、换牌局、后台均取消待发的胡牌', {skip:!existsSync(compiler)}, async t=>{
  const {p,ui,calls,show,has,tick}=await foldTable(t)
  const win={riichi:true,phase:'response',actor:0,options:['win','pass']}
  for(const mode of ['watchMode','replayRound']){
    p[mode]=true
    show(win)
    assert.ok(!has('toggleAutoWin'))
    p.toggleAutoWin()
    assert.equal(p.data.autoWinOn,false)
    p[mode]=false
  }
  show({riichi:true})
  await ui.use('toggleAutoWin')
  show(win)
  await ui.use('toggleAutoWin')
  tick()
  assert.ok(has('action'))
  await ui.use('toggleAutoWin')
  show({round:2})
  tick()
  assert.ok(!has('toggleAutoWin') && !p.data.autoWinOn)
  show({...win,round:2})
  await ui.use('toggleAutoWin')
  p.onHide()
  tick()
  assert.equal(p.data.autoWinOn,false)
  assert.deepEqual(calls,[])
})

test('两家明牌听口覆盖所有可打牌时停止自动舍牌，留给本人决定', {skip:!existsSync(compiler)}, async t=>{
  const {p,ui,calls,show,settings,tick,messages}=await foldTable(t)
  const opponents=['111555999m NNN E','111555999p WWW S'].map(held=>({
    riichi:true,openHand:tiles.parseCompactTiles(held),
  }))
  const melds=['2s','4s','6s','8s'].map(tile=>({kind:'pon',tile}))
  show({hand:['east'],drawn:'south',opponents,melds})
  await settings()
  await ui.use('toggleFoldDiscard')
  assert.ok(p.data.foldDiscardOn)
  tick()
  assert.equal(p.data.foldDiscardOn,false)
  assert.match(messages[0],/手动出牌/)
  assert.deepEqual(calls,[])
  p.pick({currentTarget:{dataset:{index:0}}})
  assert.equal(p.highlight,0)
})

test('安全程度相同优先打摸牌，菜单和同步异常期间不自动舍牌', {skip:!existsSync(compiler)}, async t=>{
  const {p,ui,calls,show,settings,tick}=await foldTable(t)
  show({drawn:'west'})
  await settings()
  await ui.use('toggleFoldDiscard')
  await ui.use('toggleMenu')
  tick()
  assert.deepEqual(calls,[])
  await ui.use('toggleMenu')
  tick()
  assert.deepEqual(calls,[['mjturn',{kind:'discard',discardSource:'fold',index:13}]])
  show({drawn:'5p'})
  p.setData({syncError:'网络异常'})
  tick()
  assert.equal(calls.length,1)
})

test('弃胡自动舍牌接替默听后只保留一个按钮，立直、观战和回放不能开启', {skip:!existsSync(compiler)}, async t=>{
  const {p,ui,calls,show,settings,has,tick}=await foldTable(t)
  const hand=tiles.parseCompactTiles('1122m 3344p 5566s E')
  show({hand})
  await ui.use('toggleAutoDiscard')
  await settings()
  await ui.use('toggleFoldDiscard')
  assert.ok(!has('toggleAutoDiscard') && has('toggleFoldDiscard'))
  assert.equal(p.data.autoDiscardOn,false)
  show({hand,drawn:'3s'})
  show({hand,riichi:true})
  tick()
  assert.equal(p.data.foldDiscardOn,false)
  for(const mode of ['riichi','watchMode','replayRound']) {
    if(mode!=='riichi') {p[mode]=true;show()}
    p.setData({sheet:'settings',watchMode:mode==='watchMode',replayMode:mode==='replayRound'})
    assert.ok(!has('toggleFoldDiscard'))
    p.toggleFoldDiscard()
    assert.ok(!p.data.foldDiscardOn)
    if(mode!=='riichi') p[mode]=false
  }
  assert.deepEqual(calls,[])
})

test('血战只从定缺允许的牌里挑选，已胡后停止舍牌', {skip:!existsSync(compiler)}, async t=>{
  await (await import('../miniprogram/mahjong/sichuan.js')).default.load()
  const {p,ui,calls,show,settings,tick}=await foldTable(t)
  const opts={hand:tiles.parseCompactTiles('12478m 1359p 3678s'),missing:'s'}
  show(opts)
  await settings()
  await ui.use('toggleFoldDiscard')
  show({...opts,drawn:'1m',opponents:[{river:['7s','7s','7s']}]});tick()
  assert.deepEqual(calls,[['mjturn',{kind:'discard',discardSource:'fold',index:11}]])
  show({...opts,won:true})
  assert.equal(p.data.foldDiscardOn,false)
})

test('默听的最后一张听牌已经可见时，停止自动摸打并保留换听选择', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), client=h.device()
  await client.boot()
  const {room}=await client.page.call('mjsolo')
  t.mock.timers.enable({apis:['setTimeout']})
  const messages=[], sent=[]
  const ui=mounted('table',{}, {showToast:({title})=>messages.push(title)}), p=ui.page
  p.onLoad({id:room.id})
  p.active=true
  p.setData({sound:false})
  p.send=(action,body)=>sent.push([action,body.index])
  const ready=tiles.parseCompactTiles('1122m 3344p 5566s E')
  function show(eventNumber, exhausted, drawn) {
    const g=structuredClone(room.game)
    Object.assign(g,{round:1,phase:'turn',actor:drawn?0:1,drawn,options:[],event:{},eventNumber,indicators:[]})
    g.players[0].hand=drawn ? ready.concat(drawn) : ready.slice()
    g.players[1].river=['east']
    g.players[2].river=['east']
    g.players[3].river=exhausted?['east']:[]
    p.g=g
    p.render()
  }
  show(2,false)
  assert.equal(p.defaultWait.total,1)
  await ui.use('toggleAutoDiscard')
  show(3,true,'south')
  p.render()
  t.mock.timers.tick(3000)
  assert.deepEqual(sent,[])
  assert.equal(p.defaultWait.total,0)
  assert.equal(p.data.autoDiscardOn,false)
  assert.ok(!ui.find(ui.draw(),'bindtap','toggleAutoDiscard'))
  assert.deepEqual(messages,['听口已尽，自动摸打已关闭'])
  p.pick({currentTarget:{dataset:{index:12}}})
  assert.equal(p.data.readyHint.total,3)
  assert.equal(p.data.readyHint.cards[0].tile,'south')
  p.pick({currentTarget:{dataset:{index:12}}})
  assert.deepEqual(sent,[['mjturn',12]])
})

test('设置可隐藏自动摸打并取消待出牌，剩余牌数与长按同步且重进桌保留', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), client=h.device()
  await client.boot()
  const {room}=await client.page.call('mjsolo')
  t.mock.timers.enable({apis:['setTimeout']})
  const storage=new Map([['mahjong-show-unseen-copies',true]])
  const wx={getStorageSync:key=>storage.get(key) ?? '',setStorageSync:(key,value)=>storage.set(key,value)}
  const ready=tiles.parseCompactTiles('1122m 3344p 5566s E')
  const sent=[]
  function enter() {
    const ui=mounted('table',{},wx), p=ui.page
    p.onLoad({id:room.id})
    p.active=true
    p.schedule=()=>{}
    p.send=action=>sent.push(action)
    p.g=structuredClone(room.game)
    Object.assign(p.g,{phase:'turn',actor:1,drawn:null,options:[],event:{},eventNumber:1})
    p.g.players[0].hand=ready.slice()
    p.render()
    return ui
  }
  const ui=enter(), p=ui.page
  assert.ok(p.data.remainingByTile)
  await ui.use('toggleAutoDiscard')
  p.g=structuredClone(p.g)
  Object.assign(p.g,{actor:0,drawn:'2m',eventNumber:2})
  p.g.players[0].hand.push('2m')
  p.render()
  assert.ok(p.autoDiscardTimer)
  await ui.use('toggleMenu')
  await ui.use('openSettings')
  await ui.use('toggleAutoDiscardButton')
  await ui.use('toggleRemainingSetting')
  await ui.use('toggleMenu')
  assert.equal(p.data.autoDiscardOn,false)
  assert.ok(!ui.find(ui.draw(),'bindtap','toggleAutoDiscard'))
  assert.equal(p.data.remainingByTile,null)
  t.mock.timers.tick(3000)
  assert.deepEqual(sent,[])
  const next=enter()
  assert.ok(!next.find(next.draw(),'bindtap','toggleAutoDiscard'))
  assert.equal(next.page.data.remainingByTile,null)
  await next.use('toggleUnseenCopies',{event:'bindlongpress'})
  assert.ok(next.page.data.remainingByTile)
  await next.use('toggleMenu')
  await next.use('openSettings')
  assert.equal(next.page.data.showUnseenCopies,true)
  await next.use('toggleAutoDiscardButton')
  await next.use('toggleMenu')
  assert.ok(next.find(next.draw(),'bindtap','toggleAutoDiscard'))
  assert.equal(next.page.data.autoDiscardOn,false)
  assert.ok(enter().page.data.remainingByTile)
})

test('轮外预选只带入普通摸牌，过碰限本局纯碰响应，保留胡杠和手动出牌', {skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t), client=h.device()
  await client.boot()
  const {room}=await client.page.call('mjsolo')
  t.mock.timers.enable({apis:['setTimeout']})
  const calls=[],errors=[],storage=new Map()
  const wx={
    getStorageSync:key=>storage.get(key) ?? '',
    setStorageSync:(key,value)=>storage.set(key,value),
    showToast:({title})=>errors.push(title),
  }
  const ui=mounted('table',{call:async(a,b)=>{
    calls.push([a,b.kind])
    throw Error('模拟断网')
  }},wx)
  const p=ui.page
  p.onLoad({id:room.id});p.active=true;p.setData({sound:false})
  p.refresh=()=>{}
  const hand=tiles.parseCompactTiles('1122m 3344p 5566s E')
  let version=2
  function show({actor=1,choices=[],drawn=null,round=1,held=hand,melds=[],opponentMelds=[]}={}){
    const g=structuredClone(room.game)
    Object.assign(g,{phase:choices.length?'response':'turn',actor,round,drawn,turn:actor,
      eventNumber:++version,options:choices.map(kind=>({kind})),event:{seat:1},
      pending:choices.length?{source:1,tile:'1m',sinceVersion:version}:null})
    g.players[0].melds=melds
    g.players[1].melds=opponentMelds
    g.players[0].hand=drawn?held.concat(drawn):held.slice()
    delete g.wallProof
    p.accept({...room,version,game:g})
  }
  const pick=index=>p.pick({currentTarget:{dataset:{index}},detail:{x:100,y:230}})
  show();pick(1);show();show({actor:0,drawn:'1m'})
  assert.equal(p.highlight,1)
  assert.equal(calls.length,0)
  const submitting=pick(1)
  assert.equal(p.data.pendingDiscard.index,1)
  assert.equal(p.g.players[0].river.length,0)
  await submitting
  assert.deepEqual(errors,['模拟断网'])
  assert.equal(p.data.pendingDiscard,null)
  assert.deepEqual(calls,[['mjturn','discard']])
  show();pick(1);show({actor:0,held:hand.slice(3)})
  assert.equal(p.highlight,-1)
  const noPon=()=>ui.find(ui.draw(),'bindtap','toggleNoPon')
  const sevenPairs=()=>ui.find(ui.draw(),'bindtap','toggleSevenPairs')
  const three=tiles.parseCompactTiles('1122m 33456p 789s E')
  const four=tiles.parseCompactTiles('1122m 3344p 5789s E')
  // Keep four pairs after every claim so the hand-size rule cannot mask a missed reset.
  const suits={pon:'55567s',openKan:'55567s',concealedKan:'555567s',addedKan:'567s'}
  for (const [kind,suit] of Object.entries(suits)) {
    const previous=kind==='addedKan' ? [{kind:'pon',tile:'5s'}] : []
    const held=tiles.parseCompactTiles('1122m 3344p '+suit)
    const afterClaim=tiles.parseCompactTiles('1122m 3344p '+(kind==='pon'?'567s':'678s'))
    show({held,melds:previous})
    if (previous.length) {
      assert.ok(!noPon(),'加杠前已碰过')
    } else {
      await ui.use('toggleNoPon')
      await ui.use('toggleSevenPairs')
      show({held,opponentMelds:[{kind:'pon',tile:'9s'}]})
      assert.ok(p.data.noPon && p.data.sevenPairsMode)
    }
    if (kind==='pon' || kind==='openKan') {
      show({held,actor:0,choices:['pon','openKan','pass']})
      assert.ok(p.data.noPon && p.data.sevenPairsMode)
    }
    const melds=[{kind,tile:'5s'}]
    show({held:afterClaim,melds})
    assert.ok(!noPon(),kind)
    assert.equal(p.data.noPon,false,kind)
    assert.equal(p.data.sevenPairsMode,false,kind)
    assert.ok(!sevenPairs())
    show({held:afterClaim,melds,actor:0,choices:['pon','pass']})
    assert.ok(!noPon() && !p.data.autoPassing)
    const resumed=mounted('table',{},wx)
    resumed.page.onLoad({id:room.id})
    resumed.page.g=p.g
    resumed.page.render()
    assert.ok(!resumed.find(resumed.draw(),'bindtap','toggleNoPon'),kind+'重进')
    show({held:four,round:2})
    assert.ok(noPon(),'下一局重新按手牌判断')
  }
  show({held:three});assert.ok(!noPon());assert.ok(!sevenPairs())
  const mixed=tiles.parseCompactTiles('122444m 3333p 667s')
  show({held:mixed})
  assert.ok(!sevenPairs())
  await ui.use('toggleNoPon')
  assert.ok(sevenPairs())
  assert.ok(!p.data.sevenPairsMode)
  await ui.use('toggleSevenPairs')
  const visible=()=>Array.from(p.data.hand)
    .sort((a,b)=>a.slot-b.slot).map(t=>t.tile)
  assert.deepEqual(visible(),tiles.parseCompactTiles('44422m 3333p 66s 1m 7s'))
  show({held:mixed,actor:0,drawn:'1m'})
  assert.deepEqual(visible(),tiles.parseCompactTiles('4441122m 3333p 667s'))
  assert.deepEqual(p.g.players[0].hand,mixed.concat('1m'))
  assert.equal(p.data.hand[13].slot,4)
  // Use the original hand index even after the rack groups tiles visually.
  for(const [tile,text] of [['7s','不拆对，仍有6对'],['4m','不拆对，仍有6对'],['2m','拆1对，剩5对'],['3p','拆1对，剩5对']]) {
    const index=p.g.players[0].hand.indexOf(tile)
    p.pick({currentTarget:{dataset:{index}}})
    assert.equal(p.data.pairHint.text,text)
    assert.ok(JSON.stringify(ui.draw()).includes(text))
  }
  const single=p.g.players[0].hand.indexOf('7s')
  const finger=y=>({currentTarget:{dataset:{index:single}},touches:[{clientX:10,clientY:y,identifier:0}]})
  p.startSwipe(finger(100));p.moveSwipe(finger(50))
  assert.ok(JSON.stringify(ui.draw()).includes('不拆对，仍有6对'))
  p.moveSwipe(finger(100));p.cancelSwipe()
  p.setData({sheet:'waits'})
  assert.ok(JSON.stringify(ui.draw()).includes('拆1对，剩5对'))
  p.setData({sheet:''})
  await ui.use('toggleSevenPairs')
  assert.ok(!p.data.sevenPairsMode)
  assert.ok(p.data.noPon)
  await ui.use('toggleSevenPairs')
  await ui.use('toggleNoPon')
  assert.ok(!sevenPairs())
  assert.ok(!p.data.sevenPairsMode)
  show({held:tiles.parseCompactTiles('1122m 334p 78s E'),melds:[{kind:'pon',tile:'5m'}]})
  assert.ok(!noPon())
  show({held:tiles.parseCompactTiles('11122m 3345p 789s E')});assert.ok(!noPon())
  show({held:tiles.parseCompactTiles('111122m 334p 789s E')});assert.ok(noPon())
  show({held:three,actor:0,drawn:'4p'});assert.ok(noPon())
  await ui.use('toggleNoPon')
  await ui.use('toggleSevenPairs')
  show({held:four,actor:0,choices:['pon','pass']})
  assert.ok(p.data.autoPassing)
  show({held:three,actor:0,choices:['pon','pass']})
  assert.ok(!noPon())
  assert.equal(p.data.noPon,false)
  assert.ok(!p.data.sevenPairsMode)
  assert.equal(p.data.autoPassing,false)
  p.toggleNoPon()
  t.mock.timers.tick(800)
  assert.equal(calls.length,1)
  show({held:four});assert.ok(noPon());assert.equal(p.data.noPon,false)
  await ui.use('toggleNoPon')
  await ui.use('toggleSevenPairs')
  show({held:four,actor:0,choices:['pon','pass']})
  assert.ok(p.data.autoPassing)
  await ui.use('toggleMenu')
  await ui.use('openSettings')
  await ui.use('toggleNoPonButton')
  await ui.use('toggleMenu')
  assert.ok(!noPon())
  assert.ok(!p.data.sevenPairsMode)
  assert.equal(p.data.noPon,false)
  assert.equal(p.data.autoPassing,false)
  t.mock.timers.tick(800)
  assert.equal(calls.length,1)
  const reopened=mounted('table',{},wx)
  reopened.page.onLoad({id:room.id})
  reopened.page.g=p.g
  reopened.page.render()
  assert.ok(!reopened.find(reopened.draw(),'bindtap','toggleNoPon'))
  show({held:four});assert.ok(!noPon())
  await ui.use('toggleMenu')
  await ui.use('openSettings')
  await ui.use('toggleNoPonButton')
  await ui.use('toggleMenu')
  assert.ok(noPon())
  assert.equal(p.data.noPon,false)
  show();await ui.use('toggleNoPon')
  for(const choices of [['pon','openKan','pass'],['win','pon','pass'],['win','pass']]){
    show({actor:0,choices});t.mock.timers.tick(800)
  }
  assert.equal(calls.length,1)
  show({actor:0,choices:['pon','pass']})
  assert.ok(p.data.autoPassing)
  await ui.use('toggleNoPon')
  t.mock.timers.tick(800)
  assert.equal(calls.length,1)
  assert.equal(p.data.autoPassing,false)
  await ui.use('toggleNoPon')
  t.mock.timers.tick(800)
  assert.deepEqual(calls.at(-1),['mjrespond','pass'])
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(p.data.autoPassing,false)
  show({actor:0,choices:['pon','pass'],round:2});t.mock.timers.tick(800)
  assert.equal(p.data.noPon,false)
  assert.equal(calls.length,2)
})
