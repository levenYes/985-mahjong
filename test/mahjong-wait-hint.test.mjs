import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const {waitHint}=require('../miniprogram/mahjong/engine/wait-hint')
const {parseCompactTiles}=require('../miniprogram/mahjong/engine/tiles')

function board(tiles) {
  const players=Array.from({length:4},()=>({river:[],melds:[]}))
  players[0].hand=parseCompactTiles(tiles)
  return {players,phase:'turn',actor:1,indicators:[],dice:[2,3]}
}
test('七对听口只扣本手与明牌，同一张待打牌仍算已见',()=>{
  const g=board('1122m 3344p 5566s E')
  g.players[1].river=['east']
  g.players[2].hand=['east']
  g.players[3].melds=[{kind:'concealedKan'}]
  g.indicators=['east']
  const h=waitHint(g,-1,false)
  assert.equal(h.total,1)
  assert.deepEqual(h.cards.map(c=>c.tile),['east'])
  assert.ok(h.cards[0].fan.includes('番'))
  g.players[0].hand.push('east')
  g.actor=0
  assert.equal(waitHint(g,13,false).total,0)
  assert.equal(waitHint(g,13,false).cards[0].remaining,0)
})
test('选中弃牌预览，排除换牌、结算以及无胡牌资格的普通完成形',()=>{
  const g=board('123456m 123p 456s E')
  assert.equal(waitHint(g,-1,false),null)
  g.players[0].hand=parseCompactTiles('1122m 3344p 5566s E S')
  g.actor=0
  assert.equal(waitHint(g,-1,false),null)
  assert.equal(waitHint(g,13,false).discard,'南')
  assert.equal(waitHint(g,12,false).cards[0].tile,'south')
  for(const phase of ['exchange','ended']){
    g.phase=phase
    assert.equal(waitHint(g,13,false),null)
  }
})

test('两面听只显示有胡牌资格的一端，碰牌按三张计入已见',()=>{
  const g=board('123678m 123p 23s EE')
  g.players[2].melds=[{kind:'pon',tile:'1s'}]
  const h=waitHint(g,-1,false)
  assert.deepEqual(h.cards.map(c=>[c.tile,c.remaining]),[['1s',1]])
  assert.equal(h.total,1)
})

test('国士抢暗杠和加杠时，四张都已见，胡牌听口仍可见', () => {
  const g = board('19m 19p 19s SS W N C F P')
  Object.assign(g, {phase:'rob', actor:0, pending:{source:1, tile:'east'}})
  for (const melds of [[], [{kind:'pon', tile:'east'}]]) {
    g.players[1].melds = melds
    const hint = waitHint(g, -1, false)
    assert.deepEqual(hint.cards.map(c => [c.tile, c.remaining]), [['east', 0]])
    assert.equal(hint.total, 0)
  }
})

test('同一手牌预览活听与绝听，立直后只标新摸的牌', () => {
  const {discardHints} = require('../miniprogram/mahjong/engine/wait-hint')
  const g = board('111555999m NNN E W')
  g.actor = 0
  g.players[1].melds = [{kind:'pon', tile:'west'}]
  const options = discardHints(g, false)
  assert.deepEqual(options[12].cards.map(c => [c.tile, c.remaining]), [['west',0]])
  assert.deepEqual(options[13].cards.map(c => [c.tile, c.remaining]), [['east',3]])
  assert.equal(options[0], null)
  g.options = [{kind:'riichi', tile:'east'}]
  assert.equal(discardHints(g, true)[13], null)
  g.players[0].riichi = true
  assert.equal(discardHints(g, false)[12], null)
  assert.equal(discardHints(g, false)[13].total, 3)
})

test('手牌余张只扣本人手牌、四家牌河、已亮副露和宝牌指示牌', () => {
  const {unseenCopies} = require('../miniprogram/mahjong/engine/wait-hint')
  const g = board('11m 2m 3m 4m')
  g.players[0].river = ['1m']
  g.players[1].river = ['2m']
  g.indicators = ['2m']
  g.players[2].melds = [{kind:'pon',tile:'3m'}, {kind:'concealedKan'}]
  g.players[3].hand = ['4m','4m']
  g.wall = ['1m','4m']
  assert.deepEqual(unseenCopies(g), {'1m':1,'2m':1,'3m':0,'4m':3})
  g.players[1].river = []
  g.players[1].melds = [{kind:'pon',tile:'2m'}]
  g.indicators = []
  assert.equal(unseenCopies(g)['2m'], 0)
})
