import bot from '../../miniprogram/mahjong/engine/bot.js'
import hints from '../../miniprogram/mahjong/engine/wait-hint.js'

export function strategyName(id = 'classic') {
  if (id === 'classic') return '经典'
  if (id === 'terminator') return '麻将终结者'
  throw Error('未知策略，请选择 classic 或 terminator')
}

// Whitelist the current seat's observations. passedDiscards records public
// discards that survived while the opponent's hand and indicators were unchanged.
function observe(g, seat, options, responding) {
  return {
    players: g.players.map((p, i) => ({
      ...(i === seat ? { hand: p.hand.slice() } : {}),
      river: p.river.slice(),
      melds: p.melds.map(({kind, tile}) => ({kind, tile})),
      riichi: p.riichi,
      passedDiscards: p.passedDiscards?.slice(),
    })),
    discards: g.discards,
    wall: {length: g.wall.length},
    indicators: g.indicators.slice(),
    drawn: responding ? null : g.drawn,
    pending: responding && g.pending ? {tile: g.pending.tile} : null,
    options: options.map(({kind, tile}) => ({kind, tile})),
  }
}

function earlyRiichi(view, seat, classic) {
  if (classic.kind !== 'discard' || view.wall.length < 24 || view.players.some(p => p.riichi)) return
  if (!view.options.some(o => o.kind === 'riichi' && o.tile === classic.tile)) return

  // waitHint expects a seat-relative view and counts only qualifying wins.
  // Unseen copies include opponents' hands. They are not guaranteed wall draws.
  const players = view.players.slice(seat).concat(view.players.slice(0, seat))
  const index = players[0].hand.indexOf(classic.tile)
  const hint = hints.waitHint({phase:'turn', actor:0, players, indicators:view.indicators,
    options:view.options}, index, true)
  if (hint?.total > 0) return hint
}

// Compute the original decision once even when comparing the two policies.
export function compareActions(g, seat, options, responding, id = 'classic') {
  strategyName(id)
  const view = observe(g, seat, options, responding)
  const classic = bot.chooseAction(view, seat, view.options, responding)
  const hint = id === 'terminator' && !responding && earlyRiichi(view, seat, classic)
  if (!hint) return {classic, selected:classic}
  return {classic, selected:{kind:'riichi', tile:classic.tile}, hint}
}

export function chooseAction(g, seat, options, responding, id = 'classic') {
  return compareActions(g, seat, options, responding, id).selected
}
