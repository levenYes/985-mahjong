const api = require('../../room')

const ranges = [
  {key:'all', label:'全部'}, {key:'today', label:'今天'},
  {key:'week', label:'近7天'}, {key:'month', label:'近30天'}, {key:'custom', label:'自选时间'}
]
const pad = n => String(n).padStart(2, '0')
const clockKey = date => pad(date.getHours()) + ':' + pad(date.getMinutes())
function dateKey(date) {
  return date.getFullYear() + '-' + pad(date.getMonth()+1) + '-' + pad(date.getDate())
}
function daysBack(date, days) {
  const start = new Date(date)
  start.setDate(start.getDate() - days)
  return dateKey(start)
}
function timeLabel(timestamp) {
  const date = new Date(timestamp)
  return dateKey(date).replace(/-/g,'/') + ' ' + clockKey(date)
}
const scoreLabel = score => (score > 0 ? '+' : '') + score + ' 分'

function playerStandings(matches) {
  const players = new Map()
  for (const match of matches) {
    for (const [seat, participant] of match.participants.entries()) {
      const {key, name, score} = participant
      // Matches arrive newest first, so a renamed player keeps their most recent name.
      if (!players.has(key)) players.set(key, {key, name, mine:seat === 0, gain:0, loss:0})
      const player = players.get(key)
      player.gain += Math.max(0, score)
      player.loss += Math.min(0, score)
    }
  }
  return Array.from(players.values(), player => {
    const net = player.gain + player.loss
    return {...player, net, gainLabel:scoreLabel(player.gain), lossLabel:scoreLabel(player.loss),
      netLabel:scoreLabel(net), tone:net > 0 ? 'gain' : net < 0 ? 'loss' : ''}
  }).sort((a,b) => b.net - a.net)
}

function entries(items, rounds) {
  let previousDay
  return items.map(row=>{
    const time=timeLabel(row.finished), [day,clock]=time.split(' ')
    const score=rounds ? row.delta : row.total
    const dayHeading=day===previousDay ? '' : day
    previousDay=day
    return {...row, entryKey:rounds ? row.round : row.id, time, clock, dayHeading,
      others:rounds ? '' : row.names.slice(1).join('、'), amount:scoreLabel(score),
      tone:score>0?'gain':score<0?'loss':''}
  })
}

Page({
  data: {matchId:'', items:[], loading:true, error:'', partial:false, ranges, range:'all', start:'', end:'', today:''},
  onLoad(query) {
    this.setData({matchId:query.id || ''})
    return this.load()
  },
  async load() {
    const id = this.data.matchId
    this.setData({loading:true,error:''})
    try {
      if (id) {
        const {items} = await api.call('mjmatchrounds',{id})
        const last = items[items.length-1]
        this.setData({items:entries(items,true), total:last ? scoreLabel(last.total) : '',
          time:last ? timeLabel(last.finished) : '', partial:!!last && items.length<last.round})
      } else {
        const {items} = await api.call('mjmatches',{})
        this.matches = items
        this.applyRange(this.data.range)
      }
    } catch (error) { this.setData({error:error.message || '读取回放失败'}) }
    finally { this.setData({loading:false}) }
  },
  applyRange(range, custom = this.customRange) {
    const now = new Date(), today = dateKey(now)
    let start = '', end = '', startTime = '00:00', endTime = '23:59'
    if (range === 'custom') {
      this.customRange = custom || {start:daysBack(now,6), end:today, startTime, endTime}
      ;({start,end,startTime,endTime} = this.customRange)
    } else if (range !== 'all') {
      start = daysBack(now, {today:0, week:6, month:29}[range])
      end = today
    }
    const first = start + ' ' + startTime, last = end + ' ' + endTime
    const rows = (this.matches || []).filter(row => {
      if (!start) return true
      const date = new Date(row.finished)
      const minute = dateKey(date) + ' ' + clockKey(date)
      return minute >= first && minute <= last
    })
    let gained = 0, lost = 0, wins = 0, losses = 0, rounds = 0
    for (const row of rows) {
      rounds += row.round
      if (row.total > 0) { gained += row.total; wins++ }
      if (row.total < 0) { lost += row.total; losses++ }
    }
    this.setData({range, start, end, startTime, endTime, today, items:entries(rows,false),
      standings:playerStandings(rows.filter(row=>Array.isArray(row.participants))),
      standingsIncomplete:rows.some(row=>!Array.isArray(row.participants)),
      net:scoreLabel(gained + lost), gained:scoreLabel(gained), lost:scoreLabel(lost),
      wins, losses, ties:rows.length-wins-losses, rounds})
  },
  selectRange(e) { this.applyRange(e.currentTarget.dataset.range) },
  changeDate(e) {
    const edge = e.currentTarget.dataset.edge
    const range = {...this.customRange, [edge]:e.detail.value}
    if (range.start + ' ' + range.startTime > range.end + ' ' + range.endTime) {
      if (edge === 'start' || edge === 'startTime') {
        range.end = range.start
        range.endTime = range.startTime
      } else {
        range.start = range.end
        range.startTime = range.endTime
      }
    }
    this.applyRange('custom',range)
  },
  selectMatch(e) {
    wx.navigateTo({url:'/mahjong/pages/history/history?id='+e.currentTarget.dataset.id})
  },
  replay(e) {
    wx.navigateTo({url:'/mahjong/pages/table/table?id='+this.data.matchId+'&replay='+e.currentTarget.dataset.round})
  }
})
