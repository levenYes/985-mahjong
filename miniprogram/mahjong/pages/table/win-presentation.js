const rack = seat => seat ? '.rack-' + seat : '.hand'
const center = box => ({x:box.left + box.width/2, y:box.top + box.height/2})
const angle = [0,-90,0,90]
const grip = [0,-90,180,90]
const inward = [[0,-1],[-1,0],[0,1],[1,0]]

// Swing the wrist along the edge if the usual grip would disappear into a corner.
function wristAngle(seat, point, handHeight, viewport) {
  const preferred = grip[seat]
  if (!viewport?.windowWidth || !viewport.windowHeight) return preferred
  const reach = handHeight * .75
  function overflow(degrees) {
    const radians = (degrees + 16) * Math.PI / 180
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
    const calls=page.kokushiCalls
    this.spoken=calls && calls.round===page.g.round ? calls.seats : {}
    this.patterns = this.winners.flatMap(w => w.result.qualifications.filter(q=>
      !this.spoken[w.seat]?.has(q.code)).map(q => ({
      seat:w.seat, name:page.g.names[w.seat], code:q.code, label:q.label,
    })))
    this.index = 0
    this.pendingSeats = new Set()
  }
  start(cue) {
    const page = this.page, first = this.winners[0], source = first.source
    const selfDraw = source===null
    // Contact is fixed for both voices. afterLanding joins motion and speech.
    const duration = selfDraw ? 600 : 880
    const contactMs = Math.round(duration*.78)
    const launch = boxes => {
      if (this.closed || this.launched) return
      this.launched = true
      clearTimeout(this.landTimer)
      const [origin, sourceRack, ...targets] = boxes
      const flights = [], bursts = []
      this.winners.forEach((w,i) => {
        const box = targets[i]
        if (!box?.width || !box.height) return
        const end = center(box), dir = inward[w.seat]
        const from = origin || sourceRack
        const start = source!==null && from ? center(from) : end
        const dx = Math.round(start.x-end.x), dy = Math.round(start.y-end.y)
        const side = w.seat===1 || w.seat===3
        const height = side ? box.width : box.height
        const rise = Math.min(80, Math.max(36,height*1.36))
        // Offset the carry perpendicular to the river-to-rack path. The
        // self-draw traces a short hook beside the winner’s rack.
        const distance = Math.hypot(dx,dy)
        // On the side racks, curve away from the nearest horizontal edge.
        // Otherwise the lifted tile can leave the screen before the wrist turns.
        const nearBottom = end.y > (page.tableSize?.windowHeight || 375)/2
        const reverse = side && (nearBottom ? dx>0 : dx<0)
        const bend = Math.min(.18,40/(distance || 1)) * (reverse ? -1 : 1)
        const arcX = Math.round(selfDraw ? -dir[1]*rise*.42 : -dy*bend)
        const arcY = Math.round(selfDraw ? dir[0]*rise*.42 : dx*bend)
        // Match the rendered 132 x 194 tile. Shift the pinch point toward
        // the outer corner on racks with a different aspect ratio.
        const width = side ? box.height : box.width
        const scale = height/194
        const gripWidth = Math.round(1024*scale), gripHeight = Math.round(704*scale)
        const gripOffset = Math.round((width-132*scale)/2)
        const fromAngle = selfDraw ? angle[w.seat] : grip[source]
        const wrist = wristAngle(w.seat,end,gripHeight,page.tableSize)
        const tilt = wrist-grip[w.seat]
        const delta = (fromAngle-angle[w.seat]+540)%360-180
        // Use the equivalent grip on the opposite corner if following
        // the discard orientation would twist the wrist past 90 degrees.
        const turn = Math.abs(delta-tilt)>90 ? delta-Math.sign(delta)*180 : delta
        const startScale = origin ? Math.min(1.2,Math.max(.28,Math.sqrt(origin.width*origin.height/(box.width*box.height)))) : 1
        const apexScale = Math.max(1.46,Math.min(2.18,66/height))
        // Leave room for the raised fingers when a side rack ends near a corner.
        const margin = Math.round(height*apexScale)
        const edgeLift = side && page.tableSize?.windowHeight
          ? Math.max(0,margin-end.y) - Math.max(0,end.y+margin-page.tableSize.windowHeight) : 0
        const position = 'left:'+end.x+'px;top:'+end.y+'px;'
        const style = position+'width:'+box.width+'px;height:'+box.height+'px;'+
          '--art-width:'+width+'px;--art-height:'+height+'px;'+
          '--dx:'+dx+'px;--dy:'+dy+'px;--arc-x:'+arcX+'px;--arc-y:'+arcY+'px;'+
          '--raise-x:'+Math.round(dir[0]*rise)+'px;--raise-y:'+Math.round(dir[1]*rise+edgeLift)+'px;'+
          '--grip-width:'+gripWidth+'px;--grip-height:'+gripHeight+'px;--grip-offset:'+gripOffset+'px;'+
          '--apex:'+apexScale+';--turn:'+turn+'deg;'+
          '--rest-angle:'+grip[w.seat]+'deg;--tilt:'+tilt+'deg;'+
          '--start-scale:'+startScale+';--to-angle:'+angle[w.seat]+'deg;--travel:'+duration+'ms;'
        flights.push({seat:w.seat,tile:w.tile,selfDraw,style})
        // The shockwave stays on the felt as the wrist retracts and the flight unmounts.
        bursts.push({seat:w.seat,style:position+'--hit:'+contactMs+'ms;'})
        this.pendingSeats.add(w.seat)
      })
      page.setData({winFlights:flights,winBursts:bursts,winFallback:!flights.length},()=>{
        if (this.closed) return
        this.landTimer = setTimeout(()=>this.landed(),(flights.length ? duration : 720) + 100)
        if (this.spoken[first.seat]?.has(cue)) this.introDone=true
        else this.playCue(cue,first.seat,()=>{},()=>{
          this.introDone = true
          this.afterLanding()
        },0)
        // Contact precedes the final rebound in win-tile-claim and rack-slap.
        if (page.data.sound && page.data.effectsVolume && this.platform.createInnerAudioContext) {
          const impact=this.platform.createInnerAudioContext()
          this.impact=impact
          impact.onError(()=>this.releaseImpact())
          impact.onEnded(()=>this.releaseImpact())
          impact.src='/effects/tile-slap.wav'
          this.impactTimer=setTimeout(()=>this.playImpact(),flights.length ? contactMs : 720*.90)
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
