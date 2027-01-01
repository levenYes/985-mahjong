const forced=new Set(['ante','sb','bb','straddle','post'])
const playerActions=new Set(['fold','check','call','raise'])

// Each refresh carries the whole public hand. Keep only a cursor, never a
// second copy of the cards or balances. Times are relative to this render.
function cursor(room) {
  if(!room)return null
  const {id,me,number,version,hand:h}=room
  const player=room.players?.[me]
  const role=room.watching || !Number.isInteger(me) || me<0?'watching':
    room.phase==='queued'?'queued':player?.awayUntil?'away':
    room.waitingSeat || player?.waiting?'waiting':'player'
  const place=role!=='watching' && Number.isInteger(player?.place) && player.place>=0 && player.place<8
    ?player.place:undefined
  const self=role==='player' && h?.holes[me]?.length===2
  let posts=0
  while(h && posts<h.history.length && forced.has(h.history[posts].action))posts++
  const seat=h?.shown
  const shown=Number.isInteger(seat) && h.result && !h.result.showdown &&
    !h.folded[seat] && h.holes[seat]?.length===2 &&
    h.result.pots.some(p=>!p.refund && p.winners.includes(seat))?seat:undefined
  return {id,me,number,version,posts,shown,role,place,self,awayNext:!!room.awayNext,dealt:!!h && role!=='queued',
    count:h?.history.length||0,street:h?.street||0,board:h?.board.length||0,
    turn:self && h.actor===me && !h.result,done:!!h?.result}
}

function createTableTimeline() {
  let previous
  return {
    reset(){previous=undefined},
    advance(room,dealt,fastFold=false) {
      const prev=previous, now=cursor(room)
      const sameRoom=now && prev && now.id===prev.id
      const sameView=sameRoom && now.role===prev.role && now.me===prev.me && now.place===prev.place
      if(sameRoom && (now.version<prev.version || now.number<prev.number ||
          sameView && now.version===prev.version))return
      previous=now
      const idle={motion:null,sounds:[]}
      if(!now?.dealt)return idle
      // During a hand, a change of role clears any pending private cues.
      // At the next deal the array can be reordered around the same place.
      // Older rooms have only an index, except for a newly seated guest.
      const fresh=!prev?.dealt || now.number!==prev.number
      const next=sameRoom && now.number===prev.number+1 && (sameView ||
        (now.place!==undefined && now.place===prev.place) ||
        (now.role==='player' && prev.place===undefined && (prev.role==='queued' || prev.role==='watching')))
      // From the challenge lobby even hand 5 can be a fresh deal, while
      // resuming a paused first hand must not replay the opening animation.
      const first=prev==null && (dealt??(prev===null && now.number===1)) && now.role==='player' && !now.done
      const opening=(first || next) && now.count===now.posts
      // A scheduled break takes effect in the settlement snapshot. Finish
      // this same seat's public all-in before switching to the away panel.
      if(!fresh && sameRoom && !prev.done && prev.self && prev.awayNext &&
          now.role==='away' && now.me===prev.me && now.place===prev.place &&
          now.board>prev.board && room.hand.result?.showdown && room.hand.holes[now.me]?.length===2) {
        return sequence(room.hand,{...now,self:true},prev)
      }
      if(fresh ? !opening : !sameView) {
        if(now.turn)idle.sounds.push({name:'turn',at:0})
        return idle
      }
      if(!fresh && prev.done) {
        if(!now.done || prev.shown!==undefined || now.shown===undefined)return
        return sequence(room.hand,now,prev)
      }
      if(!fresh && now.count===prev.count && now.board===prev.board &&
          now.done===prev.done && now.turn===prev.turn)return
      return sequence(room.hand,now,fresh?null:prev,fastFold)
    }
  }
}

