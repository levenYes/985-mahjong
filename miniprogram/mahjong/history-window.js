const dayMs = 86400000
const beijingOffset = 8 * 3600000

function dayStart(timestamp) {
  return Math.floor((timestamp + beijingOffset) / dayMs) * dayMs - beijingOffset
}

function historyStart(timestamp) { return dayStart(timestamp) - 29 * dayMs }

function beijingMinute(timestamp) {
  return new Date(timestamp + beijingOffset).toISOString().slice(0,16).replace('T',' ')
}

module.exports = {dayMs, dayStart, historyStart, beijingMinute}
