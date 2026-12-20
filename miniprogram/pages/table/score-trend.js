const {usage}=require('../../usage')
const {billSeats}=require('./expenses')
const {settlementScores}=require('./settlement')
const colors=['#2062c7','#d35425','#00826b','#8c47b8','#b72e64','#926419','#347886','#63752e','#5643bc','#a34238']
const score=n=>(n>0?'+':'')+String(n/100)

// The server places supplements in their original hand and returns newest first.
function orderedHands(entries) {
  const hands=[]
  let current
  for(let i=entries.length-1;i>=0;i--){
    const e=entries[i]
    if(!current || current.id!==e.handId){
      current={id:e.handId,number:hands.length+1,entries:[]}
      hands.push(current)
    }
    current.entries.push(e)
    current.lastStamp=e.stamp
  }
  return hands
}

// Amounts are in cents. Infer from individual transfers before pairing or settlement.
function estimateWin(net,winner,previousWinner) {
  if(winner==null || (net.get(winner)||0)<1000)return {type:'unknownWins'}
  const changes=Array.from(net).filter(([,v])=>v!==0)
  if(changes.length>4)return {type:'unknownWins'}
  const losses=changes.filter(([,v])=>v<0).map(([id,v])=>({id,loss:-v})).sort((a,b)=>b.loss-a.loss)
  const [first,second,third]=losses
  if(third && third.loss*5>=first.loss)return {type:'selfDraws'}
  // With two losses, the previous hand's sole winner is the likely dealer.
  if(losses.length===2 && previousWinner!=null && previousWinner!==winner &&
      (net.get(previousWinner)||0)>=0 && second.loss*2>=first.loss)return {type:'selfDraws'}
  return {type:'discardWins',discarder:estimateDiscarder(losses,previousWinner)}
}

function estimateDiscarder(losses,dealer) {
  const [first,second]=losses
  if(losses.length===1)return first.id
  if(losses.length!==2 || first.loss===second.loss)return null
  // Dealer horse payments can exceed the discarder's loss.
  if((dealer==null || dealer===first.id) && first.loss<3*second.loss)return null
  return first.id
}

function playerLabels(players,myId) {
  const names=new Map()
  for(const p of players)names.set(p.name,(names.get(p.name)||0)+1)
  return players.map((p,i)=>{
    if(p.ids?.length===2 && p.ids.includes(myId))return '我家'
    if(p.id===myId)return '我'
    return names.get(p.name)>1 || p.name==='我' ? (i+1)+'·'+p.name : p.name
  })
}

// Shared curves still identify the two people involved. Never mutate an earlier hand.
function addDealIn(prior,from,winner,labels) {
  const details=prior.dealInDetails.slice()
  const i=details.findIndex(d=>d.from===from && d.winner===winner)
  if(i>=0)details[i]={...details[i],count:details[i].count+1}
  else details.push({key:JSON.stringify([from,winner]),from,winner,fromName:labels.get(from),winnerName:labels.get(winner),count:1})
  details.sort((a,b)=>b.count-a.count)
  return {...prior,dealIns:prior.dealIns+1,dealInDetails:details}
}

