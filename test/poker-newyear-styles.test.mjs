import test from 'node:test'
import assert from 'node:assert/strict'
import { act, deal, options, perspective } from '../server/poker/engine.mjs'
import { chooseStyle, STYLES } from '../server/poker/styles.mjs'

const deck = [...'23456789TJQKA'].flatMap(r => [...'cdhs'].map(s => r + s))
const chips = n => Array(n).fill(10000)
const play = (hand, step) => act(hand, hand.actor,
  typeof step === 'number' ? { action:'raise', raiseTo:step } : { action:step })

// 只固定牌序。位置、底池和加注权都由引擎逐步产生。
function spot(hole, { board = '', steps = [], button = 0, stacks = chips(8) } = {}) {
  const hand = deal(stacks, button)
  const cards = hole.match(/../g), runout = board.match(/../g) || []
  const rest = deck.filter(c => !cards.includes(c) && !runout.includes(c))
  assert.equal(rest.length + cards.length + runout.length, 52)
  hand.holes = stacks.map((_, i) => i === 0 ? cards : rest.splice(0, 2))
  hand.runout = [...runout, ...rest.splice(0, 5 - runout.length)]
  for (const step of steps) play(hand, step)
  assert.equal(hand.actor, 0)
  return hand
}

const decide = (i, h) => chooseStyle(i, perspective(h, h.actor), options(h))
const heads = (hole, board, steps = ['call', 'check']) =>
  spot(hole, { stacks:chips(2), board, button:1, steps })
const atButton = { steps:Array(5).fill('fold') }
const atBigBlind = n => ({ button:6, steps:[300, ...Array(n).fill('call'), ...Array(6 - n).fill('fold')] })
const facing = called => ({ steps:[300, called ? 'call' : 'fold', 'fold', 'fold', 'fold'] })

test('同局面下七人的动作指纹两两不同，金额和昵称不计入指纹', t => {
  assert.ok(Object.isFrozen(STYLES))
  assert.equal(STYLES.length, 7)
  assert.equal(new Set(STYLES).size, 7)
  for (const name of STYLES) assert.match(name, /^\p{Script=Han}+$/u)
  const hands = [
    spot('QhJs', { button:5 }), spot('Ac4s', atButton), spot('6h5h', atBigBlind(3)),
    heads('8h7h', 'Kh2h4c'), heads('9c9d', 'Kh9s2d'), spot('KhQh', facing(true)),
    heads('AsKs', 'Qh7d2c', ['call', 300, 'call']),
  ]
  const fingerprints = STYLES.map((_, i) => hands.map(h => decide(i, h).action).join('/'))
  t.diagnostic(JSON.stringify(Object.fromEntries(STYLES.map((name, i) => [name, fingerprints[i]]))))
  assert.equal(new Set(fingerprints).size, 7, fingerprints.join('\n'))
})

test('前位选牌、后位偷盲、赔率跟注与挤压均有相邻反例', () => {
  const early = { button:5 }
  assert.equal(decide(0, spot('QhJs', early)).action, 'fold')
  assert.equal(decide(0, spot('QhQs', early)).action, 'raise')
  assert.equal(decide(1, spot('Ac4s', early)).action, 'fold')
  assert.equal(decide(1, spot('Ac4s', atButton)).action, 'raise')
  assert.equal(decide(2, spot('6h5h', atBigBlind(0))).action, 'fold')
  assert.equal(decide(2, spot('6h5h', atBigBlind(3))).action, 'call')
  assert.equal(decide(5, spot('KhQh', facing(false))).action, 'call')
  assert.equal(decide(5, spot('KhQh', facing(true))).action, 'raise')
  const defend = size => spot('Ac9s', { button:6, steps:[size, ...Array(6).fill('fold')] })
  assert.equal(decide(1, defend(225)).action, 'call')
  assert.equal(decide(1, defend(900)).action, 'fold')
})

test('后街区分听牌与落空、慢打与保护、持续下注与跟注入池', () => {
  assert.equal(decide(3, heads('8h7h', 'Kh2h4c')).action, 'raise')
  assert.equal(decide(3, heads('8h7h', 'Kh2d4c')).action, 'check')
  assert.equal(decide(3, heads('8h7h', '9d6c2s')).action, 'raise')
  const combo = spot('8h7h', { stacks:chips(2), board:'9h6h7d', steps:['call', 'check', 100] })
  assert.equal(decide(3, combo).action, 'call')
  assert.equal(decide(3, heads('8h7h', 'Kh2h4cJdQs',
    ['call', 'check', 'check', 'check', 'check', 'check'])).action, 'check')
  const trap = heads('9c9d', 'Kh9s2d')
  assert.equal(decide(4, trap).action, 'check')
  play(trap, 'check')
  play(trap, 100)
  assert.equal(decide(4, trap).action, 'raise')
  assert.equal(decide(4, heads('9c9d', 'Kh9s2s')).action, 'raise')
  const checkedTo = spot('9c9d', { stacks:chips(3), button:1, board:'Kh9s2d', steps:['fold', 'call', 'check', 'check'] })
  assert.equal(decide(4, checkedTo).action, 'raise')
  assert.equal(decide(6, heads('AsKs', 'Qh7d2c', ['call', 300, 'call'])).action, 'raise')
  assert.equal(decide(6, heads('AsKs', 'Qh7d2c')).action, 'check')
  assert.equal(decide(6, heads('AsKs', 'Qh7d2h', ['call', 300, 'call'])).action, 'check')
})

