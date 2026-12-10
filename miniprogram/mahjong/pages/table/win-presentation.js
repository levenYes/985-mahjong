const rack = seat => seat ? '.rack-' + seat : '.hand'
const center = box => ({x:box.left + box.width/2, y:box.top + box.height/2})
const angle = [0,-90,0,90]
const inward = [[0,-1],[-1,0],[0,1],[1,0]]

// Swing the wrist along the edge if the usual grip would disappear into a corner.
function wristAngle(seat, point, handHeight, viewport) {
  const preferred = [0,-90,180,90][seat]
  if (!viewport?.windowWidth || !viewport.windowHeight) return preferred
  const reach = handHeight * .82
  function overflow(degrees) {
    const radians = (degrees + 45) * Math.PI / 180
    const x = point.x + reach * Math.cos(radians), y = point.y + reach * Math.sin(radians)
    return Math.max(0,-x,x-viewport.windowWidth) + Math.max(0,-y,y-viewport.windowHeight)
  }
  let best = preferred
  for (const alternative of [preferred-45,preferred+45]) {
    if (overflow(alternative) < overflow(best)) best = alternative
  }
  return best
}

class WinPresentation {
  constructor(page, platform) {
    this.page = page
    this.platform = platform
    this.winners = page.g.results
    this.patterns = this.winners.flatMap(w => w.result.qualifications.map(q => ({
      seat:w.seat, name:page.g.names[w.seat], code:q.code, label:q.label,
    })))
    this.index = 0
    this.pendingSeats = new Set()
  }
  start(cue) {
    const page = this.page, first = this.winners[0], source = first.source
    const speaker = page.speakerAt(first.seat)
    const selfDraw = source===null
    // The self-draw stays beside the rack; the opening call can finish after contact.
    const duration = selfDraw ? 600 : page.data.sound ? (speaker==='dylan'?880:1760) : 760
    const launch = boxes => {
      if (this.closed || this.launched) return
      this.launched = true
      clearTimeout(this.landTimer)
      const [origin, sourceRack, ...targets] = boxes
      const flights = []
      this.winners.forEach((w,i) => {
        const box = targets[i]
        if (!box?.width || !box.height) return
        const end = center(box), dir = inward[w.seat]
        const from = origin || sourceRack
        const start = source!==null && from ? center(from) : end
        const dx = Math.round(start.x-end.x), dy = Math.round(start.y-end.y)
        const lift = source===null ? Math.max(22,box.height*.65) : 22
        const mx = dx*.48 + (source===null ? dir[0]*lift : 0)
        const my = dy*.48 + (source===null ? dir[1]*lift : -lift)
        const rise = Math.max(18,Math.min(38,box.height*.7))
        const gripHeight = Math.round(Math.min(144, Math.max(48, (w.seat%2 ? box.width : box.height)*3)))
        const fromAngle = source===null ? angle[w.seat] : [0,-90,180,90][source]
        const startScale = origin ? Math.min(1.2,Math.max(.28,Math.sqrt(origin.width*origin.height/(box.width*box.height)))) : 1
        const side = w.seat===1 || w.seat===3
        const style = 'left:'+end.x+'px;top:'+end.y+'px;width:'+box.width+'px;height:'+box.height+'px;'+
          '--art-width:'+(side ? box.height : box.width)+'px;--art-height:'+(side ? box.width : box.height)+'px;'+
          '--dx:'+dx+'px;--dy:'+dy+'px;--mx:'+Math.round(mx)+'px;--my:'+Math.round(my)+'px;'+
          '--raise-x:'+Math.round(dir[0]*rise)+'px;--raise-y:'+Math.round(dir[1]*rise-8)+'px;'+
          '--grip-height:'+gripHeight+'px;--grip-width:'+Math.round(gripHeight*1312/1199)+'px;'+
          '--wrist-angle:'+wristAngle(w.seat,end,gripHeight,page.tableSize)+'deg;--start-scale:'+startScale+';--from-angle:'+fromAngle+'deg;--to-angle:'+angle[w.seat]+'deg;--travel:'+duration+'ms;'
        flights.push({seat:w.seat,tile:w.tile,selfDraw,style})
        this.pendingSeats.add(w.seat)
      })
      page.setData({winFlights:flights,winFallback:!flights.length},()=>{
        if (this.closed) return
        this.landTimer = setTimeout(()=>this.landed(),(flights.length ? duration : 720) + 100)
        this.playCue(cue,first.seat,()=>{},()=>{
          this.introDone = true
          this.afterLanding()
        },0)
        // Contact precedes the final rebound in win-tile-claim and rack-slap.
        if (page.data.sound && page.data.effectsVolume && this.platform.createInnerAudioContext) {
          const impact=this.platform.createInnerAudioContext()
          this.impact=impact
          impact.onError(()=>this.releaseImpact())
          impact.onEnded(()=>this.releaseImpact())
          impact.src='/assets/tile-slap.wav'
          const contactMs=flights.length ? duration*.78 : 720*.90
          this.impactTimer=setTimeout(()=>this.playImpact(),Math.round(contactMs))
        }
      })
    }
    if (!this.platform.createSelectorQuery) return launch([])
    // A missed native layout callback must not block settlement.
    this.landTimer = setTimeout(()=>launch([]),450)
    const q = this.platform.createSelectorQuery().in(page)
    if (source!==null) {
      const selector = page.g.event.fromDiscard===false ? '.melds-'+source+' .meld-'+first.tile : '.river-'+source+' .losing-piece'
      q.select(selector).boundingClientRect()
      q.select(rack(source)).boundingClientRect()
    }
    for (const w of this.winners) q.select(rack(w.seat)+' .winning-piece').boundingClientRect()
    q.exec(boxes=>launch(source===null ? [null,null,...boxes] : boxes))
  }
  playImpact() {
    if (!this.impact || this.closed || this.impactPlayed) return
    this.impactPlayed=true
    const {sound,effectsVolume}=this.page.data
    if (!sound || !effectsVolume) return this.releaseImpact()
    this.impact.volume=effectsVolume/100
    this.impact.play()
  }
  releaseImpact() {
    clearTimeout(this.impactTimer)
    const audio=this.impact
    this.impact=null
    if (audio) audio.destroy()
  }
  landed(seat) {
    if (this.closed || this.tileDown) return
    if (seat!==undefined) {
      this.pendingSeats.delete(seat)
      if (this.pendingSeats.size) return
    }
    clearTimeout(this.landTimer)
    this.playImpact()
    this.tileDown = true
    this.page.setData({winStage:'landed',winFlights:[],winFallback:false},()=>this.afterLanding())
  }
  afterLanding() {
    if (!this.closed && this.tileDown && this.introDone && !this.reporting) {
      this.reporting = true
      this.nextPattern()
    }
  }
  nextPattern() {
    if (this.closed) return
    const pattern = this.patterns[this.index++]
    if (!pattern) {
      const page=this.page
      page.cancelWinShow()
      page.scheduleMaReveal()
      return
    }
    this.playCue(pattern.code,pattern.seat,()=>{
      this.page.setData({winStage:'pattern',winPattern:pattern})
    },()=>this.nextPattern(),1200)
  }
  playCue(code,seat,show,advance,silentMs) {
    const page=this.page
    let shown=false
    const display=()=>{ if (!this.closed && !shown) { shown=true; show() } }
    const silent=()=>{
      display()
      this.cueTimer=setTimeout(advance,silentMs)
    }
    if (!page.data.sound || !page.data.effectsVolume || !this.platform.createInnerAudioContext) return silent()
    const audio=this.platform.createInnerAudioContext()
    this.audio=audio
    const finish=failed=>{
      if (this.closed || this.audio!==audio) return
      clearTimeout(this.cueTimer)
      this.audio=null
      audio.destroy()
      if (failed || !shown) silent()
      else advance()
    }
    audio.onPlay(display)
    audio.onEnded(()=>finish(false))
    audio.onError(()=>finish(true))
    audio.volume=page.data.effectsVolume/100
    audio.src='/table-audio/win-voice/'+page.speakerAt(seat)+'/'+code+'.mp3'
    this.cueTimer=setTimeout(()=>finish(true),6500)
    audio.play()
  }
  stop() {
    this.closed=true
    this.releaseImpact()
    clearTimeout(this.landTimer)
    clearTimeout(this.cueTimer)
    if (this.audio) this.audio.destroy()
    this.audio=null
  }
}
module.exports = {WinPresentation}
