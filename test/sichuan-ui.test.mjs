import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import {localTable} from './local-room.mjs'
import registry from '../miniprogram/mahjong/sichuan.js'

test('微信建房玩法互斥、定缺限制、机器人续打、血战结算与本人回放',{skip:!existsSync(compiler)},async t=>{
  const sc=await registry.load()
  const h=await localTable(t),d=h.device()
  await d.boot()
  const api={call:(action,args)=>d.page.call(action,args)}
  const wx={getStorageSync:()=>'',setStorageSync:()=>{},getWindowInfo:()=>({windowWidth:844,windowHeight:390})}
  const store=new Map()
  globalThis.wx={getStorageSync:k=>store.get(k),setStorageSync:(k,v)=>store.set(k,v)}
  t.after(()=>{delete globalThis.wx})
  const setup=mounted('setup',api,wx)
  assert.ok(setup.find(setup.draw(),'bindtap','openMaWheel'))
  await setup.use('chooseVariant',{match:{'data-variant':'sichuan'}})
  assert.ok(!setup.find(setup.draw(),'bindtap','openMaWheel'))
  assert.deepEqual([...setup.page.data.caps],[5,6,7])
  assert.equal(setup.page.data.cap,5)
  for(const cap of [7,5,6]){
    await setup.use('chooseCap',{match:{'data-cap':cap}})
    assert.equal(setup.page.data.cap,cap)
  }
  setup.page.getOpenerEventChannel=()=>({emit(){}})
  await setup.use('confirmCreate')
  const {id,cap}=setup.page.room
  assert.equal(cap,6)
  const ready=(await api.call('mjready',{id})).room
  let {room}=await api.call('mjstart',{id,version:ready.version,confirmedBots:3})
  const table=mounted('table',api,wx),p=table.page
  p.onLoad({id})
  p.setData({sound:false})
  p.accept(room)
  const hand=room.game.players[0].hand,indices=[]
  for(const tile of sc.suggestExchange(hand))indices.push(hand.findIndex((v,i)=>v===tile&&!indices.includes(i)))
  room=(await api.call('mjexchange',{id,round:1,indices})).room
  room.exchangeAge=9000
  p.accept(room)
  assert.equal(p.data.suitChoices.length,3)
  assert.equal(p.data.blood,true)
  p.active=true
  p.schedule=()=>{}
  await table.use('chooseSuit',{match:{'data-suit':'m'}})
  assert.equal(p.data.phase,'turn')
  p.active=false
  clearTimeout(p.turnTimer)
  let steps=0
  while(p.g.phase!=='ended'){
    assert.ok(++steps<400)
    const g=p.g
    if(g.actor===0){
      const choice=g.options[0]||{kind:'discard',index:p.data.hand.findIndex(c=>!c.dim)}
      if(g.phase==='turn') for(const item of p.data.hand)
        assert.equal(!!item.dim,!sc.mustDiscard(g.players[0],item.tile))
      room=(await api.call(g.pending?'mjrespond':'mjturn',{id,version:p.version,...choice})).room
    }else{
      h.advance(2000)
      room=(await api.call('mjstate',{id})).room
    }
    p.accept(room)
    assert.equal(p.data.phase,p.g.phase)
    if(p.g.phase!=='ended') assert.notEqual(p.data.sheet,'result')
  }
  assert.equal(p.wallReceipt.status,'verified',p.wallReceipt.message)
  assert.equal(p.data.sheet,'result')
  assert.ok(table.find(table.draw(),'class','settlement'))
  assert.ok(p.data.results.every(w=>w.groups.length>0 && !w.paymentLabel.includes('国士')))
  const last=structuredClone(p.g)
  last.event.drawReason='wall'
  last.adjustments=[{label:'查大叫',to:1,payers:[0],amount:4},{label:'退税',to:3,payers:[2],amount:1}]
  p.g=last
  p.render()
  const text=node=>typeof node==='string'?node:(node?.children||[]).map(text).join('')
  const details=text(table.find(table.draw(),'class','sc-wall-end'))
  assert.match(details,/查牌收付 · 共 2 笔\n查大叫.*付给.*4 分\n退税.*付给.*1 分/)
  const replay=mounted('table',api,wx)
  replay.page.onLoad({id,replay:1})
  replay.page.active=true
  await replay.page.loadReplay()
  for(let i=0;i<replay.page.frames.length;i++) replay.page.showReplayFrame(i)
  assert.equal(replay.page.data.sheet,'result')
  assert.equal(replay.page.data.replayCaption,'血战结算')
  p.onUnload()
  replay.page.onUnload()
})
