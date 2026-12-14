import test from 'node:test'
import assert from 'node:assert/strict'
import game from '../miniprogram/mahjong/engine/table.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'
import bills from '../miniprogram/mahjong/pages/table/round-bills.js'

const required=tiles.TERMINAL_HONOR_INDICES.map(i=>tiles.TILE_IDS[i])
const sevenPairs=tiles.parseCompactTiles('223344m 5566p 7788s')
const mixed=tiles.parseCompactTiles('123456m 234p 589s E')
function ready() {
  const g=game.newRound(null,6)
  Object.assign(g,{phase:'turn',dealer:1,turn:0,drawn:'8s',discards:8,firstDiscard:false,dice:[2,4],indicators:['white'],
    wall:['2m','6s','south','green','2p','6m'],names:['甲','乙','丙','丁']})
  g.players.forEach((p,i)=>{p.hand=[sevenPairs,required,mixed,mixed][i].slice()})
  return g
}
test('国士十三面听庄家免自摸胡分，跟其他实际付款闲家的独立码分照付',()=>{
  const g=ready()
  game.takeTurn(g,{kind:'win'})
  const w=g.results[0], unit=w.result.pointsPerPayer
  assert.deepEqual(w.payers,[2,3])
  assert.equal(w.result.totalIncome,2*unit)
  assert.equal(g.players[1].score,-6*unit)
  const accounts=bills.roundBills(g)
  assert.match(accounts[1].summary,new RegExp('买码 -'+6*unit+'　合计'))
  assert.equal(accounts[2].dealerNetPerMa,-unit)
  assert.equal(accounts[1].dealerNetPerMa,0)
})
test('国士单听放炮仍能胡，零人付款，胡分与跟胡的码分均为零，原杠账照结',()=>{
  const g=ready()
  g.turn=1
  g.players[0].hand=sevenPairs.slice(0,-1)
  g.players[1].hand=required.slice(1).concat('east','8s')
  g.kongPayments=[{kind:'openKan',to:2,payers:[1],amount:3}]
  delete g.deferKongs // 旧局已记过这笔，胡牌时不得再扣。
  g.players[2].score=3;g.players[1].score=-3
  game.takeTurn(g,{kind:'discard',tile:'8s'})
  while(g.pending) game.respond(g,game.actor(g)===0?'win':'pass')
  assert.equal(g.phase,'ended')
  assert.deepEqual(g.results[0].payers,[])
  assert.equal(g.results[0].source,1)
  assert.equal(g.results[0].result.totalIncome,0)
  assert.equal(g.results[0].result.payerCount,0)
  assert.deepEqual(g.dealerMa.delta,g.dealerMa.kongDelta)
  assert.ok(bills.roundBills(g).every(a=>!a.summary.includes('其他已记分')))
})
test('离国士听牌还差一步时正常付款，两个国士听牌座位各自免付',()=>{
  const g=ready()
  g.players[2].hand=required.slice(1).concat('south')
  g.players[3].hand=required.slice(1).concat('2s')
  game.takeTurn(g,{kind:'win'})
  assert.deepEqual(g.results[0].payers,[3])
  assert.equal(g.results[0].result.totalIncome,g.results[0].result.pointsPerPayer)
})

test('结算文字按实付者列账，旧回放仍使用当时的付分规则',()=>{
  const names=['甲','乙','丙','丁']
  const ron={seat:1,source:3,result:{pointsPerPayer:18}}
  assert.match(bills.winPaymentLabel({...ron,payers:[]},names),/丁国士听牌免付，胡牌实收 0 分/)
  assert.equal(bills.winPaymentLabel(ron,names),'丁付18 分')
  const tsumo={...ron,source:null,payers:[0,3]}
  assert.equal(bills.winPaymentLabel(tsumo,names),'甲、丁各付18 分，丙国士听牌免付')
})

