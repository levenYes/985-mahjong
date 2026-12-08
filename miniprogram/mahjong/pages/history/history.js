const api = require('../../room')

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
  data: {matchId:'', items:[], loading:true, error:'', partial:false},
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
        this.setData({items:entries(items,false)})
      }
    } catch (error) { this.setData({error:error.message || '读取回放失败'}) }
    finally { this.setData({loading:false}) }
  },
  selectMatch(e) {
    wx.navigateTo({url:'/mahjong/pages/history/history?id='+e.currentTarget.dataset.id})
  },
  replay(e) {
    wx.navigateTo({url:'/mahjong/pages/table/table?id='+this.data.matchId+'&replay='+e.currentTarget.dataset.round})
  }
})
