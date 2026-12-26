import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mounted,compiler} from './wechat-page.mjs'

const words=node=>typeof node==='string' ? [node] : (node?.children || []).flatMap(words)
const skip=!existsSync(compiler)

function readyTable(api={}) {
  const ui=mounted('table',api,{}),p=ui.page
  p.onLoad({id:'offline'});p.active=true
  p.setData({sound:false,vibration:false})
  const names=['我','林','风','和']
  p.g={phase:'turn',round:1,turn:1,actor:1,dealer:1,openingScores:[0,0,0,0],wallCount:45,eventNumber:1,options:[],results:[],dice:[],marks:[],indicators:[],event:{},names,
    players:names.map((_,seat)=>({handCount:13,hand:seat?[]:'1m 1m 2m 2m 3p 3p 4p 4p 5s 5s 6s 6s east'.split(' '),river:[],melds:[],score:0}))}
  p.render()
  return ui
}

test('牌桌设置分清本局操作与按钮显示，隐藏会停用，恢复显示不会代为开启',{skip},async()=>{
  const ui=readyTable(),p=ui.page
  const row=handler=>ui.find(ui.draw(),'bindtap',handler)
  const settings=async()=>{await ui.use('toggleMenu');await ui.use('openSettings')}
  const fold='toggleFoldDiscard',auto='toggleAutoDiscardButton',pon='toggleNoPonButton'
  await ui.use('toggleNoPon')
  await ui.use('toggleSevenPairs')
  await ui.use('toggleAutoDiscard')
  await settings()
  assert.ok(p.data.autoDiscardOn)
  assert.match(words(ui.draw()).join(''),/本局操作.*弃胡自动舍牌.*桌面按钮.*本局不碰.*自动摸打/)
  assert.ok(words(row(fold)).includes('开启'))
  assert.ok(words(row(fold)).includes('碰杠自动过，胡自选'))
  assert.ok(words(row(auto)).includes('已显示'))
  assert.match(words(row(auto)).join(''),/隐藏.*关闭自动摸打/)
  await ui.use(auto)
  assert.ok(words(row(auto)).includes('已隐藏'))
  assert.equal(p.data.autoDiscardOn,false)
  assert.ok(words(row(pon)).includes('已显示'))
  assert.match(words(row(pon)).join(''),/隐藏.*关闭本局不碰和七对模式/)
  await ui.use(pon)
  assert.ok(words(row(pon)).includes('已隐藏'))
  assert.equal(p.data.noPon,false)
  assert.equal(p.data.sevenPairsMode,false)
  await ui.use(auto)
  assert.ok(words(row(auto)).includes('已显示'))
  assert.equal(p.data.autoDiscardOn,false)
  await ui.use(fold)
  assert.equal(p.data.foldDiscardOn,true)
  await settings()
  assert.ok(words(row(fold)).includes('关闭'))
  assert.equal(p.data.autoDiscardAvailable,true)
  assert.ok(words(row(auto)).includes('可用时显示'))
  assert.match(words(row(auto)).join(''),/弃胡自动舍牌期间不可用/)
  await ui.use(auto)
  assert.equal(p.data.foldDiscardOn,true)
  p.setData({syncError:'正在重连'})
  assert.ok(!row(fold).attr.disabled)
  await ui.use(fold)
  assert.equal(p.data.foldDiscardOn,false)
  await settings()
  assert.ok(words(row(auto)).includes('已隐藏'))
  assert.ok(row(fold).attr.disabled)
  assert.ok(words(row(fold)).includes('不可用'))
})

test('不可用时不留空的本局操作标题，观战和回放不展示两组自动设置',{skip},()=>{
  const ui=mounted('table',{},{}),p=ui.page
  for(const state of [{waiting:true},{phase:'exchange'},{players:[{riichi:true}]},{players:[{winner:true}]},
    {choosingRiichi:true},{watchMode:true,watchVisible:true},{replayMode:true,replayReady:true}]){
    p.setData({sheet:'settings',phase:'turn',players:[{}],waiting:false,watchMode:false,replayMode:false,choosingRiichi:false,...state})
    const tree=ui.draw(),labels=words(tree),player=!state.watchMode && !state.replayMode
    assert.ok(ui.find(tree,'bindtap','toggleExchangeOrder'))
    assert.ok(!labels.includes('本局操作'))
    assert.ok(!ui.find(tree,'bindtap','toggleFoldDiscard'))
    assert.equal(labels.includes('桌面按钮'),player)
    for(const fn of ['toggleNoPonButton','toggleAutoDiscardButton'])assert.equal(!!ui.find(tree,'bindtap',fn),player)
  }
})

test('牌桌发送中仅禁止开启，进出设置与回包同步，设置外发送不额外刷新页面',{skip},async()=>{
  let reply
  const ui=readyTable({call:()=>reply.promise}),p=ui.page
  p.refresh=p.schedule=()=>{}
  const settings=async()=>{await ui.use('toggleMenu');await ui.use('openSettings')}
  const fold=()=>ui.find(ui.draw(),'bindtap','toggleFoldDiscard')
  function send() {
    reply=Promise.withResolvers()
    const pending=p.send('mjprivatedraw',{enabled:true})
    assert.ok(p.sending)
    return async()=>{reply.resolve({});await pending;assert.equal(p.sending,false)}
  }
  const busy=()=>{
    assert.ok(fold().attr.disabled)
    assert.ok(words(fold()).includes('请稍候'))
  }
  await settings()
  let finish=send()
  busy()
  await finish()
  assert.ok(!fold().attr.disabled && words(fold()).includes('开启'))
  await ui.use('toggleMenu')
  finish=send()
  await settings()
  busy()
  await ui.use('toggleMenu')
  const normal=p.setData,updates=[]
  p.setData=(patch,callback)=>{updates.push(patch);normal(patch,callback)}
  await finish()
  await send()()
  assert.deepEqual(updates,[])
  p.setData=normal
  await settings()
  assert.ok(!fold().attr.disabled && words(fold()).includes('开启'))
  await ui.use('toggleFoldDiscard')
  finish=send()
  await settings()
  assert.ok(!fold().attr.disabled && words(fold()).includes('关闭'))
  await ui.use('toggleFoldDiscard')
  assert.equal(p.data.foldDiscardOn,false)
  await finish()
})

test('暂不符合桌面按钮条件时显示偏好与实际隐藏分开',{skip},async()=>{
  const ui=readyTable(),p=ui.page
  p.g={...p.g,players:p.g.players.map((player,i)=>i?player:{...player,riichi:true})}
  p.render()
  await ui.use('toggleMenu')
  await ui.use('openSettings')
  for(const key of ['toggleNoPonButton','toggleAutoDiscardButton']){
    const label=()=>words(ui.find(ui.draw(),'bindtap',key))
    assert.ok(label().includes('可用时显示'))
    await ui.use(key)
    assert.ok(label().includes('已隐藏'))
    await ui.use(key)
    assert.ok(label().includes('可用时显示'))
  }
})
