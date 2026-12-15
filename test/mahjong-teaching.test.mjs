import assert from 'node:assert/strict'
import test from 'node:test'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import lessons from '../miniprogram/mahjong/pages/learn/scenes.js'

test('教学案例由规则引擎核对，同一手牌一索能胡、四索只有门清',()=>{
  const [good,bad]=lessons.compareWaits()
  assert.equal(good.legal,true)
  assert.equal(good.totalFan,5)
  assert.equal(bad.legal,false)
  assert.equal(bad.totalFan,2)
  assert.equal(bad.shape,'standard')
  assert.deepEqual(lessons.maExample(),[-10,20,-10,0])
})
test('八关可独立进入、跳过、重试和重学，进度只记录答对的章节', {skip:!existsSync(compiler)},async()=>{
  const storage=new Map()
  const ui=mounted('learn',{},{
    getStorageSync:k=>storage.get(k),setStorageSync:(k,v)=>storage.set(k,v)
  })
  const p=ui.page
  p.onLoad()
  assert.equal(p.data.chapters.length,8)
  const tap=(fn,index)=>p[fn]({currentTarget:{dataset:{index}}})
  tap('openChapter',0)
  for(const i of [0,3,6])tap('pick',i)
  p.confirmSwap()
  assert.ok(!p.data.correct)
  p.retry()
  for(const i of [0,1,2])tap('pick',i)
  p.confirmSwap()
  assert.ok(p.data.correct)
  assert.equal(p.data.received.length,3)
  p.next()
  p.skip()
  assert.equal(p.data.completed,0)
  assert.equal(p.data.finish.skipped,1)
  assert.equal(p.data.chapter,0)
  await ui.use('openChapter')
  assert.equal(p.data.step,0)
  assert.equal(p.data.finish,null)
  p.skip()
  tap('answer',1)
  assert.equal(p.data.finish.skipped,1)
  assert.equal(p.data.completed,0)
  await ui.use('continueCourse')
  assert.equal(p.data.chapter,1)
  assert.equal(p.data.finish,null)
  p.catalog()
  for(let i=0;i<8;i++){
    tap('openChapter',i)
    while(!p.data.finish){
      const s=p.data.scene
      assert.ok(ui.draw())
      if(s.swap){
        for(const j of [0,1,2])tap('pick',j)
        p.confirmSwap()
      }else{
        tap('answer',(s.answer+1)%s.options.length)
        assert.ok(!p.data.correct)
        tap('answer',s.answer)
      }
      assert.ok(p.data.correct)
      if(!p.data.last)p.next()
    }
    assert.equal(p.data.chapter,i)
    assert.equal(p.data.finish.skipped,0)
    assert.equal(p.data.completed,i+1)
    assert.equal(p.data.finish.progress.filter(Boolean).length,i+1)
    assert.equal(p.data.finish.next,i===7?-1:i+1)
    assert.ok(!ui.find(ui.draw(),'bindtap','next'))
    p.next();p.skip()
    assert.equal(p.data.chapter,i)
    assert.ok(p.data.finish)
    if(i<7){
      await ui.use('continueCourse')
      assert.equal(p.data.chapter,i+1)
      assert.equal(p.data.step,0)
      assert.equal(p.data.finish,null)
    } else {
      assert.ok(!ui.find(ui.draw(),'bindtap','continueCourse'))
      await ui.use('catalog')
      assert.equal(p.data.scene,null)
    }
  }
  assert.equal(p.data.completed,8)
  p.onLoad()
  assert.equal(p.data.completed,8)
})

test('先完成第八关仍能去未完成的关卡，重练跳过不抹掉既有进度', {skip:!existsSync(compiler)},async()=>{
  const ui=mounted('learn',{},{}), p=ui.page
  p.onLoad()
  const tap=(fn,index)=>p[fn]({currentTarget:{dataset:{index}}})
  tap('openChapter',7)
  tap('answer',1)
  p.next()
  tap('answer',2)
  assert.equal(p.data.completed,1)
  assert.equal(p.data.finish.next,0)
  assert.equal(p.data.finish.progress[7],true)
  await ui.use('openChapter')
  p.skip();p.skip()
  assert.equal(p.data.finish.skipped,2)
  assert.equal(p.data.completed,1)
  assert.equal(p.data.finish.progress[7],true)
  await ui.use('continueCourse')
  assert.equal(p.data.chapter,0)
})

import teaching from '../miniprogram/mahjong/pages/table/teaching.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'

