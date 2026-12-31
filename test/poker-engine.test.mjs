import test from 'node:test'
import assert from 'node:assert/strict'
import { deal, act, options, perspective } from '../server/poker/engine.mjs'

function move(hand, seat, action, raiseTo) {
  assert.equal(hand.actor, seat)
  act(hand, seat, { action, raiseTo })
}
function refused(hand, seat, input, status = 400) {
  const before = structuredClone(hand)
  assert.throws(() => act(hand, seat, input), error => error.status === status && /[\u4e00-\u9fff]/.test(error.message))
  assert.deepEqual(hand, before)
}
function settled(hand, original) {
  const sum = values => values.reduce((a, b) => a + b, 0)
  assert.equal(hand.actor, null)
  assert.equal(options(hand), null)
  assert.equal(sum(hand.stacks), sum(original))
  assert.equal(sum(hand.result.net), 0)
  assert.equal(sum(hand.committed), hand.pot)
  assert.equal(sum(hand.history.map(h => h.paid)), hand.pot)
  assert.equal(sum(hand.result.payouts), hand.pot)
  assert.equal(sum(hand.result.pots.map(p => p.amount)), hand.pot)
  for (const [i, balance] of hand.stacks.entries()) {
    assert.ok(Number.isSafeInteger(balance) && balance >= 0)
    assert.equal(balance, original[i] + hand.result.net[i])
    assert.equal(balance, original[i] - hand.committed[i] + hand.result.payouts[i])
  }
}

test('PK-E1 八人局从枪口位行动，大盲保留选择，翻牌后从庄左逐街行动', () => {
  const stacks = Array(8).fill(10000)
  let hand = deal(stacks, 5)
  assert.deepEqual([hand.sb, hand.bb, hand.actor, hand.pot, hand.street, hand.result], [6, 7, 0, 150, 0, null])
  assert.deepEqual(hand.history, [
    {seat:6, street:0, action:'sb', paid:50, to:50, potBefore:0, allIn:false},
    {seat:7, street:0, action:'bb', paid:100, to:100, potBefore:50, allIn:false},
  ])
  assert.deepEqual(options(hand), {legal:['fold','call','raise'], toCall:100, minRaiseTo:200, maxRaiseTo:10000})
  for (const seat of [0,1,2,3,4,5,6]) move(hand, seat, 'call')
  assert.deepEqual(options(hand), {legal:['check','raise'], toCall:0, minRaiseTo:200, maxRaiseTo:10000})
  move(hand, 7, 'check')
  for (const street of [1,2,3]) {
    hand = JSON.parse(JSON.stringify(hand))
    assert.equal(hand.street, street)
    assert.equal(hand.board.length, street + 2)
    assert.equal(hand.pot, 800)
    assert.deepEqual(hand.streetBets, Array(8).fill(0))
    assert.deepEqual(options(hand), {legal:['check','raise'], toCall:0, minRaiseTo:100, maxRaiseTo:9900})
    for (const seat of [6,7,0,1,2,3,4,5]) move(hand, seat, 'check')
  }
  assert.equal(hand.result.showdown, true)
  const cards = [...hand.board, ...perspective(hand, 0).holes.flat()]
  assert.equal(new Set(cards).size, 21)
  for (const card of cards) assert.match(card, /^[2-9TJQKA][cdhs]$/)
  settled(hand, stacks)
})

test('PK-E2 单挑庄下小盲，翻后大盲先动，弃牌不亮，未跟注退回', () => {
  const stacks = [500,500,0], hand = deal(stacks, 1)
  assert.deepEqual([hand.sb, hand.bb, hand.actor], [1,0,1])
  assert.deepEqual(hand.folded, [false,false,true])
  assert.equal(options(hand).toCall, 50)
  move(hand, 1, 'raise', 320)
  assert.equal(hand.history.at(-1).canRaise, true)
  assert.deepEqual(perspective(hand, 1).history.at(-1), {seat:1, street:0, action:'raise', paid:270, to:320, potBefore:150, allIn:false})
  move(hand, 0, 'call')
  move(hand, 0, 'check')
  move(hand, 1, 'raise', 180)
  assert.equal(hand.history.at(-1).allIn, true)
  move(hand, 0, 'fold')
  assert.equal(hand.board.length, 3)
  assert.deepEqual(hand.result, {
    showdown:false, net:[-320,320,0], payouts:[0,820,0], ranks:['','',''],
    pots:[{amount:640,winners:[1],refund:false}, {amount:180,winners:[1],refund:true}],
  })
  assert.deepEqual(perspective(hand, 0).holes.map(h => h.length), [2,0,0])
  assert.deepEqual(perspective(hand, 1).holes.map(h => h.length), [0,2,0])
  refused(hand, 0, {action:'call'}, 409)
  settled(hand, stacks)
})

