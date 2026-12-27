const {usage}=require('../../../usage')
const {historyDays, dayMs, dayStart, historyStart, beijingMinute} = require('../../../history-window')
const {scoreTone} = require('../../score-tone')
const api = require('../../room')

const {avatarList}=require('../../../profile-avatar')
const settlement=require('../settlement')
const {eligible,combine}=require('../combine')
const favoriteKey='985-history-favorites-v1'
function favorites() {
  try {
    const ids=wx.getStorageSync(favoriteKey)
    if (Array.isArray(ids)) return new Set(ids)
  } catch (_) {}
  return new Set()
}

function matrix(card,items,avatars,cached) {
  if (!card) return []
  const photos=avatarList(card.seats.map(({name,key},i)=>{
    // Columns start with the viewer, but the bot number is its physical seat.
    const bot=/^bot:机器人([1-4])$/.exec(key)
    return {name,avatar:avatars?.[i],botSeat:bot ? Number(bot[1])-1 : null,tie:key}
  }))
  const columns=card.seats.map((p,i)=>({...p,photo:photos[i]}))
  const rounds=new Map((cached||[]).filter(r=>r.id===card.id).map(r=>[r.round,r]))
  const amounts=items.map(row=>{
    const source=rounds.get(row.round)
    if (source?.finished===row.finished && source.participants?.length===4)
      return columns.map(p=>source.participants.find(v=>v.key===p.key)?.score)
    return row.points
  })
  if (amounts.some((a,i)=>!Array.isArray(a) || a.length!==4 || !a.every(Number.isFinite) || a[0]!==items[i].delta) ||
      columns.some((p,i)=>amounts.reduce((sum,a)=>sum+a[i],0)!==Number(p.amount))) return []
  items.forEach((row,i)=>{
    row.cells=amounts[i].map(n=>({amount:(n>0?'+':'')+n,tone:scoreTone(n)}))
  })
  return columns
}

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
  {key:'yesterday', label:'昨天'},
  {key:'week', label:'近7天'}, {key:'month', label:'近'+historyDays+'天'}, {key:'custom', label:'自选时间'}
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

// Keep a damaged hand with its match so a remaining hand never looks like a complete match.
function historyRows(items) {
  return items.filter(r=>typeof r?.id==='string' && r.id.trim()).map(row=>{
    const timed=Number.isSafeInteger(row.finished) && Number.isFinite(new Date(row.finished+8*3600000).getTime())
    const seats=Array.isArray(row.participants) && row.participants.every(p=>Number.isFinite(p?.score))
    if (timed && seats) return row
    return {...row,...(!timed && {finished:null,partial:true}),...(!seats && {participants:undefined})}
  })
}

// Assign the time before applying any player or table filter. A filter must
// never move a match into a different day. Keep finished for individual replays.
function matchRounds(items) {
  const latest = new Map()
  for (const {id,finished} of items) {
    const prior=latest.get(id)
    latest.set(id,prior===null || finished===null ? null : Math.max(prior ?? finished,finished))
  }
  return items.map(row=>({...row,matchFinished:latest.get(row.id),tableType:roundTableType(row)}))
}

function incomplete(record) {
  return record.partial || record.hasMore===true || record.complete===false
}

function replayUnavailable(record) {
  return incomplete(record) || record.replayAvailable===false || record.canReplay===false || record.replayable===false
}

function groupRounds(rows) {
  const matches = new Map()
  for (const row of rows) {
    let match = matches.get(row.id)
    if (!match) {
      match = {id:row.id, variant:row.variant, names:row.names, finished:row.matchFinished, round:0, total:0,
        people:new Map(), seen:new Set(), tableType:row.tableType}
      matches.set(row.id,match)
    }
    if (match.tableType!==row.tableType) match.tableType=''
    match.lastRound=Math.max(match.lastRound || 0,row.round)
    if (incomplete(row) || match.seen.has(row.round) || row.round<1 || !Number.isInteger(row.round) ||
        row.participants?.some(p=>!Number.isFinite(p.score))) match.missingScores=true
    match.seen.add(row.round)
    if (row.participants?.length!==4 || new Set(row.participants.map(p=>p.key)).size!==4 ||
        row.participants[0].score!==row.total || row.participants.reduce((n,p)=>n+p.score,0)!==0)
      match.unbalanced=true
    match.round++
    match.total += row.total
    for (const person of row.participants || []) {
      if (!match.people.has(person.key)) match.people.set(person.key,{...person,score:0,rounds:0})
      const player=match.people.get(person.key)
      player.score += person.score
      player.rounds++
    }
  }
  return Array.from(matches.values(),({people,seen,...match})=>({...match,participants:Array.from(people.values())}))
    .sort((a,b)=>b.finished-a.finished)
}

