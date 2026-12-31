import test from 'node:test'
import assert from 'node:assert/strict'
import { act, deal, options, perspective } from '../server/poker/engine.mjs'

function move(hand, seat, action, raiseTo) {
  assert.equal(hand.actor, seat)
  act(hand, seat, { action, raiseTo })
}

function conserved(hand, stacks) {
  const sum = values => values.reduce((a, b) => a + b, 0)
  assert.equal(hand.actor, null)
  assert.equal(sum(hand.stacks), sum(stacks))
  assert.equal(sum(hand.committed), hand.pot)
  assert.equal(sum(hand.history.map(row => row.paid)), hand.pot)
  assert.equal(sum(hand.result.payouts), hand.pot)
  assert.equal(sum(hand.result.pots.map(pot => pot.amount)), hand.pot)
  assert.equal(sum(hand.result.net), 0)
  for (const {winners, refund} of hand.result.pots) {
    assert.ok(winners.length > 0)
    if (!refund) assert.ok(winners.every(i => !hand.folded[i]))
  }
}

test('PK-F1 第三盲跨空座和桌尾，保留最后加注权，翻牌恢复大盲增量', () => {
  const hand = deal([1000,0,1000,1000,0,1000,1000], 5, {straddle:true})
  assert.deepEqual([hand.sb, hand.bb, hand.actor, hand.pot], [6,0,3,350])
  assert.deepEqual(hand.history[2], {
    seat:2, street:0, action:'straddle', paid:200, to:200, potBefore:150, allIn:false,
  })
  assert.deepEqual(options(hand), {legal:['fold','call','raise'], toCall:200, minRaiseTo:400, maxRaiseTo:1000})
  assert.throws(() => move(hand, 3, 'raise', 399), {status:400})
  for (const seat of [3,5,6,0]) move(hand, seat, 'call')
  assert.deepEqual(options(hand), {legal:['check','raise'], toCall:0, minRaiseTo:400, maxRaiseTo:1000})
  move(hand, 2, 'check')
  assert.deepEqual([hand.street, hand.actor, options(hand).minRaiseTo], [1,6,100])
})

test('PK-F2 单挑和枪口位不足 200 不收第三盲，不顺延到下一家，刚好 200 可全下', () => {
  for (const [stacks, actor] of [[[1000,0,1000],0], [[1000,1000,1000,199],3]]) {
    const hand = deal(stacks, 0, {straddle:true})
    assert.deepEqual(hand.history.map(h => h.action), ['sb','bb'])
    assert.equal(hand.actor, actor)
    assert.equal(hand.pot, 150)
  }
  const stacks = [200,200,150], hand = deal(stacks, 0, {straddle:true})
  assert.equal(hand.history[2]?.allIn, true)
  move(hand, 1, 'call')
  assert.equal(options(hand).toCall, 50)
  move(hand, 2, 'call')
  assert.deepEqual(hand.result.pots.map(p => p.amount), [450,100])
  conserved(hand, stacks)
  const short = [200,40,80], done = deal(short, 0, {straddle:true})
  assert.deepEqual(done.result.pots.at(-1), {amount:120, winners:[0], refund:true})
  conserved(done, short)
})

test('PK-F3 补盲按已付金额抵扣，重复座号不重复收费，短码全下，仍按第三盲后顺序行动', () => {
  const stacks = [1000,1000,1000,1000,1000,75,0]
  const hand = deal(stacks, 0, {straddle:true, posts:[0,1,2,3,4,5,4]})
  assert.deepEqual(hand.committed, [100,100,100,200,100,75,0])
  assert.equal(hand.pot, 675)
  const view = perspective(hand, 0)
  assert.deepEqual(view.history.filter(h => h.action === 'post').map(h => [h.seat,h.paid,h.to,h.allIn]), [
    [1,50,100,false], [4,100,100,false], [5,75,75,true], [0,100,100,false],
  ])
  assert.equal(view.history[2].action, 'straddle')
  assert.deepEqual(view.holes.map(cards => cards.length), [2,0,0,0,0,0,0])
  assert.equal(options(hand).toCall, 100)
  for (const seat of [4,0,1,2]) move(hand, seat, 'call')
  move(hand, 3, 'check')
  assert.equal(hand.street, 1)
  while (!hand.result) move(hand, hand.actor, 'check')
  conserved(hand, stacks)
})

