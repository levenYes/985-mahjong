const {scoreTone} = require('../../score-tone')
const { forEachMaTransfer } = require('../../engine/ma-payments')
const liabilityNames = {rob:'抢杠', rinshan:'杠爆', fourthSet:'第四副满六番', fourWinds:'四喜包牌', threeDragons:'三元包牌'}

// Unknown scores must never participate in subtraction (null would count as zero).
function roundDelta(score, opening) {
  if (!Number.isSafeInteger(score) || !Number.isSafeInteger(opening)) return null
  return Number.isSafeInteger(score-opening) ? score-opening : null
}

function validLiability({liability,seat,source}) {
  if (!liability) return true
  const {reason,payer}=liability
  return Object.prototype.hasOwnProperty.call(liabilityNames,reason) &&
    Number.isInteger(payer) && payer>=0 && payer<4 && payer!==seat &&
    (reason==='rob' ? payer===source : source===null)
}

function nominalWinPayers(win) {
  return win.source === null ? [0,1,2,3].filter(seat => seat !== win.seat) : [win.source]
}

// Blood battle may continue after a win. Its last table event cannot
// describe the source of an earlier win in the same round.
function winSourceAction(game, win) {
  if (win.source === null) return ''
  const robbed = win.liability?.reason === 'rob' || win.result?.bonuses?.some?.(b=>b?.code==='robbing-kan') ||
    (game.variant !== 'sichuan' && game.event?.fromDiscard === false)
  return robbed ? '被抢杠' : '点炮'
}

function winBillValid(win,blood=false) {
  const {liability,riichiPayment:extra,source,seat}=win
  const payers=win.payers || (!blood && !liability && nominalWinPayers(win))
  const valid=list=>Array.isArray(list) && new Set(list).size===list.length &&
    list.every(i=>Number.isInteger(i) && i>=0 && i<4 && i!==seat && (source===null || i===source) && (!liability || i===liability.payer))
  return validLiability(win) && Number.isSafeInteger(win.result?.pointsPerPayer) && win.result.pointsPerPayer>0 && valid(payers) &&
    (!extra || valid(extra.payers) && extra.payers.every(i=>payers.includes(i)) && Number.isSafeInteger(extra.amount) && extra.amount>0)
}

function winPaymentLabel(win, names, blood=false) {
  if (!winBillValid(win,blood) || win.liability && !Number.isSafeInteger(win.result.totalIncome))
    return '胡分记录不全，请查看本局账单'
  if (blood) return win.payers.map(i=>names[i]).join('、')+(win.payers.length>1?'各付':'付')+win.result.pointsPerPayer+' 分'
  const supplement = win.riichiPayment
  if (win.liability) {
    const who = names[win.liability.payer] || win.liability.payerName
    const reason = liabilityNames[win.liability.reason]
    return win.payers.length ? reason+'，'+who+ '包付三份' + (supplement ? '，立直另付 '+supplement.amount+' 分' : '') + '，共 '+win.result.totalIncome+' 分'
      : reason+'，'+who+'国士听牌，免胡分和包牌码'
  }
  const nominal = nominalWinPayers(win)
  const payers = win.payers || nominal
  const exempt = nominal.filter(seat => !payers.includes(seat))
  if (supplement) {
    const amounts = payers.map(seat => supplement.payers.includes(seat)
      ? names[seat]+'立直加2番，付'+(win.result.pointsPerPayer+supplement.amount)+' 分'
      : names[seat]+'付'+win.result.pointsPerPayer+' 分')
    return amounts.concat(exempt.map(seat => names[seat]+'国士听牌免付')).join('；')
  }
  if (!exempt.length) return (win.source === null ? '其余三家各付' : names[win.source]+'付') + win.result.pointsPerPayer + ' 分'
  const note = exempt.map(seat => names[seat]).join('、') + '国士听牌免付'
  if (!payers.length) return note + '，胡牌实收 0 分'
  return payers.map(seat => names[seat]).join('、') + (payers.length > 1 ? '各付' : '付') + win.result.pointsPerPayer + ' 分，' + note
}

