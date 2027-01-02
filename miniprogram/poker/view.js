const {quickSizes,point,floorPoints,ceilPoints,minimum}=require('./presets')
const {avatarUrl,sparrows}=require('../profile-avatar')
// A poker seat has the same animal on every phone, even after a button
// rotation or a model substitution. User-uploaded portraits take priority.
const animals=['fox','panda','shark','bear','lion','cat','otter','tiger']
const builtIn=new Set(sparrows.map(p=>p.key))
function portrait(player,i) {
  const {avatar,place}=player
  const index=Number.isInteger(place) && animals[place]?place:i%animals.length
  if(!player.bot && typeof avatar==='string' && /^[a-f0-9]{64}$/.test(avatar) && !builtIn.has(avatar))
    return {photo:avatarUrl(avatar),fallback:'/poker/animals/'+animals[index]+'.jpg'}
  return {photo:'/poker/animals/'+animals[index]+'.jpg',animal:animals[index]}
}
const streets=['翻牌前','翻牌','转牌','河牌']
const suits={s:'♠',h:'♥',c:'♣',d:'♦'}
const suitNames={s:'黑桃',h:'红桃',c:'梅花',d:'方块'}
const positions=[[],[],[4],[2,6],[2,4,6],[2,3,5,6],[1,2,4,6,7],[1,2,3,5,6,7],[1,2,3,4,5,6,7]]
const actionNames={ante:'前注',fold:'弃牌',check:'过牌',sb:'小盲',bb:'大盲',straddle:'第三盲',post:'补盲',call:'跟注',raise:'加到'}

