import test from 'node:test'
import assert from 'node:assert/strict'
import game from '../miniprogram/mahjong/engine/table.js'
import bills from '../miniprogram/mahjong/pages/table/round-bills.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'

test('买码跟随整桌上一局：连庄加二，换庄减二，默认最低二十', () => {
  let round = game.newRound()
  const counts = [round.dealerMaCount]
  const initial = round.dealer
  for (const offset of [0, 0, 1, 1, 2, 3, 0]) {
    round.nextDealer = (initial + offset) % 4
    round = game.newRound(round)
    counts.push(round.dealerMaCount)
  }
  assert.deepEqual(counts, [20, 22, 24, 22, 24, 22, 20, 20])
})

test('首把用房主选的最低码量，连庄加二，换庄减二并保底', () => {
  for (const floor of [0, 3, 10, 136]) {
    let round = game.newRound(null, floor)
    assert.equal(round.dealerMaCount, floor)
    for (const [offset, expected] of [[0, floor + 2], [1, floor], [1, floor]]) {
      round.nextDealer = (round.dealer + offset) % 4
      round = game.newRound(round, floor)
      assert.equal(round.dealerMaCount, expected)
    }
  }
})

test('旧房的下一局从六码开始，新房之间独立', () => {
  const old = game.newRound()
  delete old.minDealerMa
  delete old.dealerMaCount
  assert.equal(game.newRound(old).dealerMaCount, 6)
  assert.equal(game.newRound().dealerMaCount, 20)
})

const {parseCompactTiles} = tiles
function ready(wall) {
  const g = game.newRound(null, 6)
  game.exchange(g, game.suggestExchange(g.players[0].hand))
  Object.assign(g, {dealer:3, nextDealer:3, turn:0, discards:8, firstDiscard:false, indicators:['9m'], wall:wall.slice(), drawn:'east'})
  g.players[0].hand = parseCompactTiles('1122m 3344p 5566s EE')
  return g
}

function checkMaLabels(g) {
  const seats = bills.roundBills({...g, names:['甲','乙','丙','丁']})
  const values = g.dealerMa.cards.map(card => seats[card.seat].dealerNetPerMa)
  assert.equal(values.reduce((sum, n) => sum + n, 0), g.dealerMa.delta[g.dealer])
  return values
}

test('庄家点炮给下家，重复中下家的码都为零，中庄的码跟付', () => {
  const g = ready(['2m','6s','east','west','north','red','9m'])
  g.dealer = 0
  g.players[0].hand = parseCompactTiles('345678m 456p 789s WE')
  g.players[1].hand = parseCompactTiles('1122m 3344p 5566s E')
  game.takeTurn(g, {kind:'discard',tile:'east'})
  while (g.pending) game.respond(g, game.actor(g) === 1 ? 'win' : 'pass')
  const unit = g.results[0].result.pointsPerPayer
  assert.deepEqual(checkMaLabels(g), [0,0,-unit,0,0,-unit])
})

for (const [description, dealer, winners, expected] of [
  ['庄打七万，下家单胡换庄',0,[1],1],
  ['闲家放炮，另一闲家单胡上庄',3,[2],2],
  ['庄家单胡连庄',1,[1],1],
  ['两闲家双响，放炮者上庄',3,[1,2],0],
  ['庄家放炮给两闲家，庄家连庄',0,[1,2],0],
  ['双响中有庄家，庄家连庄',2,[1,2],2],
  ['庄家放炮三响，庄家连庄',0,[1,2,3],0],
  ['闲家放炮三响，胡牌的庄家连庄',3,[1,2,3],3],
]) test(description, () => {
  const g = ready(['east','south','west','north','red','green','white','8m','9s'])
  Object.assign(g, {dealer, round:3, dealerMaCount:8, drawn:'7m'})
  const hands = ['89m 789p 789s EESSN 7m','112233p 445566s 7m','112233s 445566m 7m','112233m 445566p 7m']
  g.players.forEach((p, seat) => {p.hand = parseCompactTiles(hands[seat])})
  game.takeTurn(g, {kind:'discard',tile:'7m'})
  while (g.pending) game.respond(g, winners.includes(game.actor(g)) ? 'win' : 'pass')
  assert.deepEqual(g.results.map(r => r.seat), winners)
  assert.equal(g.nextDealer, expected)
  // 已经结算、尚未开下一局的旧房间可能存着旧版选出的庄家。
  const next = game.newRound({...JSON.parse(JSON.stringify(g)),nextDealer:0})
  assert.equal(next.round, 4)
  assert.equal(next.dealer, expected)
  assert.equal(next.turn, expected)
  assert.equal(next.players[expected].hand.length, 14)
  assert.equal(next.dealerMaCount, expected === dealer ? 10 : 6)
})

