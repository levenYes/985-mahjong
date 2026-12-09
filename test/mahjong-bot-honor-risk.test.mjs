import test from 'node:test'
import assert from 'node:assert/strict'
import defense from '../miniprogram/mahjong/engine/bot-defense.js'
import bot from '../miniprogram/mahjong/engine/bot.js'
import game from '../miniprogram/mahjong/engine/table.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'

function setup(calls, hand = '12689m 247p 358s E P C') {
  const g = game.newRound()
  Object.assign(g, {phase:'turn',turn:0,dealer:2,discards:24,indicators:['9p'],dice:[2,4],wall:{length:36}})
  g.players[0].hand = tiles.parseCompactTiles(hand)
  g.drawn = g.players[0].hand.at(-1)
  g.players[1].melds = calls.map(([tile,kind='pon']) => ({tile,kind}))
  return g
}
function cost(g,tile) {
  const seen = tiles.knownPhysicalCounts({concealedTiles:g.players[0].hand, melds:[],
    doraIndicators:g.indicators, publicTiles:g.players.flatMap(p=>p.river), opponentMelds:g.players[1].melds})
  return defense.discardDanger(g,0,seen,Array(34).fill(0)).honorCosts[tiles.tileIndex(tile)]
}
test('两种明刻才触发供第三种的风险，暗杠不算，补杠仍算', () => {
  const g = setup([['red','addedKan'],['green','openKan']])
  assert.ok(cost(g,'white') > 0)
  assert.equal(cost(g,'east'),0)
  g.players[1].melds[1].kind='concealedKan'
  assert.equal(cost(g,'white'),0)
})
test('四喜还要容得下第四种风的对子；已经暗杠的第四风也能做大四喜', () => {
  const g=setup([['east'],['south']], '13689m 247p 358s W NN')
  assert.ok(cost(g,'west') > 0)
  g.players[2].river=['north']
  assert.equal(cost(g,'west'),0)
  g.players[2].river=[]
  g.players[0].hand=g.players[0].hand.filter(t=>t!=='north')
  g.players[1].melds.push({tile:'north',kind:'concealedKan'})
  assert.ok(cost(g,'west') > 0)
})
test('余牌限制与可见张数决定能否碰或明杠', () => {
  const g=setup([['red'],['green']])
  const live=cost(g,'white')
  g.players[2].river=['white']
  assert.ok(cost(g,'white') > 0 && cost(g,'white') < live)
  g.wall={length:4}
  assert.equal(cost(g,'white'),0)
  g.players[2].river=[]
  assert.ok(cost(g,'white') > 0)
  g.wall={length:2}
  assert.ok(cost(g,'white') > 0)
  g.wall={length:1}
  assert.equal(cost(g,'white'),0)
  g.wall={length:25}
  g.players[2].river=['white','white']
  assert.equal(cost(g,'white'),0)
})

test('慢手遇到已经碰中发的对手会扣白板，全凭可见牌决定', () => {
  const g = setup([['red'],['green']], '49m 1345p 12356s EE P')
  const actions = game.turnOptions(g)
  for (const p of g.players.slice(1)) {
    Object.defineProperty(p,'hand',{get(){throw Error('读取了对手手牌')}})
    Object.defineProperty(p,'missedPon',{get(){throw Error('读取了对手过碰')}})
  }
  assert.deepEqual(bot.chooseAction(g,0,actions,false),{kind:'discard',tile:'9m'})
})
test('有高价值活听时仍能打白板立直', () => {
  const g = setup([['red'],['green']], '123678m 123p 23s EE P')
  assert.deepEqual(bot.chooseAction(g,0,game.turnOptions(g),false),{kind:'riichi',tile:'white'})
})

test('三副万子面前，西风可供第四副包付，八条可以安全拆出',()=>{
  const g=setup([['2m'],['3m'],['4m']],'168m 77p 1112468s W F')
  g.indicators=['9s']
  // The decision only depends on public opponents and the acting player's hand.
  for (const p of g.players.slice(1)) Object.defineProperty(p,'hand',{get(){throw Error('读取对手手牌')}})
  assert.deepEqual(bot.chooseAction(g,0,[],false),{kind:'discard',tile:'8s'})
})
