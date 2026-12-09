import test from 'node:test'
import assert from 'node:assert/strict'
import game from '../miniprogram/mahjong/engine/table.js'
import bills from '../miniprogram/mahjong/pages/table/round-bills.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'

function board() {
  const g = game.newRound()
  Object.assign(g,{dealer:2,turn:1,phase:'turn',discards:9,dice:[2,4],indicators:['south'],
    wall:['4m','3m','2m','8p','9m','7m','2s','9s'],dealerMaCount:3})
  for (const p of g.players) p.hand=['8s']
  return g
}
function answer(g,seat,kind) {
  while(g.pending) game.respond(g,game.actor(g)===seat && game.responseOptions(g).includes(kind) ? kind : 'pass')
}
function fourth(g,kind,high) {
  const p=g.players[0]
  p.melds=(high?['2m','3m','east']:['2s','3m','east']).map(tile=>({tile,kind:'pon'}))
  p.hand=kind==='pon'?['4m','4m','5m','7p']:['4m','4m','4m','5m']
  g.players[1].hand=['8p','4m']
  g.drawn='4m'
  game.takeTurn(g,{kind:'discard',tile:'4m'})
  answer(g,0,kind)
  if(kind==='pon') {game.takeTurn(g,{kind:'discard',tile:'7p'});answer(g,-1,'pass')}
}
function laterWin(g) {
  g.turn=0;g.phase='turn';g.drawn='5m';g.rinshan=false
  g.players[0].hand=['5m','5m']
  game.takeTurn(g,{kind:'win'})
  return g.results[0]
}

test('第四副碰锁定翻新指示前的番数，新宝牌不能事后追包',()=>{
  for(const high of [true,false]){
    const g=board();fourth(g,'pon',high)
    g.indicators.push('3m')
    const r=laterWin(g)
    assert.equal(r.liability?.payer,high?1:undefined)
    assert.deepEqual(r.payers,high?[1]:[1,2,3])
  }
})
test('第四副明杠：新杠宝不能跨过六番门槛，过了补牌回合依然按原门槛',()=>{
  for(const high of [true,false]){
    const g=board();g.wall.push('3m');fourth(g,'openKan',high)
    game.takeTurn(g,{kind:'discard',tile:g.drawn});answer(g,-1,'pass')
    assert.equal(laterWin(g).liability?.payer,high?1:undefined)
  }
})
test('第四副满六番且一筒用尽，换听六筒仍包，换听七条不足六番由三家分付',()=>{
  for (const kind of ['pon','openKan']) {
    const g=board(), player=g.players[0]
    g.wall=['6s','8p','9m','7m','2s','9s']
    player.melds=['1p','2p','3p'].map(tile=>({kind:'pon',tile}))
    player.hand=kind==='pon'?['1p','4p','4p','7p']:['1p','4p','4p','4p']
    g.players[1].hand=['4p']
    game.takeTurn(g,{kind:'discard',tile:'4p'})
    answer(g,0,kind)
    game.takeTurn(g,{kind:'discard',tile:kind==='pon'?'7p':g.drawn})
    answer(g,-1,'pass')
    assert.deepEqual(player.hand,['1p'])
    assert.equal(player.fourthSetPayer,1)
    for (const [tile,payers] of [['6p',[1]], ['7s',[1,2,3]]]) {
      const win=finishHonorWin(structuredClone(g),[tile,tile],tile)
      assert.deepEqual(win.payers,payers)
      assert.deepEqual(win.liability,tile==='6p'?{payer:1,reason:'fourthSet'}:undefined)
      assert.equal(win.result.totalIncome,3*win.result.pointsPerPayer)
    }
  }
})
for (const kind of ['pon','openKan']) {
  test('第四副冻结每种听口，只计算成副时四副中的宝牌：'+kind,()=>{
    const g=board(), p=g.players[0]
    g.indicators=['2s','2s']
    p.melds=['1p','2p','5p'].map(tile=>({kind:'pon',tile}))
    p.hand=kind==='pon'?['8p','8p','3s','west']:['8p','8p','8p','3s']
    g.players[1].hand=['8p','9s'];g.drawn='8p'
    // 明杠新翻七筒，使八筒刻子增番。冻结时这张指示牌尚未翻开。
    g.wall.push('west','7p')
    game.takeTurn(g,{kind:'discard',tile:'8p'});answer(g,0,kind)
    assert.equal(p.fourthSetPayer,1)
    assert.ok(p.fourthSetWaits.includes('east'))
    assert.ok(p.fourthSetWaits.includes('6p'))
    assert.ok(!p.fourthSetWaits.includes('3s'))
    game.takeTurn(g,{kind:'discard',tile:'west'});answer(g,-1,'pass')
    if(kind==='pon')g.indicators.push('7p')
    for(const [tile,payers] of [['6p',[1]],['east',[1]],['3s',[1,2,3]]]){
      const w=finishHonorWin(JSON.parse(JSON.stringify(g)),[tile,tile],tile)
      assert.ok(w.result.totalFan>=6)
      assert.deepEqual(w.payers,payers)
    }
  })
}
test('包牌三份与逐张码：八分一份，胡家收56、码主收24、包家付80',()=>{
  const gameView={dealer:2,names:['胡家','包家','码主','另一家'],openingScores:[0,0,0,0],
    players:[56,-80,24,0].map(score=>({score})),kongPayments:[],
    results:[{seat:0,source:null,payers:[1],liability:{payer:1,reason:'rinshan'},result:{pointsPerPayer:8,totalIncome:24}}],
    dealerMa:{cards:[{seat:1},{seat:0},{seat:3}],delta:[32,-56,24,0]}}
  const report=bills.roundBills(gameView)
  assert.match(report[0].summary,/胡牌 \+24.*买码 \+32.*合计 \+56/)
  assert.match(report[1].peers,/向胡家净付 56 分.*向码主净付 24 分/)
  assert.match(bills.winPaymentLabel(gameView.results[0],gameView.names),/包家.*三份.*24/)
})
test('抢加杠按点胡计番，包三份；同一张牌普通点胡仍付一份',()=>{
  for(const rob of [false,true]){
    const g=board()
    g.players[0].hand=tiles.parseCompactTiles('12m 123p 123789s EE')
    g.players[1].hand=tiles.parseCompactTiles('345678m 456p WE')
    g.drawn='3m'
    if(rob)g.players[1].melds=[{kind:'pon',tile:'3m'}]
    game.takeTurn(g,{kind:rob?'addedKan':'discard',tile:'3m'})
    answer(g,0,'win')
    const r=g.results[0],unit=r.result.pointsPerPayer
    assert.equal(r.source,1);assert.equal(r.liability?.payer,rob?1:undefined)
    assert.equal(r.result.totalIncome,(rob?3:1)*unit)
    if(rob)assert.deepEqual(g.players.map(p=>p.score),[7,-10,3,0].map(n=>n*unit))
  }
})

