const {avatarList}=require('../profile-avatar')
const streets=['翻牌前','翻牌','转牌','河牌']
const suits={s:'♠',h:'♥',c:'♣',d:'♦'}
const suitNames={s:'黑桃',h:'红桃',c:'梅花',d:'方块'}
const positions=[[],[],[4],[2,6],[2,4,6],[2,3,5,6],[1,2,4,6,7],[1,2,3,5,6,7],[1,2,3,4,5,6,7]]
const actionNames={fold:'弃牌',check:'过牌',sb:'小盲',bb:'大盲',straddle:'第三盲',post:'补盲',call:'跟注',raise:'加到'}

function card(c) {
  const rank=c[0]==='T'?'10':c[0]
  return {key:c,rank,symbol:suits[c[1]],suit:c[1],label:suitNames[c[1]]+rank}
}
// The room protocol always uses integer chips. Only the view uses big blinds.
const bigBlind=100
function units(n,bb) {return String(bb?n/bigBlind:n)}
function format(n,bb) {return units(n,bb)+(bb?' BB':'')}
function signed(n,bb) {return (n>0?'+':'')+format(n,bb)}
function parseAmount(raw,bb) {
  const value=String(raw)
  if(!bb)return /^\d{1,8}$/.test(value)?Number(value):null
  if(!/^\d{1,6}(?:\.\d{1,2})?$/.test(value))return null
  const [whole,fraction='']=value.split('.')
  return Number(whole)*bigBlind+Number((fraction+'00').slice(0,2))
}

