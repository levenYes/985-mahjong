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
  const {page:p,measure,advance}=tableHarness({api:{call:action=>assert.fail(action)}})
  p.send=p.play=()=>assert.fail('查牌不应出牌、应答或发声')
  measure(()=>p.onLoad({id:'record'}))
  p.setData({sound:false,vibration:false})
  const show=game=>p.accept({id:p.id,version:p.version+1,turnRemainingMs:10000,
    seats:game.names.map((name,seat)=>({name,self:seat===0})),game})
  show(game)
  return {p,show,advance,stale:()=>p.showSheet(tap({sheet:'record'}))}
}

test('旧入口在轮外不打断手牌预选、牌河按住放大和松手收起',()=>{
  const {p,advance,stale}=table()
  p.pick(tap({index:5}))
  const hand=p.data.hand
  assert.equal(p.data.selectedRiverTile,'7m')
  p.startRiverPeek({...tap({seat:2}),touches:[{identifier:1,clientX:80,clientY:90}]})
  stale()
  advance(320)
  assert.equal(p.data.riverPeek?.seat,2)
  stale()
  assert.equal(p.data.riverPeek?.seat,2)
  p.endRiverPeek()
  assert.equal(p.data.riverPeek,null)
  assert.equal(p.data.sheet,'')
  assert.equal(p.inspectedIndex,5)
  assert.equal(p.data.hand,hand)
  assert.equal(p.data.selectedRiverTile,'7m')
  assert.match(p.data.riverMatchLabel,/牌河 1 张 · 碰牌 0 张/)
})

test('回放中收到旧入口事件时不暂停、不关闭名牌、不取消演出，也不读取隐藏信息',()=>{
  const {p,stale}=table()
  p.replayRound=1
  p.setData({playing:true,seatDetail:{seat:1}})
  const unexpected=()=>assert.fail('无效入口触发了牌桌操作或读取')
  p.pauseReplay=p.closeSeatDetail=p.cancelWinShow=p.setData=unexpected
  Object.defineProperty(p,'replayHands',{get:unexpected})
  Object.defineProperty(p.g,'wall',{get:unexpected})
  stale()
  assert.equal(p.data.playing,true)
  assert.equal(p.data.sheet,'')
})

test('应答中忽略旧入口，碰和过仍可选，快照更新不代替玩家应答',()=>{
  const {p,show,stale}=table()
  const next=frame()
  next.players[3].river.push('3p')
  Object.assign(next,{phase:'response',actor:0,turn:3,eventNumber:11,
    pending:{source:3,tile:'3p',sinceVersion:11},options:[{kind:'pon'},{kind:'pass'}]})
  show(next)
  stale()
  assert.equal(p.data.sheet,'')
  assert.deepEqual(Array.from(p.data.actions,a=>a.kind),['pon','pass'])
  const changed=frame()
  changed.players[0].river.pop()
  changed.players[1].melds.push({kind:'pon',tile:'3p'})
  changed.eventNumber=12
  show(changed)
  assert.equal(p.data.players[1].melds[0].tile,'3p')
  assert.equal(p.data.sheet,'')
  assert.ok(!('recordLookup' in p.data))
})

test('立直宝牌直接在牌河显示，四家同牌只随手牌预选高亮',{skip:!existsSync(compiler)},()=>{
  const game=frame()
  game.players[3].river.pop()
  game.players[0].hand[5]='white'
  const {p}=table(game)
  const {page,draw,find}=mounted('table',{},{getStorageSync:()=>false})
  p.pick(tap({index:5}))
  page.setData(p.data)
  const tree=draw()
  for(let seat=0;seat<4;seat++){
    const river=find(tree,'class','river river-'+seat)
    const white=river.children.filter(tile=>tile.attr.class.includes('river-match'))
    if(seat===3){assert.equal(white.length,0);continue}
    assert.equal(white.length,1)
    assert.ok(find(white[0],'class','dora-badge'))
    assert.equal(white[0].attr.catchtap,undefined)
    if(seat===2)assert.match(white[0].attr.ariaLabel,/宝牌.*立直/)
  }
  assert.ok(!find(tree,'data-sheet','record'))
})

test('本人出牌时忽略旧入口，保留倒计时、选牌和当前弹层，换局清空预选',()=>{
  const game=frame()
  game.players[0].hand.push('8s')
  Object.assign(game,{actor:0,turn:0,drawn:'8s'})
  const {p,show,stale}=table(game)
  p.pick(tap({index:5}))
  const deadline=p.turnDeadline
  stale()
  assert.equal(p.data.sheet,'')
  assert.equal(p.data.discardIndex,5)
  assert.equal(p.turnDeadline,deadline)
  assert.equal(p.highlight,5)
  assert.equal(p.data.pendingDiscard,null)
  p.showSheet(tap({sheet:'rules'}))
  stale()
  assert.equal(p.data.sheet,'rules')
  p.closeSheet()
  show({...frame(),round:2})
  assert.equal(p.data.sheet,'')
  assert.ok(!p.data.selectedRiverTile)
})

test('预选手牌区分弃牌和碰牌，点副露不打开弹层、不穿透牌架',{skip:!existsSync(compiler)},()=>{
  const game=frame()
  game.players[0].hand[4]='red'
  game.players[2].melds=[{kind:'pon',tile:'red'}]
  const {p}=table(game)
  p.pick(tap({index:4}))
  assert.match(p.data.riverMatchLabel,/牌河 0 张 · 碰牌 3 张/)
  const {page,draw,find}=mounted('table',{},{getStorageSync:()=>false})
  page.setData(p.data)
  const tree=draw()
  const meld=find(tree,'class','melds melds-2')
  assert.equal(meld.attr['data-sheet'],undefined)
  assert.equal(meld.attr.catchtap,'noop')
  assert.equal(meld.children[0].children.filter(tile=>tile.attr.class.includes('river-match')).length,3)
  p.pick(tap({index:5}))
  page.setData(p.data)
  assert.match(p.data.riverMatchLabel,/牌河 1 张 · 碰牌 0 张/)
  const river=find(draw(),'class','river river-0')
  assert.equal(river.children.filter(tile=>tile.attr.class.includes('river-match')).length,1)
})
