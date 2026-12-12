import assert from 'node:assert/strict'
import game from '../../miniprogram/mahjong/engine/table.js'
import fair from '../../miniprogram/mahjong/fair/protocol.js'
import {compareActions, strategyName} from './strategy.mjs'

export function deal(index, split) {
  assert.ok(Number.isSafeInteger(index) && index >= 0, '需要非负整数种子')
  assert.ok(['dev','eval','confirm','trial','fourth'].includes(split), '请选择 dev、eval、confirm、trial 或 fourth')
  const domain = split === 'fourth' ? '985-terminator-v4' : split === 'trial' ? '985-terminator-v3' :
    split === 'confirm' ? '985-terminator-v2' : '985-terminator-v1'
  const key = fair.hash([domain, split, index])
  const g = game.newRound(undefined, 20, {key})
  game.exchangeAll(g, g.players.map(p => game.suggestExchange(p.hand)))
  return g
}

function outcomes(g) {
  assert.equal(g.phase, 'ended')
  const rows = g.players.map((p, seat) => {
    const net = p.score - g.openingScores[seat]
    return {
      net,
      withoutMa: net - (g.dealerMa?.delta[seat] || 0),
      win: Number(g.results.some(w => w.seat === seat)),
      dealIn: Number(g.results.some(w => w.source === seat)),
      riichi: Number(p.riichi),
    }
  })
  assert.equal(rows.reduce((sum, r) => sum + r.net, 0), 0)
  return rows
}

function decision(g, seat) {
  const responding = g.phase !== 'turn'
  const options = responding ? game.responseOptions(g, seat).map(kind => ({kind})) : game.turnOptions(g)
  return [g, seat, options, responding]
}

function apply(g, seat, action) {
  if (g.phase === 'turn') {
    game.takeTurn(g, action)
    return ['takeTurn', action]
  }
  game.respond(g, action.kind, seat)
  return ['respond', action.kind, seat]
}

function finish(g, decide) {
  const actions = []
  let step = 0
  while (g.phase !== 'ended') {
    assert.ok(++step <= 600, '牌局未结束')
    const seat = game.actor(g)
    if (g.phase === 'kokushiRoll' || seat === null) {
      game.autoStep(g)
      continue
    }
    const action = decide(decision(g, seat), step)
    actions.push(apply(g, seat, action))
  }
  return {outcomes:outcomes(g), actions, final:g}
}

function describe(g, seat, step, {classic, selected, hint, review}) {
  return {
    step, seat, wallCount:g.wall.length, indicators:g.indicators.slice(),
    hand:g.players[seat].hand.slice(), classic, selected, ...(hint ? {hint} : {}), ...(review ? {review} : {}),
  }
}

function differs({classic,selected}) {
  return selected.kind !== classic.kind || selected.tile !== classic.tile
}

// Independent full run, also usable for a serialized post-exchange position.
export function play(initial, id = 'classic', target = 0) {
  strategyName(id)
  assert.ok(Number.isInteger(target) && target >= 0 && target < 4, '座位为 0–3')
  let change, protection, revision
  const result = finish(structuredClone(initial), (args, step) => {
    const [g, seat] = args
    const choice = compareActions(...args, seat === target ? id : 'classic')
    if (!revision && choice.previous) revision = {step,previous:choice.previous,selected:choice.selected,...choice.review}
    if (!protection && choice.review?.reason === 'protect-draws') {
      protection = describe(g, seat, step, choice)
    }
    if (!change && differs(choice)) change = describe(g, seat, step, choice)
    return choice.selected
  })
  return {...result, change, ...(revision ? {revision} : {}), ...(protection ? {protection} : {})}
}

// Share only the deterministic, identical prefix. Each seat gets a separate
// counterfactual with three classic opponents, never four challengers together.
export function paired(index, split, id) {
  strategyName(id)
  const initial = deal(index, split)
  const branches = new Map()
  const base = finish(structuredClone(initial), (args, step) => {
    const [g, seat] = args
    const choice = compareActions(...args, branches.has(seat) ? 'classic' : id)
    if (differs(choice)) {
      const copy = structuredClone(g)
      apply(copy, seat, choice.selected)
      const alt = play(copy, id, seat)
      branches.set(seat, {change:describe(g, seat, step, choice), selected:alt.outcomes[seat]})
    }
    return choice.classic
  })
  if (id === 'classic') {
    // Zero-change control must run the old driver, not compare an output with itself.
    const actions = []
    while (initial.phase !== 'ended') {
      game.autoStep(initial, game.actor(initial), action => actions.push(action))
    }
    assert.deepEqual(actions, base.actions)
    assert.deepEqual(initial, base.final)
  }
  return base.outcomes.map((classic, seat) => ({classic, selected:{...classic}, ...branches.get(seat)}))
}

const mean = values => values.reduce((a, b) => a + b, 0) / values.length

export function summarize(deals) {
  assert.ok(deals.length && deals.every(rows => rows.length === 4), '需要完整的四座配对')
  const rows = deals.flat()
  const changed = rows.filter(row => row.change)
  const result = {deals:deals.length, pairs:rows.length, changed:changed.length,
    changedDeals:deals.filter(d => d.some(row => row.change)).length}
  for (const key of Object.keys(rows[0].classic)) {
    const diffs = deals.map(d => mean(d.map(r => r.selected[key] - r.classic[key])))
    const delta = mean(diffs)
    const se = Math.sqrt(mean(diffs.map(x => (x - delta) ** 2)) / (deals.length - 1))
    result[key] = {
      classic:mean(rows.map(r => r.classic[key])),
      selected:mean(rows.map(r => r.selected[key])),
      delta,
      ci95:deals.length > 1 ? [delta - 1.96 * se, delta + 1.96 * se] : null,
    }
  }
  return result
}
