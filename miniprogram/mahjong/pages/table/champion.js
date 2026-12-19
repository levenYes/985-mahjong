// The room clock owns the opening. Reconnecting midway resumes the same flight.
function stop(page) {
  clearTimeout(page.medalTimer)
  page.medalRun=null
  if (page.data.medal) page.setData({medal:null,medalTarget:null})
}

function sync(page,room) {
  const c=room.ceremony
  if (!c || page.watchMode || page.replayRound || room.game.phase!=='exchange') return stop(page)
  const key=room.id+'/'+room.game.round
  if (page.medalRun?.key===key) return
  stop(page)
  const run=page.medalRun={key,start:Date.now()-c.age}
  function show() {
    if (page.medalRun!==run) return
    const elapsed=Date.now()-run.start
    const index=Math.floor(elapsed/c.duration), award=c.awards[index]
    if (!award) return stop(page)
    const age=elapsed-index*c.duration
    const hidden={}
    for (let i=index;i<c.awards.length;i++) {
      const a=c.awards[i]
      if(!a.crown)hidden[a.seat]=a.stars-a.added
    }
    const {seat,score,played,stars,added}=award
    const name=room.game.names[seat]
    const title=award.crown?'第 '+stars+' 顶王冠':added>1 ? '累计 '+stars+' 颗冠军星' : '第 '+stars+' 颗冠军星'
    const result=(added>1?'最近 ':'')+played+' 局 · 净分 '+(score>0?'+':'')+score+' · '+title
    const medal={seat,name,result,...(award.crown?{crown:true}:{}),hidden,landed:age>=2900,age}
    // Unmount the previous animation before resolving the next target. The
    // WebView captures CSS keyframe variables when the node is inserted.
    function position(retry=true) {
      if (typeof wx==='undefined' || !wx.createSelectorQuery || run!==page.medalRun) return
      const q=wx.createSelectorQuery().in(page)
      q.select('.felt').boundingClientRect()
      q.select('.seat-'+seat+' .avatar').boundingClientRect()
      q.exec(([table,avatar])=>{
        if (run!==page.medalRun || page.data.medal?.seat!==seat) return
        if (!table || !avatar) {
          if (retry) setTimeout(()=>position(false),80)
          else page.setData({medalTarget:{x:0,y:0,age:Date.now()-run.start-index*c.duration}})
          return
        }
        const x=avatar.left+avatar.width/2-table.left-table.width/2+(stars===2?8:stars===3?14:stars>3?-10:0)
        const y=avatar.bottom+3-table.top-table.height/2+28
        page.setData({medalTarget:{x,y,age:Date.now()-run.start-index*c.duration}})
      })
    }
    page.setData({medal,medalTarget:null},()=>position())
    const next=()=>{page.medalTimer=setTimeout(show,Math.max(0,run.start+(index+1)*c.duration-Date.now()))}
    if (medal.landed) next()
    else page.medalTimer=setTimeout(()=>{
      if (page.medalRun!==run) return
      page.setData({medal:{...medal,landed:true}})
      next()
    },2900-age)
  }
  show()
}

module.exports={sync,stop}
