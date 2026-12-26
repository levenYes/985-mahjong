import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import {localTable} from './local-room.mjs'
import {scoreWinningHand} from '../miniprogram/mahjong/engine/scoring.js'
import {tileLabel} from '../miniprogram/mahjong/engine/tiles.js'

const available={skip:!existsSync(compiler)}
async function table(t,winners=[]) {
  const h=await localTable(t), me=h.device()
  await me.boot()
  const {room}=await me.page.call('mjsolo',{})
  const ui=mounted('table',{},{}), {page}=ui
  page.onLoad({id:room.id})
  const concealed=['1m','1m','2m','2m','3m','3m','4m','4m','5m','5m','6m','6m','7m','7m']
  const result=scoreWinningHand({concealedTiles:concealed,winTile:'7m'})
  const g={...room.game,phase:'ended',actor:null,event:{seat:0,fromDiscard:true},
    results:winners.map(seat=>({seat,source:0,tile:'7m',concealed,result,extra:[]}))}
  if (!winners.includes(1)) {
    g.players[1].revealedHand=['east','east','west','1p','2p','3p','4p']
    g.players[1].melds=[{kind:'pon',tile:'9s'},{kind:'concealedKan',tile:'8s'}]
  }
  g.players[3].revealedHand=concealed.slice(0,-1)
  page.accept({...room,game:g})
  return {...ui,g}
}

test('摊牌点侧家定位该家账单，明碰和暗杠沿用桌上可见范围，切换账单不串牌',available,async t=>{
  const {page,draw,find,use,g}=await table(t)
  const labels=row=>Array.from(row.children[0].children[0].children,p=>find(p,'class','tile-art').attr.ariaLabel)
  await use('showRevealedHand',{match:{'data-rack-seat':1}})
  assert.equal(page.data.sheet,'result')
  assert.equal(page.data.billSeat,1)
  const hand=find(draw(),'id','hand-1')
  assert.equal(hand.attr.class,'hand-groups')
  assert.deepEqual(Array.from(hand.children,g=>g.children[0].children.length),[7,3,4])
  assert.deepEqual(labels(hand),g.players[1].revealedHand.map(tileLabel))
  const kong=hand.children[2].children[0].children
  assert.deepEqual(Array.from(kong,p=>!!find(p,'class','tile-art')),[false,false,false,true])
  await use('inspectWinner',{match:{'data-seat':3}})
  assert.equal(page.data.winnerAnchor,'hand-3')
  assert.deepEqual(labels(find(draw(),'id','hand-3')),g.players[3].revealedHand.map(tileLabel))
  assert.ok(!find(draw(),'id','hand-1'))
  await use('inspectWinner',{match:{'data-seat':2}})
  assert.ok(!find(draw(),'id','hand-2'))
  assert.ok(!find(draw(),'id','hand-3'))
})

test('多家胡牌时点左手直接看该家分组，回放暂停且不重复画牌',available,async t=>{
  const {page,draw,find,use}=await table(t,[1,3])
  page.replayRound=1
  page.setData({replayMode:true,replayReady:true,playing:true})
  await use('showRevealedHand',{match:{'data-rack-seat':3}})
  assert.equal(page.data.playing,false)
  assert.equal(page.data.billSeat,3)
  assert.equal(page.data.winnerAnchor,'winner-3')
  assert.ok(find(find(draw(),'id','winner-3'),'class','hand-groups'))
  assert.ok(!find(draw(),'id','hand-3'))
})

test('未结算时明牌、回放和观战不能经侧牌提前打开账单，缺摊牌的旧帧不补牌',available,async t=>{
  const {page,draw,find,use,g}=await table(t)
  page.showRevealedHand({currentTarget:{dataset:{seat:2,sheet:'result'}}})
  assert.equal(page.data.sheet,'')
  g.phase='turn'
  g.players[1].openHand=g.players[1].revealedHand
  for (const [replay,watch] of [[false,false],[true,false],[false,true]]) {
    page.replayRound=replay?1:0
    page.watchMode=watch
    page.setData({replayMode:replay,replayReady:replay,watchMode:watch,watchVisible:watch})
    page.render()
    await use('showRevealedHand',{match:{'data-rack-seat':1}})
    assert.equal(page.data.sheet,'')
    assert.equal(page.data.billSeat,0)
    assert.ok(!find(draw(),'id','hand-1'))
  }
})