test('国士宣胡后暂停付款，重掷两颗，恢复对局后仍用同一结果结算',t=>{
  const g=ready()
  g.drawn='east'
  g.players[0].hand=required.concat('east')
  g.dice=[6,6]
  game.takeTurn(g,{kind:'win'})
  assert.equal(g.phase,'kokushiRoll')
  assert.equal(game.actor(g),0)
  assert.deepEqual(g.results,[])
  assert.ok(g.players.every(p=>p.score===0))
  const rng=t.mock.method(Math,'random',()=>0.01)
  rng.mock.mockImplementationOnce(()=>0.55,1)
  game.rollKokushi(g)
  assert.equal(rng.mock.callCount(),2)
  assert.deepEqual(g.dice,[6,6])
  assert.throws(()=>game.rollKokushi(g))
  const saved=JSON.parse(JSON.stringify(g))
  game.advanceKokushi(saved)
  assert.equal(saved.phase,'ended')
  const win=saved.results[0]
  assert.deepEqual(win.kokushiDice,[1,4])
  assert.equal(win.result.qualifications.find(q=>q.code==='kokushi').fan,17)
  assert.throws(()=>game.advanceKokushi(saved))
})

test('抢暗杠两家国士按响应顺序各摇一次，保留抢杠加番和包牌人',t=>{
  const g=ready()
  g.phase='rob'
  g.pending={source:3,tile:'east',kind:'concealedKan',seats:[0,1].map(seat=>({seat,options:['win']})),answers:[]}
  g.players[3].hand=Array(4).fill('east')
  for (const seat of [0,1]) g.players[seat].hand=required.filter(t=>t!=='east').concat('south')
  game.respond(g,'win')
  game.respond(g,'win')
  assert.equal(game.actor(g),0)
  t.mock.method(Math,'random',()=>0.5)
  game.autoStep(g)
  game.autoStep(g)
  assert.equal(game.actor(g),1)
  assert.deepEqual(g.results,[])
  Math.random.mock.mockImplementation(()=>0)
  game.rollKokushi(g)
  game.advanceKokushi(g)
  assert.deepEqual(g.results.map(w=>w.kokushiDice),[[4,4],[1,1]])
  assert.deepEqual(g.results.map(w=>w.result.qualifications.find(q=>q.code==='kokushi').fan),[17,14])
  assert.ok(g.results.every(w=>w.liability.payer===3 && w.result.bonuses.some(b=>b.code==='robbing-kan')))
})

test('点明杠后听国士：免三分、跟杠码和随后的杠爆包付', () => {
  const g = ready()
  g.turn = 1
  g.players[1].hand = required.concat('4m')
  g.players[0].hand = tiles.parseCompactTiles('444m 123567789m E')
  g.drawn = '4m'
  g.wall.push('east', '8m')
  game.takeTurn(g, {kind:'discard', tile:'4m'})
  while (g.pending) game.respond(g, game.actor(g) === 0 ? 'openKan' : 'pass')
  assert.equal(g.players[0].melds[0].from,1)
  assert.deepEqual(g.kongPayments[0], {kind:'openKan', to:0, payers:[], amount:3})
  assert.deepEqual(g.players.map(p => p.score), [0,0,0,0])
  game.takeTurn(g, {kind:'win'})
  assert.equal(g.results[0].liability.payer, 1)
  assert.deepEqual(g.results[0].payers, [])
  assert.deepEqual(g.dealerMa.kongDelta, [0,0,0,0])
  assert.deepEqual(g.players.map(p => p.score), [0,0,0,0])
})

for (const kind of ['concealedKan', 'addedKan']) {
  test(kind + '按成杠时的国士听牌免付，普通付款家仍付一份', () => {
    const g = ready()
    g.players[0].melds = kind === 'addedKan' ? [{kind:'pon', tile:'4m'}] : []
    g.players[0].hand = tiles.parseCompactTiles(kind === 'addedKan'
      ? '4m 123567789m E' : '4444m 123567789m E')
    g.players[2].hand = required.slice(1).concat('east')
    g.drawn = '4m'
    g.wall.push('east', '8m')
    game.takeTurn(g, {kind, tile:'4m'})
    while (g.pending) game.respond(g, 'pass')
    const amount = kind === 'addedKan' ? 1 : 2
    assert.deepEqual(g.kongPayments[0].payers, [3])
    assert.equal(g.kongPayments[0].amount, amount)
    assert.deepEqual(g.players.map(p => p.score), [0,0,0,0])
    game.takeTurn(g, {kind:'win'})
    assert.equal(g.results[0].payers.includes(1), false)
    assert.equal(g.results[0].payers.includes(2), false)
    assert.deepEqual(g.kongPayments[0].payers, [3])
  })
}
