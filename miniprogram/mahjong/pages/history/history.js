const {scoreTone} = require('../../score-tone')
const api = require('../../room')
const {exportVisibleHistory} = require('./share-image')

const tableTypes = [
  {key:'all',label:'全部桌型'}, {key:'solo',label:'单人练习'},
  {key:'mixed',label:'混合桌'}, {key:'human',label:'全真人桌'}
]
const tableTypeKey = '985-history-table-type'
function savedTableType() {
  try {
    const saved = wx.getStorageSync(tableTypeKey)
    if (tableTypes.some(type=>type.key===saved)) return saved
  } catch (_) {}
  return 'all'
}

function roundTableType({humansOnly,participants}) {
  if (humansOnly) return 'human'
  // Older records can have unidentified seats. Keep those rounds in the overall total.
  if (participants?.length!==4 || participants.some(p=>typeof p?.key!=='string' || !p.key || p.key.startsWith('seat:'))) return ''
  const bots = participants.filter(p=>p.key.startsWith('bot:')).length
  if (bots===3) return 'solo'
  if (bots===1 || bots===2) return 'mixed'
  return ''
}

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

const rangeLabels = {start:'开始日期', end:'结束日期', startTime:'开始时间', endTime:'结束时间'}
const firstYear = 1970
const numbers = (start, length) => Array.from({length}, (_, i) => start + i)

function dateWheel(today, indices) {
  const [lastYear,lastMonth,lastDay] = today.split('-').map(Number)
  const year = firstYear + indices[0]
  const monthCount = year === lastYear ? lastMonth : 12
  const month = Math.min(indices[1] + 1, monthCount)
  const dayCount = year === lastYear && month === lastMonth ? lastDay : new Date(year,month,0).getDate()
  const day = Math.min(indices[2] + 1, dayCount)
  return {indices:[year-firstYear,month-1,day-1], columns:[
    {unit:'年',values:numbers(firstYear,lastYear-firstYear+1)},
    {unit:'月',values:numbers(1,monthCount)}, {unit:'日',values:numbers(1,dayCount)}
  ]}
}

function playerStandings(rows) {
  const players = new Map()
  for (const row of rows) {
    for (const [seat, participant] of row.participants.entries()) {
      const {key, name, score} = participant
      // Records arrive newest first, so a renamed player keeps their most recent name.
      if (!players.has(key)) players.set(key, {key, name, mine:seat === 0, gain:0, loss:0})
      const player = players.get(key)
      player.gain += Math.max(0, score)
      player.loss += Math.min(0, score)
    }
  }
  return Array.from(players.values(), player => {
    const net = player.gain + player.loss
    return {...player, net, gainLabel:scoreLabel(player.gain), lossLabel:scoreLabel(player.loss),
      netLabel:scoreLabel(net), tone:scoreTone(net)}
  }).sort((a,b) => b.net - a.net)
}

function groupRounds(rows) {
  const matches = new Map()
  for (const row of rows) {
    let match = matches.get(row.id)
    if (!match) {
      match = {id:row.id, variant:row.variant, names:row.names, finished:row.finished, round:0, total:0,
        tableType:row.tableType}
      matches.set(row.id,match)
    }
    if (match.tableType!==row.tableType) match.tableType=''
    match.round++
    match.total += row.total
  }
  return Array.from(matches.values())
}

function entries(items, rounds) {
  let previousDay
  return items.map(row=>{
    const time=timeLabel(row.finished), [day,clock]=time.split(' ')
    const score=rounds ? row.delta : row.total
    const dayHeading=day===previousDay ? '' : day
    previousDay=day
    return {...row, entryKey:rounds ? row.round : row.id, time, clock, dayHeading,
      tableLabel:tableTypes.find(type=>type.key===row.tableType)?.label || '',
      others:rounds ? '' : row.names.slice(1).join('、'), amount:scoreLabel(score),
      tone:scoreTone(score)}
  })
}

