// Mirrors server/settlement.mjs for historical points. Verified by score-trend.test.mjs.
// Scores and tea use integer hundredths of a point throughout the allocation.
const lossLimit = 920 * 100
const sum = values => values.reduce((total,value)=>total+value,0)

// Largest remainder, then seat order. Keep products exact even in long sessions.
function split(amount, indices, weights) {
  const total = BigInt(sum(indices.map(i=>weights[i])))
  const shares = weights.map(()=>0)
  let left = amount
  const order = indices.map(i=>{
    const product = BigInt(amount)*BigInt(weights[i])
    shares[i] = Number(product/total)
    left -= shares[i]
    return {i,remainder:product%total}
  })
  order.sort((a,b)=>Number(b.remainder-a.remainder) || a.i-b.i)
  for(let j=0;j<left;j++) shares[order[j].i]++
  return shares
}

function chargeWinners(scores, amount, weights) {
  let indices = weights.map((_,i)=>i).filter(i=>weights[i]>0)
  while(amount>0) {
    if(!indices.length) throw new RangeError('按 920 封顶无法分摊，请核对报销金额')
    const shares = split(amount,indices,weights)
    for(const i of indices) {
      const debit = Math.min(scores[i]+lossLimit,shares[i])
      scores[i] -= debit
      amount -= debit
    }
    indices = indices.filter(i=>scores[i]>-lossLimit)
  }
}

function settlementScores(seats, tea, withExpenses=false) {
  const paid = seats.map(s=>withExpenses ? s.reimbursement || 0 : 0)
  const {settled} = settlementBase(seats,tea,sum(paid))
  return settled.map((score,i)=>score+paid[i])
}

// Reserve expenses before returning advances. Expose the same intermediate
// amounts to the bill so that caps and rounding follow the settlement exactly.
function settlementBase(seats,tea,expense) {
  const rows = seats.map(seat => ({current: seat.points, credit: 0}))
  let remaining = tea-expense
  let eligible = rows.filter(row => row.current < 0)
  while (remaining > 0 && eligible.length) {
    const share = Math.max(1, Math.floor(remaining / eligible.length))
    for (const row of eligible) {
      const credit = Math.min(share, -row.current - row.credit, remaining)
      row.credit += credit
      remaining -= credit
    }
    eligible = eligible.filter(row => row.current + row.credit < 0)
  }
  const afterTea = rows.map(row => row.current + row.credit)
  const settled = afterTea.map(score => Math.max(score, -lossLimit))
  if(afterTea.some(score=>score<=-lossLimit)) {
    // Reserve every advance before allocating the actual losses to winners.
    const pool = sum(settled.map(score=>Math.max(0,-score)))-expense
    const winners = afterTea.map((_,i)=>i).filter(i=>afterTea[i]>0)
    const gains = pool>0 ? split(pool,winners,afterTea) : afterTea.map(()=>0)
    for(const i of winners) settled[i]=gains[i]
    if(pool<0) chargeWinners(settled,-pool,afterTea)
  } else if(remaining<0) {
    // Only the part that would exceed 920 passes to the original winners.
    const members = seats.map((_,i)=>i).filter(i=>!seats[i].spectator)
    const shares = split(-remaining,members,seats.map(()=>1))
    let overflow=0
    for(const i of members) {
      const debit=Math.min(shares[i],settled[i]+lossLimit)
      settled[i]-=debit
      overflow+=shares[i]-debit
    }
    chargeWinners(settled,overflow,afterTea)
  }
  return {settled,afterTea}
}
module.exports = {settlementScores,settlementBase}
