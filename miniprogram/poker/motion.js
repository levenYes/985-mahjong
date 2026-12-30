// Each refresh carries the whole public hand. Keep only a cursor, never a
// second copy of the cards or balances. Times are relative to this render.
function cursor(room) {
  if(!room)return null
  const {id,me,number,version,hand:h}=room
  return {id,me,number,version,dealt:!!h,count:h?.history.length||0,street:h?.street||0,
    board:h?.board.length||0,turn:!!h && h.actor===me && !h.result,done:!!h?.result}
}

function createTableTimeline() {
  let previous
  return {
    reset(){previous=undefined},
    advance(room) {
      const prev=previous, now=cursor(room)
      const same=now && prev && now.id===prev.id && now.me===prev.me
      if(same && now.version<=prev.version)return
      previous=now
      const idle={motion:null,sounds:[]}
      if(!now?.dealt)return idle
      // Cold load, app resume, seat change and a hand already in progress
      // elsewhere must never replay every action on the device.
      if(prev===undefined || (prev && !same) || (!prev && (now.number>1 || now.count>2 || now.done))) {
        if(now.turn)idle.sounds.push({name:'turn',at:0})
        return idle
      }
      const fresh=!prev?.dealt || now.number!==prev.number
      if(!fresh && now.count===prev.count && now.board===prev.board &&
          now.done===prev.done && now.turn===prev.turn)return
      return sequence(room.hand,now,fresh?null:prev)
    }
  }
}

function sequence(h,now,prev) {
  const sounds=[], transfers=[], holes=[], board=[], actions=[]
  const landed=h.stacks.map(()=>0), rewards=h.stacks.map(()=>false)
  const motion={transfers,holes,board,actions,landed,rewards,until:0}
  const sound=(name,at)=>sounds.push({name,at})
  const extend=end=>{motion.until=Math.max(motion.until,end)}
  const zeros=()=>h.stacks.map(()=>0)
  const prefix=now.number+'-'+now.version+'-'
  let time=0

  function send(kind,seat,amount,at,count) {
    if(!amount)return
    const pieces=Array.from({length:count},(_,i)=>i)
    transfers.push({key:prefix+transfers.length,kind,seat,amount,at,pieces})
    if(kind==='bet')landed[seat]=at+150
    extend(at+(kind==='payout'?460:300))
  }
  if(!prev) {
    sound('deal',0)
    for(const a of h.history.slice(0,2))send('bet',a.seat,a.paid,a.action==='sb'?0:24,2)
    // The two passes are fanned in pairs, starting left of the dealer.
    for(let i=1;i<=h.stacks.length;i++) {
      const seat=(h.button+i)%h.stacks.length
      if(h.folded[seat])continue
      const at=76+holes.length*9
      holes.push({key:prefix+'d'+seat,seat,at})
      if(seat===now.me)motion.selfAt=at+204
    }
    time=440
    extend(500)
  }

  // A delayed poll may include several players. Animate at most the latest
  // three moves. Reconstruct the sweep from every contribution, even when
  // the engine has already cleared streetBets or the contributor has folded.
  const seen=prev?.count||2
  // Keep adjacent shoves together. After a long gap, skip straight to
  // the closing action rather than playing back a whole finished hand.
  const start=now.done && now.count-seen>3?now.count-1:Math.max(seen,now.count-3)
  const dealsBoard=now.board>(prev?.board||0)
  const closed=now.done || dealsBoard
  const before=prev?.street||0
  const moves=h.history.slice(start)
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
  // If multiple streets passed between polls, an already closed bet
  // belongs to the sweep. Only current, open bets follow the board.
  const afterBoard=a=>dealsBoard && !now.done && a.street===now.street
  const early=moves.filter(a=>!afterBoard(a))
  early.forEach((a,i)=>action(a,i+1<early.length))

  const refunds=zeros()
  if(closed) {
    const collected=zeros()
    for(const a of h.history)if(a.street>=before && (now.done || a.street<now.street))collected[a.seat]+=a.paid
    for(const p of h.result?.pots||[])if(p.refund)refunds[p.winners[0]]+=p.amount
    // Uncalled chips go directly back, never into the contested award.
    for(let i=0;i<collected.length;i++) {
      send('refund',i,refunds[i],time,2)
      send('sweep',i,Math.max(0,collected[i]-refunds[i]),time,3)
    }
    if(collected.some(Boolean)) {
      sound('sweep',time)
      motion.collection=collected.map((amount,seat)=>({amount,seat,at:landed[seat]})).filter(m=>m.amount)
      motion.sweepAt=time
      motion.poolAt=time+194
      time+=287
    }
  }
  function show() {
    // Use only seats whose cards are public. Our own cards are always
    // present in the view, including after folding, so filter them too.
    motion.reveals=h.holes.map((pair,i)=>!h.folded[i] && pair.length===2?time:0)
    sound('showdown',time)
    time+=360
  }
  // In a locked all-in the engine sends the remaining board and result
  // together. Both hands turn up before the runout. On the river the
  // last action (and any sweep) precedes the reveal.
  const showdown=h.result?.showdown
  const runout=showdown && dealsBoard && h.history[h.history.length-1].street<3
  if(runout)show()
  if(dealsBoard) {
    sound('board',time)
    const first=prev?.board||0
    for(let i=0;i<first;i++)board.push(null)
    for(let i=first;i<now.board;i++) {
      const at=time+(i-first)*54
      board.push({at,flip:at+273+(i-first)*36})
    }
    time=board[board.length-1].flip+155
    motion.faceAt=time-54
    extend(time+55)
    const late=moves.filter(afterBoard)
    late.forEach((a,i)=>action(a,i+1<late.length))
  }
  if(showdown && !runout)show()
  if(now.done) {
    // payouts includes the server's side-pot shares and odd chips. Net
    // profit alone misses a player who won one pot but lost overall.
    time+=95
    sound('win',time)
    motion.awardAt=time+315
    for(const [seat,paid] of h.result.payouts.entries()) {
      const award=paid-refunds[seat]
      if(award>0) {
        send('payout',seat,award,time,4)
        rewards[seat]=true
      }
    }
    extend(motion.awardAt+445)
  } else if(now.turn)sound('turn',time)
  else if(motion.until)motion.botAfter=time+55
  return {motion:motion.until?motion:null,sounds}
}
module.exports={createTableTimeline}
