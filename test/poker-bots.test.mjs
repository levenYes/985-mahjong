import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createBots} from '../server/poker/bots.mjs'
import {deal, act, perspective, options as choices} from '../server/poker/engine.mjs'

const options = {legal: ['fold', 'call', 'raise'], toCall: 100, minRaiseTo: 200, maxRaiseTo: 10000}
const noRaise = {legal: ['fold', 'call'], toCall: 100, minRaiseTo: null, maxRaiseTo: null}
function view(first = 'As') {
  return {
    actor: 4, button: 0, street: 0, board: [], pot: 150, result: null,
    holes: [[], [], [], [], [first, 'Ad'], [], [], []],
    stacks: [10000, 9950, 9900, 10000, 10000, 10000, 10000, 10000],
    streetBets: [0, 50, 100, 0, 0, 0, 0, 0],
    folded: [false, false, false, true, false, false, false, false],
    history: [
      {seat: 1, street: 0, action: 'sb', paid: 50, to: 50, potBefore: 0, allIn: false},
      {seat: 2, street: 0, action: 'bb', paid: 100, to: 100, potBefore: 50, allIn: false},
      {seat: 3, street: 0, action: 'fold', paid: 0, to: 0, potBefore: 150, allIn: false}
    ]
  }
}

// 两个可控的本地 JSONL 回声进程，不依赖或读取任何真实模型。
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'poker-bots-'))
  const script = String.raw`#!/bin/sh
case "$*" in
  'evo-v4.json'|'--in final.z --policy pooled') ;;
  *) exit 2 ;;
esac
while IFS= read -r line; do
  printf '{"pid":%s,"input":%s}\n' "$$" "$line" >> seen
  case "$line" in
    *'"Qs"'*) echo invalid ;;
    *'"Js"'*) exit 1 ;;
    *'"Ts"'*) exec /bin/sleep 10 ;;
    *'"9s"'*) echo '{"action":"raise","raiseTo":199}' ;;
    *'"8s"'*) echo '{"action":"raise","raiseTo":10001}' ;;
    *'"7s"'*) echo '{"action":"raise","raiseTo":300.5}' ;;
    *'"6s"'*) echo '{"action":"check"}' ;;
    *'"5s"'*) echo '{"error":"rejected"}' ;;
    *'"4s"'*) printf '%65536s' x ;;
    *'"3s"'*) printf '{"action":"fold"}\n{"action":"call"}\n' ;;
    *'"Ks"'*) echo '{"action":"call","raiseTo":900,"model":"wrong"}' ;;
    *) echo '{"action":"raise","raiseTo":300,"details":"private"}' ;;
  esac
done
`
  // 由已有的 sh 解释夹具，避免并发验收时新建可执行文件的系统扫描影响超时测试。
  writeFileSync(join(directory, 'decide'), script)
  for (const file of ['evo4', 'zero3']) symlinkSync('/bin/sh', join(directory, file))
  for (const file of ['evo-v4.json', 'final.z']) writeFileSync(join(directory, file), '')
  const bots = createBots({directory})
  t.after(() => {
    bots.close()
    rmSync(directory, {recursive: true, force: true})
  })
  return {bots, directory, seen: () => readFileSync(join(directory, 'seen'), 'utf8').trim().split('\n').map(JSON.parse)}
}

test('未配置的桌只标示 Honest，旧桌也能如实补位，公共牌平分计胜', async t => {
  const bots = createBots()
  t.after(() => bots.close())
  assert.deepEqual(bots.roster(), Array.from({length: 7}, (_, i) => ({model: 'honest', name: 'Honest·' + (i + 1)})))
  const v = view('2s')
  v.street = 3
  v.board = ['Tc', 'Jc', 'Qc', 'Kc', 'Ac']
  for (const model of ['evo', 'zero', 'honest']) {
    assert.deepEqual(await bots.decide(model, v, noRaise), {model: 'honest', action: 'call'})
  }
  // 台面四条 2，自己踢脚是 3，外面只剩一张 3。每个对手都必有更大的踢脚。
  v.board = ['2c', '2d', '2h', '2s', '3c']
  v.holes[4] = ['3d', '3h']
  assert.deepEqual(await bots.decide('honest', v, noRaise), {model: 'honest', action: 'fold'})
  const check = {legal: ['check', 'raise'], minRaiseTo: 100, maxRaiseTo: 10000, toCall: 0}
  assert.deepEqual(await bots.decide('honest', v, check), {model: 'honest', action: 'check'})
})

