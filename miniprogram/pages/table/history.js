const batchSize=6
const score=value=>(value>0?'+':'')+String(value/100)
const labels={all:'全部',win:'胜',loss:'负',draw:'平'}
const pad=v=>String(v).padStart(2,'0')

const outcome=n=>n>0?'win':n<0?'loss':'draw'

function formatRow(row) {
  const d=new Date(row.stamp+8*3600000)
  const day=d.getUTCFullYear()+'年'+(d.getUTCMonth()+1)+'月'+d.getUTCDate()+'日'
  const time=pad(d.getUTCHours())+':'+pad(d.getUTCMinutes())
  // Reimbursement affects cash flow, but never changes the game's outcome.
  const result=outcome(row.points)
  const finalPoints=row.finalPoints??row.points
  return {...row,number:row.number || row.code,day:day+'  周'+'日一二三四五六'[d.getUTCDay()],time,
    label:day+' '+time,finalPoints,score:score(finalPoints),tone:outcome(finalPoints),result,badge:labels[result]}
}

function summary(history) {
  const counts={all:history.length,win:0,loss:0,draw:0}
  let total=0
  for(const row of history){
    counts[row.result]++
    total+=row.finalPoints
  }
  const recent=history.slice(0,12).reverse()
  const scale=Math.max(1,...recent.map(row=>Math.abs(row.finalPoints)))
  return {history,wins:counts.win,total:score(total),
    historyTabs:Object.keys(labels).map(key=>({key,label:labels[key],count:counts[key]})),
    recentResults:recent.map(row=>({code:row.code,result:row.tone,height:Math.max(2,Math.round(20*Math.abs(row.finalPoints)/scale))}))}
}

function rowsFor(history,filter,limit,cache) {
  const filtered=filter==='all'?history:history.filter(r=>r.result===filter)
  const days=new Map()
  for(const row of filtered)days.set(row.day,(days.get(row.day)||0)+row.finalPoints)
  const historyRows=filtered.slice(0,limit).map((row,i)=>({
    ...row, ...cache?.get(row.code),
    firstOfDay:row.day!==filtered[i-1]?.day,dayTotal:score(days.get(row.day))
  }))
  return {historyRows,moreHistory:filtered.length>historyRows.length}
}

function preview(room,owner) {
  const peers=room.seats.filter(p=>p.id!==owner).map(p=>p.name)
  const handCount=new Set(room.entries.map(entry=>entry.handId)).size
  const names=peers.slice(0,3).join('、')+(peers.length>3?' 等'+peers.length+'人':'')
  return {handCount,peers:names || '单人记分'}
}

// Fetch only the current batch. A delayed response must not repopulate a
// deleted row, a closed sheet or a previously signed-in account's list.
function fillPreviews(page) {
  const cache=page.historyCache
  const owner=page.profile?.id
  if(!cache || !owner || page.data.sheet!=='history')return
  // Reuse the two workers when the filter or the visible range changes.
  const ticket=page.previewTicket || {pending:new Set()}
  ticket.queue=page.data.historyRows.filter(r=>!cache.has(r.code) && !ticket.pending.has(r.code))
  if(page.previewTicket)return
  page.previewTicket=ticket
  const active=()=>page.previewTicket===ticket && page.data.sheet==='history' && page.profile?.id===owner
  async function worker(){
    while(active() && ticket.queue.length){
      const {code}=ticket.queue.shift()
      ticket.pending.add(code)
      try {
        const room=await page.call('state',{code})
        if(!active())return
        if(room.code!==code || !room.closed || !room.seats.some(p=>p.id===owner))continue
        const details=preview(room,owner)
        cache.set(code,details)
        const rows=page.data.historyRows
        if(rows.some(r=>r.code===code))page.setData({historyRows:rows.map(r=>r.code===code?{...r,...details}:r)})
      } catch {
        // A missing preview must not hide the score or prevent opening details.
      } finally {
        ticket.pending.delete(code)
      }
    }
  }
  page.historyLoading=Promise.all([worker(),worker()]).then(()=>{
    if(page.previewTicket===ticket)page.previewTicket=null
  })
}

function display(page,filter,limit,patch={}) {
  const history=patch.history || page.data.history
  page.setData({...patch,historyFilter:filter,...rowsFor(history,filter,limit,page.historyCache)})
  fillPreviews(page)
}

const actions={
  async loadHistory(){this.showHistory(await this.call('history'))},
  showHistory({list,version,serverTime,historyExpiry}){
    this.historyDeadline=historyExpiry ? Date.now()+historyExpiry-serverTime : 0
    this.historyVersion=version
    const state=summary(list.map(formatRow))
    state.managingHistory=this.data.managingHistory && !!list.length
    if(this.data.sheet!=='history')return this.setData(state)
    display(this,'all',Math.max(batchSize,this.data.historyRows.length),state)
  },
  expireHistory(){
    if(!this.historyDeadline || Date.now()<this.historyDeadline)return false
    this.historyDeadline=0
    this.previewTicket=null
    this.historyCache?.clear()
    this.setData({...summary([]),historyRows:[],managingHistory:false,moreHistory:false})
    return true
  },
  filterHistory(e){
    const filter=e.currentTarget.dataset.filter
    if(this.data.busy || this.data.managingHistory || this.data.historyFilter===filter)return
    this.setData({historyTop:this.historyOffset || 0})
    this.historyOffset=0
    display(this,filter,batchSize,{historyTop:0})
  },
  moreRecords(){
    if(this.data.moreHistory && !this.data.busy)display(this,this.data.historyFilter,this.data.historyRows.length+batchSize)
  },
  historyScroll(e){this.historyOffset=e.detail.scrollTop},
  toggleHistoryManagement(){
    if(this.data.busy)return
    this.setData({managingHistory:!this.data.managingHistory,error:''})
    if(this.data.historyFilter!=='all'){
      this.historyOffset=0
      display(this,'all',batchSize,{historyTop:0})
    }
  },
  past(e){
    const code=e.currentTarget.dataset.code
    if(this.data.managingHistory || !this.data.history.some(row=>row.code===code))return
    return this.act(async()=>{
      let room
      try { room=await this.call('state',{code}) }
      catch(e){
        if(e.status===404)await this.loadHistory()
        throw e
      }
      this.previewTicket=null
      this.historyCache?.set(code,preview(room,this.profile.id))
      this.setData({sheet:'',fromHistory:true})
      this.showRoom(room)
    })
  },
  backToHistory(){
    if(!this.data.fromHistory || this.data.busy)return
    this.updateRoomTitle()
    if(this.expireHistory()){
      this.setData({screen:'home',room:null,sheet:'history',fromHistory:false,historyTop:0})
      return this.act(()=>this.loadHistory())
    }
    display(this,this.data.historyFilter,this.data.historyRows.length,{screen:'home',room:null,sheet:'history',error:'',syncError:'',fromHistory:false,historyTop:this.historyOffset || 0})
  }
}
module.exports={actions}
