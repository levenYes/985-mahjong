import assert from 'node:assert/strict'
import test from 'node:test'
import {mounted} from './wechat-page.mjs'
import {localTable} from './local-room.mjs'
import {parseCompactTiles} from '../miniprogram/mahjong/engine/tiles.js'

async function fixture(t) {
  const local=await localTable(t),me=local.device()
  await me.boot()
  const {room}=await me.page.call('mjsolo',{})
  const {page,draw,find,use}=mounted('table',{},{})
  page.onLoad({id:room.id})
  page.setData({sound:false})
  t.after(()=>page.onUnload())
  const g={...room.game,phase:'turn',actor:0,turn:0,drawn:'west',indicators:['south'],
    options:['west','east'].map(tile=>({kind:'riichi',tile}))}
  g.players[0].hand=parseCompactTiles('111555999m NNN EW')
  page.accept({...room,game:g})
  page.active=true
  const sent=[]
  page.send=(name,body)=>sent.push({name,...body})
  const pick=(i=13,swipe=false)=>page.pick({currentTarget:{dataset:{index:i}}},swipe)
  const choose=kind=>use('action',{match:{'data-index':page.data.actions.findIndex(a=>a.kind===kind)}})
  return {page,draw,find,use,g,room,sent,pick,choose}
}

test('明牌立直点选、上滑都须确认，返回不出牌，过期和重复点击无效',async t=>{
  const {page,use,sent,pick,choose}=await fixture(t)
  await choose('openRiichi')
  pick()
  assert.equal(page.data.passWinDialog,null)
  pick()
  const first=page.data.passWinDialog
  assert.equal(first.tile,'west')
  assert.match(first.context,/打出西，听东/)
  assert.equal(first.confirmText,'确认明牌立直')
  assert.equal(sent.length,0)
  await use('closePassWin')
  assert.equal(sent.length,0)
  pick(12,true)
  assert.equal(page.data.passWinDialog.tile,'east')
  page.submitPassWin({currentTarget:{dataset:{id:first.id}}})
  assert.equal(sent.length,0)
  page.version++
  await use('submitPassWin')
  assert.equal(sent.length,0)
  pick(13,true)
  const id=page.data.passWinDialog.id
  await use('submitPassWin')
  page.submitPassWin({currentTarget:{dataset:{id}}})
  assert.deepEqual(sent,[{name:'mjturn',kind:'openRiichi',discardSource:'manual',index:13,confirmOpenRiichi:true}])
})

test('普通立直不加确认，明牌对手才显示锁定手牌，点击不能提前打开结算',async t=>{
  const {page,draw,find,g,sent,pick,choose}=await fixture(t)
  await choose('riichi')
  pick(13,true)
  assert.deepEqual(sent,[{name:'mjturn',kind:'riichi',discardSource:'manual',index:13}])
  g.players[1].riichi=true
  g.players[2].riichi=true
  g.players[2].openHand=g.players[0].hand.slice(0,13)
  page.render()
  assert.equal(page.data.players[1].showReveal,false)
  assert.equal(page.data.players[2].reveal.length,13)
  assert.ok(find(draw(),'bindtap','showRevealedHand'))
  page.showRevealedHand({currentTarget:{dataset:{sheet:'result'}}})
  assert.equal(page.data.sheet,'')
})