test('三门数牌和七种字牌都从当局庄位起算，码牌从剩余牌山取', () => {
  const g = ready([...tiles.TILE_IDS,'white','west'])
  g.dealerMaCount = 34
  game.takeTurn(g,{kind:'win'})
  const groups = [
    '159m 159p 159s EC','26m 26p 26s SF','37m 37p 37s WP','48m 48p 48s N',
  ].map(parseCompactTiles)
  for (let offset=0;offset<4;offset++) {
    const matched=g.dealerMa.cards.filter(c=>c.seat===(3+offset)%4).map(c=>c.tile)
    assert.deepEqual(matched.sort(),groups[offset].sort())
  }
  assert.deepEqual(g.wall,['white','west'])
  assert.equal(g.dealerMa.fresh,false)
})

test('自摸每笔跟基础分：庄家与自己不重复收付，四家总分守恒', () => {
  const g=ready(['2m','2s','3m','4s','east','red'])
  game.takeTurn(g,{kind:'win'})
  const unit=g.results[0].result.pointsPerPayer
  assert.deepEqual(g.dealerMa.delta,[4,-2,-2,0].map(n=>n*unit))
  assert.deepEqual(g.players.map(p=>p.score),[7,-3,-3,-1].map(n=>n*unit))
  assert.deepEqual(g.wall,[])
  assert.equal(g.dealerMa.fresh,false)
})

test('余牌不足则整批从新牌翻，原牌山不动；超过一副也会买足', () => {
  const g=ready(['red','red','red'])
  g.dealerMaCount=138
  game.takeTurn(g,{kind:'win'})
  assert.deepEqual(g.wall,['red','red','red'])
  assert.equal(g.dealerMa.fresh,true)
  assert.equal(g.dealerMa.cards.length,138)
  const first=g.dealerMa.cards.slice(0,136)
  for(const t of tiles.TILE_IDS) assert.equal(first.filter(c=>c.tile===t).length,4)
})

test('一炮多响共翻一批，逐笔向实际收付双方结算', () => {
  const g=ready(['east','east','north','north','south','west','9m'])
  g.players[0].hand=parseCompactTiles('345678m 456p 789s WE')
  g.players[1].hand=parseCompactTiles('1122m 3344p 5566s E')
  g.players[2].hand=parseCompactTiles('123456m 123p 123s E')
  g.players[3].hand=parseCompactTiles('23467m 23458p 457s')
  game.takeTurn(g,{kind:'discard',tile:'east'})
  while (g.phase==='response') game.respond(g,'win')
  const [a,b]=g.results.map(r=>r.result.pointsPerPayer)
  assert.ok(a>0 && b>0)
  assert.deepEqual(g.dealerMa.delta,[-a-2*b,a,b,b])
  assert.deepEqual(g.wall,['9m'])
  assert.equal(g.players.reduce((sum,p)=>sum+p.score,0),0)
})

test('轮到哪家坐庄，哪家就是东；四种庄位逐张验码', () => {
  for (let dealer = 0; dealer < 4; dealer++) {
    const g = ready(['east','south','west','north','red','green','white','9s'])
    g.dealer = dealer
    g.dealerMaCount = 8
    game.takeTurn(g,{kind:'win'})
    checkMaLabels(g)
    assert.deepEqual(g.dealerMa.cards.map(c=>c.seat), [0,1,2,3,0,1,2,0].map(offset=>(dealer+offset)%4))
  }
})

