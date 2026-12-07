const {tileLabel} = require('../../engine/tiles')
const windTiles = ['east', 'south', 'west', 'north']
const dragonTiles = ['red', 'green', 'white']

function calledHonors(melds, family) {
  return family.filter(tile => melds.some(meld => meld.kind !== 'concealedKan' && meld.tile === tile))
}

function warningKinds(melds) {
  const kinds = []
  if (calledHonors(melds, windTiles).length >= 2) kinds.push('winds')
  if (calledHonors(melds, dragonTiles).length >= 2) kinds.push('dragons')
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

function activeMeldWarning(game, seat) {
  const player = game.players[seat]
  if (!seat || player.riichi || game.phase === 'exchange' || game.phase === 'ended' ||
      game.wallCount < 3 || player.melds.length >= 4) return null

  const claim = game.wallCount < 5 ? '明杠' : '碰或明杠'
  const details = []
  for (const family of [windTiles, dragonTiles]) {
    const called = calledHonors(player.melds, family)
    if (called.length !== 2) continue
    const remaining = family.filter(tile => !player.melds.some(meld => meld.tile === tile))
    if (!remaining.length) continue
    const wind = family === windTiles
    const name = tile => tileLabel(tile) + (wind ? '风' : '')
    const tiles = remaining.map(name).join('或')
    details.push({label:wind ? '四喜' : '三元',
      text:'已亮' + called.map(name).join('、') + '。你打' + tiles + '让对方' + claim +
        '，对方之后自摸' + (wind ? '大四喜或小四喜' : '大三元') + '，由你包三份。'})
  }
  if (player.melds.length === 3) {
    details.push({label:'9张落地', text:'已落地三副。你供牌让对方' + claim +
      '成第四副，若当时单听的牌型满六番，对方之后自摸，由你包三份。'})
  }
  return details.length ? {label:details.map(row => row.label).join(' · '), details} : null
}

module.exports = {newMeldWarnings, activeMeldWarning}
