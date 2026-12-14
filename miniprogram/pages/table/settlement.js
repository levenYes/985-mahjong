// Mirrors server/settlement.mjs for historical points. Verified by score-trend.test.mjs.
// Scores and tea use integer hundredths of a point throughout the allocation.
const lossLimit = 920 * 100
function settlementScores(seats, tea) {
  const rows = seats.map(seat => ({current: seat.points, credit: 0}))
  let remaining = tea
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
  if (afterTea.every(score => score >= -lossLimit)) return afterTea

  const settled = afterTea.map(score => Math.max(score, -lossLimit))
  const pool = settled.reduce((sum, score) => sum + Math.max(0, -score), 0)
  const winners = []
  let totalWeight = BigInt(0)
  afterTea.forEach((score, index) => {
    if (score > 0) {
      const weight = BigInt(score)
      winners.push({index, weight})
      totalWeight += weight
    }
  })

  // Keep proportional products exact even when the room has accumulated large scores.
  let leftover = pool
  for (const winner of winners) {
    const numerator = BigInt(pool) * winner.weight
    const share = Number(numerator / totalWeight)
    settled[winner.index] = share
    leftover -= share
    winner.remainder = numerator % totalWeight
  }
  // Distribute the last hundredths by largest remainder, then by seat order.
  winners.sort((a, b) => Number(b.remainder - a.remainder) || a.index - b.index)
  for (let i = 0; i < leftover; i++) settled[winners[i].index]++
  return settled
}
module.exports = {settlementScores}