function kongRound(kind) {
  const g = ready(['2m','2p','3m','4p','east','red','north','9s'])
  g.players[0].hand = parseCompactTiles('123467m 23458p 457s')
  g.players[1].hand = parseCompactTiles(kind==='addedKan' ? '1m 23458p 45789s'
    : kind==='openKan' ? '111m 23458p 45789s' : '1111m 23458p 45789s')
  if (kind==='addedKan') g.players[1].melds.push({kind:'pon',tile:'1m'})
  g.players[2].hand = parseCompactTiles('46789m 23458p 457s')
  g.players[3].hand = parseCompactTiles('2456m 23458p 3457s')
  g.turn = kind==='openKan' ? 0 : 1
  g.drawn = '1m'
  game.takeTurn(g,{kind:kind==='openKan'?'discard':kind,tile:'1m'})
  while (g.pending) {
    game.respond(g, game.actor(g)===1 && kind==='openKan' ? 'openKan' : 'pass')
  }
  return g
}
for (const [kind,base,extra] of [
  ['openKan',[-3,3,0,0],[-3,6,0,-3]],
  ['addedKan',[-1,3,-1,-1],[-1,5,-1,-3]],
  ['concealedKan',[-2,6,-2,-2],[-2,10,-2,-6]],
]) test(kind+' 成杠只记账，胡牌统一结算，翻码同时跟收款人和每个付款人',()=>{
  const g=kongRound(kind)
  assert.deepEqual(g.players.map(p=>p.score),g.openingScores)
  assert.equal(g.kongPayments.length,1)
  assert.equal(g.kongPayments[0].kind,kind)
  g.turn=0
  g.players[0].hand=parseCompactTiles('1122m 3344p 5566s EE')
  g.drawn='east'
  g.rinshan=false
  game.takeTurn(g,{kind:'win'})
  const unit=g.results[0].result.pointsPerPayer
  checkMaLabels(g)
  assert.deepEqual(g.dealerMa.kongDelta,extra)
  assert.deepEqual(g.players.map(p=>p.score),[7,-3,-3,-1].map((n,i)=>n*unit+base[i]+extra[i]))
  assert.deepEqual(game.newRound(g).kongPayments,[])
})

test('抢公杠胡只算胡分，这笔杠没有成杠收付',()=>{
  const g=ready(['east','south','west','north','red','green','white'])
  g.players[1].hand=parseCompactTiles('1122m 3344p 5566s E')
  g.players[0].melds=[{kind:'pon',tile:'east'}]
  g.players[0].hand=parseCompactTiles('345678m 456p WE')
  game.takeTurn(g,{kind:'addedKan',tile:'east'})
  while(g.pending) game.respond(g,game.actor(g)===1?'win':'pass')
  assert.equal(g.results.length,1)
  assert.deepEqual(g.kongPayments,[])
  assert.deepEqual(g.dealerMa.kongDelta,[0,0,0,0])
})

test('同一笔明杠在一炮双响时只跟一次',()=>{
  const g=kongRound('openKan')
  g.turn=0
  g.players[0].hand=parseCompactTiles('345678m 456p 789s WE')
  g.players[1].hand=parseCompactTiles('123m 123p 123s E')
  g.players[2].hand=parseCompactTiles('123456m 123p 123s E')
  g.players[3].hand=parseCompactTiles('23467m 23458p 457s')
  game.takeTurn(g,{kind:'discard',tile:'east'})
  while(g.phase==='response') game.respond(g,'win')
  assert.equal(g.results.length,2)
  assert.equal(g.dealerMa.cards.length,6)
  checkMaLabels(g)
  assert.deepEqual(g.dealerMa.kongDelta,[-3,6,0,-3])
})