// Use the recorded opening and closing scores as the total, including in old replays.
function roundBills(game, names=game.names, conflict=false) {
  const seats = game.players.map((_, seat) => seat)
  const hits = seats.map(() => 0)
  for (const card of game.dealerMa?.cards || []) hits[card.seat]++
  const bills = seats.map(() => ({win:0, paid:{}, kong:0, ma:0, dealerNetPerMa:0, dealerKongPerMa:0, peers:seats.map(() => 0)}))
  function transfer(kind, from, to, amount, reason) {
    if (from === to || !amount) return
    // In blood battle one player can pay another winner and then win too.
    if (reason) {
      const paid = bills[from].paid
      paid[reason] = (paid[reason] || 0) - amount
    } else bills[from][kind] -= amount
    bills[to][kind] += amount
    bills[from].peers[to] -= amount
    bills[to].peers[from] += amount
  }
  function payment(kind, bill, reason) {
    for (const from of bill.payers) {
      transfer(kind, from, bill.to, bill.amount * (bill.liability ? 3 : 1), reason)
    }
    for (const hit of seats) {
      forEachMaTransfer(hit, game.dealer, bill, (from, to, amount) => {
        // A hit is grouped by seat, but its result belongs to the dealer.
        const net = (to === game.dealer ? amount : 0) - (from === game.dealer ? amount : 0)
        bills[hit].dealerNetPerMa += net
        if (kind === 'kong') bills[hit].dealerKongPerMa += net
        transfer('ma', from, to, hits[hit] * amount)
      })
    }
  }
  const totals=game.players.map((player,i)=>roundDelta(player.score,game.openingScores?.[i]))
  let incomplete=conflict || totals.includes(null) || !!game.dealerMa && !game.dealerMa.delta
  for (const win of game.results) {
    if (conflict || !bills[win.seat] || !winBillValid(win,game.variant==='sichuan')) {incomplete=true;continue}
    const reason = winSourceAction(game,win) || (win.liability ? '包付' : '付自摸分')
    payment('win', {to:win.seat, payers:win.payers || nominalWinPayers(win),
      amount:win.result.pointsPerPayer, liability:win.liability}, reason)
    if (win.riichiPayment) payment('win', {to:win.seat, ...win.riichiPayment}, reason)
  }
  for (const kong of game.kongPayments || []) {
    if (!bills[kong.to] || !kong.payers?.every(i=>bills[i]) || !Number.isSafeInteger(kong.amount) || kong.amount<=0) incomplete=true
    else payment('kong', kong)
  }
  const labels=['查花猪','查大叫','退税']
  for(const b of bills) for(const label of labels) b[label]=0
  for(const a of game.adjustments || []) for(const from of a.payers) transfer(a.label,from,a.to,a.amount)
  const signed = value => value > 0 ? '+' + value : String(value)
  const maKnown = !incomplete && (!game.dealerMa || bills.every((b,i) => b.ma === game.dealerMa.delta[i]))
  return bills.map((bill, seat) => {
    const total = totals[seat]
    const ma = game.dealerMa?.delta?.[seat] || 0
    const parts = [['胡牌',bill.win], ...Object.entries(bill.paid), ['杠分',bill.kong], ['买码',ma], ...labels.map(k=>[k,bill[k]])]
    const remainder = total===null ? null : total - parts.reduce((sum,[,value])=>sum+value,0)
    parts.push(['其他已记分',remainder])
    const peers = []
    const settled = !incomplete && remainder === 0 && bill.ma === ma && Number.isSafeInteger(total)
    if (settled) {
      bill.peers.forEach((net, other) => {
        if (net > 0) peers.push('从' + names[other] + '净收 ' + net + ' 分')
        if (net < 0) peers.push('向' + names[other] + '净付 ' + (-net) + ' 分')
      })
    }
    const amounts = (incomplete ? [] : parts.filter(([,n]) => n)).concat([['合计',total]]).map(([label,value]) => ({
      label, amount:value===null?'待核实':signed(value) + (label === '合计' ? ' 分' : ''), tone:scoreTone(value)
    }))
    // 原生列表内的动态下标和 length 组合在切换账单时可能失效。保留完整数值供明细使用。
    if (amounts.length === 2) amounts[0].reasonOnly = true
    const winDelta = settled ? bill.win + Object.values(bill.paid).reduce((a,b)=>a+b,0) : null
    return {owner:names[seat], amounts, winDelta,
      dealerNetPerMa:maKnown ? bill.dealerNetPerMa : null,
      dealerKongPerMa:maKnown ? bill.dealerKongPerMa : null,
      summary:amounts.map(part => part.label+' '+part.amount).join('　'), peerLines:peers, peers:peers.join(' · ')}
  })
}
function fourthSetNotes(game, tileLabel, names=game.names, exact=true) {
  if (game.phase !== 'ended') return []
  return game.players.flatMap((player,seat) => {
    const review = player.fourthSetReview
    if (!review) return []
    const win = game.results.find(result => result.seat === seat)
    const meld = player.melds[3]
    const intro = names[review.source]+'供'+tileLabel(meld.tile)+'，'+names[seat]+'成第四副。'
    let reason
    if (win && (!Number.isSafeInteger(win.result?.totalFan) || !validLiability(win))) reason = '胡牌记录不全，请查看本局账单。'
    else if (win && !exact) reason = '胡牌'+tileLabel(win.tile)+'，共'+win.result.totalFan+'番。'+
      (review.waits.includes(win.tile)?'成副时这张牌已达六番。':'')+'胡分未核实，请查看本局账单。'
    else if (!review.waits.length) reason = '成副时没有达到六番的听口。'
    else if (!win || win.source !== null) reason = '本局未由'+names[seat]+'自摸，第四副包付未触发。'
    else {
      const final = '最终自摸'+tileLabel(win.tile)+'，共'+win.result.totalFan+'番。'
      if (win.liability && win.liability.reason !== 'fourthSet') reason = final+'优先按'+liabilityNames[win.liability.reason]+'结算。'
      else if (!review.waits.includes(win.tile)) reason = final+'这张牌在成副时未达六番，第四副包付未触发。'
      else if (win.result.totalFan < 6) reason = final+'这张牌成副时达标，最终自摸未满六番。'
      else if (win.liability?.reason === 'fourthSet') reason = final+'这张牌成副时已达六番，'+winPaymentLabel(win,names)+'。'
      else reason = final+'本局记录为'+winPaymentLabel(win,names)+'。'
    }
    return [{seat,text:intro+reason}]
  })
}
module.exports = {roundBills, roundDelta, validLiability, winPaymentLabel, winSourceAction, fourthSetNotes}