test('PK-E3 无效桌、越权、加到非法金额、无效动作均拒绝，保留原局面', () => {
  for (const stacks of [null, {}, [], [1], [0,1], [1,-1], [1,1.5], [1,'1'], [1,,3], Array(9).fill(1), [Number.MAX_SAFE_INTEGER,1]]) {
    assert.throws(() => deal(stacks, 0), {status:400})
  }
  for (const button of [-1,1,3,0.5,'0',null]) assert.throws(() => deal([100,0,100], button), {status:400})
  const hand = deal([1000,1000], 0)
  refused(hand, 1, {action:'call'}, 409)
  refused(hand, '0', {action:'call'}, 409)
  for (const input of [null, {}, [], 'call', {action:'check'}, {action:'allIn'}, {action:'call', raiseTo:300}]) {
    refused(hand, 0, input)
  }
  for (const raiseTo of [undefined, null, '200', NaN, Infinity, 199, 200.1, 1001]) {
    refused(hand, 0, {action:'raise', raiseTo})
  }
  move(hand, 0, 'call')
  refused(hand, 1, {action:'fold'})
  refused(hand, 1, {action:'call'})
  move(hand, 1, 'check')
})

test('PK-E4 大盲不足时多人仍按足盲入池，仅一人有筹码时至多补实际差额', () => {
  const stacks = [1000,60,1000,0], hand = deal(stacks, 2)
  assert.deepEqual([hand.sb, hand.bb, hand.pot], [0,1,110])
  assert.deepEqual(options(hand), {legal:['fold','call','raise'], toCall:100, minRaiseTo:200, maxRaiseTo:1000})
  move(hand, 2, 'fold')
  assert.deepEqual(options(hand), {legal:['fold','call'], toCall:10, minRaiseTo:null, maxRaiseTo:null})
  refused(hand, 0, {action:'raise',raiseTo:200})
  move(hand, 0, 'call')
  assert.deepEqual(hand.committed, [60,60,0,0])
  assert.equal(hand.board.length, 5)
  settled(hand, stacks)
  for (const start of [[50,100],[40,1000],[1000,40],[100,50],[0,20,10,0]]) {
    const done = deal(start, start[0] ? 0 : 1)
    assert.equal(done.history.length, 2)
    assert.equal(done.board.length, 5)
    assert.equal(done.result.showdown, true)
    settled(done, start)
  }
})

test('PK-E5 短全下后，盲注位仍可加注，已跟注者只能弃或跟', () => {
  const hand = deal([1000,140,1000,1000], 0)
  move(hand, 3, 'call')
  move(hand, 0, 'call')
  assert.deepEqual(options(hand), {legal:['fold','call','raise'], toCall:50, minRaiseTo:140, maxRaiseTo:140})
  move(hand, 1, 'raise', 140)
  assert.equal(options(hand).minRaiseTo, 240)
  move(hand, 2, 'call')
  for (const seat of [3,0]) {
    assert.deepEqual(options(hand), {legal:['fold','call'], toCall:40, minRaiseTo:null, maxRaiseTo:null})
    refused(hand, seat, {action:'raise', raiseTo:240})
    move(hand, seat, 'call')
  }
  assert.equal(hand.street, 1)
  assert.equal(hand.actor, 2)
  assert.equal(options(hand).minRaiseTo, 100)
})

test('PK-E6 两次短全下累计达到完整增量，仅为相应席位重开加注', () => {
  const hand = deal([140,1000,200,1000], 0)
  move(hand, 3, 'call')
  move(hand, 0, 'raise', 140)
  move(hand, 1, 'call')
  move(hand, 2, 'raise', 200)
  assert.deepEqual(options(hand), {legal:['fold','call','raise'], toCall:100, minRaiseTo:300, maxRaiseTo:1000})
  move(hand, 3, 'call')
  assert.deepEqual(options(hand), {legal:['fold','call'], toCall:60, minRaiseTo:null, maxRaiseTo:null})
  move(hand, 1, 'call')
  assert.equal(hand.actor, 1)
  assert.equal(hand.street, 1)
})

