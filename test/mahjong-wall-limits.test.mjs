import test from 'node:test'
import assert from 'node:assert/strict'
import game from '../miniprogram/mahjong/engine/table.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'

function turn(left,hand) {
  const g=game.newRound()
  const cards=tiles.parseCompactTiles(hand)
  Object.assign(g,{phase:'turn',turn:0,dealer:0,dice:[2,4],indicators:['south'],discards:8,firstDiscard:false,
    drawn:cards.at(-1),wall:['east','west','green','white','6p'].slice(0,left)})
  g.players[0].hand=cards
  for (const p of g.players.slice(1)) p.hand=['2s']
  return g
}

for (const left of [4,3]) for (const kind of ['riichi','openRiichi']) {
  test(`摸四筒后剩 ${left} 张，打四筒听七万，${kind} 按摸后余量判定`,()=>{
    const g=turn(left,'12389m 11789s FFF')
    g.indicators=['4m','8m']
    g.turn=3
    g.drawn='north'
    g.players[3].hand.push(g.drawn)
    g.wall.unshift('4p')
    game.takeTurn(g,{kind:'discard',tile:'north'})
    assert.equal(g.turn,0)
    assert.equal(g.drawn,'4p')
    assert.equal(g.wall.length,left)
    const declare=()=>game.takeTurn(g,{kind,tile:'4p'})
    if (left===4) {
      assert.deepEqual(game.turnOptions(g),[{kind:'riichi',tile:'4p'}])
      declare()
      assert.equal(g.players[0].riichi,true)
      assert.equal(!!g.players[0].openHand,kind==='openRiichi')
      assert.equal(g.players[0].river.at(-1),'4p')
    } else {
      assert.deepEqual(game.turnOptions(g),[])
      assert.throws(declare,/当前不可执行该操作/)
      assert.equal(g.players[0].riichi,false)
      assert.equal(g.players[0].hand.at(-1),'4p')
    }
  })
}

for (const left of [5,4,3,2,1,0]) test('牌山剩 '+left+' 张时的立直、碰、三种杠及胡牌',()=>{
  const g=turn(left,'123678m 123p 234s EE')
  assert.equal(game.turnOptions(g).some(o=>o.kind==='riichi' && o.tile==='4s'),left>=4)
  if (left>=4) game.takeTurn(g,{kind:'riichi',tile:'4s'})
  else assert.throws(()=>game.takeTurn(g,{kind:'riichi',tile:'4s'}))

  for (const kind of ['concealedKan','addedKan']) {
    const k=turn(left,kind==='concealedKan'?'1111m 234567p 678s E':'1m 234567p 678s E')
    if (kind==='addedKan') k.players[0].melds=[{kind:'pon',tile:'1m'}]
    assert.equal(game.turnOptions(k).some(o=>o.kind===kind && o.tile==='1m'),left>=2)
    if (left>=2) {
      game.takeTurn(k,{kind,tile:'1m'})
      assert.equal(k.players[0].melds.at(-1).kind,kind)
      assert.equal(k.wall.length,left-2)
    } else assert.throws(()=>game.takeTurn(k,{kind,tile:'1m'}))
  }
  const r=turn(left,'123456m 345p 789s EN')
  r.players[1].hand=['north','north','north']
  r.players[2].hand=tiles.parseCompactTiles('1122m 3344p 5566s N')
  game.takeTurn(r,{kind:'discard',tile:'north'})
  const options=r.pending.seats.find(s=>s.seat===1)?.options || []
  assert.equal(options.includes('pon'),left>4)
  assert.equal(options.includes('openKan'),left>=2)
  if (game.actor(r)===1) game.respond(r,'pass')
  game.respond(r,'win')
  assert.equal(r.results[0].source,0)
  assert.deepEqual(r.results[0].result.bonuses.filter(b=>b.code==='haitei'),[])
  const w=turn(left,'1122m 3344p 5566s EE')
  w.players[0].riichi=true  // 翻额外宝牌会消耗余牌，海捞须按摸牌时判定。
  game.takeTurn(w,{kind:'win'})
  assert.equal(w.results[0].source,null)
  const seaBonus=w.results[0].result.bonuses.filter(b=>b.code==='haitei').map(b=>b.fan)
  assert.deepEqual(seaBonus,left<4 ? [2] : [])
})

test('升级前已排队的碰杠也按当前余牌重新检查',()=>{
  const g=turn(5,'123456m 345p 789s EN')
  g.players[1].hand=['north','north','north']
  game.takeTurn(g,{kind:'discard',tile:'north'})
  g.wall=g.wall.slice(0,1)
  for (const kind of ['pon','openKan']) assert.throws(()=>game.respond(g,kind))
  game.autoStep(g)
  assert.deepEqual(g.players[1].melds,[])
  assert.equal(g.phase,'turn')
})

test('最后两张先翻杠指示牌再补摸，暗杠者仍可杠上开花',()=>{
  const g=turn(2,'1111m 234567789m E')
  game.takeTurn(g,{kind:'concealedKan',tile:'1m'})
  assert.deepEqual(g.indicators,['south','west'])
  assert.equal(g.drawn,'east')
  assert.equal(g.wall.length,0)
  assert.equal(game.actor(g),0)
  game.takeTurn(g,{kind:'win'})
  assert.equal(g.results[0].source,null)
  assert.ok(g.results[0].result.bonuses.some(b=>b.code==='rinshan'))
})

test('剩两张可接弃牌明杠，补摸后正常打牌再流局',()=>{
  const g=turn(2,'123456m 345p 789s EN')
  g.players[1].hand=tiles.parseCompactTiles('123m 456p 789s WNNN')
  game.takeTurn(g,{kind:'discard',tile:'north'})
  assert.throws(()=>game.respond(g,'pon'))
  game.respond(g,'openKan')
  assert.deepEqual(g.players[1].melds,[{tile:'north',kind:'openKan',from:0}])
  assert.deepEqual(g.indicators,['south','west'])
  assert.equal(g.drawn,'east')
  assert.equal(game.actor(g),1)
  game.takeTurn(g,{kind:'discard',tile:'east'})
  assert.equal(g.phase,'ended')
  assert.equal(g.event.text,'流局')
})