// Build the four scores before table/player filters. The first seat is the
// viewer. Identity keys keep namesakes apart, even across a name change.
function scorecard(match) {
  const people=match?.participants
  if (people?.length!==4 || incomplete(match) || match.missingScores || (match.lastRound && match.lastRound!==match.round) ||
      people.some(p=>!Number.isFinite(p?.score) || (p.rounds!=null && p.rounds!==match.round))) return
  // The viewer stays in the first column even when the winner changes.
  const seats=people.map(({name,score,key},seat)=>({key,name,mine:seat===0,
    amount:(score>0?'+':'')+score,tone:scoreTone(score)}))
  const scores=seats.slice().sort((a,b)=>Number(b.amount)-Number(a.amount))
  scores.forEach((p,i)=>{ p.rank=i && p.amount===scores[i-1].amount ? scores[i-1].rank : i+1 })
  return {id:match.id,finished:match.finished,round:match.round,total:match.total,scores,seats,unbalanced:!!match.unbalanced,
    variant:match.variant==='sichuan'?'四川血战':'985麻将'}
}

function entries(items, rounds, cards, now) {
  const today=cards && dateKey(now), yesterday=cards && dateKey(now-dayMs)
  let previousDay
  return items.map(({participants,...row})=>{
    const time=row.finished==null?'时间不详':timeLabel(row.finished), [day,clock='']=time.split(' ')
    const score=rounds ? row.delta : row.total
    const card=cards?.get(row.id)
    const dayHeading=day===previousDay ? '' : day
    previousDay=day
    return {...row, entryKey:rounds ? row.round : row.id, time, clock, dayHeading,
      tableLabel:tableTypes.find(type=>type.key===row.tableType)?.label || '',
      ...(!rounds && {dayLabel:row.finished==null ? day : dateKey(row.finished)===today ? '今天' :
        dateKey(row.finished)===yesterday ? '昨天' : day.slice(5)}),
      ...(card ? {scores:card.seats,fullRounds:card.round,selectable:eligible(card)} : {others:rounds ? '' : (Array.isArray(row.names) && row.names.slice(1).join('、')) || '未知'}),
      amount:scoreLabel(score),
      tone:scoreTone(score)}
  })
}

