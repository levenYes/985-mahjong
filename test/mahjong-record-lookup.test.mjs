import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import {tableHarness} from '../tools/table-perf/render.mjs'
import {parseCompactTiles} from '../miniprogram/mahjong/engine/tiles.js'

const tap=dataset=>({currentTarget:{dataset}})
function frame() {
  const players=[['white','7m','3p'],['white','6s','6s'],['white','9m'],['9m','white']].
    map(river=>({river,melds:[],handCount:13,score:0}))
  players[0].hand=parseCompactTiles('123457m 12569p 37s')
  Object.assign(players[2],{riichi:true,riichiRiverIndex:0})
  return {round:1,players,names:['本人','下家','对家','上家'],openingScores:[0,0,0,0],
    dealer:3,phase:'turn',actor:3,turn:3,eventNumber:10,event:{seat:3,text:'摸牌'},
    wallCount:70,dice:[6,3],received:[],marks:[],indicators:['green'],results:[],options:[]}
}
function table(game=frame()) {
  const {page:p,measure}=tableHarness({api:{call:action=>assert.fail(action)}})
  p.send=p.play=()=>assert.fail('查牌不应出牌、应答或发声')
  measure(()=>p.onLoad({id:'record'}))
  p.setData({sound:false,vibration:false})
  const show=game=>p.accept({id:p.id,version:p.version+1,turnRemainingMs:10000,
    seats:game.names.map((name,seat)=>({name,self:seat===0})),game})
  show(game)
  return {p,show,open:()=>p.showSheet(tap({sheet:'record'})),lookup:tile=>p.lookupRecordTile(tap({tile}))}
}

test('查四家仅改记录，换牌值、点同值取消和关闭都保留原手牌预选',()=>{
  const {p,open,lookup}=table()
  p.pick(tap({index:5}))
  assert.equal(p.data.selectedRiverTile,'7m')
  open()
  assert.equal(p.data.recordLookup?.label,'七万 · 牌河 1 张 · 南家')
  const hand=p.data.hand
  lookup('9m')
  assert.equal(p.data.recordLookup.label,'九万 · 牌河 2 张 · 北家、东家')
  lookup('6s')
  assert.equal(p.data.recordLookup.label,'六索 · 牌河 2 张 · 西家×2')
  lookup('6s')
  assert.equal(p.data.recordLookup,null)
  assert.equal(p.data.sheet,'record')
  lookup('white')
  assert.equal(p.data.recordLookup.label,'白板 · 牌河 4 张 · 南家、西家、北家、东家')
  p.closeSheet()
  lookup('9m')
  assert.equal(p.data.recordLookup,null)
  assert.equal(p.inspectedIndex,5)
  assert.equal(p.data.hand,hand)
  assert.equal(p.data.selectedRiverTile,'7m')
  open()
  assert.equal(p.data.recordLookup.tile,'7m')
})

test('只查当前显示的牌河，忽略旧事件、无效值、其他明牌及非公开数据',()=>{
  const {p,open,lookup}=table()
  open()
  p.data.players[2].melds=[{kind:'pon',tile:'3p'}]
  p.data.players[1].reveal=[{tile:'3p'}]
  p.g.players[1].river.push('3p','red')
  Object.defineProperty(p,'replayHands',{get:()=>assert.fail('不可读取回放手牌')})
  Object.defineProperty(p.g,'wall',{get:()=>assert.fail('不可读取牌墙')})
  lookup('3p')
  assert.equal(p.data.recordLookup.label,'三筒 · 牌河 1 张 · 南家')
  for(const tile of ['red','1p','',null,undefined,'bad']) lookup(tile)
  assert.equal(p.data.recordLookup.tile,'3p')
  p.setData({players:[{},null,{river:[]}]})
  open()
  lookup('3p')
  assert.equal(p.data.recordLookup,null)
})

