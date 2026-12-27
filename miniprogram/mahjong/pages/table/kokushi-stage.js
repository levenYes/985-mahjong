// The opening flight and light effects share a canvas. WXML owns the still, tiles and controls.
const tau = 2 * Math.PI
const clamp = x => Math.min(1, Math.max(0, x))
const seed = n => (Math.sin(23.445 * n + 4.6) * 43758.5453 % 1 + 1) % 1

function paint(c, t, roll) {
  c.clearRect(0, 0, 1600, 600)
  c.globalCompositeOperation = 'lighter'
  function glow(x, y, r, opacity, ratio = 1) {
    if (opacity <= 0) return
    c.save()
    c.translate(x, y)
    c.scale(1, ratio)
    c.globalAlpha = clamp(opacity)
    const g = c.createRadialGradient(0, 0, 0, 0, 0, r)
    g.addColorStop(0, '#fff8d5')
    g.addColorStop(.13, 'rgba(255,184,54,.88)')
    g.addColorStop(.48, 'rgba(255,116,10,.25)')
    g.addColorStop(1, 'rgba(255,117,15,0)')
    c.fillStyle = g
    c.fillRect(-r, -r, 2*r, 2*r)
    c.restore()
  }
  function line(points, width, alpha, color = '#ffbf59') {
    c.globalAlpha = clamp(alpha)
    c.lineWidth = width
    c.strokeStyle = color
    c.beginPath()
    c.moveTo(points[0], points[1])
    for (let i=2; i<points.length; i+=2) c.lineTo(points[i], points[i+1])
    c.stroke()
  }
  function strike(x, y, dx, dy, a) {
    const path = [x,y]
    for (let i=1; i<24; i++) {
      const j = i/24
      path.push(x + j*dx + (seed(i+dx)-.5)*58*Math.sin(Math.PI*j), y+j*dy+(seed(i)-.5)*18)
    }
    path.push(x+dx,y+dy)
    line(path, 16, a*.09)
    line(path, 6, a*.3)
    line(path, 1.8, a, '#fff2c9')
  }
  function burst(x,y,age,size) {
    if (age<0 || age>1.2) return
    const a=clamp(1-age/1.2)
    glow(x,y,size*1.5,a**5,.09)
    glow(x,y,size*.7,a**6)
    c.strokeStyle='#ffd27e'
    c.lineWidth=2*a
    c.globalAlpha=.67*a**3
    c.beginPath()
    c.arc(x,y,size*(1-a**5),0,tau)
    c.stroke()
    for (let i=0;i<58;i++) {
      const angle=tau*seed(i), u=Math.cos(angle),v=Math.sin(angle)
      const r=size*(.19+seed(i+81))*(1-a**3), len=size*(.02+.17*seed(i+180))*a
      const px=x+u*r, py=y+v*r+age*age*72
      line([px,py,px+u*len,py+v*len],1+seed(i+100)*3,a*a)
    }
  }
  function trail(age,duration,curve) {
    if (age<0 || age>duration*1.65) return
    const p=age/duration
    for(let i=0;i<4;i++) {
      const path=[]
      for(let j=0;j<=32;j++){
        const pos=p-.64+j*.02
        if(pos<0 || pos>1) continue
        const [x,y]=curve(pos)
        path.push(x,y+10*Math.sin(pos*11+i*2)*i)
      }
      if(path.length>=4){
        line(path,9,.19*(1-i*.19)*clamp((1.6-p)*2))
        line(path,i===0?3.5:1.3,.88*clamp((1.6-p)*2),'#ffe8a7')
      }
    }
    if(p<1) {
      const [x,y]=curve(p)
      glow(x,y,97,1)
      glow(x,y,216,.93,.045)
    }
  }

  const flash=roll ? t-1.65 : t
  if(flash>=0 && flash<.56) {
    const a=Math.exp(-Math.abs(flash-.11)*17)+.66*Math.exp(-Math.abs(flash-.26)*27)
    strike(1024,-4,-138,211,a)
    strike(935,104,132,134,a*.7)
    strike(974,59,-201,47,a*.48)
    glow(936,88,413,a*.52)
  }
  glow(1151,276,64,.27+.45*Math.exp(-Math.abs(flash-.24)*5),.44)
  if (!roll) {
    trail(t-.12,.37,p=>[1060-896*p,325-116*p+75*Math.sin(p*tau)])
    for(let i=0;i<4;i++) burst(206+188*i,216,.98*(t-.435-i*.134),186)
    trail(t-.83,.65,p=>[108+797*p,383-43*Math.sin(Math.PI*p)])
    burst(865,339,t-1.48,148)
  } else {
    for(let i=0;i<2;i++) {
      const x=232+221*i
      burst(x,284,t-.32-i*.04,106)
      if(roll[i]<roll[1-i]) continue
      burst(x,284,t-1.32,118)
      trail(t-1.32,.51,p=>[x+(746-x)*p,284-108*Math.sin(p*Math.PI)+23*p])
    }
    burst(746,307,t-1.83,308)
    glow(746,307,243,.21*clamp((t-1.65)*4))
  }
  for(let i=1;i<=78;i++){
    const p=(seed(i+213)+t*(.12+.21*seed(i+72)))%1
    const x=seed(i+5)*1740-245*p, y=623-642*p
    const r=seed(i+101)
    line([x,y,x+2+r*7,y+3+r*6],.8+2.6*r,Math.sin(p*Math.PI)*(.28+.39*r))
  }
  c.globalAlpha=1
}

