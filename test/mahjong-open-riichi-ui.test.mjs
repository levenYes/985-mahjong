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