function buildSeries(raw,mode,myId) {
  const labels=playerLabels(raw.seats,myId)
  const names=new Map(raw.seats.map((p,i)=>[p.id,labels[i]]))
  const units=raw.groups || raw.seats
  const index=new Map()
  units.forEach((p,i)=>{for(const id of p.ids || [p.id])index.set(id,i)})
  const balances=units.map(()=>({points:0}))
  const rows=[balances.map(()=>0)]
  const winRows=[units.map(()=>({wins:0,selfDraws:0,discardWins:0,unknownWins:0,dealIns:0,dealInDetails:[]}))]
  let previousWinner=null
  let tea=0
  for(const hand of orderedHands(raw.entries)){
    const winners=new Set(),net=new Map()
    for(const e of hand.entries){
      if(e.sender!=='tea' && e.recipient!=='tea'){
        net.set(e.sender,(net.get(e.sender)||0)-e.value)
        net.set(e.recipient,(net.get(e.recipient)||0)+e.value)
      }
      if(e.sender==='tea') tea-=e.value
      else balances[index.get(e.sender)].points-=e.value
      if(e.recipient==='tea'){
        tea+=e.value
        if(e.value>0)winners.add(e.sender)
      } else balances[index.get(e.recipient)].points+=e.value
    }
    // Deduplicate by person before combining partners on a shared curve.
    const wins=winRows[winRows.length-1].slice()
    const winner=winners.size===1 ? winners.values().next().value : null
    const {type,discarder}=estimateWin(net,winner,previousWinner)
    for(const id of winners){
      const i=index.get(id),prior=wins[i]
      wins[i]={...prior,wins:prior.wins+1,[type]:prior[type]+1}
    }
    if(discarder!=null){
      const i=index.get(discarder),prior=wins[i]
      wins[i]=addDealIn(prior,discarder,winner,names)
    }
    previousWinner=winner
    winRows.push(wins)
    rows.push(mode==='settled' ? settlementScores(balances,tea) : balances.map(p=>p.points))
  }
  return {rows,winRows}
}

function series(raw,mode) {
  return buildSeries(raw,mode).rows
}

function createTrend(raw,myId,mode,previous) {
  const {rows,winRows}=buildSeries(raw,mode,myId)
  const last=rows.length-1
  const index=previous && previous.index<previous.last ? Math.min(previous.index,last) : last
  const units=billSeats(raw)
  const labels=playerLabels(units,myId)
  const players=units.map((p,i)=>{
    return {id:p.id,name:labels[i],color:colors[i] || 'hsl('+Math.round(i*137.508%360)+',60%,40%)',
      score:score(rows[index][i]),...winRows[index][i]}
  })
  return {rows,winRows, view:{players,mode,index,last,hasUnknown:winRows[last].some(p=>p.unknownWins>0),
    focus:players.some(p=>p.id===previous?.focus)?previous.focus:''}}
}

// Limit data sent across the WeChat view bridge to a single selected row.
function selectHand(page,index) {
  const state=page.data.trend
  index=Math.max(0,Math.min(index,state.last))
  if(index===state.index)return
  const row=page.trendRows[index]
  const wins=page.trendWins[index]
  const players=state.players.map((p,i)=>({...p,score:score(row[i]),...wins[i]}))
  page.setData({trend:{...state,index,players}})
  draw(page)
}

function bounds(rows) {
  let min=0,max=0
  for(const row of rows)for(const value of row){
    min=Math.min(min,value)
    max=Math.max(max,value)
  }
  const rough=Math.max(1,(max-min)/4)
  const order=10**Math.floor(Math.log10(rough))
  const step=[1,2,2.5,5,10].map(n=>Math.ceil(n*order)).find(n=>n>=rough)
  return min===max ? {low:-100,high:100,step:50}
    : {low:Math.floor(min/step)*step,high:Math.ceil(max/step)*step,step}
}

