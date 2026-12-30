const {avatarList}=require('../profile-avatar')
const streets=['翻牌前','翻牌','转牌','河牌']
const suits={s:'♠',h:'♥',c:'♣',d:'♦'}
const suitNames={s:'黑桃',h:'红桃',c:'梅花',d:'方块'}
const positions=[[],[],[4],[2,6],[2,4,6],[2,3,5,6],[1,2,4,6,7],[1,2,3,5,6,7],[1,2,3,4,5,6,7]]
const actionNames={fold:'弃牌',check:'过牌',sb:'小盲',bb:'大盲',call:'跟注',raise:'加到'}

function card(c) {
  const rank=c[0]==='T'?'10':c[0]
  return {key:c,rank,symbol:suits[c[1]],red:c[1]==='h'||c[1]==='d',label:suitNames[c[1]]+rank}
}
function signed(n) {return n>0?'+'+n:String(n)}
function actionText(a,history) {
  if(!a)return ''
  const open=a.action==='raise' && a.street>0 && history.find(b=>b.street===a.street && b.paid)===a
  const action=a.allIn?(a.action==='call'?'全下跟注':'全下至'):open?'下注':actionNames[a.action]
  const amount=a.action==='raise'?a.to:a.paid
  return (a.timeout?'超时':'')+action+(amount?' '+amount:'')
}
function describe(room) {
  if(!room)return {}
  const {players,hand:h,me,phase,mode,options:opt}=room
  const photos=avatarList(players.map((p,i)=>({name:p.name,avatar:p.avatar,tie:i})))
  const solo=mode==='solo', done=!!h?.result, ready=players[me].ready
  const seats=players.map((p,i)=>{
    const last=h?.history.slice().reverse().find(a=>a.seat===i && a.street===h.street)
    const sub=p.bot && p.model==='honest' && !p.name.startsWith('Honest')
    const duplicate=!p.bot && (p.name==='我' || players.some((other,k)=>k!==i && other.name===p.name))
    const name=i===me?'我':sub?'Honest·'+i:duplicate?(i+1)+'·'+p.name:p.name
    const out=h && !h.committed[i] && !h.stacks[i] && !h.result?.net[i]
    const folded=!!h?.folded[i]
    const chips=h?.stacks[i] ?? 10000
    const active=h?.actor===i
    const show=h?.holes[i] || []
    const net=h?.result?.net[i] || 0
    const label=p.departed?'已离桌':out?'已出局':done?signed(net):folded?(last?.timeout?'超时弃牌':'弃牌'):
      !chips?'全下':actionText(last,h?.history)
    return {seat:i,name,photo:photos[i],active,chips,sub,folded,out,net,departed:p.departed,
      ready:p.ready,label,total:signed(p.total),change:signed(net),rank:h?.result?.ranks[i] || '',
      cards:show.map(card),dealer:h?.button===i,blind:h?.sb===i?'小盲':h?.bb===i?'大盲':'',
      bet:h?.streetBets[i] || 0,slot:i===me?0:positions[players.length][(i-me+players.length)%players.length-1]}
  })
  const self=seats[me]
  const others=seats.filter(p=>p.seat!==me)
  if(!h)return {seats,others,self,empty:Array.from({length:8-players.length},(_,i)=>players.length+i+1)}
  const raising=!!opt?.legal.includes('raise')
  const opening=h.street>0 && h.streetBets.every(n=>!n)
  const active=seats[h.actor]
  const result=h.result
  const board=Array.from({length:5},(_,i)=>h.board[i]?card(h.board[i]):{key:'slot-'+i})
  const used=seats.filter(p=>!p.departed && (phase==='finished'||p.chips>0))
  const waiting=used.filter(p=>!p.ready)
  const waitNote=ready?(waiting.length===1?'等 '+waiting[0].name+' 准备，可离桌另开':'还有 '+waiting.length+' 人未准备'):'准备后等大家一起开局'
  const pots=(result?.pots||[]).map((pot,i)=>({
    index:i,label:pot.refund?'退回':i?'边池 '+i:'主池',
    amount:pot.amount,winners:pot.winners.map(n=>seats[n].name).join('、')
  }))
  const winners=done?[...new Set(result.pots.filter(p=>!p.refund).flatMap(p=>p.winners))]:[]
  const win=winners.length===1?seats[winners[0]]:null
  const verdict=done?(win?win.name+'赢下底池'+(win.rank?' · '+win.rank:''):winners.length+' 人分池'):''
  const history=h.history.map((a,i)=>({index:i,street:a.street!==h.history[i-1]?.street?streets[a.street]:'',
    name:a.model==='honest'?'Honest·'+a.seat:a.model?players[a.seat].name:seats[a.seat].name,
    seat:a.seat+1,move:actionText(a,h.history)}))
  return {solo,done,ready,seats,others,self,street:streets[h.street],board,raising,opening,
    call:opt?.toCall,callAll:opt?.toCall===self.chips,active:active?.name || '',
    botTurn:!!players[h.actor]?.bot,verdict,history,pots,
    fallback:seats.some(p=>p.sub)||players.filter(p=>p.model==='honest').length>1,eligible:used.length,waitNote,
    handEnd:result?.showdown?'摊牌':'其余玩家弃牌'}
}
function raiseMenu(room) {
  const {minRaiseTo:lo,maxRaiseTo:hi,toCall}=room.options
  const {streetBets,street,pot}=room.hand
  const at=streetBets[room.me]+toCall
  const suggestions=street===0 && at===100?[[250,'2.5 BB'],[300,'3 BB'],[400,'4 BB']]:
    [[0.5,'半池'],[0.75,'¾ 池'],[1,'满池']].map(([n,label])=>[at+Math.ceil((pot+toCall)*n),label])
  const amounts=[[lo,'最小'],...suggestions.filter(([n])=>n>lo && n<hi),[hi,'全下']]
  const choices=amounts.filter(([n],i)=>i===amounts.length-1 || n<hi).map(([n,label])=>({n,label}))
  return {lo,hi,choices,value:choices.length>=3?choices[1].n:lo}
}
module.exports={describe,raiseMenu}