function card(c) {
  const rank=c[0]==='T'?'10':c[0]
  return {key:c,rank,symbol:suits[c[1]],suit:c[1],label:suitNames[c[1]]+rank}
}
const bigBlind=room=>(room?.cash?10:2)*point
function units(n,bb,room) {return String(n/(bb?bigBlind(room):point))}
function format(n,bb,room) {return units(n,bb,room)+(bb?' BB':' 积分')}
function signed(n,bb,room) {return (n>0?'+':'')+format(n,bb,room)}
function parseAmount(raw,bb,room) {
  const value=String(raw)
  // Validate the entire draft. Never turn a mistyped price into another bet.
  if(!bb)return /^\d{1,8}$/.test(value)?Number(value)*point:null
  const pattern=room?.cash?/^\d{1,6}(?:\.\d0?)?$/:/^\d{1,6}(?:\.[05]0?)?$/
  if(!pattern.test(value))return null
  // A tenth of a BB is exactly one point at 5/10. Keep the wire value integral.
  return Math.round(Number(value)*bigBlind(room))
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
function actionText(a,history,bb,room) {
  if(!a)return ''
  const open=a.action==='raise' && a.street>0 && history.find(b=>b.street===a.street && b.paid)===a
  const forced=['ante','sb','bb','straddle','post'].includes(a.action)
  const action=forced?actionNames[a.action]+(a.allIn?'全下':''):a.allIn?(a.action==='call'?'全下跟注':'全下至'):open?'下注':actionNames[a.action]
  const amount=a.action==='raise'?a.to:a.paid
  return (a.timeout?'超时':'')+action+(amount?' '+format(amount,bb,room):'')
}
function describe(room,bb=false) {
  if(!room)return {}
  const {players,hand:h,me,phase,mode,options:opt}=room
  const photos=players.map(portrait)
  const modern=room.edition===2||room.edition===3, revised=room.edition===3
  const watching=room.watching===true, solo=mode==='solo', done=!!h?.result, ready=!!players[me]?.ready
  const origin=watching?0:players[me]?.place
  const fixed=revised&&Number.isInteger(origin)&&players.every(p=>Number.isInteger(p.place))
  const slotOf=place=>(place-origin+8)%8 || (watching?8:0)
  const acted=revised && h?.history.some(m=>['fold','check','raise','call'].includes(m.action))
  const forced=m=>m && ['sb','bb','straddle','post'].includes(m.action)
  const firstPaid=h?.history.find(a=>a.street===h.street && a.paid)
  const lastBySeat=[],blindBySeat=[]
  let timeout=''
  if(h)for(const a of h.history){
    if(a.seat===me)timeout=a.timeout?'超时'+actionNames[a.action]:''
    if(a.street===h.street && a.action!=='ante')lastBySeat[a.seat]=a
    if(!acted && forced(a))blindBySeat[a.seat]=actionNames[a.action]
  }
  const seats=players.map((p,i)=>{
    const last=acted&&forced(lastBySeat[i])?null:lastBySeat[i]
    const sub=p.bot && p.model==='honest' && !p.name.startsWith('Honest')
    const duplicate=!p.bot && (p.name==='我' || players.some((other,k)=>k!==i && other.name===p.name))
    const name=i===me?'我':sub?'Honest·'+i:duplicate?(i+1)+'·'+p.name:p.name
    const awayUntil=p.awayUntil||0
    const resting=!!(p.waiting||awayUntil)
    const out=h && !resting && !h.committed[i] && !h.stacks[i] && !h.result?.net[i]
    const folded=!!h?.folded[i]
    const chips=p.balance ?? h?.stacks[i] ?? 10000
    const active=h?.actor===i
    // A break begins at settlement. It cannot retract a public showdown.
    const exposed=!!h?.result && !folded && (h.result.showdown || h.shown===i)
    const show=exposed || (!resting&&i===me) ? h?.holes[i] || [] : []
    const net=h?.result?.net[i] || 0
    const bet=h?.streetBets[i] || 0
    const label=p.departed?'已离桌':out?'已出局':done?signed(net,bb,room):folded?(last?.timeout?'超时弃牌':'弃牌'):
      !chips?'全下':last?.action==='raise'?(h.street && last===firstPaid?'下注':'加注'):
      last?actionNames[last.action]:''
    const tone=done?(net>0?'win':''):!chips?'all':last?.action || ''
    const shortName=p.bot&&!room.cash?name.replace(/(?: [VZ]\d+)?·/,' '):name
    const holding=!!h && !resting && !done && !folded && !p.departed && !out && !show.length
    return {seat:i,name,shortName,...photos[i],active,chips,sub,folded,out,net,departed:p.departed,holding,
      awayUntil,waiting:!!p.waiting,shareStats:!!p.shareStats,pending:p.pending||0,added:p.added||0,
      pendingText:format(p.pending||0,bb,room),addedText:format(p.added||0,bb,room),
      ready:p.ready,label,tone,total:signed(p.total,bb,room),change:signed(net,bb,room),rank:h?.result?.ranks[i] || '',
      beforeAward:done?units(chips-h.result.payouts[i],bb,room):'',
      stack:units(chips,bb,room),wager:units(bet,bb,room),gain:(net>0?'+':'')+units(net,bb,room),
      balance:format(chips,bb,room),betText:format(bet,bb,room),investment:format(h?.committed[i]||0,bb,room),
      cards:show.map(card),dealer:h?.button===i,blind:blindBySeat[i]||'',
      bet,slot:fixed?slotOf(p.place):i===me?0:positions[players.length][(i-me+players.length)%players.length-1]}
  })
  const self=seats[me]||{cards:[],chips:0,added:0,blind:'',pending:0}
  const others=seats.filter(p=>p.seat!==me)
  if(phase==='ended')return {seats,self,brought:room.tableBuyIn/point,former:room.formerNet/point,
    board:room.finalBoard.map(card),results:seats.map((s,i)=>({name:s.name,invested:players[i].invested/point,
      balance:s.chips/point,hand:signed(room.finalChanges[i],false).split(' ')[0],
      profit:signed(players[i].total,false).split(' ')[0],cards:room.finalCards[i].map(card)}))}
  if(!h)return {modern,revised,seats,others,self,empty:Array.from({length:8-players.length},(_,i)=>players.length+i+1)}
  const raising=!!opt?.legal.includes('raise')
  const opening=h.street>0 && h.streetBets.every(n=>!n)
  const onlyAllIn=raising && minimum(opt)===opt.maxRaiseTo
  const guide=onlyAllIn?(opening?'下注只能全下':'加注只能全下'):
    raising?'可自定金额':opt?.toCall?'只能跟注或弃牌':'可以过牌'
  const imprint=!done
  const straddle=h.history.some(m=>m.action==='straddle')
  const ante=h.history.some(m=>m.action==='ante')
  const blind=bigBlind(room)
  const stakes=(straddle?[blind/2,blind,blind*2]:[blind/2,blind]).map(n=>units(n,bb,room)).join('/')+(ante?'('+units(blind/2,bb,room)+')':'')
  // In v3 only money that has left the seats (including antes) is banked.
  const openingMoney=!revised&&h.street===0?h.history.reduce((n,m)=>n+(['sb','bb','post','straddle'].includes(m.action)?m.paid:0),0):0
  const collected=done?h.pot:h.pot-h.streetBets.reduce((sum,n)=>sum+n,0)+openingMoney
  const banked=format(collected,bb,room),bankedValue=units(collected,bb,room),poolValue=units(h.pot,bb,room)
  // Leave the current player's name against their bet. The queue uses the
  // same order as the next deal: departed indices first, then new seats.
  const vacant=others.filter(p=>p.departed)
  const slots=fixed?[1,2,3,4,5,6,7,...(watching?[8]:[])]:
    vacant.map(p=>p.slot).concat([3,5,1,7,2,6,4].filter(slot=>!others.some(p=>p.slot===slot)))
  // Table accounting stays in points even when the betting UI is in BB.
  // Totals are settled net, so neither an open pot nor a pending buy-in is a loss.
  const accounts=room.autoDeal ? seats.filter(s=>!s.departed).map(s=>{
    const p=players[s.seat]
    return {seat:s.seat,name:s.name,invested:p.invested/point,
      profit:(p.total>0?'+':'')+units(p.total,false),pending:(p.pending||0)/point}
  }) : []
  const mine=accounts.find(s=>s.seat===me)
  const brought=room.tableBuyIn/point||0
  const reserved=(room.queue||[]).map((p,i)=>({slot:fixed?slotOf(p.place):slots[i],name:p.name,...portrait(p,i),stack:units(p.balance,bb,room)}))
  const visible=room.cash?others.filter(p=>!p.out):modern?others.filter(p=>!p.departed||!p.out):others
  const extra=[]
  if(modern&&(!solo||room.cash))slots.forEach(slot=>{
    const previous=visible.find(p=>p.slot===slot)
    const incoming=reserved.find(p=>p.slot===slot)
    if(!previous)extra.push(incoming||{slot})
    else if(incoming)previous.incoming=incoming
  })
  const resting=watching||!!self.awayUntil||!!room.waitingSeat
  const canPre=modern&&!resting&&!done&&!opt&&!self.folded&&!self.out&&self.chips>0
  const price=canPre&&revised?Math.min(room.price||0,self.chips):0
  const myLast=!done&&(timeout || !opt&&!self.folded&&self.blind!==self.label&&self.chips>0&&self.label)
  const knockedOut=!!(room.cash && (done||self.out) && !self.chips && !self.pending && room.topUpMax===0)
  const mayNext=!!(!room.autoDeal && !watching && !self.awayUntil && phase==='settled' && !ready && (solo&&!room.cash||self.chips||self.pending||knockedOut))
  const result=h.result
  const board=h.board.map(card)
  const used=seats.filter(p=>!p.departed && !p.awayUntil && (phase==='finished'||p.chips>0||p.pending>0))
  const waiting=used.filter(p=>!p.ready)
  const waitNote=ready?(waiting.length===1?'等 '+waiting[0].name+' 准备，可离桌另开':'还有 '+waiting.length+' 人未准备'):'准备后等大家一起开局'
  const pots=(result?.pots||[]).map((pot,i)=>({
    index:i,label:pot.refund?'退回':i?'边池 '+i:'主池',
    amount:format(pot.amount,bb,room),winners:pot.winners.map(n=>seats[n].name).join('、')
  }))
  const winners=done?[...new Set(result.pots.filter(p=>!p.refund).flatMap(p=>p.winners))]:[]
  const win=winners.length===1?seats[winners[0]]:null
  const cashWinner=room.cash&&phase==='finished'?seats.find(p=>p.chips>0):null
  const verdict=done?(win?win.shortName+' 赢下底池'+(win.rank?' · '+win.rank:''):winners.length+' 人分池'):''
  const history=h.history.map((a,i)=>({index:i,street:a.street!==h.history[i-1]?.street?streets[a.street]:'',
    name:a.model==='honest'?'Honest·'+a.seat:a.model?players[a.seat].name:seats[a.seat].name,
    seat:a.seat+1,move:actionText(a,h.history,bb,room)}))
  return {accounts,mine,brought,solo,done,ready,knockedOut,cashWinner:cashWinner?.shortName||'',unit:bb?blind:point,seats,others:visible,self,imprint,street:streets[h.street],board,raising,opening,onlyAllIn,guide,
    modern,revised,resting,watching,price,priceText:units(price,bb,room),priceAll:!!price&&price===self.chips,
    social:!!room.social&&!resting,contacts:others.filter(p=>!p.departed&&!p.awayUntil&&!p.waiting&&!p.out).map(p=>p.seat),stakes,banked,bankedValue,poolValue,reserved,extra,canPre,myLast,timeout,mayNext,freeFold:!!(opt&&!opt.toCall&&opt.legal.includes('fold')),
    topUpMax:floorPoints(room.topUpMax||0),maxText:format(floorPoints(room.topUpMax||0),bb,room),slotsLeft:8-seats.filter(p=>!p.departed).length-reserved.length,
    pot:format(h.pot,bb,room),made:resting||self.out?'':madeHand([...(h.holes[me]||[]),...h.board]),
    quick:raising?raiseMenu(room,bb).quick:[],callText:units(opt?.toCall||0,bb,room),
    call:opt?.toCall,callAll:opt?.toCall===self.chips,
    botTurn:!!players[h.actor]?.bot,verdict,history,pots,
    fallback:seats.some(p=>p.sub)||players.filter(p=>p.model==='honest').length>1,eligible:used.length,waitNote}
}
function raiseMenu(room,bb=false) {
  const {maxRaiseTo:hi,toCall}=room.options
  // A legacy all-in can lie between two whole points. Give the last stop
  // its own full tick so no smaller choice disappears into the endpoint.
  const lo=minimum(room.options)
  const bounds={lo,hi,step:point,railMax:ceilPoints(hi),low:units(lo,bb,room),high:units(hi,bb,room)}
  const {streetBets,street,pot}=room.hand
  const at=streetBets[room.me]+toCall
  if(room.edition===3) {
    const quick=quickSizes({at,lo,hi,afterCall:pot+toCall}).map(q=>({...q,text:units(q.n,bb,room)}))
    const half=quick[1]
    const value=!half||half.disabled||half.all||half.confirmAll?lo:half.n
    const choices=[...(lo<hi?[{n:lo,label:'最小'}]:[]),{n:hi,label:'全下'}]
    return {...bounds,choices,quick,value}
  }
  const blind=room.hand.history?.some(m=>m.action==='straddle')?2*bigBlind(room):bigBlind(room)
  const unopened=street===0 && at===blind
  const presets=unopened?
    [2,2.5,3,4,5].map(x=>({n:x*blind,label:format(x*blind,bb,room)})):
    [[1,3,'1/3'],[1,2,'1/2'],[2,3,'2/3'],[1,1,'1'],[6,5,'1.2']].map(([a,b,label])=>
      ({n:floorPoints(at+(pot+toCall)*a/b),label}))
  // Don't promote a pot fraction which would silently become an all-in.
  const quick=presets.filter(({n},i)=>n>=lo && n<hi && (!i || n!==presets[i-1].n))
    .map(({n,label})=>({n,label,text:unopened?'':units(n,bb,room),main:unopened?units(n,bb,room):label}))
  const value=quick.some(q=>q.n===presets[1].n)?presets[1].n:lo
  const choices=[...(lo<hi?[{n:lo,label:'最小'}]:[]),...quick.filter(q=>q.n!==lo),{n:hi,label:'全下'}]
  if(room.edition===2 && lo<hi && hi<=presets[presets.length-1].n){
    quick.push({n:hi,all:true,main:'All-in',text:units(hi,bb,room)})
  }
  return {...bounds,choices,quick,value}
}
function rates(counts) {
  if(!counts)return null
  const {hands,vpip,pfr,threeBet,threeBetOpp,cbet,cbetOpp}=counts
  const row=(label,n,total)=>({label,n,total,rate:total?Math.round(100*n/total)+'%':'—'})
  const rows=[row('主动入池',vpip,hands),row('加注入池',pfr,hands),
    row('再加注 · 3-Bet',threeBet,threeBetOpp),row('持续下注 · C-Bet',cbet,cbetOpp)]
  const {sawFlop,showdowns,showdownWins,showdownTies,postflopRaises:n,postflopCalls:total}=counts
  if(!Number.isInteger(sawFlop))return {hands,rows}
  rows.push(row('摊牌率',showdowns,sawFlop),row('摊牌胜率',showdownWins,showdowns),
    {label:'激进度 · AF',n,total,rate:total?String(Math.round(100*n/total)/100):'—'})
  return {hands,rows,ties:showdownTies}
}
module.exports={bigBlind,describe,raiseMenu,madeHand,format,units,parseAmount,rates,card}
