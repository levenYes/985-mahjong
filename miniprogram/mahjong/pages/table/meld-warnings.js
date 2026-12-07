const windTiles = ['east', 'south', 'west', 'north']
const dragonTiles = ['red', 'green', 'white']

function warningKinds(melds) {
  const called = new Set(melds.filter(meld => meld.kind !== 'concealedKan').map(meld => meld.tile))
  const kinds = []
  if (windTiles.filter(tile => called.has(tile)).length >= 2) kinds.push('winds')
  if (dragonTiles.filter(tile => called.has(tile)).length >= 2) kinds.push('dragons')
  if (melds.length >= 3) kinds.push('nine')
  return kinds
}

const labels = {winds:'四喜报警', dragons:'三元报警', nine:'9张落地'}

function newMeldWarnings(previous, game) {
  if (!previous || previous.round !== game.round || game.phase === 'ended') return []
  const notices = []
  for (let seat = 1; seat < game.players.length; seat++) {
    const before = previous.players[seat].melds
    const after = game.players[seat].melds
    if (before.length === after.length) continue
    const known = warningKinds(before)
    for (const kind of warningKinds(after)) {
      if (!known.includes(kind)) notices.push({kind, label:labels[kind], seat, name:game.names[seat]})
    }
  }
  return notices
}

module.exports = {newMeldWarnings}
