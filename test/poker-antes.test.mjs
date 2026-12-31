import test from 'node:test'
import assert from 'node:assert/strict'
import * as engine from '../server/poker/engine.mjs'

const { act, callPrice, deal, options, perspective } = engine

function move(hand, seat, action, raiseTo) {
  assert.equal(hand.actor, seat)
  act(hand, seat, { action, raiseTo })
}

function conserved(hand, stacks) {
  const sum = values => values.reduce((a,b) => a + b, 0)
  assert.equal(sum(hand.committed), hand.pot)
  assert.equal(sum(hand.history.map(h => h.paid)), hand.pot)
  assert.equal(sum(hand.stacks) + (hand.result ? 0 : hand.pot), sum(stacks))
  assert.ok(hand.stacks.every(n => n >= 0))
  if (!hand.result) return
  assert.equal(sum(hand.result.net), 0)
  assert.equal(sum(hand.result.payouts), hand.pot)
  assert.equal(sum(hand.result.pots.map(p => p.amount)), hand.pot)
  assert.deepEqual(hand.stacks, stacks.map((n,i) => n + hand.result.net[i]))
}

test('PK-A1 前注只收参手座位，先于大小盲，不计入街注、跟注或可加到上限', () => {
  const stacks = [500,0,500,500,500], hand = deal(stacks, 3, {ante:true})
  const view = perspective(hand, 2)
  assert.deepEqual(view.history.slice(0,4), [4,0,2,3].map((seat,i) => ({
    seat, street:0, action:'ante', paid:50, to:0, potBefore:i*50, allIn:false,
  })))
  assert.deepEqual(view.history.slice(4).map(r => [r.action,r.seat,r.paid,r.to,r.potBefore]),
    [['sb',4,50,50,200], ['bb',0,100,100,250]])
  assert.deepEqual(view.holes.map(cards => cards.length), [0,0,2,0,0])
  assert.deepEqual(view.committed, [150,0,50,50,100])
  assert.deepEqual(view.streetBets, [100,0,0,0,50])
  assert.deepEqual(options(hand), {legal:['fold','call','raise'], toCall:100, minRaiseTo:200, maxRaiseTo:450})
  for (const seat of [2,3,4]) move(hand, seat, 'call')
  move(hand, 0, 'check')
  assert.deepEqual([hand.street,hand.actor,hand.pot], [1,4,600])
  assert.deepEqual(hand.streetBets, [0,0,0,0,0])
  conserved(hand, stacks)
})

test('PK-A2 按第三盲补到 200，抵扣自然盲，重复、短码及空座不多收，不消耗行动权', () => {
  const stacks = [1000,1000,1000,1000,1000,175,0]
  const hand = deal(stacks, 0, {ante:true, straddle:true, postStraddle:true, posts:[0,1,2,3,4,4,5,6]})
  assert.deepEqual(hand.history.filter(r => r.action === 'post').map(r => [r.seat,r.paid,r.to,r.allIn]), [
    [1,150,200,false], [2,100,200,false], [4,200,200,false], [5,125,125,true], [0,200,200,false],
  ])
  assert.deepEqual(hand.committed, [250,250,250,250,250,175,0])
  assert.deepEqual(options(hand), {legal:['check','raise'], toCall:0, minRaiseTo:400, maxRaiseTo:950})
  for (const seat of [4,0,1,2,3]) move(hand, seat, 'check')
  assert.deepEqual([hand.street,hand.actor,options(hand).minRaiseTo], [1,1,100])
  while (!hand.result) move(hand, hand.actor, 'check')
  assert.deepEqual(hand.result.pots.map(p => p.amount), [1050,375])
  conserved(hand, stacks)
})

test('PK-A3 前注扣光不挪盲位，剩余 199 不开第三盲，刚好 200 能开且全下', () => {
  for (const amount of [249,250]) {
    const stacks = [1000,25,50,amount,1000]
    const hand = deal(stacks, 0, {ante:true, straddle:true, postStraddle:true, posts:[1,2,4]})
    assert.deepEqual([hand.sb,hand.bb], [1,2])
    assert.deepEqual(hand.history.slice(0,2).map(r => [r.seat,r.action,r.paid,r.to,r.allIn]),
      [[1,'ante',25,0,true], [2,'ante',50,0,true]])
    const isThird = amount === 250
    assert.deepEqual(hand.history.slice(5).map(r => [r.seat,r.action,r.paid,r.allIn]),
      isThird ? [[3,'straddle',200,true],[4,'post',200,false]] : [[4,'post',100,false]])
    // 199 不足完整加注增量，仍可短码全下。
    assert.deepEqual([hand.actor,options(hand).toCall,options(hand).minRaiseTo], isThird ? [4,0,400] : [3,100,199])
    conserved(hand, stacks)
  }
})

