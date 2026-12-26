// Round only at the rendering boundary. A match's visible change must
// reconcile the two scores even when they straddle a rounding boundary.
const points = n => Number.isFinite(n) ? Math.round(n) : n
function change({previous, rating, delta}) {
  if (!Number.isFinite(delta)) return delta
  const start = Number.isFinite(previous) ? previous : rating - delta
  return Number.isFinite(start) ? points(start + delta) - points(start) :
    Math.sign(delta) * Math.round(Math.abs(delta))
}
function changeLabel(visible,actual) {
  if (visible===0 && actual) return actual>0 ? '涨幅不足 1 分' : '降幅不足 1 分'
  return (visible>0?'+':'')+visible
}
function distance(n, rating) {
  if (n > 0 && n < 1) return '不足 1'
  if (Number.isFinite(rating) && Number.isFinite(n)) return points(rating + n) - points(rating)
  return points(n)
}

function standings(board) {
  const {mine, last} = board
  const row = p => ({...p, rating: points(p.rating)})
  return {...board,
    mine: {...row(mine), best: points(mine.best), remaining: distance(mine.remaining, mine.rating), gap: distance(mine.gap, mine.rating)},
    rows: board.rows.map(row),
    previous: (board.previous || []).map(row),
    last: last && {...last, delta: change(last)}
  }
}
function settlement(peak) {
  if (!peak?.result) return peak
  const {result, summary} = peak
  // Keep the source values for the rank animation and its star thresholds.
  return {...peak, result: {...result, remaining: distance(result.remaining, result.rating)},
    display: {rating: points(result.rating), previous: points(summary?.previous ?? result.previous),
      delta: change(summary || result), handDelta: change(result),
      label: changeLabel(change(summary || result),(summary || result).delta),
      handLabel: changeLabel(change(result),result.delta)}}
}
module.exports = {points, change, changeLabel, distance, standings, settlement}