test('三席 Evo、三席 Zero 与一席 Honest。单席只转发自身牌和白名单公开信息', async t => {
  const {bots, seen} = fixture(t)
  assert.deepEqual(bots.roster().map(p => p.name),
    ['Evo V4·1', 'Zero Z3·2', 'Evo V4·3', 'Zero Z3·4', 'Evo V4·5', 'Zero Z3·6', 'Honest·7'])
  assert.deepEqual(bots.roster().map(p => p.model), ['evo', 'zero', 'evo', 'zero', 'evo', 'zero', 'honest'])
  const v = view()
  v.holes[0] = ['2c', '3d']
  v.id = v.deck = v.history[2].extra = 'NEVER_FORWARD'
  const before = structuredClone(v)
  for (const model of ['evo', 'zero']) {
    assert.deepEqual(await bots.decide(model, v, {...options, extra: 'NEVER_FORWARD'}),
      {model, action: 'raise', raiseTo: 300})
  }
  assert.deepEqual(v, before)
  const rows = seen()
  assert.equal(rows.length, 2)
  for (const [i, {input}] of rows.entries()) {
    const {seed, ...rest} = input
    assert.ok(Number.isSafeInteger(seed) && seed >= 0)
    const history = [{seat: 3, street: 0, action: 'fold', to: 0, allIn: false}]
    if (i === 0) Object.assign(history[0], {paid: 0, potBefore: 150})
    assert.deepEqual(rest, {
      seat: 4, button: 0, street: 0, hole: ['As', 'Ad'], board: [], pot: 150,
      stacks: v.stacks, streetBets: v.streetBets, ...options, history,
      live: i === 0 ? [0, 1, 2, 4, 5, 6, 7] : 247
    })
  }
})

test('真人席、已结束的牌、未公开的公共牌与嵌套的非法数据不进入推理', async t => {
  const {bots, seen} = fixture(t)
  for (const override of [
    {actor: 0, holes: [['Ac', 'Kh'], [], [], [], [], [], [], []]},
    {result: {showdown: true}}, {board: ['As', 'Ks', 'Ts']},
    {stacks: [1, 2, 3, {secret: 'private'}, 5, 6, 7, 8]},
    {history: [{...view().history[2], to: {secret: 'private'}}]}
  ]) {
    await assert.rejects(bots.decide('evo', {...view(), ...override}, options))
  }
  await assert.rejects(bots.decide('evo', view(), {...options, legal: ['fold', 'call', 'check', 'raise']}))
  await bots.decide('evo', view(), options)
  assert.equal(seen().length, 1)
})

test('同一常驻进程并发请求不串位，非加注去掉金额，模型名由宿主给出', async t => {
  const {bots, seen} = fixture(t)
  const jobs = ['As', 'Ks', 'As', 'Ks'].map(card => bots.decide('zero', view(card), options))
  const values = await Promise.all(jobs)
  const raise = {model: 'zero', action: 'raise', raiseTo: 300}, call = {model: 'zero', action: 'call'}
  assert.deepEqual(values, [raise, call, raise, call])
  assert.equal(new Set(seen().map(r => r.pid)).size, 1)
})

test('拒绝越界、非整数、无再加注权、非法行动和错误行，下一次合法输入恢复', async t => {
  const {bots} = fixture(t)
  for (const card of ['9s', '8s', '7s', '6s', '5s', 'As', 'Qs', 'Js', '4s', '3s']) {
    const result = await bots.decide('evo', view(card), card === 'As' ? noRaise : options)
    assert.equal(result.model, 'honest', card)
    assert.ok(['fold', 'call'].includes(result.action))
    assert.deepEqual(await bots.decide('evo', view(), options), {model: 'evo', action: 'raise', raiseTo: 300})
  }
})

test('超时终止对应进程，恢复后的第一步只认新回包', {timeout: 7000}, async t => {
  const {bots, seen} = fixture(t)
  assert.equal((await bots.decide('zero', view(), options)).model, 'zero')
  assert.equal((await bots.decide('zero', view('Ts'), options)).model, 'honest')
  assert.deepEqual(await bots.decide('zero', view('Ks'), options), {model: 'zero', action: 'call'})
  const rows = seen()
  assert.equal(rows[0].pid, rows[1].pid)
  assert.notEqual(rows[1].pid, rows[2].pid)
  bots.close()
  bots.close()
  assert.equal((await bots.decide('zero', view(), options)).model, 'honest')
  assert.equal(seen().length, 3)
})

test('缺少参数的模型从开桌起标示为 Honest，另一款可正常行动', async t => {
  const {directory} = fixture(t)
  rmSync(join(directory, 'final.z'))
  const bots = createBots({directory})
  t.after(() => bots.close())
  assert.deepEqual(bots.roster().map(p => p.model),
    ['evo', 'honest', 'evo', 'honest', 'evo', 'honest', 'honest'])
  assert.equal((await bots.decide('zero', view(), options)).model, 'honest')
  assert.equal((await bots.decide('evo', view(), options)).model, 'evo')
})

test('启动失败和关闭过程中不悬挂、不复用过期请求', {timeout: 5000}, async t => {
  const {bots, directory, seen} = fixture(t)
  rmSync(join(directory, 'evo4'))
  assert.equal((await bots.decide('evo', view(), options)).model, 'honest')
  assert.equal((await bots.decide('zero', view(), options)).model, 'zero')
  const jobs = ['Ts', 'Ks'].map(card => bots.decide('zero', view(card), options))
  await t.waitFor(() => assert.equal(seen().length, 2))
  bots.close()
  assert.deepEqual((await Promise.all(jobs)).map(p => p.model), ['honest', 'honest'])
  assert.equal(seen().length, 2)
})