test('PK-A4 单挑收前注后按剩余付盲，均已全下直接摊牌，未跟注部分退回', () => {
  for (const [stacks,paid] of [[[35,20],[]], [[95,130],[45,80]]]) {
    const hand = deal(stacks, 0, {ante:true, straddle:true, postStraddle:true, posts:[0,1]})
    assert.deepEqual(hand.history.slice(2).map(r => r.paid), paid)
    assert.equal(hand.result.showdown, true)
    const excess = Math.abs(stacks[0] - stacks[1])
    assert.deepEqual(hand.result.pots.at(-1), {amount:excess, winners:[stacks.indexOf(Math.max(...stacks))], refund:true})
    conserved(hand, stacks)
  }
})

test('PK-A5 前注全下者只赢主池，补盲者弃牌的死钱进入仍可争夺的边池', () => {
  const stacks = [1000,1000,20,1000]
  const hand = deal(stacks, 0, {ante:true, posts:[0,3], freeFold:true})
  hand.holes = [['Qs','Qc'], ['Ks','Kc'], ['As','Ac'], ['Js','Jc']]
  hand.runout = ['2s','3d','7h','9s','Tc']
  move(hand, 3, 'fold')
  move(hand, 0, 'fold')
  assert.deepEqual(hand.result.pots, [
    {amount:80,winners:[2],refund:false}, {amount:340,winners:[1],refund:false},
  ])
  conserved(hand, stacks)
})

test('PK-A6 非行动人也可查询跟注差额，人数变化按实际活注重算，短码封顶', () => {
  const stacks = [1000,1000,130,0,75], hand = deal(stacks, 0, {ante:true})
  const prices = () => stacks.map((_,i) => callPrice(hand,i))
  assert.deepEqual(prices(), [100,50,0,0,25])
  assert.equal(callPrice(hand, hand.actor), options(hand).toCall)
  move(hand, 4, 'fold')
  assert.deepEqual(prices(), [100,50,0,0,0])
  move(hand, 0, 'fold')
  assert.deepEqual(prices(), [0,30,0,0,0])
  move(hand, 1, 'call')
  assert.deepEqual(prices(), [0,0,0,0,0])
  conserved(hand, stacks)
})

test('PK-A7 旧桌查询不改状态，过牌价为零，跟注价随加注和换街更新，无牌局或无座位返回零', () => {
  const hand = deal([500,500,500], 0), before = structuredClone(hand)
  for (const seat of [null,undefined,-1,3,'0',0.5]) assert.equal(callPrice(hand, seat), 0)
  assert.equal(callPrice(null, 0), 0)
  assert.equal(callPrice(hand, 2), 0)
  assert.deepEqual(hand, before)
  move(hand, 0, 'raise', 200)
  assert.deepEqual([0,1,2].map(i => callPrice(hand,i)), [0,150,100])
  move(hand, 1, 'call')
  move(hand, 2, 'call')
  assert.deepEqual([0,1,2].map(i => callPrice(hand,i)), [0,0,0])
  move(hand, 1, 'raise', 120)
  assert.deepEqual([0,1,2].map(i => callPrice(hand,i)), [120,0,120])
})

test('PK-A8 两开关独立且默认关闭，非法类型拒绝，单挑不补到第三盲', () => {
  for (const key of ['ante','postStraddle']) for (const value of [null,0,1,'false',{},[]]) {
    assert.throws(() => deal([500,500], 0, {[key]:value}), {status:400})
  }
  for (const [rules,paid] of [[{},100],[{postStraddle:false,ante:false},100],[{postStraddle:true},200]]) {
    const hand = deal([500,500,500,500], 0, {straddle:true,posts:[0],...rules})
    assert.deepEqual(hand.committed, [paid,50,100,200])
  }
  const headsUp = deal([500,500], 0, {straddle:true, postStraddle:true, posts:[0,1]})
  assert.deepEqual(headsUp.committed, [100,100])
})

test('PK-A9 观众无本人座位，沿用白名单和摊牌规则，不借用 0 号位或泄露弃牌', () => {
  const hand = deal([500,500,500], 0, {ante:true})
  for (const seat of [null,undefined,-1,3]) assert.throws(() => perspective(hand, seat), {status:400})
  hand.privateNote = '私有'
  hand.history[0].privateNote = '私有'
  const before = structuredClone(hand)
  const view = engine.spectator(hand)
  assert.deepEqual(view, {...perspective(hand, 0), holes:[[],[],[]]})
  assert.doesNotMatch(JSON.stringify(view), /私有|runout|actedAt/)
  view.history[0].paid = 0
  view.holes[0].push('As')
  assert.deepEqual(hand, before)
  move(hand, 0, 'fold')
  move(hand, 1, 'call')
  while (!hand.result) move(hand, hand.actor, 'check')
  assert.deepEqual(engine.spectator(hand).holes, [[],hand.holes[1],hand.holes[2]])
  assert.deepEqual(perspective(hand, 0).holes, hand.holes)
  const won = deal([500,500], 1)
  move(won, 1, 'fold')
  assert.deepEqual(engine.spectator(won).holes, [[],[]])
})
