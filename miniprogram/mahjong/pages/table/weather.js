// The room view already rotates scores, winners, discards and gifts into the
// local seat order. Never infer a player's mood from private tiles or timing.
const modes = ['完整','仅桌景','关闭']
const setting = '985-table-weather-v1'
const samples = [
  ['近三局两局大牌 · 桌角冒火','warm','',''],
  ['连续三局大牌 · 火势升高','fire','',''],
  ['热桌流局 · 熄火','leaf','smoke',''],
  ['连着流局 · 秋风','wind','',''],
  ['三次流局 · 乌鸦落桌','crow','arrive',''],
  ['流局后胡牌 · 惊飞','clear','fly',''],
  ['两连胡 · 墨镜上扬','','','tilt'],
  ['三连胡 · 戴上墨镜','','','shades'],
  ['连胡中断 · 墨镜滑落','','','slip'],
  ['连负后赢分 · 放晴','','','sun'],
  ['连负两局 · 乌云','','','cloud'],
  ['连负三局 · 下雨','','','rain'],
  ['雨中收到一杯茶','','','tea'],
  ['大赢 · 玫瑰盛开','','','bloom'],
  ['大输 · 石化','','','stone'],
  ['戴墨镜放大炮','','','crack'],
  ['雀神放炮 · 奖杯落下','','','drop'],
  ['四连胡 · 星光','','','halo'],
].map(([title,sky,cue,face],id)=>({id,title,sky,cue,face}))

const tableScenes=samples.filter(s=>!s.face).map((s,id)=>({...s,id}))
function scenes(mode){return mode===1 ? tableScenes : samples}

function eligible(room,page){
  return !!room.game && !page.watchMode && !page.replayRound && !room.practice &&
    !room.weekend && !room.peak && room.variant!=='sichuan' && room.game.variant!=='sichuan'
}

const big = win=>win.result?.totalFan>=10
function advance(last,g,crowned=new Set()){
  if(!Number.isInteger(g.round) || g.phase!=='ended' || !Array.isArray(g.results) ||
     g.players?.length!==4 || g.openingScores?.length!==4) return null
  if(last?.round===g.round)return last
  const prev=last?.round===g.round-1 ? last : null
  const won=g.results.length>0
  const natural=!won && g.event?.drawReason!=='consent' && g.wallCount===0
  const draws=natural ? (prev?.draws||0)+1 : 0
  const hot=won ? [...(prev?.hot||[]).slice(-2),g.results.some(big)] : []
  const count=hot.filter(Boolean).length
  const sky=draws>=3?'crow':draws===2?'wind':draws?'leaf':count===3?'fire':count===2?'warm':''
  let cue=''
  if(draws===1 && prev?.hot.filter(Boolean).length>=2) cue='smoke'
  if(draws===3) cue='arrive'
  if(won && prev?.draws)cue=prev.draws>=3?'fly':'clear'
  const wins=[],losses=[]
  const faces=g.players.map((player,i)=>{
    const delta=player.score-g.openingScores[i]
    const win=g.results.find(w=>w.seat===i)
    const before=prev?.wins[i]||0, wet=prev?.losses[i]||0
    wins[i]=win?before+1:0
    losses[i]=won && delta<0 ? wet+1 : 0
    if(!won && !natural) return ''
    if(crowned.has(i) && before>=2 && g.results.some(w=>w.source===i)) return 'drop'
    if(before>=2 && !win)return g.results.some(w=>w.source===i && big(w))?'crack':'slip'
    if(wet>=2 && delta>0)return 'sun'
    if(wins[i]>=2)return wins[i]===2?'tilt':wins[i]===3?'shades':'halo'
    if(losses[i]>=2)return losses[i]===2?'cloud':'rain'
    if(delta>=60)return 'bloom'
    if(delta<=-60)return 'stone'
    return ''
  })
  return {round:g.round,hot,draws,wins,losses,sky,cue,faces}
}

function gift(last,g,event){
  if(!last || g.phase==='ended' || last.round+1!==g.round || event.round!==g.round)return ''
  if(event.kind==='tea' && last.losses[event.target]>=2)return 'tea'
  if(event.kind==='trophy' && last.wins[event.target]>=2)return 'crown'
  return ''
}

// Only the latest table in this app session. Keep no names, tiles or score history.
let session
function sync(page,room){
  const g=room.game
  if(!eligible(room,page)){
    page.weatherKey=''
    if(page.data.weather) page.setData({weather:null})
    return
  }
  const ended=g.phase==='ended'
  const key=[room.id,g.viewSeat,g.round,ended].join('/')
  if(page.weatherKey===key)return
  page.weatherKey=key
  if(!session || session.id!==room.id || session.seat!==g.viewSeat ||
     (session.round!==g.round && session.round!==g.round-1)){
    session={id:room.id,seat:g.viewSeat,last:null}
  }
  if(session.round!==g.round){
    session.round=g.round
    session.crowned=new Set()
    session.tea=new Set()
    if(session.last?.round!==g.round-1)session.last=null
  }
  page.climate=session
  const play=ended && session.last?.round!==g.round && page.g?.round===g.round && page.g.phase!=='ended' && !page.resumePending
  if(ended)session.last=advance(session.last,g,session.crowned)
  display(page,play)
}

function display(page,play=false){
  const state=page.climate, last=state?.last
  let weather=null
  if(page.weatherKey && last && page.data.weatherMode!==2){
    const faces=last.faces.map((face,i)=>{
      if(page.data.weatherMode!==0 || page.isMuted(page.socialSeats?.[i]))return ''
      if(play)return face
      if(state.tea.has(i) && state.round>last.round)return ''
      return ['tilt','shades','halo','cloud','rain'].includes(face)?face:''
    })
    if(last.sky || (play && last.cue) || faces.some(Boolean)){
      weather={sky:last.sky,cue:play?last.cue:'',faces,play}
    }
  }
  if(weather || page.data.weather)page.setData({weather})
}

function interact(page,effects){
  const state=page.climate
  if(!page.weatherKey || !state || page.data.weatherMode!==0)return
  for(const e of effects){
    if(!e.travel || page.isMuted(page.socialSeats?.[e.target]))continue
    const kind=gift(state.last,page.g,e)
    if(kind==='crown')state.crowned.add(e.target)
    if(kind==='tea'){
      state.tea.add(e.target)
      display(page)
      e.warmTea=true
    }
  }
}
module.exports={advance,eligible,gift,sync,display,interact,modes,setting,samples,scenes}
