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
function tableProgress({day,today,duel,completed,result}) {
  const date=new Date((duel ? duel.deadline : day+86400000)+8*3600000)
  const deadline='北京时间 '+(date.getUTCMonth()+1)+'月'+date.getUTCDate()+'日 '+date.toISOString().slice(11,16)
  if (duel) {
    const mode=duel.role==='attack'?'挑战':'守擂'
    const risk=duel.role==='attack'?'未完扣 '+duel.stake+' 分':'对方完赛且我未完，扣 '+duel.stake+' 分'
    return {mode,deadline,risk,progress:mode+' · '+duel.opponent+' · 战书 '+duel.stake+' 分'}
  }
  // A settled hand is already included in today. Only the server knows
  // how many complete matches the player finished on earlier days.
  const match=Math.floor((today-(result?1:0))/4)+1
  let progress='今日第 '+match+' 场'
  if (Number.isInteger(completed)) progress+=' · 本季常规已完成 '+completed+' 场'+
    (completed<5?'，争冠还差 '+(5-completed)+' 场':'，已满 5 场可争冠')
  const risk=(match===1?'首场未完记 0 分':'未完扣 12 分')+'，不计完整场次'
  return {mode:'常规',deadline,match,progress,risk}
}
function settlement(peak) {
  const progress=peak?.rulesVersion===3 ? tableProgress(peak) : null
  if (!peak?.result) return progress ? {...peak,display:progress} : peak
  const {result, summary} = peak
  // Keep the source values for the rank animation and its star thresholds.
  return {...peak, result: {...result, remaining: distance(result.remaining, result.rating)},
    display: {...progress,rating: points(result.rating), previous: points(summary?.previous ?? result.previous),
      delta: change(summary || result), handDelta: change(result),
      label: changeLabel(change(summary || result),(summary || result).delta),
      handLabel: changeLabel(change(result),result.delta)}}
}
module.exports = {points, change, changeLabel, distance, standings, settlement}