test('右手边立直时对家给牌列留位，普通立直不亮牌，下一局恢复',async t=>{
  const {page,draw,find,g}=await fixture(t)
  const rightRack=()=>find(draw(),'data-rack-seat',1)
  const classes=()=>find(draw(),'class','frame').children[0].attr.class
  assert.doesNotMatch(classes(),/clear-right-rack/)
  g.players[1].riichi=true
  page.render()
  assert.match(classes(),/clear-right-rack/)
  assert.doesNotMatch(rightRack().attr.class,/revealed-rack/)
  g.players[1].openHand=g.players[0].hand.slice(0,13)
  page.render()
  assert.match(classes(),/clear-right-rack/)
  assert.match(rightRack().attr.class,/revealed-rack/)
  assert.equal(page.data.players[1].reveal.length,13)
  delete g.players[1].openHand
  g.players[1].riichi=false
  g.players[2].riichi=true
  page.render()
  assert.doesNotMatch(classes(),/clear-right-rack/)
  page.setData({replayMode:true,replayReady:true})
  assert.match(classes(),/clear-right-rack/)
  page.setData({replayMode:false,phase:'ended'})
  assert.match(classes(),/clear-right-rack/)
})

test('明牌立直按座位显示全部听口，普通立直、自己与暗摸牌不参与',async t=>{
  const {g,page,draw,find}=await fixture(t)
  const locked=(seat,tiles)=>Object.assign(g.players[seat],{riichi:true,openHand:parseCompactTiles(tiles)})
  locked(0,'111555999m NNN E')
  locked(1,'1122334455667p')
  locked(2,'111555999m NNN E')
  g.players[3].riichi=true
  Object.defineProperty(g.players[1],'hand',{get(){throw Error('不可读他家暗手')}})
  const shown=()=>Array.from(page.data.players,p=>p.openWaits)
  page.render()
  assert.deepEqual(shown(),[undefined,'1·4·7筒','东',undefined])
  assert.ok(find(draw(),'data-wait-seat',1))
  assert.ok(find(draw(),'data-wait-seat',2))
  assert.ok(!find(draw(),'data-wait-seat',3))
  locked(3,'1112345678999s')
  page.render()
  assert.equal(shown()[3],'1–9索')
  assert.ok(find(draw(),'data-wait-seat',3))
  delete g.players[2].openHand
  page.render()
  assert.equal(shown()[2],undefined)
  assert.ok(!find(draw(),'data-wait-seat',2))
})

test('明牌听口随暗杠与新指示牌刷新，十三面听无截断，不能显示第五张',async t=>{
  const {g,page}=await fixture(t)
  const p=g.players[1]
  p.riichi=true
  p.openHand=parseCompactTiles('555999m NNN E')
  p.melds=[{kind:'concealedKan',tile:'1m'}]
  page.render()
  assert.equal(page.data.players[1].openWaits,'东')
  p.melds=[]
  p.openHand=['1m','9m','1s','9s','1p','9p','east','south','west','north','red','green','white']
  page.render()
  assert.equal(page.data.players[1].openWaits,'1/9万筒索\n东南西北\n中发白')
  p.openHand=parseCompactTiles('123m 456p 789s 23m EE')
  page.render()
  assert.ok(!page.data.players[1].openWaits)
  g.indicators=['white','white']
  page.render()
  assert.equal(page.data.players[1].openWaits,'1万 4万')
  p.openHand=parseCompactTiles('1111234567899m')
  page.render()
  assert.doesNotMatch(page.data.players[1].openWaits,/1万/)
})

test('右侧明牌后按当前座位更新，结束和新局都清除提示',async t=>{
  const {g,page,draw,find,room}=await fixture(t)
  Object.assign(g.players[1],{riichi:true,openHand:parseCompactTiles('111555999m NNN E')})
  page.render()
  assert.equal(page.data.players[1].openWaits,'东')
  g.players[1].openHand=parseCompactTiles('111555999m NNN W')
  page.render()
  assert.equal(page.data.players[1].openWaits,'西')
  Object.assign(g,{phase:'ended',actor:null,options:[],results:[],drawn:null})
  page.render()
  assert.ok(!find(draw(),'data-wait-seat',1))
  delete g.players[1].openHand
  Object.assign(g.players[1],{riichi:false})
  Object.assign(g,{phase:'turn',actor:0,round:g.round+1})
  page.accept({...room,game:g,version:room.version+1})
  assert.ok(!page.data.players[1].openWaits)
})
