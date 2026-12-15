import test from 'node:test'
import assert from 'node:assert/strict'
import fold from '../miniprogram/mahjong/pages/table/fold-discard.js'

// Two legal discards in a synthetic four-meld hand. No private opponent data.
function table(held, drawn) {
  const players=Array.from({length:4},()=>({melds:[],river:[]}))
  players[0].hand=[held,drawn]
  players[0].melds=sets('3s','5s','7p','4m')
  for (const p of players.slice(1))
    Object.defineProperty(p,'hand',{get(){throw Error('不能读取他家暗手')}})
  return {players,drawn,phase:'turn',actor:0,wallCount:32,indicators:['3m']}
}
const sets=(...tiles)=>tiles.map(tile=>({kind:'pon',tile}))
function discard(g) {
  const hand=g.players[0].hand
  return hand[fold.foldDiscardIndex(g,hand.map(tile=>({tile})))]
}

test('一人立直、另一家三副同门带字，优先舍立直后已见的异门牌，不优先摸切风牌',()=>{
  const g=table('8m','north')
  const [me,a,b,c]=g.players
  a.river=['north','7m','7m','7m','6m','6m','9m','9m']
  b.melds=sets('3p','6p','red')
  Object.assign(c,{riichi:true,riichiRiverIndex:0,river:['east','8m']})
  assert.equal(discard(g),'8m')
  me.river.push('north')
  a.river.push('6m','9m')
  c.river.push('8m')
  assert.equal(discard(g),'8m')
})

test('同样出现过的字牌，须分清立直之前和之后，未立直时仍沿用同分摸切',()=>{
  const g=table('south','north')
  const other=g.players[1]
  other.river=['north','2m','south']
  assert.equal(discard(g),'north')
  Object.assign(other,{riichi:true,riichiRiverIndex:1})
  assert.equal(discard(g),'south')
  other.riichiRiverIndex=2
  assert.equal(discard(g),'north')
})

test('同样只剩一张未见，明刻同门集中时多防字牌，混合花色不加权',()=>{
  const g=table('8m','north')
  g.players[1].river=['north','north','8m','8m','7m','7m','7m','7m']
  g.players[2].melds=sets('3p','6s','red')
  assert.equal(discard(g),'north')
  g.players[2].melds=sets('3p','6p','red')
  assert.equal(discard(g),'8m')
})

test('九张落地后，白板可供第四副形成六番听口；余墙不准碰或未见不足时不再计入',()=>{
  const g=table('north','white')
  g.players[1].river=['white','north']
  g.players[2].melds=sets('3p','6s','green')
  assert.equal(discard(g),'north')
  g.wallCount=4
  assert.equal(discard(g),'white')
  g.wallCount=32
  g.players[0].river.push('white','north')
  assert.equal(discard(g),'white')
})
