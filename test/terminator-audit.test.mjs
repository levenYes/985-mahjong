import test from 'node:test'
import assert from 'node:assert/strict'
import {audit, expectedDealer} from '../tools/terminator/audit-confirm.mjs'
import {replay, exposureOracle, loadPolicy} from '../tools/terminator/audit-replay.mjs'
import {existsSync} from 'node:fs'

const source = new URL('../tools/terminator/reconsider.mjs', import.meta.url)
const v2 = {skip: !process.env.TERMINATOR_V2_ROOT && !existsSync(source)
  ? '未集成第二版时需设置 TERMINATOR_V2_ROOT 指向冻结检出目录' : false}

function sample(index) {
  const base = {net:0, withoutMa:0, win:0, dealIn:0, riichi:0}
  const v1 = Array.from({length:4}, () => ({classic:{...base}, selected:{...base}}))
  return {index, split:'confirm', dealer:expectedDealer(index), v1, v2:structuredClone(v1)}
}

test('统计按牌副和座位成对，拒绝错位、跨集、不同基准和无分歧的分数漂移', () => {
  const rows = [sample(0), sample(1)]
  for (const seat of [0, 1]) {
    const row = rows[1].v2[seat]
    row.change = {step:1, seat, hand:['4m'], classic:{kind:'discard',tile:'4m'},
      selected:{kind:'riichi',tile:'4m'}, review:{reason:'initiative'}}
    row.selected.riichi = 1
    row.selected.net = 4
  }
  const report = audit(rows)
  assert.equal(report.v2Classic.net.mean, 1)
  assert.deepEqual(report.v2Classic.net.ci95, [-0.96, 2.96])
  assert.equal(report.v2V1.net.mean, 1)
  for (const corrupt of [
    r => { r.index = 0 },
    r => { r.split = 'dev' },
    r => { r.dealer = (r.dealer + 1) % 4 },
    r => { r.v2[0].classic.net++ },
    r => { r.v1[0].selected.net++ },
    r => { r.v2[0].change.seat = 1 },
    r => { r.v2.pop() },
  ]) {
    const copy = structuredClone(rows)
    corrupt(copy[1])
    assert.throws(() => audit(copy))
  }
})

test('387 座 0 的首个分歧、第二次防守和七索抢杠分开复演', v2, async () => {
  const play = opts => replay(387, 0, opts)
  assert.equal((await play({id:'classic'})).net, 0)
  assert.equal((await play({id:'terminator'})).net, 0)
  const second = await play()
  assert.deepEqual(second.changes.map(c => [c.step,c.classic.tile,c.selected.tile]), [[42,'4m','6s'],[46,'4m','2s']])
  assert.deepEqual(second.changes[0].readyDraws,[8,5])
  assert.equal(second.net, -864)
  assert.equal(second.withoutMa, -67)
  assert.equal(second.kongMa, -5)
  assert.equal(second.wins[0].reason, 'rob')
  assert.equal((await play({onlyFirst:true})).net, -864)
  const noKan = await play({skipKanAt:61})
  assert.deepEqual(noKan.kans[0].action,{kind:'discard',tile:'7s'})
  assert.equal(noKan.wins[0].source,0)
  assert.equal(noKan.net,-96)
})

test('七对改听从可见牌重新枚举，覆盖保留与提前立直两条路径', v2, async () => {
  for (const [i,s,reason,improving,unseen,net] of [
    [71,1,'keep-flexibility',16,65,176], [38,3,'initiative',16,87,456], [506,3,'initiative',12,84,-108],
  ]) {
    const r = await replay(i,s)
    assert.deepEqual(r.seven[0], {reason,improving,unseen})
    assert.equal(r.net,net)
  }
})

