// Display the server's turn clock. Timers only ask for state. They never
// send a poker action, including when WeChat resumes after a long pause.
const turnSeconds=12
const ordinaryMs=1500, newCardsMs=2400
const choosing=['raise','freeFold','allCall']

// The short dial sweeps roughly 150 degrees over its first six seconds.
// Ease continuously from 0 to 360 without jumping into the warning zone.
// Only the painted angle is eased. Timeout decisions use the server clock.
function sweepAngle(limit,seconds) {
  const t=1-seconds/limit
  return Math.round(360*(limit===turnSeconds?t*(2+t)/3:t))
}

const durationRange=[Array.from({length:24},(_,i)=>i+' 小时'),Array.from({length:60},(_,i)=>i+' 分钟')]
function timeLeft(ms) {
  const seconds=Math.max(0,Math.ceil(ms/1000))
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60]
    .map(n=>String(n).padStart(2,'0')).join(':')
}

function clockActions() {
  return {
    tableTime() {return Date.now()+(this.serverOffset||0)},
    pickEnd(e) {
      const {sheet,buyTarget,draft,busy}=this.data
      if(sheet!=='buyin'||buyTarget!=='friends'||busy)return
      const value=e.detail?.value
      let minutes
      if(Array.isArray(value)) {
        const [h,m]=value.map(Number)
        if(!Number.isInteger(h)||h<0||h>=24||!Number.isInteger(m)||m<0||m>=60)return
        minutes=h*60+m
      } else {
        minutes=Number(e.currentTarget?.dataset.minutes)
        if(![0,30,60].includes(minutes))return
      }
      const durationMs=minutes*60000
      this.setData({durationMs,endPick:minutes?[Math.floor(minutes/60),minutes%60]:[1,0],
        endChoice:minutes?timeLeft(durationMs):'不限时',draft:draft+1})
    },
    // No room polling runs while a guest is choosing a buy-in.
    entryCountdown(entry) {
      clearTimeout(this.entryClock)
      if(!entry.endsAt||this.data.room)return
      const tick=()=>{
        const {sheet,room,entry:current}=this.data
        if(!this.active||room||current?.id!==entry.id||!['buyin','returnSeat'].includes(sheet))return
        const ms=entry.endsAt-this.tableTime()
        this.setData({endClock:timeLeft(ms)})
        if(ms>0)this.entryClock=setTimeout(tick,ms%1000||1000)
      }
      tick()
    },
    stopClock() {
      clearTimeout(this.entryClock)
      clearTimeout(this.clock)
      this.clockKey=''
      this.turnUntil=0
      this.dealUntil=0
      this.finishUntil=0
      this.botUntil=0
    },
    expired() {
      const {room}=this.data
      return !!(room?.options && room.deadline && this.turnUntil && Date.now()>=this.turnUntil)
    },
    schedule() {
      clearTimeout(this.timer)
      const {room,v,error}=this.data
      if(!this.active || room?.phase==='ended'&&!error || !room && !error || this.data.isYear && !error && room?.phase!=='playing')return
      const now=Date.now()
      let delay=error?2700:room?.phase==='playing'?900:1500
      if(!error && v.botTurn)delay=Math.max(250,this.botUntil-now)
      else if(!error && v.solo)delay=8000
      if(!error && this.finishUntil)delay=Math.min(delay,Math.max(90,this.finishUntil-now+20))
      if(!error && this.dealUntil)delay=Math.min(delay,Math.max(100,this.dealUntil-now+20))
      if(!error && this.turnUntil)delay=Math.min(delay,Math.max(80,this.turnUntil-now+20))
      this.timer=setTimeout(()=>this.refresh(),delay)
    },
    // Start the wait at paint. Round trips and the server minimum overlap.
    // Background refreshes and changes of units must not restart the wait.
    pace(room,prev,v) {
      if(!v.botTurn) {
        this.botUntil=0
        return
      }
      const h=room.hand, before=prev?.hand
      const deal=!before || room.id!==prev.id || room.number!==prev.number
      if(this.botUntil && !deal && h.history.length===before.history.length)return
      const cards=deal || before.street!==h.street
      // Vary the reading time by the last PUBLIC action, never by a bot's
      // cards or its pending move. Retain the room's ordinary minimum.
      const last=h.history[h.history.length-1]
      const pause=last?.allIn?2100:last?.action==='raise'?1900:last?.action==='call'?1720:ordinaryMs
      this.botUntil=Date.now()+(cards?newCardsMs:pause)
    },
    countdown(room,serverTime,patch) {
      clearTimeout(this.clock)
      const offset=serverTime-Date.now()
      if(Number.isFinite(offset))this.serverOffset=offset
      this.finishUntil=room?.endsAt>serverTime?room.endsAt-offset:0
      if(room)clearTimeout(this.entryClock)
      const deadline=room?.deadline
      const next=room?.nextDealAt
      this.dealUntil=next?next-offset:0
      const key=deadline?room.id+'/'+deadline:''
      // The same decision may span profile updates and many polls. Never
      // refund elapsed time because a second response came back more slowly.
      const local=deadline?deadline-offset:0
      this.turnUntil=key && this.clockKey===key?Math.min(local,this.turnUntil):local
      this.clockKey=key
      const away=room?.players.some(p=>p.awayUntil)
      const limit=room?.turnSeconds||45
      const tick=initial=>{
        const now=Date.now(), delta={}
        const remaining=Math.max(0,this.finishUntil-now)
        if(room?.endsAt) {
          const endClock=timeLeft(remaining)
          if(this.data.endClock!==endClock)delta.endClock=endClock
        }
        const left=Math.max(0,this.turnUntil-now)
        const dealSeconds=Math.max(0,Math.ceil((this.dealUntil-now)/1000))
        if(this.data.dealSeconds!==dealSeconds)delta.dealSeconds=dealSeconds
        const seconds=Math.min(limit,Math.ceil(left/1000))
        const timeUp=!!(deadline && room.options && !seconds)
        if(this.data.seconds!==seconds || this.data.limit!==limit) {
          Object.assign(delta,{seconds,limit,elapsed:sweepAngle(limit,seconds),
            urgent:seconds<=(limit===turnSeconds?3:10)})
        }
        if(this.data.timeUp!==timeUp)delta.timeUp=timeUp
        if(timeUp && choosing.includes(this.data.sheet)) {
          this.clearSlider()
          Object.assign(delta,{sheet:'',prefold:false})
        }
        if(away) {
          const times=room.players.map(p=>p.awayUntil?Math.max(0,Math.ceil((p.awayUntil-offset-now)/1000)):0)
          if(times.some((value,i)=>this.data.awaySeconds[i]!==value))delta.awaySeconds=times
        }
        if(initial)Object.assign(patch,delta)
        else if(Object.keys(delta).length)this.setData(delta)
        if(this.active && (away||left>0||dealSeconds>0||remaining>0)) {
          // Align updates to the second boundary even after a delayed frame.
          const delay=Math.min(away?500:1000,left%1000||1000,remaining%1000||1000,
            Math.max(0,this.dealUntil-now)%1000||1000)
          this.clock=setTimeout(()=>tick(false),delay)
        }
      }
      tick(true)
    }
  }
}
module.exports={clockActions,turnSeconds,sweepAngle,durationRange,timeLeft}