test('国士听牌的包家免胡分和本笔包牌码；其他座位不补付',()=>{
  const g=board()
  fourth(g,'pon',true)
  g.players[1].hand=tiles.parseCompactTiles('19m 19p 19s ESWNCFP')
  const r=laterWin(g)
  assert.equal(r.liability.payer,1);assert.deepEqual(r.payers,[])
  assert.deepEqual(g.players.map(p=>p.score),[0,0,0,0])
  assert.deepEqual(g.dealerMa.delta,[0,0,0,0])
})

for(const chain of ['direct','concealedKan','addedKan'])test('明杠补牌追溯点杠人：'+chain,()=>{
  const g=board(),p=g.players[0]
  const calls=chain==='addedKan'?[{kind:'pon',tile:'5p'}]:[]
  p.melds=calls
  p.hand=tiles.parseCompactTiles(chain==='addedKan'?'123444m 123s E':
    chain==='concealedKan'?'123444m 555p 123s E':'123444m 345p 123s E')
  g.players[1].hand=['4m','1p'];g.drawn='4m';g.indicators=['3m']
  // Indicators and replacement draws come off the tail in alternating order.
  g.wall.push('east','8m')
  if(chain!=='direct')g.wall.push('5p','8m')
  game.takeTurn(g,{kind:'discard',tile:'4m'});answer(g,0,'openKan')
  if(chain!=='direct'){
    game.takeTurn(g,{kind:chain,tile:'5p'});answer(g,-1,'pass')
  }
  game.takeTurn(g,{kind:'win'})
  const w=g.results[0];assert.deepEqual(w.liability,{payer:1,reason:'rinshan'})
  assert.equal(w.result.totalIncome,w.result.pointsPerPayer*3)
  assert.deepEqual(w.payers,[1])
  assert.equal(g.kongPayments.length,chain==='direct'?1:2)
  assert.equal(g.players.reduce((s,p)=>s+p.score,0),0)
})

for (const kind of ['concealedKan','addedKan']) {
  test('用原手牌接杠后，即使下一次用补牌接杠也不再追溯点杠人：'+kind,()=>{
    const g=board(), p=g.players[0]
    p.melds=kind==='addedKan'?[{kind:'pon',tile:'9m'}]:[]
    p.hand=tiles.parseCompactTiles(kind==='addedKan'?'1112347779m':'1112347779999m')
    g.players[1].hand=['2p','1m']
    g.drawn='1m'
    // 明杠后先补东，手里的九万已经能杠。随后补到的第四张七万可以再杠。
    g.wall.push('east','5p','7m','6p','east','7p')
    game.takeTurn(g,{kind:'discard',tile:'1m'});answer(g,0,'openKan')
    assert.equal(g.drawn,'east')
    game.takeTurn(g,{kind,tile:'9m'});answer(g,-1,'pass')
    assert.equal(g.drawn,'7m')
    game.takeTurn(g,{kind:'concealedKan',tile:'7m'});answer(g,-1,'pass')
    game.takeTurn(g,{kind:'win'})
    const win=g.results[0]
    assert.equal(win.liability,undefined)
    assert.deepEqual(win.payers,[1,2,3])
    assert.deepEqual(win.result.bonuses.filter(b=>b.code==='rinshan').map(b=>b.fan),[2])
    assert.equal(g.kongPayments.length,3)
  })
}

