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

function groupRounds(rows) {
  const matches = new Map()
  for (const row of rows) {
    let match = matches.get(row.id)
    if (!match) {
      match = {id:row.id, names:row.names, finished:row.finished, round:0, total:0, players:new Map()}
      matches.set(row.id,match)
    }
    match.round++
    match.total += row.total
    for (const p of row.participants) {
      if (!match.players.has(p.key)) match.players.set(p.key,{...p,score:0})
      match.players.get(p.key).score += p.score
    }
  }
  return Array.from(matches.values(), ({players,...match}) => ({...match,participants:Array.from(players.values())}))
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
  data: {matchId:'', items:[], loading:true, error:'', partial:false, ranges, range:'all', humansOnly:false, playerKey:'', playerName:'', expandedId:'', start:'', end:'', today:''},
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
        const {items,byRound} = await api.call('mjmatches',{byRound:true})
        this.setData({byRound:byRound===true})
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
    const filtered = (this.matches || []).filter(row => {
      if (this.data.humansOnly && !row.humansOnly) return false
      if (!start) return true
      const date = new Date(row.finished)
      const minute = dateKey(date) + ' ' + clockKey(date)
      return minute >= first && minute <= last
    })
    const matches = this.data.byRound ? groupRounds(filtered) : filtered
    const standings = playerStandings(matches.filter(row=>Array.isArray(row.participants)))
    const key = this.data.playerKey
    const rows = key ? matches.filter(row=>row.participants.some(p=>p.key===key))
      .map(row=>({...row,total:row.participants.find(p=>p.key===key).score})) : matches
    this.filteredRounds = this.data.byRound ? filtered : []
    let gained = 0, lost = 0, wins = 0, losses = 0, rounds = 0
    for (const row of rows) {
      rounds += row.round
      if (row.total > 0) { gained += row.total; wins++ }
      if (row.total < 0) { lost += row.total; losses++ }
    }
    this.setData({range, start, end, startTime, endTime, today, items:entries(rows,false),
      standings, expandedId:'', expandedRounds:[],
      standingsIncomplete:rows.some(row=>!Array.isArray(row.participants)),
      net:scoreLabel(gained + lost), gained:scoreLabel(gained), lost:scoreLabel(lost),
      wins, losses, ties:rows.length-wins-losses, rounds})
  },
  toggleHumans() {
    this.setData({humansOnly:!this.data.humansOnly})
    this.applyRange(this.data.range)
  },
  selectPlayer(e) {
    const key=e.currentTarget.dataset.key
    const player=this.data.standings.find(p=>p.key===key)
    this.setData({playerKey:player?.key || '', playerName:player?.name || ''})
    this.applyRange(this.data.range)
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
    const id=e.currentTarget.dataset.id
    const {byRound,playerKey,range,humansOnly,expandedId}=this.data
    if (byRound && (playerKey || range!=='all' || humansOnly)) {
      const rounds=[]
      if (id!==expandedId) {
        for (const row of this.filteredRounds) {
          if (row.id!==id) continue
          const player=playerKey ? row.participants.find(p=>p.key===playerKey) : row.participants[0]
          if (player) rounds.push({round:row.round,finished:row.finished,outcome:row.outcome,delta:player.score})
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