function releaseAudio(page) {
  const audio=page.kokushiAudio
  page.kokushiAudio=null
  if (audio) audio.destroy()
}
function stopSound(page) {
  if (page.kokushiRun) page.kokushiRun.countPending=false
  releaseAudio(page)
  if (page.kokushiIntro) page.kokushiIntro.finish()
}
function stop(page) {
  clearTimeout(page.kokushiIntro?.timer)
  page.kokushiIntro=null
  const run=page.kokushiRun
  page.kokushiRun=null
  if (run) clearTimeout(run.timer)
  if (run?.frame!=null) run.canvas.cancelAnimationFrame(run.frame)
  stopSound(page)
}
// The table normally preloads this pack. Don't delay the dice or replay a
// count over a later event when a cold download finishes out of order.
function playCount(page,run) {
  const src='/table-audio/kokushi-count.mp3'
  if (!page.data.sound || !page.data.effectsVolume) return
  if (page.audioPackReady || typeof require.async!=='function') return play(page,src)
  run.countPending=true
  require.async('../../../table-audio/ready.js').then(()=>{
    if (page.active && page.kokushiRun===run && run.countPending && Date.now()-run.start<500) play(page,src)
  }).catch(()=>{})
}
function play(page,src,done) {
  if (!page.data.sound || !page.data.effectsVolume || !wx.createInnerAudioContext) return done?.(false)
  try {
    const audio=page.kokushiAudio=wx.createInnerAudioContext({useWebAudioImplement:true})
    const end=ok=>{
      if (page.kokushiAudio!==audio) return
      releaseAudio(page)
      done?.(ok)
    }
    audio.onEnded(()=>end(true))
    audio.onError(()=>end(false))
    audio.volume=page.data.effectsVolume/100
    audio.src=src
    audio.play()
  } catch (_) { releaseAudio(page); done?.(false) }
}

