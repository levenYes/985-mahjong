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