test('共有牌力与短全下按引擎实际加注权处理', () => {
  const board = 'AhKhQhJhTh'
  const royal = spot('6s5s', { stacks:chips(2), board,
    steps:['call', 'check', 'check', 'check', 'check', 'check', 500] })
  const split = spot('6s5s', { stacks:chips(2), board:'AcKhQdJsTc',
    steps:['call', 'check', 'check', 'check', 'check', 'check', 1000] })
  const publicQuads = heads('2s3s', 'AhAdAcAs', ['call', 'check', 'check', 'check'])
  const short = spot('AsAd', { stacks:[150, 10000] })
  const closed = spot('AsAd', { stacks:[10000, 350, 10000], steps:[300, 350, 'call'] })
  for (const i of STYLES.keys()) {
    assert.deepEqual(decide(i, royal), { action:'call' })
    assert.deepEqual(decide(i, split), { action:'call' })
    assert.deepEqual(decide(i, publicQuads), { action:'check' })
    assert.deepEqual(decide(i, short), { action:'raise', raiseTo:150 })
    assert.deepEqual(decide(i, closed), { action:'call' })
  }
  act(closed, 0, decide(0, closed))
  assert.equal(closed.street, 1)
})

test('同输入同决策，无修改，不触碰他人底牌或未来牌', () => {
  const hand = heads('8h7h', 'Kh2h4c')
  const view = perspective(hand, 0), moves = options(hand)
  const before = structuredClone([view, moves])
  for (const i of STYLES.keys()) assert.deepEqual(chooseStyle(i, view, moves), decide(i, hand))
  assert.deepEqual([view, moves], before)
  const get = () => assert.fail('读取了不可见牌')
  Object.defineProperty(view.holes, 1, { get })
  Object.defineProperty(view, 'runout', { get })
  for (const i of STYLES.keys()) assert.deepEqual(chooseStyle(i, view, moves), decide(i, hand))
})

test('拒绝越界编号、无效视图、非法可见牌与错误的行动范围', () => {
  const hand = spot('AdAs', { button:5 })
  const view = perspective(hand, 0), moves = options(hand)
  for (const i of [-1, 7, 1.5, '0', null]) assert.throws(() => chooseStyle(i, view, moves))
  for (const bad of [null, {}, { actor:null }, { actor:8 }, { result:{} }, { street:1 }, { pot:-1 },
    { history:[null] }, { board:['5s'] }, { holes:[[]] }, { holes:[['Ad', 'Ad'], ...view.holes.slice(1)] },
    { holes:[['As', '1c'], ...view.holes.slice(1)] }]) {
    assert.throws(() => chooseStyle(0, bad && Object.keys(bad).length ? { ...view, ...bad } : bad, moves))
  }
  for (const bad of [null, {}, { legal:[] }, { legal:['check', 'raise'] }, { toCall:-1 }, { toCall:95 },
    { minRaiseTo:99 }, { minRaiseTo:10001 }, { maxRaiseTo:NaN }]) {
    assert.throws(() => chooseStyle(0, view, bad && Object.keys(bad).length ? { ...moves, ...bad } : bad))
  }
})

test('八人固定 100 BB，无前注和第三盲，24 手合成牌局动作合法且筹码守恒', t => {
  const actions = new Set()
  let flops = 0, showdowns = 0, state = 985
  for (let round = 0; round < 24; round++) {
    const hand = deal(chips(8), round % 8)
    const cards = deck.slice()
    for (let i = 51; i > 0; i--) {
      state ^= state << 13
      state ^= state >>> 17
      state ^= state << 5
      const j = (state >>> 0) % (i + 1)
      const tmp = cards[i]
      cards[i] = cards[j]
      cards[j] = tmp
    }
    hand.holes = hand.holes.map(() => cards.splice(0, 2))
    hand.runout = cards.slice(0, 5)
    assert.equal(hand.pot, 150)
    while (!hand.result) {
      assert.ok(hand.history.length < 120)
      const i = hand.actor === 0 ? round % 7 : hand.actor - 1
      const move = decide(i, hand)
      assert.deepEqual(Object.keys(move).sort(), move.action === 'raise' ? ['action', 'raiseTo'] : ['action'])
      if (hand.history.length === 2) assert.notEqual(move.raiseTo, 10000)
      actions.add(move.action)
      act(hand, hand.actor, move)
    }
    flops += Number(hand.street >= 1)
    showdowns += Number(hand.result.showdown)
    assert.equal(hand.stacks.reduce((a, b) => a + b), 80000)
    assert.equal(hand.result.net.reduce((a, b) => a + b), 0)
  }
  assert.deepEqual(actions, new Set(['fold', 'check', 'call', 'raise']))
  t.diagnostic(JSON.stringify({ flops, showdowns }))
  assert.ok(flops >= 8 && showdowns > 0)
})
