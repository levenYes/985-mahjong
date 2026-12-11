const paper='#f8f3e7', ink='#233d30', muted='#59675c', felt='#164837'
const width=480

function periodLabel(data) {
  if (!data.start) return '近30天'
  if (data.range==='custom') return data.start+' '+data.startTime+' 至 '+data.end+' '+data.endTime
  return data.start===data.end ? data.start : data.start+' 至 '+data.end
}

function buildCard(data,viewport,elements) {
  const match=!!data.matchId
  const owner=data.playerName || data.standings?.find(p=>p.mine)?.name || '我'
  const type=data.tableTypes?.find(t=>t.key===data.tableType)?.label
  const variant=data.variant==='sichuan'?'血战':data.variant==='985'?'985麻将':'全部玩法'
  const card={
    title:match?'本场牌局':'战绩与回放',
    scope:match?'最近结算 '+data.time:periodLabel(data),
    filters:match?'':variant+(type?' · '+type:''),
    subject:match?'本场近30天盈亏':owner+'的净得失分',
    score:match?data.total:data.net,
    detail:match?data.items.length+' 局可回看':data.items.length+' 场 · '+data.rounds+' 局　'+(data.byRound?'按局':'按场')+' '+data.wins+' 胜 '+data.losses+' 负 '+data.ties+' 平',
    amounts:match?'':'赢分 '+data.gained+'　输分 '+data.lost,
    note:match && data.partial?'仅展示近30天内可回看的牌局':data.standingsIncomplete?'部分场次的同桌分数暂未取得':'',
    rows:[]
  }
  for (const element of elements) {
    if (element.bottom<=viewport.top || element.top>=viewport.bottom) continue
    const {kind,index}=element.dataset
    if (kind==='player') {
      const p=data.standings[index]
      if (p) card.rows.push({kind,name:p.name,gain:p.gainLabel,loss:p.lossLabel,score:p.netLabel})
    } else if (kind==='match') {
      const m=data.items[index]
      if (m) card.rows.push({kind,name:m.time+' · '+m.round+'局',sub:[m.variant==='sichuan'?'血战':'',m.tableLabel,m.others].filter(Boolean).join(' · '),score:m.amount})
    } else if (kind==='round') {
      const r=(match?data.items:data.expandedRounds)[index]
      if (r) card.rows.push({kind,name:'第 '+r.round+' 局 · '+r.outcome,sub:r.time,score:r.amount})
    }
  }
  return card
}

function scoreColor(value) {
  return value.startsWith('+')?'#a32c21':value.startsWith('-')?'#155387':ink
}

function drawCard(canvas,card) {
  const detailOffset=card.filters?21:0
  const header=(card.amounts?192:169)+detailOffset
  const hasPlayers=card.rows.some(row=>row.kind==='player')
  const height=header+(hasPlayers?35:0)+card.rows.reduce((n,row)=>n+(row.kind==='player'?39:59),0)+(card.note?32:0)+18
  canvas.width=width*2
  canvas.height=height*2
  const c=canvas.getContext('2d')
  c.scale(2,2)
  c.textBaseline='middle'
  function text(value,x,y,size,color,limit,align='left',bold=false) {
    c.font=(bold?'bold ':'')+size+'px sans-serif'
    c.textAlign=align
    c.fillStyle=color
    let label=value
    if (c.measureText(label).width>limit) {
      const chars=Array.from(label)
      while (chars.length && c.measureText(chars.join('')+'…').width>limit) chars.pop()
      label=chars.join('')+'…'
    }
    c.fillText(label,x,y)
  }
  c.fillStyle=paper
  c.fillRect(0,0,width,height)
  c.fillStyle=felt
  c.fillRect(0,0,width,header)
  text('985麻将 · '+card.title,22,23,17,'#f1e9ce',436,'left',true)
  text(card.scope,22,50,14,'#d8dfc9',436)
  if (card.filters) text(card.filters,22,71,14,'#d8dfc9',436)
  text(card.subject,22,83+detailOffset,17,'#fff6df',436)
  text(card.score,22,120+detailOffset,35,'#fff6df',436,'left',true)
  text(card.detail,22,151+detailOffset,16,'#f1e9ce',436)
  if (card.amounts) text(card.amounts,22,176+detailOffset,15,'#d8dfc9',436)
  let y=header
  if (hasPlayers) {
    text('参与人',22,y+18,14,muted,148)
    for(const [i,v] of ['赢分','输分','净得失'].entries()) text(v,258+i*100,y+18,14,muted,96,'right')
    y+=35
  }
  for(const row of card.rows) {
    c.fillStyle='#ded8c8'
    c.fillRect(22,y,width-44,1)
    if(row.kind==='player') {
      text(row.name,22,y+19,17,ink,144)
      for(const [i,v] of [row.gain,row.loss,row.score].entries())text(v,258+i*100,y+19,16,scoreColor(v),93,'right',i===2)
      y+=39
    } else {
      text(row.name,22,y+19,17,ink,320,'left',true)
      text(row.score,458,y+28,19,scoreColor(row.score),110,'right',true)
      text(row.sub,22,y+41,14,muted,320)
      y+=59
    }
  }
  if (card.note) text(card.note,22,y+21,14,muted,436)
}

function exportVisibleHistory(page) {
  const data={...page.data}
  return new Promise((resolve,reject)=>{
    const query=page.createSelectorQuery()
    query.select('.entries').boundingClientRect()
    query.selectAll('.share-row').fields({rect:true,dataset:true})
    query.select('#history-image').node()
    query.exec(results=>{
      try {
        const [viewport,rows,node]=results
        if (page.data.items!==data.items || page.data.expandedId!==data.expandedId || !viewport || !rows || !node?.node) throw Error('图片未就绪')
        const canvas=node.node
        drawCard(canvas,buildCard(data,viewport,rows))
        wx.canvasToTempFilePath({canvas,destWidth:canvas.width,destHeight:canvas.height,fileType:'png',success:r=>resolve(r.tempFilePath),fail:reject},page)
      } catch (error) { reject(error) }
    })
  })
}

module.exports={buildCard,exportVisibleHistory}

