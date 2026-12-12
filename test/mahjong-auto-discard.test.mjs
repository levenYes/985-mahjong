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
  assert.deepEqual(calls,[['mjturn',{kind:'discard',index:13}]])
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