test('PK-F4 补盲保留过牌和加注权，免费弃牌只在启用时可用，过牌仍排在首位', () => {
  const stacks = [500,500,500], hand = deal(stacks, 0, {posts:[0], freeFold:true})
  assert.deepEqual(options(hand), {legal:['check','fold','raise'], toCall:0, minRaiseTo:200, maxRaiseTo:500})
  move(hand, 0, 'fold')
  move(hand, 1, 'call')
  move(hand, 2, 'check')
  const resumed = JSON.parse(JSON.stringify(hand))
  assert.deepEqual(options(resumed).legal, ['check','fold','raise'])
  move(resumed, 1, 'fold')
  assert.equal(resumed.result.showdown, false)
  assert.deepEqual(resumed.result.net, [-100,-100,200])
  conserved(resumed, stacks)
  const legacy = deal(stacks, 0)
  move(legacy, 0, 'call')
  move(legacy, 1, 'call')
  assert.deepEqual(options(legacy).legal, ['check','raise'])
  assert.throws(() => move(legacy, 2, 'fold'), {status:400})
})

test('PK-F5 两名补盲玩家均弃，存活小盲不追弃牌者，短大盲只赢主池，边池有主', () => {
  const stacks = [1000,1000,20,1000]
  const hand = deal(stacks, 0, {posts:[0,3], freeFold:true})
  hand.holes = [['Qs','Qc'], ['Ks','Kc'], ['As','Ac'], ['Js','Jc']]
  hand.runout = ['2s','3d','7h','9s','Tc']
  move(hand, 3, 'fold')
  move(hand, 0, 'fold')
  assert.equal(hand.actor, null)
  assert.deepEqual(hand.result.pots, [
    {amount:80, winners:[2], refund:false}, {amount:190, winners:[1], refund:false},
  ])
  conserved(hand, stacks)
  const short = [1000,1000,80,1000], other = deal(short, 0, {posts:[0,3], freeFold:true})
  move(other, 3, 'fold')
  move(other, 0, 'fold')
  assert.deepEqual(options(other), {legal:['fold','call'], toCall:30, minRaiseTo:null, maxRaiseTo:null})
  move(other, 1, 'fold')
  assert.deepEqual(other.result.payouts, [0,0,330,0])
  conserved(other, short)
})

test('PK-F6 第三盲后的短全下不重开此前跟注者的加注权，私有机会记录不进入视图', () => {
  const hand = deal([270,1000,1000,1000,1000], 0, {straddle:true})
  move(hand, 4, 'call')
  move(hand, 0, 'raise', 270)
  assert.equal(options(hand).minRaiseTo, 470)
  for (const seat of [1,2,3]) move(hand, seat, 'call')
  assert.deepEqual(options(hand).legal, ['fold','call'])
  move(hand, 4, 'call')
  assert.deepEqual(hand.history.map(h => h.canRaise), [undefined,undefined,undefined,true,true,true,true,true,false])
  assert.equal(perspective(hand, 0).history.some(h => 'canRaise' in h), false)
})

test('PK-F7 单挑补足小盲时仍从庄家先动，补盲全下按实际数结算', () => {
  const hand = deal([500,500], 0, {posts:[0,1]})
  assert.deepEqual([hand.actor, options(hand).toCall, options(hand).minRaiseTo], [0,0,200])
  move(hand, 0, 'raise', 200)
  assert.equal(options(hand).toCall, 100)
  move(hand, 1, 'fold')
  conserved(hand, [500,500])
  const stacks = [70,1000], done = deal(stacks, 0, {posts:[0]})
  assert.equal(done.history[2]?.paid, 20)
  assert.deepEqual(done.result.pots.at(-1), {amount:30, winners:[1], refund:true})
  conserved(done, stacks)
})

test('PK-F8 盲注和免费弃牌配置拒绝无效类型或越界座号', () => {
  for (const rules of [null, [], {straddle:1}, {freeFold:'false'}, {posts:3}, {posts:['1']}, {posts:[-1]}, {posts:[2]}]) {
    assert.throws(() => deal([1000,1000], 0, rules), {status:400})
  }
})
