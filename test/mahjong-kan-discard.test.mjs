import test from 'node:test'
import assert from 'node:assert/strict'
import game from '../miniprogram/mahjong/engine/table.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'

const hand = tiles.parseCompactTiles
function board() {
  const g = game.newRound()
  Object.assign(g, {phase:'turn',turn:0,dealer:2,discards:8,firstDiscard:false,
    dice:[2,4],indicators:['south'],wall:['4p','6s','8p','9p','7s','west','4s','white','9s'],dealerMaCount:2})
  g.players[0].hand = hand('123456789m EEEE P')
  g.players[1].hand = hand('123456789p CCC P')
  g.players[2].hand = hand('123456789s FFF P')
  g.players[3].hand = hand('123m 456p 578s SS WN')
  g.drawn = 'east'
  return g
}
function answer(g, choices) {
  while (g.pending) game.respond(g, choices[game.actor(g)] || 'pass')
}
function discard(g,tile) {
  game.takeTurn(g,{kind:'discard',tile})
}
function declare(g,kind,tile) {
  game.takeTurn(g,{kind,tile})
  answer(g,{})
}

for (const declared of [false,true]) test('暗杠补牌后双响，胡分和庄码叠加番数：立直='+declared,()=>{
  const g=board()
  g.players[0].riichi=declared
  declare(g,'concealedKan','east')
  assert.equal(g.drawn,'white')
  const before=structuredClone(g)
  // Compare the same hands, wall and booked kong with an ordinary draw.
  before.rinshan=false
  for(const round of [before,g]){
    discard(round,'white')
    answer(round,{1:'win',2:'win'})
  }
  for(const [i,w] of g.results.entries()){
    const control=before.results[i].result
    assert.deepEqual(w.result.bonuses.filter(b=>b.code==='kan-discard').map(b=>b.fan),[2])
    assert.deepEqual(w.result.bonuses.filter(b=>b.code==='riichi-discarder').map(b=>b.fan),declared?[2]:[])
    assert.deepEqual(w.payers,[0])
    assert.equal(w.result.totalFan,control.totalFan+2)
    assert.equal(w.result.totalIncome,control.totalIncome+4)
    assert.equal(w.extra.length,Number(declared))
  }
  assert.equal(g.results.length,2)
  assert.deepEqual(g.dealerMa.kongDelta,before.dealerMa.kongDelta)
  assert.notDeepEqual(g.dealerMa.delta,before.dealerMa.delta)
})

test('明杠后连续加杠，打手中旧牌也算杠炮，整串只加一次',()=>{
  const g=board(),p=g.players[0]
  g.turn=3;g.drawn='east';g.players[3].hand.push('east')
  p.melds=[{kind:'pon',tile:'north'}]
  p.hand=hand('123456m EEE P')
  g.wall.splice(-2,2,'2s','9s','north','8s')
  discard(g,'east');answer(g,{0:'openKan'})
  declare(g,'addedKan','north')
  // The drawn tile is discarded in the other tests. Here discard the white kept in hand.
  assert.equal(g.drawn,'2s')
  discard(g,'white');answer(g,{1:'win'})
  assert.equal(g.kongPayments.length,2)
  assert.deepEqual(g.results[0].result.bonuses.filter(b=>b.code==='kan-discard').map(b=>b.fan),[2])
  assert.deepEqual(g.results[0].payers,[0])
})

test('杠后出牌无人胡，下一家摸牌后放铳不加杠炮；补牌时被抢加杠也不加',()=>{
  const g=board()
  declare(g,'concealedKan','east')
  discard(g,'9m');answer(g,{})
  assert.equal(g.turn,1)
  discard(g,'white');answer(g,{2:'win'})
  assert.ok(!g.results[0].result.bonuses.some(b=>b.code==='kan-discard'))
  const rob=board()
  rob.rinshan=true;rob.drawn='4s'
  rob.players[0].melds=[{kind:'pon',tile:'4s'}]
  rob.players[1].hand=hand('123456789p 23s EE')
  rob.players[0].hand=hand('123456789m E 4s')
  game.takeTurn(rob,{kind:'addedKan',tile:'4s'});answer(rob,{1:'win'})
  const bonuses=rob.results[0].result.bonuses
  assert.ok(bonuses.some(b=>b.code==='robbing-kan'))
  assert.ok(!bonuses.some(b=>b.code==='kan-discard'))
})