function honorCall(first, second, third, hand, kind='pon', firstKind='pon') {
  const g=board(), p=g.players[0]
  p.melds=[{kind:firstKind,tile:first},{kind:'pon',tile:second}]
  p.hand=[third,third,...(kind==='openKan'?[third]:[]),...hand]
  g.players[1].hand=['1p',third]
  g.drawn=third
  game.takeTurn(g,{kind:'discard',tile:third})
  answer(g,0,kind)
  assert.equal(p.melds.at(-1).tile,third)
  return g
}

function finishHonorWin(g,hand,winTile,self=true) {
  g.phase='turn'
  g.turn=self?0:2
  g.players[0].hand=hand
  g.players[0].missedFan=0
  g.drawn=winTile
  if(self) game.takeTurn(g,{kind:'win'})
  else {
    g.players[2].hand=['2p',winTile]
    game.takeTurn(g,{kind:'discard',tile:winTile})
    answer(g,0,'win')
  }
  return g.results[0]
}

for (const [reason,first,second,third,rest,draw] of [
  ['fourWinds','east','south','west',['north','north','1m','2m','3m'],'3m'],
  ['fourWinds','east','south','west',['north','north','north','3m','3m'],'3m'],
  ['threeDragons','red','green','white',['1m','2m','3m','4p','4p'],'4p'],
]) test('第三种碰牌后的自摸优先包三份 '+reason+' '+rest.join(','),()=>{
  const g=honorCall(first,second,third,rest)
  const saved=JSON.parse(JSON.stringify(g))
  saved.players[0].fourthSetPayer=2
  saved.rinshan=true
  saved.openKanPayer=3
  const win=finishHonorWin(saved,rest,draw)
  assert.deepEqual(win.liability,{reason,payer:1})
  assert.deepEqual(win.payers,[1])
  assert.equal(win.result.totalIncome,3*win.result.pointsPerPayer)
  assert.match(bills.winPaymentLabel(win,['甲','乙','丙','丁']),/乙包付三份/)
})

test('第三种风牌之后普通自摸未成四喜，以及四喜普通点炮',()=>{
  let g=honorCall('east','south','west',['1m','2m','3m','4p','4p'])
  const normal=finishHonorWin(g,['1m','2m','3m','4p','4p'],'4p')
  assert.equal(normal.liability,undefined)
  g=honorCall('east','south','west',['north','north','1m','2m','3m'])
  const ron=finishHonorWin(g,['north','north','1m','2m'],'3m',false)
  assert.equal(ron.liability,undefined)
  assert.deepEqual(ron.payers,[2])
})

test('暗杠风刻不算已碰的风牌，碰后加杠仍算原来的碰',()=>{
  for (const firstKind of ['concealedKan','addedKan']) {
    const rest=['north','north','1m','2m','3m']
    const g=honorCall('east','south','west',rest,'pon',firstKind)
    assert.equal(finishHonorWin(g,rest,'3m').liability?.payer,firstKind==='addedKan'?1:undefined)
  }
})

test('第三种直接明杠也记供牌人，第四种风的供牌人不能覆盖第三种',()=>{
  const g=honorCall('east','south','west',['north','north','5m','2m'],'openKan')
  g.rinshan=false
  g.phase='turn';g.turn=2
  g.players[0].hand=['north','north','5m','2m']
  g.players[2].hand=['1p','north'];g.drawn='north'
  game.takeTurn(g,{kind:'discard',tile:'north'})
  answer(g,0,'pon')
  game.takeTurn(g,{kind:'discard',tile:'2m'});answer(g,-1,'pass')
  assert.equal(g.players[0].fourthSetPayer,2)
  assert.deepEqual(laterWin(g).liability,{payer:1,reason:'fourWinds'})
})

test('结算按实际胡牌逐条解释第四副，兼容缺少冻结记录的旧牌谱',()=>{
  const player={melds:[{},{},{},{tile:'8p',kind:'pon'}],fourthSetReview:{source:1,waits:['6p']}}
  const win={seat:0,source:null,tile:'3s',payers:[1,2,3],result:{totalFan:7,pointsPerPayer:14,totalIncome:42}}
  const g={phase:'ended',names:['东家','南家','西家','北家'],players:[player],results:[win]}
  const note=()=>bills.fourthSetNotes(g,tiles.tileLabel)[0]?.text
  assert.match(note(),/南家供.*最终自摸.*7番.*成副时未达六番/)
  win.tile='6p';win.result.totalFan=5
  assert.match(note(),/成副时达标，最终自摸未满六番/)
  win.result.totalFan=7;win.payers=[1];win.liability={payer:1,reason:'fourthSet'}
  assert.match(note(),/南家包付三份/)
  player.fourthSetReview=null
  assert.equal(note(),undefined)
})
