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
