// Everything is drawn locally, including the three small number tiles.
// Use the same integer-settled rows as the on-screen preview.
function draw(canvas,card,detail,raw=false) {
  const rows=raw?card.rawRows:card.rows
  const lines=[]
  if (!raw) for (const n of card.notes) {
    const even=n.bot && n.detail.length===card.sources.length-card.robots && n.detail.length>1 && n.detail.every(d=>d.ratio==='平分' && d.amount===n.detail[0].amount)
    if (even) lines.push({source:n,text:n.summary,amount:'每人 '+n.detail[0].amount})
    else n.detail.forEach((d,i)=>lines.push({source:i?null:n,
      text:d.name,suffix:(d.ratio==='平分'?' 平分':' 占 '+d.ratio),amount:d.amount}))
  }
  const showBot=!raw && card.robots>0, showChange=!raw && card.shared
  const bottom=203+rows.length*78
  const games=card.batch?.games || []
  const same=card.sources.length===4
  const matrix=games.length>0 && games.length<=12
  const gameTop=bottom+(lines.length?74+lines.length*56:16)
  const gameHeight=matrix? (same?112:56)+games.length*(same?42:84) : 0
  const height=gameTop+gameHeight+65
  const scale=Math.min(2,4000/height)
  canvas.width=Math.round(600*scale)
  canvas.height=Math.round(height*scale)
  const ctx=canvas.getContext('2d')
  ctx.scale(canvas.width/600,canvas.height/height)
  const paper='#fffbef',ink='#193c35',muted='#647063',gold='#efcc84'
  function label(text,x,y,size,color=ink,bold=false,align='left',max=500) {
    ctx.font=(bold?'bold ':'')+size+'px sans-serif'
    ctx.textAlign=align
    ctx.textBaseline='middle'
    ctx.fillStyle=color
    ctx.fillText(String(text),x,y,max)
  }
  // Canvas fillText(maxWidth) squashes glyphs. Fit whole characters before drawing.
  const segmenter=typeof Intl!=='undefined' && Intl.Segmenter ? new Intl.Segmenter() : null
  function width(text) {
    return ctx.measureText(text)?.width ?? Array.from(text).length*parseInt(ctx.font.replace('bold ',''))
  }
  function nickname(name,x,y,size,max,bold=true,align='left',suffix='') {
    ctx.font=(bold?'bold ':'')+size+'px sans-serif'
    ctx.fillStyle=align==='right'?muted:ink
    ctx.textAlign=align
    ctx.textBaseline='middle'
    if (width(name+suffix)<=max) return ctx.fillText(name+suffix,x,y)
    const chars=segmenter?Array.from(segmenter.segment(name),s=>s.segment):Array.from(name)
    let first=''
    while (chars.length) {
      const next=first+chars[0]
      if (width(next)>max) break
      // Prefer two balanced lines over a single orphan character.
      if (width(first)>width(chars.slice(1).join('')+suffix) && width(chars.join('')+suffix)<=max) break
      first+=chars.shift()
    }
    let second=chars.join('')+suffix
    if (width(second)>max) {
      while (chars.length && width(chars.join('')+'…'+suffix)>max) chars.pop()
      second=chars.join('')+'…'+suffix
    }
    const offset=(size+4)/2
    ctx.fillText(first,x,y-offset)
    ctx.fillText(second.trimStart(),x,y+offset)
  }
  function box(x,y,w,h,r,fill) {
    if (!r) {ctx.fillStyle=fill;ctx.fillRect(x,y,w,h);return}
    ctx.beginPath()
    ctx.moveTo(x+r,y)
    ctx.arcTo(x+w,y,x+w,y+h,r)
    ctx.arcTo(x+w,y+h,x,y+h,r)
    ctx.arcTo(x,y+h,x,y,r)
    ctx.arcTo(x,y,x+w,y,r)
    ctx.closePath()
    ctx.fillStyle=fill
    ctx.fill()
  }
  const felt=ctx.createLinearGradient(0,0,600,height)
  felt.addColorStop(0,'#205c4d')
  felt.addColorStop(1,'#082e2a')
  box(0,0,600,height,0,felt)
  const title=card.batch?(raw?'合计原分':'合计结算'):(raw?'全场战绩':'战绩结算')
  label(title,31,58,43,paper,true)
  for (let i=0;i<3;i++) {
    const x=394+i*34
    box(x,36,30,42,5,'#b39b69')
    box(x,36,30,38,5,paper)
    label('985'[i],x+15,56,26,i===1?'#b13728':ink,true,'center')
  }
  label('麻将馆',505,56,21,gold,true)
  label(detail,34,112,20,'#daecdb',false,'left',532)
  box(20,148,560,height-204,17,paper)
  const columns=[]
  if (showBot || showChange) columns.push(['原分','raw',showBot && showChange?250:294])
  if (showBot) columns.push(['机器人','robot',showChange?335:402])
  if (showChange) columns.push(['占股净变','change',410])
  label('牌友',46,177,17,muted)
  for(const [title,,x] of columns) label(title,x,177,17,muted,false,'right')
  label(raw?'累计分':'最终得分',553,177,17,muted,true,'right')
  rows.forEach((p,i)=>{
    const y=242+i*78
    const win=p.tone==='gain' && p.rank===1
    if (win) box(29,y-38,542,76,9,'#fae9c3')
    else box(40,y-39,520,1,0,'#e7e1d0')
    label(p.rank,51,y,19,win?'#956126':muted,true,'center')
    ctx.font='20px sans-serif'
    const rawWidth=Math.min(columns.length===3?66:84,width(p.guest?'—':p.raw))
    const nameWidth=columns.length?columns[0][2]-rawWidth-88:266
    nickname(p.name,76,y,24,nameWidth)
    for (const [,key,x] of columns) {
      const empty=p.guest && key==='raw' || key!=='raw' && p[key]==='0'
      label(empty?'—':p[key],x,y,20,empty?'#adae9d':muted,false,'right',columns.length===3?66:84)
    }
    label(p.final,554,y,34,p.tone==='gain'?'#ac3526':p.tone==='loss'?'#175584':ink,true,'right',columns.length?131:200)
  })
  if (lines.length) {
    box(40,bottom,520,2,0,'#d8cfb7')
    label('分配明细',45,bottom+35,21,ink,true)
    label(showBot && showChange?'先分机器人得分，再按净分占股':'按各家原分计算',553,bottom+35,16,muted,false,'right')
    lines.forEach(({source,text,suffix,amount},i)=>{
      const y=bottom+84+i*56
      if (source) {
        nickname(source.name,45,y,19,121)
        label(source.base,237,y,18,muted,false,'right',66)
      }
      nickname(text,264,y,19,175,false,'left',suffix)
      label(amount,554,y,19,ink,true,'right',109)
    })
  }
  if (matrix) {
    box(40,gameTop,520,2,0,'#d8cfb7')
    label('各场原分',45,gameTop+32,21,ink,true)
    label('结算时间 · 局数',554,gameTop+32,16,muted,false,'right')
    const x=i=>290+i*88
    if (same) card.sources.forEach((p,i)=>nickname(p.name,x(i),gameTop+77,17,80,true,'right'))
    games.forEach((g,i)=>{
      const y=gameTop+(same?127+i*42:81+i*84)
      label(g.time+' · '+g.round+' 局',45,y,17,muted,false,'left',164)
      const points=g.points.slice().sort((a,b)=>a.id-b.id)
      points.forEach(({id,score},j)=>{
        if (!same) nickname(card.sources[id].name,x(j),y,16,80,false,'right')
        label((score>0?'+':'')+score,x(j),same?y:y+35,19,ink,true,'right',80)
      })
    })
  }
  label(raw?(card.batch?'各家原分':'四家原分'):lines.length?'占股结算':'无人占股',33,height-28,16,'#c2d7c8')
  label('合计  0 分',566,height-28,17,gold,true,'right')
}

function exportImage(page,raw) {
  const {card,detail}=page.data
  return new Promise((resolve,reject)=>{
    const query=page.createSelectorQuery()
    query.select('#final-image').node()
    query.exec(results=>{
      try {
        const canvas=results[0].node
        draw(canvas,card,detail,raw)
        wx.canvasToTempFilePath({canvas,destWidth:canvas.width,destHeight:canvas.height,fileType:'png',
          success:r=>resolve(r.tempFilePath),fail:reject},page)
      } catch(err) { reject(err) }
    })
  })
}
module.exports={draw,exportImage}
