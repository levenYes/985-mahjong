const api = require('../../room')

const ranges = [
  {key:'all', label:'全部'}, {key:'today', label:'今天'},
  {key:'week', label:'近7天'}, {key:'month', label:'近30天'}, {key:'custom', label:'自选日期'}
]
function dateKey(date) {
  const pad = n => String(n).padStart(2, '0')
  return date.getFullYear() + '-' + pad(date.getMonth()+1) + '-' + pad(date.getDate())
}
function daysBack(date, days) {
  const start = new Date(date)
  start.setDate(start.getDate() - days)
  return dateKey(start)
}
function timeLabel(timestamp) {
  const date = new Date(timestamp)
  const pad = n => String(n).padStart(2, '0')
  return date.getFullYear() + '/' + pad(date.getMonth()+1) + '/' + pad(date.getDate()) +
    ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
}
const scoreLabel = score => (score > 0 ? '+' : '') + score + ' 分'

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
  applyRange(range, dates = {}) {
    const now = new Date(), today = dateKey(now)
    let start = '', end = ''
    if (range === 'custom') {
      start = dates.start || this.customStart || daysBack(now, 6)
      end = dates.end || this.customEnd || today
      this.customStart = start
      this.customEnd = end
    } else if (range !== 'all') {
      start = daysBack(now, {today:0, week:6, month:29}[range])
      end = today
    }
    const rows = (this.matches || []).filter(row => {
      if (!start) return true
      const day = dateKey(new Date(row.finished))
      return day >= start && day <= end
    })
    let gained = 0, lost = 0, wins = 0, losses = 0, rounds = 0
    for (const row of rows) {
      rounds += row.round
      if (row.total > 0) { gained += row.total; wins++ }
      if (row.total < 0) { lost += row.total; losses++ }
    }
    this.setData({range, start, end, today, items:entries(rows,false),
      net:scoreLabel(gained + lost), gained:scoreLabel(gained), lost:scoreLabel(lost),
      wins, losses, ties:rows.length-wins-losses, rounds})
  },
  selectRange(e) { this.applyRange(e.currentTarget.dataset.range) },
  changeDate(e) {
    const {start,end} = this.data
    const date = e.detail.value
    if (e.currentTarget.dataset.edge === 'start') {
      this.applyRange('custom', {start:date, end:date > end ? date : end})
    } else {
      this.applyRange('custom', {start:date < start ? date : start, end:date})
    }
  },
  selectMatch(e) {
    wx.navigateTo({url:'/mahjong/pages/history/history?id='+e.currentTarget.dataset.id})
  },
  replay(e) {
    wx.navigateTo({url:'/mahjong/pages/table/table?id='+this.data.matchId+'&replay='+e.currentTarget.dataset.round})
  }
})