function sample() {
  const hand=tiles.parseCompactTiles('123567m 12355p 23s')
  return {round:1,roundLimit:1,actor:1,phase:'turn',eventNumber:8,indicators:['8p'],
    options:[],event:{seat:2,tile:'4s',voice:'4s'},players:[{hand,melds:[]},...Array.from({length:3},()=>({melds:[]}))]}
}
test('缺胡牌资格时，自己摸牌和他家弃牌都不显示解释，正常胡牌仍可操作', {skip:!existsSync(compiler)},async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  const {room}=await me.page.call('mjsolo')
  const hand=sample().players[0].hand
  for (const practice of [false,true]) {
    const ui=mounted('table',{},{}), p=ui.page
    p.onLoad({id:room.id})
    p.active=true
    p.coachEnabled=practice
    p.setData({sound:false})
    t.after(()=>p.onHide())
    function show(drawn,win=false) {
      const game={...room.game,phase:'turn',actor:drawn?0:1,turn:drawn?0:1,drawn,
        submitted:false,indicators:['8p'],eventNumber:p.version+1,
        event:drawn?{seat:0}:{seat:2,tile:'4s',voice:'4s'},options:win?[{kind:'win'}]:[],
        players:room.game.players.map((player,i)=>i?player:{...player,hand:drawn?hand.concat(drawn):hand})}
      p.accept({...room,practice,version:p.version+1,game})
    }
    for (const drawn of [null,'4s']) {
      show(drawn)
      assert.equal(p.data.winOffered,false)
      for (const menu of [false,true]) {
        if (menu) await ui.use('toggleMenu')
        const view=ui.draw()
        assert.ok(!ui.find(view,'bindtap','showWhy'))
        assert.doesNotMatch(JSON.stringify(view),/为什么不能胡|牌形已齐|还缺胡牌资格/)
        if (menu) await ui.use('toggleMenu')
      }
    }
    show('1s',true)
    assert.ok(p.data.winOffered)
    assert.ok(ui.find(ui.draw(),'bindtap','action',{'data-index':0}))
  }
})
test('练习助手尊重已掌握偏好，碰牌、报警、听牌和宝牌均有场景讲解',()=>{
  const g=sample()
  g.actor=0;g.phase='response';g.options=[{kind:'pon'},{kind:'pass'}]
  assert.equal(teaching.advice(g,[],null,[]).id,'pon')
  g.phase='turn';g.options=[];g.players[1].melds=Array.from({length:3},()=>({kind:'pon',tile:'5s'}))
  const players=[{}, {warning:{label:'9张落地',details:[{text:'九张说明'}]}}]
  assert.equal(teaching.advice(g,players,null,[]).id,'risk-9张落地')
  assert.equal(teaching.advice(g,[],{total:3},[]).id,'ready')
  assert.equal(teaching.advice(g,[],null,[]).id,'treasure')
  assert.notEqual(teaching.advice(g,[],null,['treasure'])?.id,'treasure')
})

import {localTable} from './local-room.mjs'
test('教学只在单人桌可启用，偏好保存在本机，观战与回放不展示', {skip:!existsSync(compiler)},async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  const {room}=await me.page.call('mjsolo',{roundLimit:16})
  const storage=new Map()
  function load(snapshot,query={}) {
    const ui=mounted('table',{},{
      getStorageSync:k=>storage.get(k),setStorageSync:(k,v)=>storage.set(k,v)
    })
    const p=ui.page
    p.onLoad({id:room.id,...query})
    p.active=true
    p.setData({sound:false})
    p.accept(snapshot)
    t.after(()=>{p.active=false;p.dismissTip();p.syncTurnClock(null)})
    return ui
  }
  const ui=load(room),p=ui.page
  assert.equal(p.data.practice,true)
  assert.equal(p.data.coachEnabled,false)
  await ui.use('toggleCoach')
  assert.equal(p.data.coachTip.id,'exchange')
  await ui.use('masterTip')
  assert.equal(p.data.coachTip,null)
  const copy=load(room).page
  assert.equal(copy.data.coachEnabled,true)
  assert.equal(copy.data.hasMutedTips,true)
  assert.ok(!copy.data.coachTip)
  copy.resetTips()
  assert.equal(copy.data.coachTip.id,'exchange')
  for (const [snapshot,query] of [[{...room,practice:false},{}],[room,{watch:'1'}],[room,{replay:'1'}]]){
    const other=load(snapshot,query).page
    assert.equal(other.data.practice,false)
    assert.equal(other.data.coachEnabled,false)
    other.toggleCoach()
    assert.ok(!other.data.coachTip)
  }
})
