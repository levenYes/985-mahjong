// Freeze only the four public totals before querying the canvas.
function finalCard(data) {
  const mode=data.peak?'巅峰单排':data.weekend?'周末挑战赛':data.practiceRoom?'练习桌':
    data.number?'房号 '+data.number:'好友桌'
  const detail=[mode,data.blood?'血战到底':'','共 '+data.round+' 局'].filter(Boolean).join('  ·  ')
  const rows=data.players.map(({name,wind,score})=>({name,wind,score})).sort((a,b)=>Number(b.score)-Number(a.score))
  rows.forEach((row,i)=>{
    row.rank=i && row.score===rows[i-1].score ? rows[i-1].rank : i+1
  })
  return {detail,rows}
}

function draw(canvas,{detail,rows}) {
  canvas.width=1080
  canvas.height=1200
  const ctx=canvas.getContext('2d')
  ctx.scale(2,2)
  const gold='#f5d697',ink='#183e36',paper='#fff9ea'
  function label(value,x,y,size,color,bold=false,align='left',width=440) {
    ctx.font=(bold?'bold ':'')+size+'px sans-serif'
    ctx.textAlign=align
    ctx.textBaseline='middle'
    ctx.fillStyle=color
    ctx.fillText(String(value),x,y,width)
  }
  function box(x,y,w,h,r,color) {
    ctx.beginPath()
    ctx.moveTo(x+r,y)
    ctx.arcTo(x+w,y,x+w,y+h,r)
    ctx.arcTo(x+w,y+h,x,y+h,r)
    ctx.arcTo(x,y+h,x,y,r)
    ctx.arcTo(x,y,x+w,y,r)
    ctx.closePath()
    ctx.fillStyle=color
    ctx.fill()
  }
  const felt=ctx.createLinearGradient(0,0,540,600)
  felt.addColorStop(0,'#185849')
  felt.addColorStop(1,'#062627')
  box(0,0,540,600,0,felt)
  label('985 麻将',38,42,21,gold,true)
  label('全场总成绩',36,100,46,paper,true)
  label(detail,39,153,19,'#e0eddf')
  // A pair of tiles drawn locally so the image also works without avatar downloads.
  for(const [x,y,angle,face] of [[394,86,-0.21,'中'],[459,95,0.16,'筒']]){
    ctx.save()
    ctx.translate(x,y)
    ctx.rotate(angle)
    box(-34,-46,68,98,9,'#b99e6a')
    box(-34,-46,68,92,9,paper)
    if(face==='中') label(face,0,0,49,'#b2392a',true,'center')
    else for(const [dx,dy] of [[-14,-23],[14,-23],[0,0],[-14,23],[14,23]]){
      box(dx-9,dy-9,18,18,9,dy?ink:'#b2392a')
      box(dx-4,dy-4,8,8,4,paper)
    }
    ctx.restore()
  }
  box(24,190,492,384,18,paper)
  label('名次',74,221,16,'#706d5b',false,'center')
  label('牌友',121,221,16,'#706d5b')
  label('累计分',484,221,16,'#706d5b',false,'right')
  rows.forEach(({name,wind,rank,score},i)=>{
    const y=284+i*80
    if(rank===1) box(34,y-37,472,74,10,'#f9e9c4')
    else box(48,y-40,444,1,0,'#e8dfcb')
    box(55,y-19,38,38,19,rank===1?'#976224':'#e6e9df')
    label(rank,74,y,22,rank===1?paper:ink,true,'center')
    label(name,121,y,25,ink,true,'left',193)
    label(wind,339,y,17,'#756c58',false,'center')
    label(score,484,y,34,Number(score)>0?'#b33725':Number(score)<0?'#215887':'#171717',true,'right',118)
  })
}

function exportFinal(page) {
  const card=finalCard(page.data)
  return new Promise((resolve,reject)=>{
    const query=page.createSelectorQuery()
    query.select('#final-image').node()
    query.exec(results=>{
      try {
        const canvas=results[0].node
        draw(canvas,card)
        wx.canvasToTempFilePath({canvas,destWidth:canvas.width,destHeight:canvas.height,fileType:'png',
          success:r=>resolve(r.tempFilePath),fail:reject},page)
      } catch (error) { reject(error) }
    })
  })
}
module.exports={finalCard,exportFinal}