test('PK-E7 短全下保持前一完整加注的增量，按加到的总额算上限', () => {
  const hand = deal([550,1000,1000,1000], 0)
  move(hand, 3, 'raise', 400)
  move(hand, 0, 'raise', 550)
  assert.deepEqual(options(hand), {legal:['fold','call','raise'], toCall:500, minRaiseTo:850, maxRaiseTo:1000})
  refused(hand, 1, {action:'raise', raiseTo:849})
  move(hand, 1, 'call')
  move(hand, 2, 'call')
  assert.equal(options(hand).minRaiseTo, null)
  move(hand, 3, 'call')
  assert.equal(options(hand).maxRaiseTo, 450)
})

// 只改隔离测试中的服务端状态，生产发牌入口不接受外部牌序。
function fixture(stacks, button, holes) {
  const hand = deal(stacks, button)
  hand.holes = holes.map(line => line.split(' '))
  hand.runout = ['2s','3d','7h','9s','Tc']
  return hand
}

test('PK-E8 40/100/180 独立评主池、边池和未跟注退款，短跟注封顶', () => {
  const stacks = [180,100,40]
  const hand = fixture(stacks, 0, ['Qs Qc','Ks Kc','As Ac'])
  move(hand, 0, 'raise', 180)
  assert.deepEqual(options(hand), {legal:['fold','call'], toCall:50, minRaiseTo:null, maxRaiseTo:null})
  move(hand, 1, 'call')
  assert.deepEqual(hand.result, {
    showdown:true, net:[-100,20,80], payouts:[80,120,120], ranks:['一对','一对','一对'],
    pots:[{amount:120,winners:[2],refund:false},{amount:120,winners:[1],refund:false},{amount:80,winners:[0],refund:true}],
  })
  settled(hand, stacks)
})

test('PK-E9 303 两人平分，多出的一枚按庄左第一位赢家归属', () => {
  const stacks = [101,101,101]
  const hand = fixture(stacks, 1, ['Qs Qc','As Ac','Ad Ah'])
  move(hand, 1, 'raise', 101)
  move(hand, 2, 'call')
  move(hand, 0, 'call')
  assert.deepEqual(hand.result.payouts, [0,151,152])
  settled(hand, stacks)
})

test('PK-E10 视图隔离本人、弃牌者和空座，超时标记保留，新增私有字段不透传', () => {
  const stacks = [500,500,0,500], hand = deal(stacks, 0)
  hand.privateNote = '禁止透传'
  move(hand, 0, 'fold')
  hand.history.at(-1).timeout = true
  hand.history.at(-1).privateNote = '禁止透传'
  const view = perspective(hand, 1)
  assert.deepEqual(Object.keys(view).sort(), [
    'button','sb','bb','actor','street','board','pot','stacks','streetBets','committed','folded','history','result','holes',
  ].sort())
  assert.equal(view.history.at(-1).timeout, true)
  assert.deepEqual(view.holes.map(h => h.length), [0,2,0,0])
  assert.doesNotMatch(JSON.stringify(view), /禁止透传/)
  const before = structuredClone(hand)
  view.holes[1].pop()
  view.history[0].paid = 0
  view.stacks[1] = 0
  assert.deepEqual(hand, before)
  move(hand, 1, 'raise', 500)
  move(hand, 3, 'call')
  hand.result.privateNote = '禁止透传'
  hand.result.pots[0].privateNote = '禁止透传'
  const showdown = perspective(hand, 3)
  assert.doesNotMatch(JSON.stringify(showdown), /禁止透传/)
  assert.deepEqual(showdown.holes.map(h => h.length), [0,2,0,2])
  assert.deepEqual(perspective(hand, 0).holes.map(h => h.length), [2,2,0,2])
  assert.equal(showdown.result.ranks[0], '')
  settled(hand, stacks)
})

test('PK-E11 弃牌留下的盲注计入争夺底池，不额外拆边池或获得比牌资格', () => {
  const stacks = [201,1000,1000,201]
  const hand = fixture(stacks, 0, ['Qs Qc','As Ac','Ad Ah','Ks Kc'])
  move(hand, 3, 'raise', 201)
  move(hand, 0, 'call')
  move(hand, 1, 'fold')
  move(hand, 2, 'fold')
  assert.deepEqual(hand.result.pots, [{amount:552,winners:[3],refund:false}])
  assert.deepEqual(hand.result.ranks, ['一对','','','一对'])
  settled(hand, stacks)
})
