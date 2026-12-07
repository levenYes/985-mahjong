const { forEachMaTransfer } = require('../../engine/ma-payments')
const liabilityNames = {rob:'抢杠', rinshan:'杠爆', fourthSet:'第四副满六番', fourWinds:'四喜包牌', threeDragons:'三元包牌'}

function nominalWinPayers(win) {
  return win.source === null ? [0,1,2,3].filter(seat => seat !== win.seat) : [win.source]
}

function winPaymentLabel(win, names) {
  if (win.liability) {
    const who = win.liability.payerName || names[win.liability.payer]
    const reason = liabilityNames[win.liability.reason]
    return win.payers.length ? reason+'，'+who+'包付三份，共 '+win.result.totalIncome+' 分'
      : reason+'，'+who+'国士听牌，免胡分和包牌码'
  }
  const nominal = nominalWinPayers(win)
  const payers = win.payers || nominal
  const exempt = nominal.filter(seat => !payers.includes(seat))
  if (!exempt.length) return (win.source === null ? '其余三家各付' : names[win.source]+'付') + win.result.pointsPerPayer + ' 分'
  const note = exempt.map(seat => names[seat]).join('、') + '国士听牌免付'
  if (!payers.length) return note + '，胡牌实收 0 分'
  return payers.map(seat => names[seat]).join('、') + (payers.length > 1 ? '各付' : '付') + win.result.pointsPerPayer + ' 分，' + note
}

// Use the recorded opening and closing scores as the total, including in old replays.
function roundBills(game) {
  const seats = game.players.map((_, seat) => seat)
  const hits = seats.map(() => 0)
  for (const card of game.dealerMa?.cards || []) hits[card.seat]++
  const bills = seats.map(() => ({win:0, kong:0, ma:0, dealerNetPerMa:0, peers:seats.map(() => 0)}))
  function transfer(kind, from, to, amount) {
    if (from === to || !amount) return
    bills[from][kind] -= amount
    bills[to][kind] += amount
    bills[from].peers[to] -= amount
    bills[to].peers[from] += amount
  }
  function payment(kind, bill) {
    for (const from of bill.payers) {
      transfer(kind, from, bill.to, bill.amount * (bill.liability ? 3 : 1))
    }
    for (const hit of seats) {
      forEachMaTransfer(hit, game.dealer, bill, (from, to, amount) => {
        if (from === game.dealer) bills[hit].dealerNetPerMa -= amount
        if (to === game.dealer) bills[hit].dealerNetPerMa += amount
        transfer('ma', from, to, hits[hit] * amount)
      })
    }
  }
  for (const win of game.results) {
    payment('win', {to:win.seat, payers:win.payers || nominalWinPayers(win),
      amount:win.result.pointsPerPayer, liability:win.liability})
  }
  for (const kong of game.kongPayments || []) payment('kong', kong)
  const signed = value => value > 0 ? '+' + value : String(value)
  return bills.map((bill, seat) => {
    const total = game.players[seat].score - game.openingScores[seat]
    const ma = game.dealerMa?.delta[seat] || 0
    const remainder = total - bill.win - bill.kong - ma
    const parts = [['胡牌',bill.win], ['杠分',bill.kong], ['买码',ma], ['其他已记分',remainder]]
    const peers = []
    if (!remainder && bill.ma === ma) {
      bill.peers.forEach((net, other) => {
        if (net > 0) peers.push('从' + game.names[other] + '净收 ' + net + ' 分')
        if (net < 0) peers.push('向' + game.names[other] + '净付 ' + (-net) + ' 分')
      })
    }
    return {dealerNetPerMa:bill.dealerNetPerMa, summary:parts.filter(([,n]) => n).map(([label,n]) => label+' '+signed(n)).concat('合计 '+signed(total)+' 分').join('　'),
      peers:peers.join(' · ')}
  })
}
module.exports = {roundBills, winPaymentLabel}
