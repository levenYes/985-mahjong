const {dayMs, dayStart, historyStart, beijingMinute} = require('../../history-window')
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
  {key:'today', label:'今天'},
  {key:'week', label:'近7天'}, {key:'month', label:'近30天'}, {key:'custom', label:'自选时间'}
]
const pad = n => String(n).padStart(2, '0')
const dateKey = timestamp => beijingMinute(timestamp).slice(0,10)
function timeLabel(timestamp) { return beijingMinute(timestamp).replace(/-/g,'/') }
const scoreLabel = score => (score > 0 ? '+' : '') + score + ' 分'

const rangeLabels = {start:'开始日期', end:'结束日期', startTime:'开始时间', endTime:'结束时间'}
const numbers = (start, length) => Array.from({length}, (_, i) => start + i)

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
  data: {sharing:false, matchId:'', items:[], loading:true, error:'', partial:false, ranges, range:'month', variant:'',
    tableTypes, tableType:'all', playerKey:'', playerName:'', expandedId:'', start:'', end:'', today:''},
  onLoad(query) {
    this.setData({matchId:query.id || ''})
    return this.load()
  },
  now() { return Date.now() + (this.clockOffset || 0) },
  onShow() {
    this.visible=true
    if (this.loadedDay && this.loadedDay!==dateKey(this.now())) return this.load()
    this.scheduleRefresh()
  },
  scheduleRefresh() {
    clearTimeout(this.refreshTimer)
    if (!this.visible || !this.loadedDay) return
    const now=this.now()
    this.refreshTimer=setTimeout(()=>this.load(),Math.max(1,dayStart(now)+dayMs-now))
  },
  async load() {
    const id = this.data.matchId
    if (this.data.rangeWheel) this.cancelRangeWheel()
    this.setData({loading:true,error:''})
    try {
      const response = id ? await api.call('mjmatchrounds',{id}) : await api.call('mjmatches',{byRound:true})
      this.clockOffset=Number.isFinite(response.historyNow) ? response.historyNow-Date.now() : 0
      const now=this.now()
      this.loadedDay=dateKey(now)
      const items=response.items.filter(row=>row.finished>=historyStart(now))
      if (id) {
        const last = items[items.length-1]
        this.setData({items:entries(items,true), total:last ? scoreLabel(last.total) : '', totalTone:scoreTone(last?.total),
          time:last ? timeLabel(last.finished) : '', partial:!!last && items.length<last.round})
      } else {
        const {byRound} = response
        this.setData({byRound:byRound===true,tableType:byRound===true ? savedTableType() : 'all'})
        this.matches = byRound ? items.map(row=>({...row,tableType:roundTableType(row)})) : items
        this.applyRange(this.data.range)
      }
    } catch (error) { this.setData({error:error.message || '读取回放失败'}) }
    finally { this.setData({loading:false}); this.scheduleRefresh() }
  },
  applyRange(range, custom = this.customRange) {
    const now = this.now(), today = dateKey(now), earliest=dateKey(historyStart(now))
    if (!ranges.some(option=>option.key===range)) range='month'
    let startTime='00:00', endTime='23:59', end=today
    let start=dateKey(dayStart(now)-({today:0,week:6,month:29,custom:6}[range])*dayMs)
    if (range==='custom') {
      const clamp=date=>date<earliest ? earliest : date>today ? today : date
      if (custom) {
        start=clamp(custom.start)
        end=clamp(custom.end)
        startTime=custom.startTime
        endTime=custom.endTime
        if (start+' '+startTime>end+' '+endTime) endTime=startTime
      }
      this.customRange={start,end,startTime,endTime}
    }
    const first = start + ' ' + startTime, last = end + ' ' + endTime
    const filtered = (this.matches || []).filter(row => {
      if (this.data.variant && (row.variant || '985')!==this.data.variant) return false
      if (this.data.tableType!=='all' && row.tableType!==this.data.tableType) return false
      const minute = beijingMinute(row.finished)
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
    const wheel = isTime ? {indices:this.data[edge].split(':').map(Number), columns:[
      {unit:'时',values:numbers(0,24).map(pad)}, {unit:'分',values:numbers(0,60).map(pad)}
    ]} : this.dateWheel(edge)
    this.setData({rangeWheel:{edge,isTime,title:rangeLabels[edge],...wheel},wheelMoving:false})
  },
  dateWheel(edge) {
    const first=historyStart(this.now())
    const values=numbers(0,30).map(i=>dateKey(first+i*dayMs))
    return {indices:[Math.max(0,values.indexOf(this.data[edge]))],columns:[{unit:'',values}]}
  },
  changeRangeWheel(e) {
    const wheel = this.data.rangeWheel
    if (!wheel) return
    const indices = e.detail.value
    this.setData({rangeWheel:{...wheel,indices}})
  },
  startRangeScroll() { this.setData({wheelMoving:true}) },
  endRangeScroll() { this.setData({wheelMoving:false}) },
  cancelRangeWheel() { this.setData({rangeWheel:null,wheelMoving:false}) },
  onHide() {
    this.visible=false
    clearTimeout(this.refreshTimer)
    if (this.data.rangeWheel) this.cancelRangeWheel()
    if (this.shareRequest) {
      this.shareRequest=null
      this.setData({sharing:false})
    }
  },
  onUnload() { this.visible=false; clearTimeout(this.refreshTimer); this.shareRequest=null },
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
      wheel.columns[0].values[indices[0]]
    this.cancelRangeWheel()
    if (!value) return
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
    if (byRound && (playerKey || range!=='month' || tableType!=='all')) {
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
