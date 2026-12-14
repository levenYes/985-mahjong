import assert from 'node:assert/strict'
import test from 'node:test'
import game from '../miniprogram/mahjong/engine/table.js'
import {checkTable, position, scores, threeWay} from '../tools/985-audit/fixtures.mjs'

const orders = [[1,2,3],[1,3,2],[2,1,3],[2,3,1],[3,1,2],[3,2,1]]
const zero = [0,0,0,0]
const offer = g => game.activeResponses(g).map(r => r.seat)
const act = (g, kind, tile) => game.takeTurn(g,{kind,tile})

test('三家同时接三万，六种答序 × 八种胡过组合，过胡并碰杠也须等其余胡家', () => {
  // 庄 3，六码分别中 0/1/2/3 家 2/1/2/1 次。三手分别为 5、5、14 番。
  // 0→1 一份10，中0两次由庄付20给1，中1一次由0付10给庄，余同。
  const oneWin = {1:[-20,30,0,-10], 2:[-30,0,30,0], 3:[-56,0,0,56]}
  const start = threeWay()
  act(start,'discard','3m')
  assert.deepEqual(offer(start),[1,2,3])
  assert.deepEqual(game.activeResponses(start)[0].meldsAfterWin,['pon','openKan'])
  assert.throws(() => game.respond(start,'openKan',1), /不能执行/)
  for (const order of orders) for (let mask=0; mask<8; mask++) {
    const winners = [1,2,3].filter(i => mask & (1 << (i-1)))
    for (const fallback of winners.includes(1) ? ['pass'] : ['pass','pon','openKan']) {
      let g = structuredClone(start)
      for (const [at,i] of order.entries()) {
        game.respond(g,winners.includes(i) ? 'win' : i===1 ? fallback : 'pass',i,true)
        if (at<2) {
          assert.throws(() => game.respond(g,'win',i), /不能执行/)
          assert.deepEqual(offer(g),order.slice(at+1).sort())
          assert.deepEqual([scores(g),g.kongPayments,g.results,g.players[1].melds],[zero,[],[],[]])
          g = JSON.parse(JSON.stringify(g))
        }
        checkTable(g)
      }
      assert.equal(g.pending,null)
      if (!winners.length) {
        assert.equal(g.phase,'turn')
        assert.equal(g.turn,1)
        assert.equal(g.players[1].melds[0]?.kind,fallback==='pass' ? undefined : fallback)
        assert.deepEqual(scores(g),zero)
        assert.equal(g.kongPayments.length,Number(fallback==='openKan'))
        assert.equal(g.dealerMa,undefined)
        continue
      }
      assert.equal(g.phase,'ended')
      assert.deepEqual(g.results.map(w => [w.seat,w.payers,w.result.totalFan]),
        winners.map(i => [i,[0],i===3 ? 14 : 5]))
      assert.deepEqual(g.kongPayments,[])
      assert.deepEqual(g.dealerMa.cards.map(c => c.seat),[0,0,1,2,2,3])
      assert.deepEqual(scores(g),zero.map((_,i) => winners.reduce((sum,w) => sum+oneWin[w][i],0)))
      assert.equal(g.nextDealer,winners.length===1 ? winners[0] : winners.includes(3) ? 3 : 0)
      assert.throws(() => game.respond(g,'win',1),/没有待响应/)
    }
  }
})

test('抢加杠双响只取一张三万，抢杠各加两番，原碰保留，未成杠不收杠分或跟杠码', () => {
  for (const order of [[2,3],[3,2]]) {
    const g = threeWay(true)
    act(g,'addedKan','3m')
    assert.deepEqual(offer(g),[2,3])
    for (const i of order) game.respond(g,'win',i)
    assert.deepEqual(g.results.map(w => [w.seat,w.result.totalFan,w.result.totalIncome,w.liability]),
      [[2,7,42,{reason:'rob',payer:0}],[3,16,96,{reason:'rob',payer:0}]])
    assert.deepEqual(g.players[0].melds,[{kind:'pon',tile:'3m'}])
    assert.deepEqual(g.indicators,['south'])
    assert.deepEqual(g.kongPayments,[])
    assert.deepEqual(g.dealerMa.kongDelta,zero)
    assert.deepEqual(g.dealerMa.cards.map(c=>c.seat),[0,0,1,2,2,3,0,0])
    // 0 包 2，2 收 (3+4×3+2)×14，庄收 2×3×14。
    // 0 包庄 3，庄收 (3+4×3+1×3+3)×32。0 合计付 994。
    assert.deepEqual(g.dealerMa.delta,[-856,0,196,660])
    assert.deepEqual(scores(g),[-994,0,238,756])
    checkTable(g)
  }
})

test('两家国士抢暗杠，各摇一次，摇完以前不收付，第三家普通听牌不能抢', () => {
  let g = position({
    hands:['4567m 456p 789s 111m 1m','9m 19p 19s E SS W N C F P',
      '9m 19p 19s E S WW N C F P','23m 123456789p 55s'],
    head:'26p 3s 48m 1s', indicator:'5s',
  })
  act(g,'concealedKan','1m')
  assert.deepEqual(offer(g),[1,2])
  game.respond(g,'win',2)
  game.respond(g,'win',1)
  for (const i of [1,2]) {
    assert.equal(game.actor(g),i)
    game.rollKokushi(g)
    assert.throws(()=>game.rollKokushi(g))
    g = JSON.parse(JSON.stringify(g))
    checkTable(g)
    assert.deepEqual([scores(g),g.kongPayments,g.results],[zero,[],[]])
    game.advanceKokushi(g)
  }
  assert.deepEqual(g.results.map(w=>[w.kokushiDice,w.result.totalFan]),[[[3,4],19],[[5,5],20]])
  // 中 0/1/2/3 各 2/1/2/1 次，1 收 12 份，2 收 11 份，庄收 3 和 6 份。
  assert.deepEqual(scores(g),[-1250,456,440,354])
  checkTable(g)
})

test('立直放炮双响只剩三张指示牌，依座次先取二后一，不因逆序确认而换给另一家', () => {
  for (const order of [[3,2],[2,3]]) {
    const g = position({
      hands:['4488m 5577s 4466p N 3m','147m 258p 369s WNSP',
        '12m 456789m 456p EE','12m 123p 123789s 99p'],
      head:'8p 3p P', left:3, count:1, dealer:1,
    })
    for (const seat of [0,2,3]) Object.assign(g.players[seat],{riichi:true,sinceRiichi:2})
    act(g,'discard','3m')
    for (const seat of order) game.respond(g,'win',seat)
    // 双方立直各加二番。2 得东东和四筒三宝，3 得九筒对子两宝。
    assert.deepEqual(g.results.map(w=>[w.seat,w.extra,w.result.totalFan]),
      [[2,['white','3p'],12],[3,['8p'],20]])
    assert.deepEqual(g.wall,[])
    assert.equal(g.dealerMa.fresh,true)
    // 另开整副的三索中 3，0 再付庄 1 一份 40。
    assert.deepEqual(g.dealerMa.cards,[{tile:'3s',seat:3}])
    assert.deepEqual(scores(g),[-104,40,24,40])
    checkTable(g)
  }
})