// Keep accepting live updates while the two calls play. A fast automatic
// roll can already have arrived when we reveal the latest frame.
function announce(page) {
  const g=page.g, roll=g?.kokushiRoll
  if (page.kokushiIntro && (!roll || page.kokushiIntro.seat!==roll.seat ||
      page.kokushiCalls?.round!==g.round)) stop(page)
  if (!roll || roll.dice || !page.active || (page.replayRound && !page.data.playing)) return
  if (page.kokushiCalls?.round!==g.round) page.kokushiCalls={round:g.round,seats:{}}
  const {seat}=roll, seats=page.kokushiCalls.seats
  if (seats[seat]) return
  const spoken=seats[seat]=new Set()
  if (!page.data.sound || !page.data.effectsVolume || !wx.createInnerAudioContext) return
  // A closed kokushi hand has 14 tiles on self-draw, 13 on a discard or robbed kong.
  const count=g.players[seat].handCount
  if (count!==13 && count!==14) return
  stop(page)
  page.stopVoice()
  page.stopSocialAudio()
  const folder='/table-audio/win-voice/'+page.speakerAt(seat)+'/'
  const intro=page.kokushiIntro={seat,finish(){
    if (page.kokushiIntro!==intro) return
    clearTimeout(intro.timer)
    page.kokushiIntro=null
    releaseAudio(page)
    if (page.active) page.render()
    if (page.active && page.data.playing) intro.resumeReplay?.()
  }}
  intro.timer=setTimeout(intro.finish,3000)
  function call(code) {
    play(page,folder+code+'.mp3',ok=>{
      if (page.kokushiIntro!==intro) return
      if (ok) spoken.add(code)
      if (ok && code!=='kokushi') call('kokushi')
      else intro.finish()
    })
  }
  call(count===14?'self-draw':'discard-win')
}
// Load independently of the game. A late package never restarts a hand.
async function prepare(page) {
  if (page.kokushiReady || page.kokushiLoading || typeof require.async!=='function') return
  page.kokushiLoading=true
  try {
    await require.async('../../../dragon-flight/ready.js')
    page.kokushiReady=true
  } catch (_) {
    // Keep the built-in still and shorter sound when offline.
  } finally { page.kokushiLoading=false }
}
function keyFor(page,g) {
  return [page.id,g.round,g.kokushiRoll.seat,g.kokushiRoll.dice].join('/')
}
function flying(page,g) {
  if (!g.kokushiRoll || g.kokushiRoll.dice || !page.active || page.replayRound || !page.kokushiReady) return false
  return page.kokushiSeen!==keyFor(page,g) || !!page.kokushiRun?.flying
}
const landingMs=3440
function flight(page,run,c) {
  const canvas=run.canvas, sheets=new Map()
  let started=false, last=-1
  function current() { return page.kokushiRun===run && run.flying }
  function land() {
    if (!current()) return
    clearTimeout(run.timer)
    if (run.frame!=null) canvas.cancelAnimationFrame(run.frame)
    run.frame=null
    run.flying=false
    sheets.clear()
    if (!started) play(page,'/mahjong/assets/table/kokushi-summon.mp3')
    run.start=Date.now()
    page.setData({kokushiFlying:false},()=>lights(page,run,c,null))
  }
  // Keep just the current and next ten-frame sheet in the decode queue.
  function load(n) {
    if (n>=9 || sheets.has(n)) return
    const image=canvas.createImage()
    sheets.set(n,null)
    image.onerror=land
    image.onload=()=>{
      if (!current() || !sheets.has(n)) return
      sheets.set(n,image)
      if (n!==0) return
      clearTimeout(run.timer)
      run.timer=setTimeout(land,landingMs)
      started=true
      run.start=Date.now()
      play(page,'/dragon-flight/summon.mp3')
      frame()
    }
    image.src='/dragon-flight/j'+n+'.jpg'
  }
  function frame() {
    if (!current()) return
    const elapsed=Date.now()-run.start
    if (elapsed>=landingMs) return land()
    const i=Math.floor(elapsed/40), n=Math.floor(i/10)
    try {
      for (const k of sheets.keys()) if (k<n) sheets.delete(k)
      load(n)
      load(n+1)
      const image=sheets.get(n)
      if (image && last!==i) {
        c.drawImage(image,i%2*800,Math.floor(i%10/2)*304,800,304,0,0,1600,600)
        last=i
      }
      run.frame=canvas.requestAnimationFrame(frame)
    } catch (_) { land() }
  }
  try { load(0) } catch (_) { land() }
}
function lights(page,run,c,result) {
  function frame(){
    if (page.kokushiRun!==run) return
    const t=(Date.now()-run.start)/1000
    try {
      paint(c,t,result)
      if(t<(result?3.5:2.92)) run.frame=run.canvas.requestAnimationFrame(frame)
      else run.frame=null
    } catch (_) { run.frame=null }
  }
  frame()
}
function sync(page) {
  if (page.kokushiIntro) return
  const g=page.g, roll=g?.kokushiRoll
  if (!roll) page.kokushiSeen=null
  if (!roll || !page.active || page.replayRound) {
    if (page.kokushiRun) stop(page)
    return
  }
  const key=keyFor(page,g)
  if (page.kokushiSeen===key) return
  page.kokushiSeen=key
  stop(page)
  const run=page.kokushiRun={key,start:Date.now(),flying:!!page.data.kokushiFlying && !roll.dice}
  function fallback(){
    if (page.kokushiRun!==run || !run.flying) return
    run.flying=false
    clearTimeout(run.timer)
    page.setData({kokushiFlying:false})
    play(page,'/mahjong/assets/table/kokushi-summon.mp3')
  }
  // A missing canvas or a stalled first decode must not hide the roll button.
  if (run.flying) run.timer=setTimeout(fallback,450)
  else if (roll.dice) playCount(page,run)
  else play(page,'/mahjong/assets/table/kokushi-summon.mp3')
  if (!wx.createSelectorQuery) return fallback()
  const q=wx.createSelectorQuery().in(page)
  q.select('#kokushi-light').fields({node:true,size:true})
  q.exec(items=>{
    if (page.kokushiRun!==run) return
    const view=items?.[0]
    if (!view?.node || !view.width || !view.height) return fallback()
    const canvas=run.canvas=view.node
    const scale=Math.min(2,1440/view.width,720/view.height)
    canvas.width=Math.round(view.width*scale)
    canvas.height=Math.round(view.height*scale)
    const c=canvas.getContext('2d')
    if (!c) return fallback()
    c.setTransform(canvas.width/1600,0,0,canvas.height/600,0,0)
    if (run.flying) flight(page,run,c)
    else lights(page,run,c,roll.dice)
  })
}
module.exports={announce,prepare,flying,sync,stop,stopSound}