function sequence(h,now,prev,fastFold) {
  const sounds=[], transfers=[], holes=[], board=[], actions=[]
  const landed=h.stacks.map(()=>0), rewards=h.stacks.map(()=>false)
  const motion={transfers,holes,board,actions,landed,rewards,controlsAt:0,until:0}
  const sound=(name,at)=>sounds.push({name,at})
  // A voluntary reveal follows a completed hand. Zero in the reveals array
  // means leave this seat alone. Never run collection or payouts again.
  if(prev?.done) {
    const at=1
    motion.reveals=h.holes.map((_,seat)=>seat===now.shown?at:0)
    motion.until=at+360
    sound('showdown',at)
    return {motion,sounds}
  }
  const extend=end=>{motion.until=Math.max(motion.until,end)}
  const zeros=()=>h.stacks.map(()=>0)
  const prefix=now.number+'-'+now.version+'-'
  let time=0

  function send(kind,seat,amount,at,count) {
    if(!amount)return
    const pieces=Array.from({length:count},(_,i)=>i)
    transfers.push({key:prefix+transfers.length,kind,seat,amount,at,pieces})
    // Show the amount with the decision. The chips are still in flight.
    if(kind==='bet')landed[seat]=at
    extend(at+(kind==='payout'?460:300))
  }
  if(!prev) {
    // This hand's ledger, not the next-deal rule, determines the antes.
    // Pitch one chip straight to the pool per participant, even for a
    // short all-in. It must never land on the felt as a live wager.
    const anted=new Set()
    let total=0
    for(let i=0;i<now.posts;i++) {
      const {action,seat,paid}=h.history[i]
      if(action!=='ante' || !Number.isInteger(seat) || h.folded[seat]!==false ||
          !Number.isSafeInteger(paid) || paid<=0 || anted.has(seat))continue
      anted.add(seat)
      total+=paid
      send('ante',seat,paid,0,1)
    }
    if(total) {
      sound('sweep',0)
      motion.anteTotal=total
      motion.anteUntil=210
      time=motion.anteUntil
    }
    // Leave the full 254 ms sweep clip before the first pair takes off.
    const firstPair=time+76, dealAt=total?firstPair:0
    sound('deal',dealAt)
    for(let i=0,live=0;i<now.posts;i++) {
      const a=h.history[i]
      if(a.action!=='ante')send('bet',a.seat,a.paid,time+Math.min(72,live++*24),2)
    }
    // The two passes are fanned in pairs, starting left of the dealer.
    for(let i=1;i<=h.stacks.length;i++) {
      const seat=(h.button+i)%h.stacks.length
      if(h.folded[seat])continue
      const at=firstPair+holes.length*18
      holes.push({key:prefix+'d'+seat,seat,at})
      if(now.self && seat===now.me)motion.selfAt=at+204
    }
    // The face is readable about 27 ms into its 136 ms turn. Leave the
    // centre lane clear until the backs have travelled past the buttons.
    if(motion.selfAt)motion.controlsAt=motion.selfAt-40
    // The ante shifts the 387 ms deal clip too. Let it finish before
    // playing the turn prompt, even for a player dealt to first.
    time=Math.max(time+440,dealAt+387)
    extend(Math.max(time+60,(motion.selfAt||0)+136))
  }

  // A delayed poll may include several players. Animate at most the latest
  // three moves. Reconstruct the sweep from every contribution, even when
  // the engine has already cleared streetBets or the contributor has folded.
  const seen=Math.max(prev?.count||0,now.posts)
  // Keep adjacent shoves together. After a long gap, skip straight to
  // the closing action rather than playing back a whole finished hand.
  const start=now.done && now.count-seen>3?now.count-1:Math.max(seen,now.count-3)
  const dealsBoard=now.board>(prev?.board||0)
  const flop=dealsBoard && now.board===3 && !now.done
  const closed=now.done || dealsBoard
  const before=prev?.street||0
  const moves=h.history.slice(start).filter(a=>playerActions.has(a.action))
  if(prev && !closed && !moves.length && now.turn===prev.turn)return
  function action(a,fast) {
    const paid=a.action==='call' || a.action==='raise'
    const name=paid && a.allIn?'allin':a.action
    sound(name,time)
    if(paid)send('bet',a.seat,a.paid,time,a.allIn?4:a.action==='raise'?3:2)
    if(name==='check' || name==='allin' || name==='fold') {
      const cue={key:prefix+'a'+actions.length,kind:name,seat:a.seat,at:time}
      if(name==='check')cue.echo=time+190
      actions.push(cue)
      extend(time+({check:390,allin:550,fold:315})[name])
    }
    // Even on a batched refresh leave time for the second knock and
    // the impact of a shove before starting another player's sound.
    time+=fast?({check:290,allin:310,fold:215}[name]||158)
      :({call:270,raise:345,allin:570,check:380,fold:340}[name]||240)
  }
  // The event settles the rest of a folded hand in one response. Leave
  // that history in the record without playing back the other seats.
  if(fastFold&&prev&&now.done&&h.folded[now.me]) {
    const fold=h.history.slice(seen).find(a=>a.seat===now.me&&a.action==='fold')
    if(!fold)return {motion:null,sounds:[]}
    action(fold,false)
    motion.controlsAt=motion.until
    return {motion,sounds}
  }
  // If multiple streets passed between polls, an already closed bet
  // belongs to the sweep. Only current, open bets follow the board.
  const afterBoard=a=>dealsBoard && !now.done && a.street===now.street
  const early=moves.filter(a=>!afterBoard(a))
  early.forEach((a,i)=>action(a,i+1<early.length))
  // A bot closing a street used to sweep a call only 120 ms after the
  // chips landed. Hold the wager through the end of the action sound.
  // Leave a human's next decision immediate, including its turn cue.
  if(closed && !now.turn && early[early.length-1]?.model)time+=440

  const refunds=zeros()
  if(closed) {
    const collected=zeros()
    for(const a of h.history) {
      if(a.action!=='ante' && a.street>=before && (now.done || a.street<now.street))collected[a.seat]+=a.paid
    }
    const pots=h.result?.pots||[]
    const sole=h.folded.indexOf(false)
    // With all opponents folded, sweep the last wager and send the whole
    // stack back together. Keep the actual pots and net profit untouched.
    // A lone winner at showdown can still have a separate side-pot return.
    const together=h.result?.showdown===false && sole>=0 && h.folded.lastIndexOf(false)===sole &&
      pots.some(p=>!p.refund && p.amount>0) && pots.every(p=>p.winners.length===1 && p.winners[0]===sole)
    if(!together)for(const p of pots)if(p.refund)refunds[p.winners[0]]+=p.amount
    for(let i=0;i<collected.length;i++) {
      send('refund',i,refunds[i],time,2)
      send('sweep',i,Math.max(0,collected[i]-refunds[i]),time,3)
    }
    if(collected.some(Boolean)) {
      sound('sweep',time)
      motion.collection=collected.map((amount,seat)=>({amount,seat,at:landed[seat]})).filter(m=>m.amount)
      motion.sweepAt=time
      if(collected.some((amount,i)=>amount>refunds[i])) {
        motion.poolAt=time+197+2*26
        // Deduct new street bets too if several actions arrived in one poll.
        const open=now.done?0:h.streetBets.reduce((n,b)=>n+b,0)
        motion.bankedBefore=h.pot-open-collected.reduce((n,b)=>n+b,0)
      }
      // On the flop toss three backs while the last bets are being swept.
      // Keep a locked all-in's separate showdown before its runout.
      if(!flop)time+=287
    }
  }
  function show() {
    // Use only seats whose cards are public. Our own cards are always
    // present in the view, including after folding, so filter them too.
    motion.reveals=h.holes.map((pair,i)=>!h.folded[i] && pair.length===2?time:0)
    if(now.shown!==undefined)sound('showdown',time)
    time+=360
  }
  // In a locked all-in the engine sends the remaining board and result
  // together. Both hands turn up before the runout. On the river the
  // last action (and any sweep) precedes the reveal.
  const showdown=h.result?.showdown
  const runout=showdown && dealsBoard && h.history[h.history.length-1].street<3
  if(runout) {
    motion.runout=true
    if(now.self && now.role==='away')motion.pauseAfter=true
    show()
    // Leave about one second to read the exposed hands after the flip.
    time+=940
  }
  if(dealsBoard) {
    const first=prev?.board||0
    for(let i=0;i<first;i++)board.push(null)
    for(let i=first;i<now.board;i++) {
      // A locked hand has no pending decision. Keep the whole flop visible
      // for 1.25s and the turn for 1.65s after each 126ms flip finishes.
      if(runout && (i===first || i>=3)) {
        if(i>first)time=board[i-1].flip+126+(i===3?1250:1650)
        sound('board',time)
      }
      if(i===4) {
        // Ordinary catch-up can have several streets in a single update.
        board.push({at:!runout && board[3]?board[3].flip+130:time,faceUp:true})
      } else {
        const offset=runout && i===3?0:i-first
        // Fan the backs tightly, then give each face its own beat.
        board.push({at:time+offset*(i<3?12:54),flip:time+273+offset*125})
      }
    }
    if(now.self && !h.folded[now.me] && h.stacks[now.me]>0)
      motion.controlsAt=board[first].flip||board[first].at+25
    // Only one clip plays at a time. Let the sweep play as the backs land
    // and sync the board clip to the first flip instead of cutting it off.
    if(!runout)sound('board',flop && motion.sweepAt!==undefined?board[0].flip:time)
    const last=board[board.length-1]
    time=last.faceUp?last.at+245:last.flip+155
    motion.faceAt=time-54
    // Let everyone read the river before declaring or paying the winner.
    if(runout)time+=705
    extend(time+55)
    const late=moves.filter(afterBoard)
    late.forEach((a,i)=>action(a,i+1<late.length))
  }
  // A player can choose to show before the next observer poll arrives.
  // In that case this snapshot contains the last fold and the reveal.
  if(showdown && !runout || now.shown!==undefined)show()
  if(now.done) {
    // Payouts include the server's side-pot shares and odd chips. Net
    // profit alone misses a player who won one pot but lost overall.
    const awards=h.result.payouts.map((paid,seat)=>paid-refunds[seat])
    motion.youWin=now.self && awards[now.me]>0 && h.result.net[now.me]>0
    if(awards.some(a=>a>0)) {
      time+=95
      if(motion.youWin) {
        motion.victoryAt=time
        time+=390
      }
      sound('win',time)
      // The last of the four chips lands three gaps after the first.
      motion.awardAt=time+309+3*36
      for(const [seat,award] of awards.entries())if(award>0) {
        send('payout',seat,award,time,4)
        rewards[seat]=true
      }
    } else {
      motion.awardAt=time
    }
    motion.controlsAt=motion.awardAt
    extend(motion.awardAt+445)
  } else if(now.turn)sound('turn',time)
  else if(motion.until)motion.botAfter=time+55
  return {motion:motion.until?motion:null,sounds}
}
module.exports={createTableTimeline}