for (const kind of ['openKan','addedKan','concealedKan']) test(kind+' 流局不收杠分，下一局继承开局前的分数',()=>{
  const g=kongRound(kind)
  const opening=[12,-6,9,-15]
  g.openingScores=opening.slice()
  g.players.forEach((player,seat)=>{player.score+=opening[seat]})
  assert.deepEqual(g.players.map(p=>p.score),opening)
  g.wall=[]
  g.players[g.turn].hand=['white']
  game.takeTurn(g,{kind:'discard',tile:'white'})
  while(g.pending) game.respond(g,'pass')
  assert.equal(g.phase,'ended')
  assert.ok(!g.dealerMa)
  assert.deepEqual(g.kongPayments,[])
  assert.deepEqual(g.players.map(p=>p.score),opening)
  const next=game.newRound(g)
  assert.deepEqual(next.openingScores,opening)
  assert.equal(next.dealer,g.dealer)
})

test('立直放炮在和牌与过胡比较中加两番，买码跟随实际胡分', () => {
  const ma = ['west','north','3p','white','9s','2m','1m','2p']
  for (const declared of [false, true]) {
    const g = ready([...ma, '5s'])
    Object.assign(g, {dealer:2, dealerMaCount:8, dice:[1,4], indicators:['2s'], drawn:'1m'})
    g.players[0].hand = parseCompactTiles('123m 345p 567s 789s EE')
    g.players[0].riichi = declared
    g.players[1].hand = parseCompactTiles('2344678m')
    g.players[1].melds = [{kind:'pon',tile:'6m'}, {kind:'pon',tile:'3s'}]
    g.players[1].missedFan = declared ? 3 : 0
    g.players[2].hand = g.players[3].hand = ['east']
    game.takeTurn(g, {kind:'discard', tile:'1m'})
    const offer = g.pending?.seats.find(s => s.seat === 1)
    assert.ok(offer?.options.includes('win'))
    assert.equal(offer.fan, declared ? 5 : 3)
    game.respond(g, 'win')
    const {result, extra} = g.results[0]
    assert.deepEqual(result.bonuses.map(b => [b.label,b.fan]), declared ? [['立直放炮',2]] : [])
    assert.deepEqual(extra, declared ? ['5s'] : [])
    assert.equal(result.totalFan, declared ? 5 : 3)
    assert.equal(result.pointsPerPayer, declared ? 10 : 6)
    assert.deepEqual(g.dealerMa.delta, declared ? [-10,30,-20,0] : [-6,18,-12,0])
    assert.deepEqual(g.players.map(p => p.score), declared ? [-20,40,-20,0] : [-12,24,-12,0])
  }
})

test('第5局八番自摸：仅立直付款者加两番，庄码按对应付款者的份额结算', () => {
  // 座次为本人、下家（庄）、对家、上家。22 张码分别中四席 4、6、3、9 次。
  const wall = parseCompactTiles('4444m 111m 111p 222p 333m 333p 333s')
  for (const twoDeclared of [false,true]) {
    const g = ready(wall)
    Object.assign(g,{turn:3,dealer:1,dealerMaCount:22,indicators:['south'],drawn:'west'})
    g.players[3].hand = parseCompactTiles('555999p WW')
    g.players[3].melds = [{kind:'pon',tile:'3p'},{kind:'pon',tile:'green'}]
    g.players[1].riichi = true
    g.players[2].riichi = twoDeclared
    game.takeTurn(g,{kind:'win'})
    const w = g.results[0]
    assert.equal(w.result.totalFan,8)
    assert.equal(w.result.totalIncome,twoDeclared ? 56 : 52)
    assert.deepEqual(g.dealerMa.delta,twoDeclared ? [-144,80,-180,244] : [-144,56,-144,232])
    assert.deepEqual(g.players.map(p=>p.score),twoDeclared ? [-160,60,-200,300] : [-160,36,-160,284])
    const names=['甲','乙','丙','丁']
    assert.match(bills.winPaymentLabel(w,names),/乙.*20 分/)
    assert.ok(bills.roundBills({...g,names}).every(b=>b.peers && !b.summary.includes('其他已记分')))
    checkMaLabels(g)
  }
})