test('规则引擎给出的本席视图可直接决策，回包只推动一次行动', async t => {
  const bots = createBots()
  t.after(() => bots.close())
  const hand = deal(Array(8).fill(10000), 5)
  act(hand, 0, {action: 'raise', raiseTo: 300})
  const own = perspective(hand, 1)
  assert.equal(own.holes.flat().length, 2)
  const response = await bots.decide('evo', own, choices(hand))
  assert.equal(response.model, 'honest')
  assert.equal(hand.history.length, 3)
  act(hand, 1, response)
  assert.equal(hand.actor, 2)
  assert.equal(hand.history.length, 4)
})

// 仅在管理员显式给出本机推理目录时运行。各次输出只在状态副本上验合法性。
if (process.env.POKER_TEST_MODELS) test('双模型接受真实引擎的各街视图、全下与未重开行动', async t => {
  const bots = createBots({directory: process.env.POKER_TEST_MODELS})
  t.after(() => bots.close())
  const stacks = Array(8).fill(10000)
  async function probe(hand) {
    const seat = hand.actor, own = perspective(hand, seat)
    assert.equal(own.holes.flat().length, 2)
    for (const model of ['evo', 'zero']) {
      const response = await bots.decide(model, own, choices(hand))
      assert.equal(response.model, model)
      act(structuredClone(hand), seat, response)
    }
  }
  const h = deal(stacks, 5)
  act(h, 0, {action: 'raise', raiseTo: 300})
  await probe(h)
  act(h, 1, {action: 'raise', raiseTo: 2300})
  await probe(h)
  for (let street = 1; street <= 3; street++) {
    while (h.street < street) act(h, h.actor, {action: 'call'})
    await probe(h)
    act(h, h.actor, {action: 'raise', raiseTo: 750})
    await probe(h)
  }
  const all = deal(stacks, 5)
  act(all, 0, {action: 'raise', raiseTo: 10000})
  await probe(all)
  const short = deal(stacks, 5)
  act(short, 0, {action: 'raise', raiseTo: 7200})
  await probe(short)
  act(short, 1, {action: 'call'})
  act(short, 2, {action: 'raise', raiseTo: 10000})
  for (const seat of [3, 4, 5, 6, 7, 0]) act(short, seat, {action: 'fold'})
  assert.equal(choices(short).minRaiseTo, null)
  await probe(short)
})

test('前注、盲注不传入策略行动序列，保留真实底池及各策略既有私有输入格式', async t => {
  const {bots, seen} = fixture(t)
  const hand = deal(Array(8).fill(10000), 4, {ante:true, straddle:true, postStraddle:true, posts:[2,5]})
  act(hand, 0, {action:'raise', raiseTo:500})
  const own = perspective(hand, 1)
  own.holes[1] = ['Ks','Ad']
  own.holes[0] = ['4s','4h']
  own.history[0].extra = own.history.at(-1).secret = 'NEVER_FORWARD'
  const before = structuredClone(own)
  for (const model of ['evo','zero']) {
    assert.deepEqual(await bots.decide(model, own, choices(hand)), {model, action:'call'})
  }
  assert.deepEqual(own, before)
  const rows = seen()
  assert.equal(rows.length, 2)
  for (const [i,{input}] of rows.entries()) {
    const move = {seat:0, street:0, action:'raise', to:500, raiseTo:500, allIn:false}
    if (i === 0) Object.assign(move, {paid:500, potBefore:1100})
    assert.deepEqual(input.history, [move])
    assert.deepEqual(input.live, i === 0 ? [0,1,2,3,4,5,6,7] : 255)
    assert.deepEqual(input.hole, ['Ks','Ad'])
    assert.deepEqual(input.streetBets, [500,0,200,0,0,200,100,200])
    assert.deepEqual(input.stacks, [9450,9950,9750,9950,9950,9750,9850,9750])
    assert.deepEqual([input.pot,input.toCall,input.minRaiseTo,input.maxRaiseTo], [1600,500,800,9950])
    assert.ok(!JSON.stringify(input).includes('NEVER_FORWARD'))
  }
})

test('仅强制投入时给策略空历史，未知动作仍拒绝，后续合法检查保持可用', async t => {
  const {bots, seen} = fixture(t)
  const hand = deal(Array(8).fill(10000), 6, {ante:true, freeFold:true, posts:[1]})
  const own = perspective(hand, 1)
  own.holes[1] = ['6s','Ad']
  const invalid = structuredClone(own)
  invalid.history[0].action = 'antes'
  await assert.rejects(bots.decide('evo', invalid, choices(hand)), /无效/)
  assert.deepEqual(await bots.decide('evo', own, choices(hand)), {model:'evo', action:'check'})
  assert.deepEqual(await bots.decide('honest', own, choices(hand)), {model:'honest', action:'check'})
  const rows = seen()
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0].input.history, [])
  assert.deepEqual(rows[0].input.legal, ['check','raise'])
  assert.equal(rows[0].input.pot, 650)
})