Page({
  data: {picking:false,picked:[],pickCount:0,pickRounds:0,matchId:'', columns:[], favoritesOnly:false, codeDialog:'', matchScores:[], showStandings:false, filtersOpen:false, filterLabel:'', showTotals:false, scrollTarget:'', items:[], loading:true, error:'', partial:false, historyDays, ranges, range:'month', variant:'',
    tableTypes, tableType:'all', playerKey:'', playerName:'', expandedId:'', start:'', end:'', today:''},
  onLoad(query) {
    usage.feature(query.id?'detail':'history')
    this.saved=favorites()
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
    if (this.data.picking) this.cancelCombine()
    const id = this.data.matchId
    if (this.data.codeDialog==='share') this.closeCode()
    if (this.data.rangeWheel) this.cancelRangeWheel()
    this.setData({loading:true,error:''})
    try {
      const response = id ? await api.call('mjmatchrounds',{id}) : await api.call('mjmatches',{byRound:true})
      this.clockOffset=Number.isFinite(response.historyNow) ? response.historyNow-Date.now() : 0
      const now=this.now()
      this.loadedDay=dateKey(now)
      if (id) {
        const rounds=response.items
        const items=rounds.length && rounds[rounds.length-1].finished>=historyStart(now) ? rounds : []
        const last = items[items.length-1]
        const current=card=>card && card.id===id && card.round===items.length &&
          card.finished===last.finished && card.total===last.total
        this.card=null
        if (last && items.length===last.round) {
          // The detail response can beat the navigation success callback.
          const pages=getCurrentPages()
          const cached=pages[pages.length-2]?.cards?.get?.(id)
          if (current(cached)) this.card=cached
          else {
            // Direct entry or another hand settled since the list was opened.
            // A missing summary must not prevent access to individual replays.
            const summary=await api.call('mjmatches',{}).catch(()=>null)
            const fresh=scorecard(summary?.items.find(row=>row.id===id))
            if (current(fresh)) this.card=fresh
          }
        }
        const display=entries(items,true)
        for (const row of display) row.blocked=replayUnavailable(response) || replayUnavailable(row) ||
          !Number.isSafeInteger(row.round) || row.round<1
        const stack=getCurrentPages()
        const columns=matrix(this.card,display,response.avatars,stack[stack.length-2]?.matches)
        this.setData({items:display,columns,canSettle:eligible(this.card) && columns.length===4,multiDay:display.some((r,i)=>i>0 && r.dayHeading),matchScores:this.card?.scores || [],
          total:last ? scoreLabel(last.total) : '', totalTone:scoreTone(last?.total),
          time:last ? timeLabel(last.finished) : '', partial:!!last && items.length<last.round})
      } else {
        const {byRound}=response,items=historyRows(response.items)
        this.setData({byRound:byRound===true,tableType:byRound===true ? savedTableType() : 'all'})
        // Only byRound identifies the viewer's settled frames. A summary's round is a count.
        this.replayDenied=byRound===true && !replayUnavailable(response) &&
          new Set(items.filter(replayUnavailable).map(r=>r.id))
        this.matches = byRound ? matchRounds(items) : items
        this.sessions=byRound ? groupRounds(this.matches) : items
        this.cards=incomplete(response) ? new Map() : new Map(this.sessions.map(match=>[match.id,scorecard(match)]))
        this.applyRange(this.data.range)
      }
    } catch (error) { this.setData({error:error.message || '读取回放失败'}) }
    finally { this.setData({loading:false}); this.scheduleRefresh() }
  },
  applyRange(range, custom = this.customRange) {
    if (this.data.picking) this.cancelCombine()
    const now = this.now(), today = dateKey(now), earliest=dateKey(historyStart(now))
    if (!ranges.some(option=>option.key===range)) range='month'
    let startTime='00:00', endTime='23:59', end=today
    let start=range==='month' ? earliest : dateKey(dayStart(now)-({today:0,yesterday:1,week:6,custom:6}[range])*dayMs)
    if (range==='yesterday') end=start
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
      if (this.data.favoritesOnly && !this.saved.has(row.id)) return false
      if (this.data.variant && (row.variant || '985')!==this.data.variant) return false
      if (this.data.tableType!=='all' && row.tableType!==this.data.tableType) return false
      const stamp=this.data.byRound ? row.matchFinished : row.finished
      if (stamp===null) return range==='month'
      const minute = beijingMinute(stamp)
      return minute >= first && minute <= last
    })
    const allMatches = !this.data.byRound ? filtered :
      filtered.length===this.matches.length ? this.sessions : groupRounds(filtered)
    const standings = playerStandings(allMatches.filter(row=>Array.isArray(row.participants)))
    const key = this.data.playerKey
    const matches = key ? allMatches.flatMap(row=>{
      const participant = row.participants?.find(p=>p.key===key)
      return participant ? [{...row,total:participant.score,round:participant.rounds ?? row.round}] : []
    }) : allMatches
    this.filteredRounds = this.data.byRound ? filtered : []
    let gained = 0, lost = 0, wins = 0, losses = 0, rounds = 0
    for (const row of matches) {
      rounds += row.round
      if (row.total > 0) { gained += row.total; wins++ }
      if (row.total < 0) { lost += row.total; losses++ }
    }
    const {variant,tableType}=this.data
    const filterLabel=[variant==='sichuan'?'血战':variant,tableType!=='all' && tableTypes.find(t=>t.key===tableType)?.label]
      .filter(Boolean).join(' · ')
    const items=entries(matches,false,this.cards,now).map(item=>{
      const ready=item.id && item.selectable && this.replayDenied && !this.replayDenied.has(item.id)
      const width=item.scores ? Math.max(...item.scores.map(p=>p.amount.length)) : 0
      return {...item,saved:this.saved.has(item.id),scoreClass:width>5?'long-points':width>4?'wide-points':'',
        quick:ready ? (item.fullRounds===1?'回放本局':'选局回放') : ''}
    })
    this.setData({range, start, end, startTime, endTime, today, filterLabel, items,
      available:items.filter(row=>row.selectable).length, allReplays:false,
      standings, scrollTarget:'', expandedId:'', expandedRounds:[],
      standingsIncomplete:filtered.some(row=>!Array.isArray(row.participants)),
      net:scoreLabel(gained + lost), netTone:scoreTone(gained + lost),
      gainTone:scoreTone(gained), lossTone:scoreTone(lost), gained:scoreLabel(gained), lost:scoreLabel(lost),
      wins, losses, ties:matches.length-wins-losses, rounds})
  },
  favorite(e) {
    const id=e.currentTarget.dataset.id
    const next=new Set(this.saved)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    try { wx.setStorageSync(favoriteKey,Array.from(next)) }
    catch (_) {return wx.showToast({title:'收藏保存失败',icon:'none'})}
    if(next.has(id))usage.feature('favorite')
    this.saved=next
    if (this.data.favoritesOnly) this.applyRange(this.data.range)
    else this.setData({items:this.data.items.map(row=>row.id===id ? {...row,saved:next.has(id)} : row)})
  },
  toggleFavorites() {
    this.setData({favoritesOnly:!this.data.favoritesOnly,showStandings:false,showTotals:false,filtersOpen:false})
    this.applyRange(this.data.range)
  },
  enterCode() {this.setData({codeDialog:'enter',code:'',codeError:''})},
  editCode(e) {this.setData({code:e.detail.value.replace(/[\s-]/g,'').toUpperCase(),codeError:''})},
  closeCode() {if (!this.data.codeBusy) this.setData({codeDialog:'',code:'',codeError:''})},
  viewCode() {
    const code=this.data.code
    if (!/^[0-9A-F]{16}$/.test(code)) return this.setData({codeError:'请输入 16 位回放码'})
    this.closeCode()
    wx.navigateTo({url:'/mahjong/pages/table/table?code='+code})
  },
  shareRound(e) {
    const {id,round}=e.currentTarget.dataset
    if (!this.data.matchId || !this.playable(id,round)) return
    if (this.loadedDay!==dateKey(this.now())) return this.load()
    usage.feature('share')
    this.setData({codeDialog:'share',shareRoundNo:round,code:'',codeError:''})
  },
  createCode() {return this.manageCode(false)},
  revokeCode() {return this.manageCode(true)},
  async manageCode(revoke) {
    const {codeBusy,codeDialog,matchId,shareRoundNo}=this.data
    if (codeBusy || !matchId || codeDialog!==(revoke?'ready':'share') ||
        (!revoke && !this.playable(matchId,shareRoundNo))) return
    if (!revoke && this.loadedDay!==dateKey(this.now())) return this.load()
    this.setData({codeBusy:true,codeError:''})
    try {
      const {code,expires}=await api.call('mjreplaycode',{id:matchId,round:shareRoundNo,revoke})
      if (revoke) {
        this.setData({codeDialog:'',code:''})
        wx.showToast?.({title:'回放码已撤销',icon:'none'})
      } else this.setData({codeDialog:'ready',code,codeExpires:timeLabel(expires)})
    } catch (e) {this.setData({codeError:e.message || '操作失败，请重试'})}
    finally {this.setData({codeBusy:false})}
  },
  copyCode() {wx.setClipboardData({data:this.data.code,fail:()=>wx.showToast({title:'复制失败',icon:'none'})})},
  toggleTotals() {
    if(!this.data.showTotals)usage.feature('totals')
    this.setData({showTotals:!this.data.showTotals,filtersOpen:false})
  },
  toggleFilters() {
    if(!this.data.filtersOpen)usage.feature('filter')
    this.setData({filtersOpen:!this.data.filtersOpen,showTotals:false})
  },
  clearFilters() {
    this.setData({variant:'',tableType:'all',filtersOpen:false})
    try { wx.setStorageSync(tableTypeKey,'all') } catch (_) {}
    this.applyRange(this.data.range)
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
  toggleStandings() {
    if(!this.data.showStandings)usage.feature('people')
    const restore=this.data.favoritesOnly
    this.setData({showStandings:!this.data.showStandings,favoritesOnly:false,filtersOpen:false,showTotals:false,scrollTarget:''})
    if (restore) this.applyRange(this.data.range)
  },
  copyScores(e) {
    const card=this.data.matchId ? this.card : this.cards.get(e.currentTarget.dataset.id)
    if (!card) return
    const title=card.variant+' · '+timeLabel(card.finished)+' · '+card.round+' 局'
    const data=[title,...card.scores.map(p=>p.name+'  '+p.amount+' 分')].join('\n')
    wx.setClipboardData({data,fail:()=>wx.showToast({title:'复制失败，请重试',icon:'none'})})
  },
  selectPlayer(e) {
    const key=e.currentTarget.dataset.key
    const player=this.data.standings.find(p=>p.key===key)
    this.setData({showStandings:false,playerKey:player?.key || '', playerName:player?.name || ''})
    this.applyRange(this.data.range)
  },
  selectRange(e) {
    this.setData({filtersOpen:false,showTotals:false})
    this.applyRange(e.currentTarget.dataset.range)
  },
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
    const values=numbers(0,historyDays).map(i=>dateKey(first+i*dayMs))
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
    this.checking=null
    if (this.data.checking) this.setData({checking:false})
    this.visible=false
    clearTimeout(this.refreshTimer)
    if (this.data.rangeWheel) this.cancelRangeWheel()
  },
  onUnload() { this.checking=null; this.visible=false; clearTimeout(this.refreshTimer) },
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
  startCombine() {
    if (this.data.loading || this.data.error || this.data.matchId || this.data.showStandings || this.data.available<2) return
    this.setData({picking:true,filtersOpen:false,showTotals:false,expandedId:'',expandedRounds:[]})
    this.updatePicked([])
  },
  cancelCombine() {
    this.checking=null
    this.setData({picking:false,checking:false,picked:[],pickCount:0,pickRounds:0})
  },
  updatePicked(flags) {
    const picked=this.data.items.map((row,i)=>!!(row.selectable && flags[i]))
    const selected=this.data.items.filter((row,i)=>picked[i])
    this.setData({picked,pickCount:selected.length,pickRounds:selected.reduce((n,row)=>n+row.fullRounds,0)})
  },
  selectAllMatches() {
    if (!this.data.picking || this.checking) return
    this.updatePicked(this.data.items.map(()=>this.data.pickCount!==this.data.available))
  },
  async openCombined() {
    const {picking,picked,pickCount,items}=this.data
    if (this.checking || !picking || pickCount<2) return
    const selected=items.filter((row,i)=>picked[i]).map(row=>this.cards.get(row.id))
    const request=this.checking={}
    const done=()=>{
      if (this.checking===request) { this.checking=null; this.setData({checking:false}) }
    }
    this.setData({checking:true})
    try {
      // A match may have acquired another settled hand since the list opened.
      const response=await api.call('mjmatches',{byRound:true})
      if (this.checking!==request) return
      const rows=historyRows(response.items)
      const fresh=response.byRound ? groupRounds(matchRounds(rows)) : rows
      const cards=incomplete(response) ? new Map() : new Map(fresh.map(m=>[m.id,scorecard(m)]))
      if (selected.some(c=>{
        const latest=cards.get(c?.id)
        return !eligible(latest) || latest.round!==c.round || latest.finished!==c.finished ||
          latest.variant!==c.variant || latest.seats.some((p,i)=>p.key!==c.seats[i].key ||
            p.amount!==c.seats[i].amount || p.name!==c.seats[i].name)
      })) {
        done()
        wx.showToast({title:'战绩有更新，请重新勾选',icon:'none'})
        return this.load()
      }
      const {detail,seats,batch}=combine(selected)
      settlement.open(wx,detail,seats,done,batch)
    } catch (_) {
      if (this.checking===request) wx.showToast({title:'未能核对战绩，请重试',icon:'none'})
      done()
    }
  },
  openSettlement() {
    const {loading,error,canSettle,time}=this.data
    if (!this.card || loading || error || !canSettle || this.openingScores) return
    const {variant,round,seats}=this.card
    const bots=settlement.roles(seats)
    if (!bots) return
    this.openingScores=true
    settlement.open(wx,variant+'  ·  '+time+'  ·  已结算 '+round+' 局',
      seats.map((p,i)=>({name:p.name,score:Number(p.amount),bot:bots[i]})),()=>{this.openingScores=false})
  },
  fullMatch(e) {
    wx.navigateTo({url:'/mahjong/pages/history/history?id='+encodeURIComponent(e.currentTarget.dataset.id)})
  },
  selectMatch(e) {
    const id=e.currentTarget.dataset.id
    if (!id || !this.data.items.some(row=>row.id===id)) return
    if (this.data.picking) {
      if (this.checking) return
      const index=this.data.items.findIndex(row=>row.id===id)
      if (!this.data.items[index]?.selectable) return
      const flags=this.data.picked.slice()
      flags[index]=!flags[index]
      return this.updatePicked(flags)
    }
    const {playerKey,range,tableType}=this.data
    if (this.replayDenied && !this.replayDenied.has(id) && (playerKey || range!=='month' || tableType!=='all'))
      return this.expandMatch(id,false)
    this.fullMatch(e)
  },
  quickReplay(e) {
    const id=e.currentTarget.dataset.id
    const {items,picking,loading,error,showStandings}=this.data
    if (picking || loading || error || showStandings || this.visible===false || !items.some(row=>row.id===id && row.quick)) return
    if (this.loadedDay!==dateKey(this.now())) return this.load()
    const rounds=this.matches.filter(row=>row.id===id)
    if (rounds.length===1) return this.openReplay(id,rounds[0].round)
    this.expandMatch(id,true,rounds)
  },
  expandMatch(id,allReplays,source=this.filteredRounds) {
    const {expandedId,playerKey}=this.data
    const close=id===expandedId && this.data.allReplays===allReplays
    const rounds=[]
    if (!close) {
      for (const row of source) {
        if (row.id!==id) continue
        const delta=playerKey ? row.participants?.find(p=>p.key===playerKey)?.score : row.total
        if (delta!=null) rounds.push({round:row.round,finished:row.finished,outcome:row.outcome,delta})
      }
    }
    const index=this.data.items.findIndex(item=>item.id===id)
    this.setData({scrollTarget:close?'':'match-'+index,expandedId:close?'':id,allReplays,expandedRounds:entries(rounds,true)})
  },
  playable(id,round) {
    const {matchId,expandedId,items,expandedRounds,loading,error,picking,showStandings}=this.data
    return !loading && !error && !picking && !showStandings && this.visible!==false && id && id===(matchId || expandedId) &&
      (matchId ? items : expandedRounds).some(row=>row.round===round && !row.blocked)
  },
  replay(e) {
    const {id,round}=e.currentTarget.dataset
    if (!this.playable(id,round)) return
    if (this.loadedDay!==dateKey(this.now())) return this.load()
    this.openReplay(id,round)
  },
  openReplay(id,round) {
    if (this.openingReplay || !id || !Number.isSafeInteger(round) || round<1) return
    this.openingReplay=true
    wx.navigateTo({url:'/mahjong/pages/table/table?id='+encodeURIComponent(id)+'&replay='+round,
      fail:()=>wx.showToast({title:'未能打开回放，请重试',icon:'none'}),complete:()=>{this.openingReplay=false}})
  }
})
