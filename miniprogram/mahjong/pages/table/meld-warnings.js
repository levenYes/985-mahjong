const {windTiles, dragonTiles, minWallForKan, minWallForPon} = require('../../engine/call-rules')
const {tileLabel} = require('../../engine/tiles')
const {unseenCopies} = require('../../engine/wait-hint')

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
  for (let seat = 0; seat < game.players.length; seat++) {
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

function activeMeldWarning(game, seat, observedCaller) {
  const player = game.players[seat]
  if (player.riichi || game.phase === 'exchange' || game.phase === 'ended' ||
      game.wallCount < minWallForKan || player.melds.length >= 4) return null

  const personalRisk = !observedCaller && seat !== 0
  const supplier = personalRisk ? '你' : '其他玩家'
  const caller = observedCaller || (seat === 0 ? '你' : '对方')
  const payer = personalRisk ? '你' : '供牌人'
  const claim = game.wallCount < minWallForPon ? '明杠' : '碰或明杠'
  const details = []
  for (const family of [windTiles, dragonTiles]) {
    const called = calledHonors(player.melds, family)
    if (called.length !== 2) continue
    const remaining = family.filter(tile => !player.melds.some(meld => meld.tile === tile))
    if (!remaining.length) continue
    const wind = family === windTiles
    const name = tile => tileLabel(tile) + (wind ? '风' : '')
    const tiles = remaining.map(name).join('或')
    details.push({label:wind ? '四喜' : '三元', riskTiles:remaining,
      text:'已亮' + called.map(name).join('、') + '。' + supplier + '打' + tiles + '让' + caller + claim +
        '，' + caller + '之后自摸' + (wind ? '大四喜或小四喜' : '大三元') + '，由' + payer + '包三份。'})
  }
  if (player.melds.length === 3) {
    details.push({label:'9张落地', text:'已落地三副。' + supplier + '供牌让' + caller + claim +
      '成第四副时逐张判定六番听口。' + caller + '之后自摸当时达标的牌且满六番，由' + payer + '包三份。'})
  }
  return details.length ? {label:details.map(row => row.label).join(' · '), details} : null
}

function honorDiscardRisks(game, players, positions) {
  const risks = {}
  // At the end of the wall only an open kong can claim a discard.
  const needed = game.wallCount < minWallForPon ? 3 : 2
  let unseen
  for (const {seat, warning} of players) {
    if (!seat || !warning) continue
    for (const detail of warning.details) {
      if (!detail.riskTiles) continue
      if (!unseen) unseen = unseenCopies(game)
      for (const tile of detail.riskTiles) {
        if (unseen[tile] >= needed) {
          const name = dragonTiles.includes(tile) ? '大三元' : '四喜'
          risks[tile] = positions[seat] + ' · 当心包' + name
        }
      }
    }
  }
  return risks
}

function assignedHonorPayer(game, seat) {
  const ended = game.phase === 'ended'
  const win = ended && game.results.find(result => result.seat === seat)
  if (win && !Array.isArray(win.payers)) return null
  const liability = ended ? win?.liability : game.players[seat].honorLiability
  if (!liability || !['fourWinds','threeDragons'].includes(liability.reason)) return null
  const payer = liability.payer
  if (!Number.isInteger(payer) || payer === seat || !game.names[payer]) return null
  const winds = liability.reason === 'fourWinds'
  const type = winds ? '四喜' : '三元'
  const name = liability.payerName || game.names[payer]
  const label = name + '包' + type
  const text = ended
    ? (win.payers.length ? '本局由' + name + '向' + game.names[seat] + '包付三份。'
      : name + '国士听牌，本局免付。')
    : name + '供了第三种' + (winds ? '风牌' : '三元牌') + '。若' + game.names[seat] +
      '自摸' + (winds ? '大四喜或小四喜' : '大三元') + '，由' + name + '包三份。'
  return {label, text}
}

function assignedFourthPayer(game, seat) {
  const win = game.results.find(result => result.seat === seat && result.liability?.reason === 'fourthSet')
  if (win && !Array.isArray(win.payers)) return null
  const payer = game.players[seat].fourthSetPayer ?? win?.liability.payer
  if (!Number.isInteger(payer) || payer === seat || !game.names[payer]) return null
  const supplier = game.names[payer], caller = game.names[seat]
  const label = game.phase === 'ended' && !win ? '本局未包' : supplier + '已包' + caller
  const detail = game.phase === 'ended'
    ? (win ? (win.payers.length ? supplier + '已付三份' : '本局免付') : '本局未触发包付')
    : caller + (game.players[seat].fourthSetByWait ? '自摸成副时达标的牌且满六番，' : '自摸满六番，') + supplier + '付三份'
  return {label, detail}
}

module.exports = {newMeldWarnings, activeMeldWarning, honorDiscardRisks, assignedHonorPayer, assignedFourthPayer}