Page({
  data: {sharing:false, matchId:'', items:[], loading:true, error:'', partial:false, ranges, range:'all', variant:'',
    tableTypes, tableType:'all', playerKey:'', playerName:'', expandedId:'', start:'', end:'', today:''},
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
        this.setData({items:entries(items,true), total:last ? scoreLabel(last.total) : '', totalTone:scoreTone(last?.total),
          time:last ? timeLabel(last.finished) : '', partial:!!last && items.length<last.round})
      } else {
        const {items,byRound} = await api.call('mjmatches',{byRound:true})
        this.setData({byRound:byRound===true,tableType:byRound===true ? savedTableType() : 'all'})
        this.matches = byRound ? items.map(row=>({...row,tableType:roundTableType(row)})) : items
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
    const filtered = (this.matches || []).filter(row => {
      if (this.data.variant && (row.variant || '985')!==this.data.variant) return false
      if (this.data.tableType!=='all' && row.tableType!==this.data.tableType) return false
      if (!start) return true
      const date = new Date(row.finished)
      const minute = dateKey(date) + ' ' + clockKey(date)
      return minute >= first && minute <= last
    })
    const standings = playerStandings(filtered.filter(row=>Array.isArray(row.participants)))
    const key = this.data.playerKey
    const rows = key ? filtered.flatMap(row=>{
      const participant = row.participants?.find(p=>p.key===key)
      return participant ? [{...row,total:participant.score}] : []
    }) : filtered
    const matches = this.data.byRound ? groupRounds(rows) : rows
    this.filteredRounds = this.data.byRound ? filtered : []
    let gained = 0, lost = 0, wins = 0, losses = 0, rounds = 0
    for (const row of rows) {
      rounds += this.data.byRound ? 1 : row.round
      if (row.total > 0) { gained += row.total; wins++ }
      if (row.total < 0) { lost += row.total; losses++ }
    }
    this.setData({range, start, end, startTime, endTime, today, items:entries(matches,false),
      standings, expandedId:'', expandedRounds:[],
      standingsIncomplete:rows.some(row=>!Array.isArray(row.participants)),
      net:scoreLabel(gained + lost), netTone:scoreTone(gained + lost),
      gainTone:scoreTone(gained), lossTone:scoreTone(lost), gained:scoreLabel(gained), lost:scoreLabel(lost),
      wins, losses, ties:rows.length-wins-losses, rounds})
  },
  filterVariant(e) {
    const variant=e.currentTarget.dataset.variant
    this.setData({variant:variant===this.data.variant?'':variant})
    this.applyRange(this.data.range)
  },
  selectTableType(e) {
    const tableType = e.currentTarget.dataset.type
    if (tableType===this.data.tableType || !tableTypes.some(type=>type.key===tableType)) return
    this.setData({tableType})
    try { wx.setStorageSync(tableTypeKey,tableType) } catch (_) {}
    this.applyRange(this.data.range)
  },
  selectPlayer(e) {
    const key=e.currentTarget.dataset.key
    const player=this.data.standings.find(p=>p.key===key)
    this.setData({playerKey:player?.key || '', playerName:player?.name || ''})
    this.applyRange(this.data.range)
  },
  selectRange(e) { this.applyRange(e.currentTarget.dataset.range) },
  openRangeWheel(e) {
    const edge = e.currentTarget.dataset.edge
    if (this.data.range !== 'custom' || !rangeLabels[edge]) return
    const isTime = edge.endsWith('Time')
    const parts = this.data[edge].split(isTime ? ':' : '-').map(Number)
    const wheel = isTime ? {indices:parts, columns:[
      {unit:'时',values:numbers(0,24).map(pad)}, {unit:'分',values:numbers(0,60).map(pad)}
    ]} : dateWheel(this.data.today,[parts[0]-firstYear,parts[1]-1,parts[2]-1])
    this.setData({rangeWheel:{edge,isTime,title:rangeLabels[edge],...wheel},wheelMoving:false})
  },
  changeRangeWheel(e) {
    const wheel = this.data.rangeWheel
    if (!wheel) return
    const indices = e.detail.value
    const update = wheel.isTime ? {indices} : dateWheel(this.data.today,indices)
    this.setData({rangeWheel:{...wheel,...update}})
  },
  startRangeScroll() { this.setData({wheelMoving:true}) },
  endRangeScroll() { this.setData({wheelMoving:false}) },
  cancelRangeWheel() { this.setData({rangeWheel:null,wheelMoving:false}) },
  onHide() {
    if (this.data.rangeWheel) this.cancelRangeWheel()
    if (this.shareRequest) {
      this.shareRequest=null
      this.setData({sharing:false})
    }
  },
  onUnload() { this.shareRequest=null },
  makeShareImage() { return exportVisibleHistory(this) },
  async shareImage() {
    if (this.data.sharing || this.data.loading || this.data.error || !this.data.items.length) return
    const request={}
    this.shareRequest=request
    this.setData({sharing:true})
    try {
      const path=await this.makeShareImage()
      if (this.shareRequest!==request) return
      await new Promise((resolve,reject)=>{
        const preview=()=>wx.previewImage({current:path,urls:[path],success:resolve,fail:reject})
        if (typeof wx.showShareImageMenu!=='function') return preview()
        wx.showShareImageMenu({path,needShowEntrance:false,success:resolve,fail:error=>{
          if (this.shareRequest!==request || /cancel/i.test(error.errMsg || '')) return resolve()
          preview()
        }})
      })
    } catch (_) {
      if (this.shareRequest===request) wx.showToast({title:'战绩图生成或打开失败，请重试',icon:'none'})
    } finally {
      if (this.shareRequest===request) {
        this.shareRequest=null
        this.setData({sharing:false})
      }
    }
  },
  confirmRangeWheel() {
    const wheel = this.data.rangeWheel
    if (!wheel || this.data.wheelMoving) return
    const {edge,indices} = wheel
    const value = wheel.isTime ? indices.map(pad).join(':') :
      [firstYear+indices[0],pad(indices[1]+1),pad(indices[2]+1)].join('-')
    this.cancelRangeWheel()
    const range = {...this.customRange, [edge]:value}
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
    const id=e.currentTarget.dataset.id
    const {byRound,playerKey,range,tableType,expandedId}=this.data
    if (byRound && (playerKey || range!=='all' || tableType!=='all')) {
      const rounds=[]
      if (id!==expandedId) {
        for (const row of this.filteredRounds) {
          if (row.id!==id) continue
          const delta=playerKey ? row.participants?.find(p=>p.key===playerKey)?.score : row.total
          if (delta!=null) rounds.push({round:row.round,finished:row.finished,outcome:row.outcome,delta})
        }
      }
      this.setData({expandedId:id===expandedId?'':id,expandedRounds:entries(rounds,true)})
      return
    }
    wx.navigateTo({url:'/mahjong/pages/history/history?id='+id})
  },
  replay(e) {
    wx.navigateTo({url:'/mahjong/pages/table/table?id='+(this.data.matchId || this.data.expandedId)+'&replay='+e.currentTarget.dataset.round})
  }
})
