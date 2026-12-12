import assert from 'node:assert/strict'
import game from '../../miniprogram/mahjong/engine/table.js'
import fair from '../../miniprogram/mahjong/fair/protocol.js'
import { createHash } from 'node:crypto'

const [mode, split, start, count] = process.argv.slice(2)
const candidate = mode === 'classic' ? null : await import('./player.mjs')
assert.ok(['classic', 'new'].includes(mode))
assert.ok(Number.isSafeInteger(+start) && +start >= 0 && Number.isSafeInteger(+count) && +count > 0)
for (let i = +start; i < +start + +count; i++) {
  const seat = i % 4
  const key = fair.hash(['985-sparrow-v1', split, i])
  const g = game.newRound(undefined, 20, { key })
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([g.dealer, g.players.map((p) => p.hand), g.wall]))
    .digest('hex')
  const picks = g.players.map((p, s) =>
    candidate && s === seat ? candidate.exchange(p.hand.slice()) : game.suggestExchange(p.hand),
  )
  game.exchangeAll(g, picks)
  let steps = 0
  while (g.phase !== 'ended') {
    assert.ok(++steps <= 600)
    if (!candidate || game.actor(g) !== seat || g.phase === 'kokushiRoll') game.autoStep(g)
    else {
      const responding = g.phase !== 'turn'
      const options = responding
        ? game.responseOptions(g, seat).map((kind) => ({ kind }))
        : game.turnOptions(g)
      const a = candidate.choose(g, seat, options, responding)
      if (responding) game.respond(g, a.kind, seat)
      else game.takeTurn(g, a)
    }
  }
  assert.equal(
    g.players.reduce((n, p) => n + p.score, 0),
    0,
  )
  const p = g.players[seat],
    win = g.results.find((w) => w.seat === seat)
  console.log(
    JSON.stringify({
      i,
      seat,
      fingerprint,
      dealer: g.dealer,
      score: p.score,
      base: p.score - (g.dealerMa?.delta[seat] || 0),
      win: !!win,
      self: win?.source === null,
      loss: g.results.some((w) => w.source === seat),
      draw: !g.results.length,
      open: p.melds.length,
      ready: p.riichi,
      fan: win?.result.totalFan,
      shape: win?.result.qualifications.map((q) => q.code),
    }),
  )
}