test('四家普通放铳付款倍率，覆盖新牌墙、码数边缘与各类可见张', v2, async () => {
  const {exposure} = await loadPolicy()
  for (let dealer=0; dealer<4; dealer++) for (let seat=0; seat<4; seat++) {
    for (const count of [0,6,20,34]) for (const wall of [19,20,21,35]) {
      const seen = Array.from({length:34}, (_,i) => (i*i+seat+dealer)%5)
      const args = [seat,dealer,count,wall,seen]
      const expected = exposureOracle(...args)
      const actual = exposure(...args)
      assert.ok(actual.every((x,i) => Math.abs(x-expected[i]) < 1e-10))
    }
  }
})

test('同为一向听，防守换打可能失去全部一步有效进张，也可能保住分数', v2, async () => {
  for (const [split,i,s,before,after,delta] of [
    ['confirm',7412,0,16,0,-618], ['confirm',7348,0,12,0,-590], ['dev',504,3,15,8,232],
  ]) {
    const baseline = await replay(i,s,{split,id:'classic'})
    const alternative = await replay(i,s,{split})
    const change = alternative.changes[0]
    assert.equal(change.review.original.generic,1)
    assert.equal(change.review.next.generic,1)
    assert.deepEqual(change.readyDraws,[before,after])
    assert.equal(alternative.net-baseline.net,delta)
  }
})

test('庄买 20 码，立直者点胡额外翻牌会改变是否重新洗码的边界', v2, async () => {
  const {default:game} = await import('../miniprogram/mahjong/engine/table.js')
  const {deal} = await import('../tools/terminator/experiment.mjs')
  const {compareActions} = await loadPolicy()
  const g = deal(439,'dev')
  for (let n=1; n<39; n++) game.autoStep(g)
  assert.equal(g.players[3].riichi,true)
  assert.equal(g.dealerMaCount,20)
  const opts = game.turnOptions(g)
  assert.deepEqual(compareActions(g,1,opts,false,'terminator-v2').selected,{kind:'discard',tile:'9p'})
  // Synthetic wall lengths for settlement only, not sampled deals.
  for (const length of [19,20,21]) {
    const copy = structuredClone(g)
    copy.wall.length = length
    game.takeTurn(copy,{kind:'discard',tile:'9p'})
    game.respond(copy,'win',3)
    assert.equal(copy.results[0].extra.length,1)
    assert.equal(copy.dealerMa.fresh,length<=20)
  }
})

test('71 座 1 首个默听依赖庄码风险，并非改听张数已经达到四分之一', v2, async () => {
  const {default:game} = await import('../miniprogram/mahjong/engine/table.js')
  const {deal} = await import('../tools/terminator/experiment.mjs')
  const {compareActions} = await loadPolicy()
  const g = deal(71,'dev')
  for (let n=1; n<63; n++) game.autoStep(g)
  const decide = () => compareActions(g,1,game.turnOptions(g),false,'terminator-v2')
  const before = decide()
  assert.equal(before.review.reason,'keep-flexibility')
  assert.ok(before.review.improving*4 < before.review.unseen)
  assert.ok(before.review.before.weighted >= 0.06)
  g.dealerMaCount=0
  assert.equal(decide().review.reason,'initiative')
})

test('按副计算庄码差，并把一向听防守对全样本的净贡献和其他分歧分开', () => {
  const rows = [sample(0),sample(1)]
  const r = rows[0].v2[0]
  r.selected.net = -16
  r.selected.withoutMa = -4
  r.change = {step:20,seat:0,hand:['4m','6s'],classic:{kind:'discard',tile:'4m'},
    selected:{kind:'discard',tile:'6s'},review:{reason:'defend',
      before:{raw:0.2,weighted:1.2},after:{raw:0.1,weighted:0.6},
      original:{generic:1,route:1},next:{generic:1,route:1}}}
  const result = audit(rows)
  assert.equal(result.v2Classic.ma.mean,-1.5)
  assert.equal(result.v2Classic.changed,1)
  assert.equal(result.v2Classic.changedDeals,1)
  assert.equal(result.oneAway.net.mean,-2)
  assert.equal(result.further.net.mean,0)
})
