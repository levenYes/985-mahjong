const {format,units,card,rates}=require('./view')
const {buyInStep,buyInCap,point,validRaise}=require('./presets')
const {turnSeconds,endTime,endLabel}=require('./clock')
const {reactionPicks,reactionLabel}=require('./reactions')
function socialTarget(room,v,seat) {
  if(!v.social || !Number.isInteger(seat) || seat===room.me)return null
  const p=v.seats[seat]
  if(!p || p.departed || p.awayUntil || p.waiting || p.out)return null
  const {muted,reported,liked,likes}=room.social
  const hidden=muted.includes(seat)
  return {muted:hidden,reported:reported.includes(seat),liked:liked.includes(seat),likes:likes[seat]||0,
    picks:v.done&&!hidden?reactionPicks(room.social):[]}
}

// These choices only belong to the foreground page and the current deal.
// Recovery always checks the server before enabling another write.
function tableActions(api,wx) {
  function current(page,room) {
    const d=page.data, r=d.room
    return page.active && page.owner===api().profile?.id && room && r &&
      room.id===r.id && room.me===r.me && room.number===r.number
  }
  function automatic(page,room) {
    const {year,isYear,autoNext,controlsPending,v,sheet,busy,loading,uncertain,peek,peeking}=page.data
    if(!current(page,room)||controlsPending||v.resting||!v.modern||!v.mayNext||page.nextPaused||
       sheet||busy||loading||uncertain||page.pending||peek.length||peeking)return false
    return isYear?year?.phase==='settled'&&!year.setEnd&&year.id===room.id&&year.version===room.version:autoNext
  }
  const clean={prefold:false,contact:null,response:null,awaySeconds:[],nextSeconds:0,peek:[],peeking:false,profile:null,focusPlayer:null,historyStats:false,statsError:''}
  return {
    resetActions() {
      this.clearSlider()
      clearTimeout(this.nextTimer)
      clearTimeout(this.responseTimer)
      this.autoAt=0
      this.nextPaused=false
      this.inspecting=null
      return {...clean}
    },
    stopNextTimer() {
      clearTimeout(this.nextTimer)
      this.autoAt=0
      if(this.data.nextSeconds)this.setData({nextSeconds:0})
    },
    pauseNext() {
      this.stopNextTimer()
      this.nextPaused=true
    },
    armNext() {
      const {room,isYear}=this.data
      if(!automatic(this,room))return this.stopNextTimer()
      if(this.autoAt)return
      const at=this.autoAt=Date.now()+(isYear?2000:room.cash?8000:4000)
      const tick=()=>{
        if(this.autoAt!==at)return
        if(!automatic(this,room))return this.pauseNext()
        const d=this.data
        const left=at-Date.now()
        if(left<=0) {
          this.pauseNext()
          return this.send('next')
        }
        const n=Math.ceil(left/1000)
        if(d.nextSeconds!==n)this.setData({nextSeconds:n})
        this.nextTimer=setTimeout(tick,Math.min(left,250))
      }
      tick()
    },
    // A preselection lives for one street on this foreground page only.
    // No preselection can call or commit chips, even if the price changes.
    followAction() {
      const {room,v,prefold,sheet,uncertain,busy,loading}=this.data
      if(!prefold)return
      if(v.canPre) {
        if(prefold==='check'&&v.price>0)this.setData({prefold:false})
        return
      }
      this.setData({prefold:false})
      if(!current(this,room)||sheet||uncertain||busy||loading||this.pending||!room.options||v.resting)return
      const {toCall,legal}=room.options
      if(toCall>0 && prefold!=='check' && legal.includes('fold'))return this.send('act',{action:'fold'})
      if(!toCall && (prefold==='check'||prefold==='checkFold') && legal.includes('check'))return this.send('act',{action:'check'})
    },
    preFold(e) {
      const {v,prefold,sheet,busy,loading,uncertain,room}=this.data
      if(this.data.controlsPending||!this.matches(e)||!current(this,room)||sheet||busy||loading||uncertain||!v.canPre)return
      if(!v.revised)return this.setData({prefold:!prefold})
      const pick=e.currentTarget.dataset.pick
      if(v.price>0) {
        if(pick==='fold')this.setData({prefold:prefold?false:'fold'})
      } else if(pick==='check'||pick==='checkFold')this.setData({prefold:prefold===pick?false:pick})
    },
    quick(e) {
      const {room,v,sheet,busy,loading,uncertain}=this.data
      if(!this.matchesTurn(e)||!current(this,room)||sheet||busy||loading||uncertain||!v.raising)return
      const {n,main}=e.currentTarget.dataset
      const pick=v.quick.find(item=>!item.disabled&&item.n===Number(n)&&(!main||item.main===main))
      if(!pick||!validRaise(room,pick.n))return
      if(!v.modern||pick.all||pick.n===room.options.maxRaiseTo)return this.open(e)
      return this.send('act',{action:'raise',raiseTo:pick.n})
    },
    rule(e) {
      if(!this.matches(e))return
      const {room,v}=this.data
      const key=e.currentTarget.dataset.key
      if((key==='straddle'&&!room.cash||v.revised&&(key==='ante'||key==='postStraddle'&&!v.solo)) &&
          room.host===room.me&&(room.phase==='waiting'||v.solo))return this.send(key,{enabled:!room[key]})
      if(key==='shareStats'&&this.data.sheet==='stats'&&this.data.focusPlayer?.seat===room.me&&!v.solo)
        return this.send(key,{enabled:!v.self.shareStats})
    },
    solo() {
      const {room,isYear,sheet,busy,loading,uncertain}=this.data
      if(!this.active||room||isYear||sheet||busy||loading||uncertain)return
      this.openBuyin(buyInCap)
    },
    openBuyin(hi,buyTarget='solo',entry=null) {
      const {room,draft}=this.data
      const count=Math.floor(Math.min(hi,buyInCap)/buyInStep)
      if(!count)return
      const choices=Array.from({length:count},(_,i)=>({hands:i+1,n:(i+1)*buyInStep}))
      this.clearSlider()
      const now=this.tableTime()
      const time={endsAt:null,endPick:endTime(now+3600000),endChoice:entry?.endsAt?endLabel(entry.endsAt,now):'不限时'}
      this.setData({...time,sheet:room&&!entry?'topup':'buyin',buyTarget,entry,draft:draft+1,slideId:0,menu:{choices},...this.buyinAmount(buyInStep,buyTarget)})
    },
    buyinAmount(amount,target=this.data.buyTarget) {
      const {bb,room,v}=this.data
      return {amount,invalid:false,summary:format(amount,bb,room||{cash:target==='solo'}),
        topupTotal:room?format(v.self.chips+amount,bb,room):''}
    },
    pickBuyin(e) {
      const {draft,n}=e.currentTarget.dataset
      const {busy,uncertain,loading,sheet,room,menu}=this.data
      if(busy||loading||uncertain||Number(draft)!==this.data.draft||
         !(sheet==='buyin'||sheet==='topup'&&(room?.cash||room?.funded))||!menu.choices.some(c=>c.n===Number(n)))return
      this.setData(this.buyinAmount(Number(n)))
    },
    confirmBuyin(e) {
      const {room,sheet,amount,buyTarget,entry}=this.data
      if(sheet!=='buyin'||!this.matchesDraft(e)||!Number.isSafeInteger(amount)||
         amount<buyInStep||amount+(entry?.invested||0)>buyInCap||amount%buyInStep)return
      if(buyTarget==='sit'&&room?.watching&&room.id===entry.id)return this.send('sit',{friendBuyIn:amount})
      if(room)return
      if(buyTarget==='join')return this.send('join',{code:entry.code,invite:entry.id,edition:3,friendBuyIn:amount})
      if(buyTarget==='friends') {
        const {endsAt}=this.data
        if(endsAt&&endsAt<=this.tableTime())return wx.showToast({title:'结束时间已过，请重新选择',icon:'none'})
        return this.send('create',{mode:'friends',edition:3,turnSeconds,friendBuyIn:amount,...(endsAt?{endsAt}:{})})
      }
      if(buyTarget!=='solo')return
      return this.send('create',{mode:'solo',edition:3,turnSeconds,buyIn:amount})
    },
    openTopup() {
      const {bb,room,v:{topUpMax:hi}}=this.data
      if(!hi)return
      if(room.cash||room.funded) {
        if(!['playing','settled','finished'].includes(room.phase)||this.data.controlsPending||this.data.v.self.pending)return
        return this.openBuyin(hi,room.cash?'solo':'friends')
      }
      const choices=[2500,5000,10000].filter(n=>n<hi).map(n=>({n,label:format(n,bb)}))
      choices.push({n:hi,label:'补满'})
      const amount=Math.min(5000,hi)
      this.clearSlider()
      this.setData({sheet:'topup',draft:this.data.draft+1,slideId:0,topupTotal:format(this.data.v.self.chips+amount,bb),menu:{lo:point,hi,step:point,railMax:hi,choices},amount,edit:units(amount,bb),summary:format(amount,bb),invalid:false},()=>this.measureSlider())
    },
    topup(e) {
      const {sheet,room,invalid,amount}=this.data
      if((room?.cash||room?.funded)&&(!['playing','settled','finished'].includes(room.phase)||this.data.v.self.pending||amount%buyInStep||amount>buyInCap))return
      if(this.matches(e)&&sheet==='topup'&&this.matchesDraft(e)&&!invalid&&Number.isSafeInteger(amount)&&amount>0&&amount%point===0&&amount<=room.topUpMax)
        return this.send('topup',{amount})
    },
    reveal(e) {
      if(this.matches(e)&&this.data.sheet==='show'&&this.data.room.canShow&&!this.data.v.ready)return this.send('show')
    },
    async peek(e) {
      const {room,v,sheet,peek,peeking,uncertain,busy,loading}=this.data
      if(this.data.controlsPending||!this.matches(e)||!current(this,room)||!room.canPeek||v.ready||sheet||peeking||uncertain||busy||loading)return
      this.pauseNext()
      if(peek.length)return this.setData({peek:[]})
      const ticket=this.inspecting={}
      this.setData({peeking:true})
      try {
        const result=await api().call('poker',{op:'peek',id:room.id,number:room.number})
        if(ticket===this.inspecting&&current(this,room)&&!this.data.v.ready)this.setData({peek:result.peek.map(card)})
      } catch(err) {
        if(ticket===this.inspecting&&current(this,room))wx.showToast({title:err.message||'发发看暂时不可用',icon:'none'})
      } finally {
        if(ticket===this.inspecting&&current(this,room))this.setData({peeking:false})
      }
    },
    async stats(e) {
      if(this.data.isYear)return this.open({currentTarget:{dataset:{sheet:'help'}}})
      const {room,v,busy,loading,uncertain}=this.data
      const {id,hand,seat}=e.currentTarget.dataset
      const player=v.seats?.[Number(seat)]
      if(this.data.runout||v.resting||!v.modern||!current(this,room)||id!==room.id||Number(hand)!==room.number||!player||player.out||player.departed||player.awayUntil||player.waiting||busy||loading||uncertain)return
      if(v.done)this.pauseNext()
      const ticket=this.inspecting={}
      const valid=()=>current(this,room)&&ticket===this.inspecting&&this.data.sheet==='stats'
      this.setData({prefold:false,sheet:'stats',contact:socialTarget(room,v,player.seat),focusPlayer:{seat:player.seat,name:player.name,photo:player.photo},
        profile:null,statsError:'',historyStats:false,peeking:false})
      try {
        const {profile}=await api().call('poker',{op:'stats',id,number:room.number,seat:player.seat})
        if(!valid())return
        const shared=player.seat===room.me||this.data.v.seats[player.seat].shareStats
        this.setData({profile:{table:rates(profile.table),history:shared?rates(profile.history):null}})
      } catch(err) {
        if(valid())this.setData({statsError:err.message||'暂时无法读取，请稍后再试'})
      }
    },
    // Seat indexes are valid only within the same hand. Every social write
    // also carries the current room version and the selected seat.
    interact(e) {
      const {room,v,sheet,focusPlayer}=this.data
      const {kind,op,seat,hand}=e.currentTarget.dataset
      if(!current(this,room)||!this.matches(e)||Number(hand)!==room.number||
         !focusPlayer||Number(seat)!==focusPlayer.seat||!['stats','report'].includes(sheet))return
      const target=socialTarget(room,v,focusPlayer.seat)
      if(!target)return
      const params={number:room.number,seat:focusPlayer.seat}
      if(sheet==='report') {
        if(op==='report'&&!target.reported)return this.send('report',params)
        return
      }
      if(op==='report'&&!target.reported)return this.setData({sheet:'report'})
      if(op==='mute')return this.send('mute',{...params,enabled:!target.muted})
      if(op==='react'&&target.picks.some(p=>p.kind===kind)&&!(kind==='like'&&target.liked))
        return this.send('react',{...params,kind})
    },
    updateResponse(room,v,serverTime) {
      const social=room?.social
      const latest=v.done&&social?.events?.[social.events.length-1]
      if(this.data.runout||!latest||this.data.response?.id===latest.id||latest.at+4000<=serverTime) {
        if(!latest&&this.data.response)this.setData({response:null})
        return
      }
      const {id,seat,target,at}=latest
      const label=reactionLabel(latest)
      if(!label||!v.seats[seat]||!v.seats[target])return
      clearTimeout(this.responseTimer)
      this.setData({response:{id,from:v.seats[seat].name,to:v.seats[target].name,label}})
      this.responseTimer=setTimeout(()=>{
        if(this.data.response?.id===id)this.setData({response:null})
      },Math.max(0,at+4000-serverTime))
    },
    seatAction(e) {
      const {room,v,sheet}=this.data
      if(!this.matches(e)||!current(this,room)||!v.revised||v.solo)return
      const {op}=e.currentTarget.dataset
      if(op==='awayNext' && room.canAwayNext && !room.awayNext && sheet==='awayNext')return this.send('awayNext',{enabled:true})
      if(op==='cancelAway' && room.canAwayNext && room.awayNext && sheet==='menu')return this.send('awayNext',{enabled:false})
      if(op==='away' && sheet==='away' && room.canAway)return this.send('away',{enabled:true})
      if(op==='resume' && v.self.awayUntil)return this.send('away',{enabled:false})
      if(op==='watch' && sheet==='watch' && room.canWatch)return this.send('watch')
      if(op==='sit' && room.watching && room.canSit)
        return room.funded?this.friendEntry({code:room.code,invite:room.id},true):this.send('sit')
    },
    statsScope(e) {
      const {sheet,profile}=this.data
      if(sheet==='stats'&&profile?.history)this.setData({historyStats:e.currentTarget.dataset.key==='history'})
    }
  }
}
module.exports={tableActions,socialTarget}