test('应答中更新记录，新增弃牌重算，最后一张移出牌河时清除，不替玩家过牌',()=>{
  const {p,show,open,lookup}=table()
  open()
  lookup('3p')
  const next=frame()
  next.players[3].river.push('3p')
  Object.assign(next,{phase:'response',actor:0,turn:3,eventNumber:11,
    pending:{source:3,tile:'3p',sinceVersion:11},options:[{kind:'pon'},{kind:'pass'}]})
  show(next)
  assert.equal(p.data.recordLookup.label,'三筒 · 牌河 2 张 · 南家、东家')
  assert.equal(p.data.actions.at(-1).kind,'pass')
  lookup('9m')
  assert.equal(p.data.sheet,'record')
  lookup('3p')
  const changed=frame()
  changed.players[0].river.pop()
  changed.players[1].melds.push({kind:'pon',tile:'3p'})
  changed.eventNumber=12
  show(changed)
  assert.equal(p.data.recordLookup,null)
  lookup('3p')
  assert.equal(p.data.recordLookup,null)
})

test('实点记录中的立直宝牌，四行同步描金，点另一家同牌清除',{skip:!existsSync(compiler)},async()=>{
  const {page,draw,find,use}=mounted('table',{},{getStorageSync:()=>false})
  page.setData(table().p.data)
  await use('showSheet',{match:{'data-sheet':'record'}})
  const sheet=()=>find(draw(),'class','sheet record-sheet')
  function matches(node) {
    return (node.attr?.class?.split(' ').includes('river-match')?1:0)+
      (node.children||[]).reduce((n,child)=>n+matches(child),0)
  }
  const white=seat=>find(sheet(),'catchtap','lookupRecordTile',{'data-tile':'white','data-seat':seat})
  assert.ok(white(2))
  assert.match(white(2).attr.ariaLabel,/立直.*宝牌/)
  const hit=seat=>use('lookupRecordTile',{event:'catchtap',match:{'data-tile':'white','data-seat':seat}})
  await hit(2)
  assert.equal(matches(sheet()),4)
  assert.ok(find(white(2),'class','dora-badge'))
  assert.match(white(2).attr.class,/declaration/)
  assert.equal(white(2).attr.ariaPressed,true)
  await hit(3)
  assert.equal(matches(sheet()),0)
  assert.equal(white(2).attr.ariaPressed,false)
})

test('轮到本人时查牌只读，旧位置的点按不能覆盖新结果，切局不沿用记录高亮',()=>{
  const game=frame()
  game.players[0].hand.push('8s')
  Object.assign(game,{actor:0,turn:0,drawn:'8s'})
  const {p,show,open,lookup}=table(game)
  p.pick(tap({index:5}))
  assert.equal(p.highlight,5)
  const deadline=p.turnDeadline
  open()
  lookup('9m')
  p.lookupRecordTile(tap({seat:0,key:0,tile:'7m'}))
  assert.equal(p.data.recordLookup.tile,'9m')
  assert.equal(p.data.discardIndex,5)
  assert.equal(p.turnDeadline,deadline)
  p.closeSheet()
  assert.equal(p.highlight,5)
  assert.equal(p.data.pendingDiscard,null)
  open()
  lookup('white')
  show({...frame(),round:2})
  assert.equal(p.data.sheet,'')
  assert.equal(p.data.recordLookup,null)
})

test('记录里碰红中和弃红中同时可见，查同牌只描出牌河里那一张',{skip:!existsSync(compiler)},async()=>{
  const game=frame()
  game.players[1].river[1]='red'
  game.players[2].melds=[{kind:'pon',tile:'red'}]
  const {page,draw,find,use}=mounted('table',{},{getStorageSync:()=>false})
  page.setData(table(game).p.data)
  await use('showSheet',{match:{'data-sheet':'record'}})
  const sheet=()=>find(draw(),'class','sheet record-sheet')
  const pon=()=>find(sheet(),'class','record-meld')
  const attrs=node=>[node.attr,...(node.children||[]).flatMap(attrs)].filter(Boolean)
  assert.ok(find(pon(),'class','dora-inline-face'))
  await use('lookupRecordTile',{event:'catchtap',match:{'data-tile':'red','data-seat':1}})
  assert.equal(page.data.recordLookup.label,'红中 · 牌河 1 张 · 西家')
  assert.equal(attrs(sheet()).filter(attr=>attr.class?.split(' ').includes('river-match')).length,1)
  assert.ok(find(pon(),'class','dora-inline-face'))
  assert.ok(!attrs(pon()).some(attr=>attr.catchtap==='lookupRecordTile'))
})
