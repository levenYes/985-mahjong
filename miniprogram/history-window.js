const historyDays = 15
const dayMs = 86400000
const beijingOffset = 8 * 3600000

function dayStart(timestamp) {
  return Math.floor((timestamp + beijingOffset) / dayMs) * dayMs - beijingOffset
}

function historyStart(timestamp) { return dayStart(timestamp) - (historyDays - 1) * dayMs }
function historyExpiry(timestamp) { return dayStart(timestamp) + historyDays * dayMs }

function beijingMinute(timestamp) {
  return new Date(timestamp + beijingOffset).toISOString().slice(0,16).replace('T',' ')
}

module.exports = {historyDays, dayMs, dayStart, historyStart, historyExpiry, beijingMinute}