// Display the current made hand, even before showdown. Only the player's own
// visible cards and public board enter this function. Payouts stay server-side.
function madeHand(cards) {
  if(cards.length<2)return ''
  const byRank={},bySuit={}
  for(const c of cards) {
    const rank='23456789TJQKA'.indexOf(c[0])+2
    byRank[rank]=(byRank[rank]||0)+1
    if(!bySuit[c[1]])bySuit[c[1]]=[]
    bySuit[c[1]].push(rank)
  }
  const run=ranks=>{
    const present=new Set(ranks)
    if(present.has(14))present.add(1)
    for(let hi=14;hi>=5;hi--)if([0,1,2,3,4].every(i=>present.has(hi-i)))return hi
    return 0
  }
  const flush=Object.values(bySuit).find(cards=>cards.length>=5)
  if(flush) {
    const high=run(flush)
    return high===14?'皇家同花顺':high?'同花顺':'同花'
  }
  const counts=Object.values(byRank)
  const pairs=counts.filter(n=>n>=2).length
  if(counts.includes(4))return '四条'
  if(counts.includes(3) && pairs>1)return '葫芦'
  if(run(Object.keys(byRank).map(Number)))return '顺子'
  if(counts.includes(3))return '三条'
  return pairs>1?'两对':pairs?'一对':'高牌'
}
function actionText(a,history,bb) {
  if(!a)return ''
  const open=a.action==='raise' && a.street>0 && history.find(b=>b.street===a.street && b.paid)===a
  const forced=['sb','bb','straddle','post'].includes(a.action)
  const action=forced?actionNames[a.action]+(a.allIn?'全下':''):a.allIn?(a.action==='call'?'全下跟注':'全下至'):open?'下注':actionNames[a.action]
  const amount=a.action==='raise'?a.to:a.paid
  return (a.timeout?'超时':'')+action+(amount?' '+format(amount,bb):'')
}
function describe(room,bb=false) {
  if(!room)return {}
  const {players,hand:h,me,phase,mode,options:opt}=room
  const photos=avatarList(players.map((p,i)=>({name:p.name,avatar:p.avatar,tie:i})))
  const solo=mode==='solo', done=!!h?.result, ready=players[me].ready
  const firstPaid=h?.history.find(a=>a.street===h.street && a.paid)
  const lastBySeat=[],blindBySeat=[]
  if(h)for(const a of h.history){
    if(a.street===h.street)lastBySeat[a.seat]=a
    if(['sb','bb','straddle','post'].includes(a.action))blindBySeat[a.seat]=actionNames[a.action]
  }
  const seats=players.map((p,i)=>{
    const last=lastBySeat[i]
    const sub=p.bot && p.model==='honest' && !p.name.startsWith('Honest')
    const duplicate=!p.bot && (p.name==='我' || players.some((other,k)=>k!==i && other.name===p.name))
    const name=i===me?'我':sub?'Honest·'+i:duplicate?(i+1)+'·'+p.name:p.name
    const out=h && !h.committed[i] && !h.stacks[i] && !h.result?.net[i]
    const folded=!!h?.folded[i]
    const chips=h?.stacks[i] ?? p.balance ?? 10000
    const active=h?.actor===i
    const show=i===me || (h?.result && (h.result.showdown || h.shown===i) && !folded)?h?.holes[i] || []:[]
    const net=h?.result?.net[i] || 0
    const bet=h?.streetBets[i] || 0
    const label=p.departed?'已离桌':out?'已出局':done?signed(net,bb):folded?(last?.timeout?'超时弃牌':'弃牌'):
      !chips?'全下':last?.action==='raise'?(h.street && last===firstPaid?'下注':'加注'):
      last?actionNames[last.action]:''
    const tone=done?(net>0?'win':''):!chips?'all':last?.action || ''
    const shortName=p.bot?name.replace(/(?: [VZ]\d+)?·/,' '):name
    const holding=!!h && !done && !folded && !p.departed && !out && !show.length
    return {seat:i,name,shortName,photo:photos[i],active,chips,sub,folded,out,net,departed:p.departed,holding,
      waiting:!!p.waiting,shareStats:!!p.shareStats,pending:p.pending||0,added:p.added||0,
      pendingText:format(p.pending||0,bb),addedText:format(p.added||0,bb),
      ready:p.ready,label,tone,total:signed(p.total,bb),change:signed(net,bb),rank:h?.result?.ranks[i] || '',
      beforeAward:done?units(chips-h.result.payouts[i],bb):'',
      stack:units(chips,bb),wager:units(bet,bb),gain:(net>0?'+':'')+units(net,bb),
      balance:format(chips,bb),betText:format(bet,bb),investment:format(h?.committed[i]||0,bb),
      cards:show.map(card),dealer:h?.button===i,blind:blindBySeat[i]||'',
      bet,slot:i===me?0:positions[players.length][(i-me+players.length)%players.length-1]}
  })
  const self=seats[me]
  const others=seats.filter(p=>p.seat!==me)
  if(!h)return {seats,others,self,empty:Array.from({length:8-players.length},(_,i)=>players.length+i+1)}
  const raising=!!opt?.legal.includes('raise')
  const opening=h.street>0 && h.streetBets.every(n=>!n)
  const onlyAllIn=raising && opt.minRaiseTo===opt.maxRaiseTo
  const guide=onlyAllIn?(opening?'下注只能全下':'加注只能全下'):
    raising?'可自定金额':opt?.toCall?'只能跟注或弃牌':'可以过牌'
  const imprint=!done && !others.some(p=>(p.slot===2||p.slot===6) && p.bet && p.betText.length>6)
  const modern=room.edition===2
  const straddle=h.history.some(m=>m.action==='straddle')
  const stakes=bb?(straddle?'0.5 / 1 / 2':'0.5 / 1'):(straddle?'50 / 100 / 200':'50 / 100')
  // Include forced bets in the opening pool. Folded seats' live wagers
  // remain on the felt until the same street is collected.
  const forced=h.street===0?h.history.reduce((n,m)=>n+(['sb','bb','post','straddle'].includes(m.action)?m.paid:0),0):0
  const banked=format(done?h.pot:h.pot-h.streetBets.reduce((sum,n)=>sum+n,0)+forced,bb)
  // Leave the current player's name against their bet. The queue uses the
  // same order as the next deal: departed indices first, then new seats.
  const vacant=others.filter(p=>p.departed)
  const slots=vacant.map(p=>p.slot).concat([3,5,1,7,2,6,4].filter(slot=>!others.some(p=>p.slot===slot)))
  const reserved=(room.queue||[]).map((p,i)=>({slot:slots[i],name:p.name,stack:units(p.balance,bb)}))
  const visible=modern?others.filter(p=>!p.departed||!p.out):others
  const extra=[]
  if(modern&&!solo)slots.forEach((slot,i)=>{
    const previous=visible.find(p=>p.slot===slot)
    if(!previous)extra.push(reserved[i]||{slot})
    else if(reserved[i])previous.incoming=reserved[i]
  })
  const canPre=modern&&!done&&!opt&&!self.folded&&!self.out&&self.chips>0
  const myLast=!done&&!opt&&!self.folded&&self.blind!==self.label&&self.chips>0&&self.label
  const mayNext=!!(phase==='settled' && !ready && (solo||self.chips||self.pending))
  const result=h.result
  const board=h.board.map(card)
  const used=seats.filter(p=>!p.departed && (phase==='finished'||p.chips>0||p.pending>0))
  const waiting=used.filter(p=>!p.ready)
  const waitNote=ready?(waiting.length===1?'等 '+waiting[0].name+' 准备，可离桌另开':'还有 '+waiting.length+' 人未准备'):'准备后等大家一起开局'
  const pots=(result?.pots||[]).map((pot,i)=>({
    index:i,label:pot.refund?'退回':i?'边池 '+i:'主池',
    amount:format(pot.amount,bb),winners:pot.winners.map(n=>seats[n].name).join('、')
  }))
  const winners=done?[...new Set(result.pots.filter(p=>!p.refund).flatMap(p=>p.winners))]:[]
  const win=winners.length===1?seats[winners[0]]:null
  const verdict=done?(win?win.shortName+' 赢下底池'+(win.rank?' · '+win.rank:''):winners.length+' 人分池'):''
  const history=h.history.map((a,i)=>({index:i,street:a.street!==h.history[i-1]?.street?streets[a.street]:'',
    name:a.model==='honest'?'Honest·'+a.seat:a.model?players[a.seat].name:seats[a.seat].name,
    seat:a.seat+1,move:actionText(a,h.history,bb)}))
  return {solo,done,ready,seats,others:visible,self,imprint,street:streets[h.street],board,raising,opening,onlyAllIn,guide,
    modern,stakes,banked,reserved,extra,canPre,myLast,mayNext,freeFold:!!(opt&&!opt.toCall&&opt.legal.includes('fold')),
    maxText:format(room.topUpMax||0,bb),slotsLeft:8-seats.filter(p=>!p.departed).length-reserved.length,
    pot:format(h.pot,bb),made:madeHand([...h.holes[me],...h.board]),
    quick:raising?raiseMenu(room,bb).quick:[],callText:units(opt?.toCall||0,bb),
    call:opt?.toCall,callAll:opt?.toCall===self.chips,
    botTurn:!!players[h.actor]?.bot,verdict,history,pots,
    fallback:seats.some(p=>p.sub)||players.filter(p=>p.model==='honest').length>1,eligible:used.length,waitNote}
}
function raiseMenu(room,bb=false) {
  const {minRaiseTo:lo,maxRaiseTo:hi,toCall}=room.options
  const {streetBets,street,pot}=room.hand
  const at=streetBets[room.me]+toCall
  const blind=room.hand.history?.some(m=>m.action==='straddle')?2*bigBlind:bigBlind
  const unopened=street===0 && at===blind
  const presets=unopened?
    [2,2.5,3,4,5].map(x=>({n:x*blind,label:format(x*blind,bb)})):
    [[1,3,'1/3'],[1,2,'1/2'],[2,3,'2/3'],[1,1,'1'],[6,5,'1.2']].map(([a,b,label])=>
      ({n:at+Math.ceil((pot+toCall)*a/b),label}))
  // Don't promote a pot fraction which would silently become an all-in.
  const quick=presets.filter(({n},i)=>n>=lo && n<hi && (!i || n!==presets[i-1].n))
    .map(({n,label})=>({n,label,text:unopened?'':units(n,bb),main:unopened?units(n,bb):label}))
  const value=quick.some(q=>q.n===presets[1].n)?presets[1].n:lo
  const choices=[...(lo<hi?[{n:lo,label:'最小'}]:[]),...quick.filter(q=>q.n!==lo),{n:hi,label:'全下'}]
  if(room.edition===2 && lo<hi && hi<=presets[presets.length-1].n){
    quick.push({n:hi,all:true,main:'All-in',text:units(hi,bb)})
  }
  return {lo,hi,choices,quick,value,low:units(lo,bb),high:units(hi,bb)}
}
function rates(counts) {
  if(!counts)return null
  const {hands,vpip,pfr,threeBet,threeBetOpp,cbet,cbetOpp}=counts
  const row=(label,n,total)=>({label,n,total,rate:total?Math.round(100*n/total)+'%':'—'})
  return {hands,rows:[row('主动入池',vpip,hands),row('加注入池',pfr,hands),
    row('再加注 · 3-Bet',threeBet,threeBetOpp),row('持续下注 · C-Bet',cbet,cbetOpp)]}
}
module.exports={describe,raiseMenu,madeHand,format,units,parseAmount,rates,card}