function draw(page) {
  const plot=page.trendPlot
  if(!plot || page.data.sheet!=='trend')return
  const {ctx,width,height}=plot
  const {players,index,last,focus}=page.data.trend
  const rows=page.trendRows
  const {low,high,step}=plot.range
  const top=12,bottom=height-27
  ctx.clearRect(0,0,width,height)
  ctx.font='11px sans-serif'
  ctx.textBaseline='middle'
  const label=v=>String(v/100)
  let widest=0
  for(let v=low;v<=high;v+=step)widest=Math.max(widest,ctx.measureText(label(v)).width)
  const left=plot.left=Math.ceil(widest)+10
  const right=plot.right=width-9
  const x=i=>left+i*(right-left)/last
  const y=v=>bottom-(v-low)*(bottom-top)/(high-low)
  const line=(x1,y1,x2,y2,color)=>{
    ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.strokeStyle=color;ctx.lineWidth=1;ctx.stroke()
  }
  ctx.textAlign='right'
  for(let v=low;v<=high;v+=step){
    ctx.fillStyle=v===0?'#464f4b':'#727b76'
    ctx.fillText(label(v),left-8,y(v))
    line(left,y(v),right,y(v),v===0?'#adbab3':'#e6ebe8')
  }
  ctx.fillStyle='#707973'
  const ticks=Math.min(last,Math.max(1,Math.floor((right-left)/58)))
  for(let k=0;k<=ticks;k++){
    const i=Math.round(k*last/ticks)
    ctx.textAlign=k===0?'left':k===ticks?'right':'center'
    ctx.fillText(i===0?'开局':i+'把',x(i),height-10)
  }
  ctx.setLineDash([3,3])
  line(x(index),top,x(index),bottom,'#84978b')
  ctx.setLineDash([])
  ctx.lineJoin='round'
  ctx.lineCap='round'
  const drawPlayer=(p,i)=>{
    const active=!focus || focus===p.id
    ctx.globalAlpha=active?1:0.14
    ctx.strokeStyle=p.color
    ctx.lineWidth=active?(focus?3:2.2):1.4
    ctx.beginPath()
    rows.forEach((row,n)=>n?ctx.lineTo(x(n),y(row[i])):ctx.moveTo(x(n),y(row[i])))
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(x(index),y(rows[index][i]),4,0,Math.PI*2)
    ctx.fillStyle=p.color;ctx.fill()
    ctx.lineWidth=1.6;ctx.strokeStyle='#fff';ctx.stroke()
    ctx.globalAlpha=1
  }
  players.forEach((p,i)=>{if(p.id!==focus)drawPlayer(p,i)})
  const selected=players.findIndex(p=>p.id===focus)
  if(selected>=0)drawPlayer(players[selected],selected)
}

function mount(page) {
  const ticket=page.trendTicket={}
  wx.createSelectorQuery().in(page).select('#scoreTrend').fields({node:true,size:true,rect:true},r=>{
    if(page.trendTicket!==ticket || page.data.sheet!=='trend')return
    if(!r?.node || !r.width || !r.height){
      page.setData({trendError:true})
      return
    }
    const dpr=wx.getWindowInfo().pixelRatio || 1
    const canvas=r.node
    canvas.width=Math.round(r.width*dpr)
    canvas.height=Math.round(r.height*dpr)
    const ctx=canvas.getContext('2d')
    ctx.scale(dpr,dpr)
    page.trendPlot={ctx,width:r.width,height:r.height,offset:r.left,range:bounds(page.trendRows)}
    draw(page)
  }).exec()
}

function refreshTrend(page,raw,mode,previous) {
  const {rows,winRows,view}=createTrend(raw,page.profile.id,mode,previous)
  page.trendRows=rows
  page.trendWins=winRows
  if(page.trendPlot)page.trendPlot.range=bounds(rows)
  return view
}

const actions={
  openTrend(){
    if(!this.data.room?.handCount || this.data.pending || this.data.busy)return
    usage.feature('trend')
    const trend=refreshTrend(this,this.lastSnapshot,'settled')
    this.setData({sheet:'trend',trend,trendError:false},()=>mount(this))
  },
  closeTrend(){
    this.trendTicket=this.trendPlot=this.trendRows=this.trendWins=null
    this.setData({sheet:'',trend:null})
  },
  trendMode(e){
    const mode=e.currentTarget.dataset.mode
    if(this.data.trend.mode===mode)return
    this.setData({trend:refreshTrend(this,this.lastSnapshot,mode,this.data.trend)})
    draw(this)
  },
  trendStep(e){selectHand(this,this.data.trend.index+Number(e.currentTarget.dataset.step))},
  trendTouch(e){
    const plot=this.trendPlot,touch=e.touches[0]
    if(!plot || !touch || this.data.sheet!=='trend')return
    const x=touch.clientX==null ? touch.x : touch.clientX-plot.offset
    if(!Number.isFinite(x))return
    selectHand(this,Math.round((x-plot.left)*this.data.trend.last/(plot.right-plot.left)))
  },
  trendFocus(e){
    const id=e.currentTarget.dataset.id,trend=this.data.trend
    this.setData({trend:{...trend,focus:trend.focus===id?'':id}})
    draw(this)
  }
}

module.exports={orderedHands,series,bounds,actions,refreshTrend,draw,mount}
