// Blood battle rules. All seat indices here are absolute. No clocks or network state.
module.exports=function createRules(tiles,shapes,fair) {
  const {TILE_IDS,tileIndex,tileLabel,countsFromTiles}=tiles
  const faces=TILE_IDS.slice(0,27)
  const suits=['m','p','s']
  const seats=[0,1,2,3]
  const sorted=hand=>hand.slice().sort((a,b)=>tileIndex(a)-tileIndex(b))
  const count=(hand,tile)=>hand.filter(t=>t===tile).length
  const active=g=>seats.filter(i=>!g.players[i].won)
  function remove(hand,tile,n=1) {
    const rest=hand.slice()
    for(let i=0;i<n;i++){
      const index=rest.indexOf(tile)
      if(index<0)throw Error('手中没有该牌')
      rest.splice(index,1)
    }
    return rest
  }
  function newRound(previous,cap,{key,dealer,bloodVersion=2}) {
    const wall=fair.wall(key,'sichuan')
    const first=dealer ?? previous?.nextDealer ?? fair.integers(key,'dealer')(4)
    const players=seats.map(i=>({
      hand:sorted(wall.splice(0,i===first?14:13)),river:[],melds:[],missing:null,draws:0,
      won:false,riichi:false,score:previous?.players[i].score ?? 0,passed:-1
    }))
    return {variant:'sichuan',bloodVersion,cap,round:(previous?.round||0)+1,players,wallKey:key,wall,
      openingScores:players.map(p=>p.score),turn:first,dealer:first,nextDealer:first,
      dealerMaCount:0,minDealerMa:0,indicators:[],dice:[],drawn:null,phase:'exchange',
      results:[],kongPayments:[],adjustments:[],discards:0,event:{seat:first,text:'开局'}}
  }
  function validExchange(chosen) {
    return chosen.length===3 && chosen.every(t=>faces.includes(t) && t[1]===chosen[0][1])
  }
  function bySize(hand) {
    return suits.map(s=>({s,group:hand.filter(t=>t[1]===s)})).sort((a,b)=>a.group.length-b.group.length)
  }
  const suggestSuit=hand=>bySize(hand)[0].s
  function suggestExchange(hand) {
    return bySize(hand).find(x=>x.group.length>=3).group.slice(0,3)
  }
  function exchangeAll(g,picks) {
    if(g.phase!=='exchange'||picks.length!==4||!picks.every(validExchange))throw Error('请选择同门三张')
    const kept=g.players.map((p,i)=>picks[i].reduce((h,t)=>remove(h,t),p.hand))
    g.dice=fair.dice(g.wallKey,'exchange')
    const offset=Math.ceil(g.dice[0]/2)
    g.receivedBySeat=seats.map(i=>picks[(i+offset)%4])
    g.players.forEach((p,i)=>{p.hand=sorted(kept[i].concat(g.receivedBySeat[i]))})
    g.phase='dingque'
    g.event={seat:g.dealer,text:'换牌完成'}
  }
  function chooseSuit(g,seat,suit) {
    if(g.phase!=='dingque'||!seats.includes(seat)||!suits.includes(suit)||g.players[seat].missing)
      throw Error('请重新确认定缺')
    g.players[seat].missing=suit
    if(g.players.every(p=>p.missing)){
      g.phase='turn'
      g.drawn=g.players[g.dealer].hand[13]
      g.event={seat:g.dealer,text:'换牌完成'}
    }
  }
  const entry=(code,label,fan)=>({code,label,fan})
  const terminal=id=>id%9===0||id%9===8
  function score(player,hand,cap,context={}) {
    const {melds,missing}=player
    if(!missing || hand.length+melds.length*3!==14 || hand.some(t=>t[1]===missing))return null
    const counts=countsFromTiles(hand)
    const seven=!melds.length && shapes.isSevenPairs(counts)
    const parts=shapes.decomposeStandard(counts,melds)
    if(!seven && !parts.length)return null
    const all=counts.slice()
    for(const meld of melds) all[tileIndex(meld.tile)]+=meld.kind==='pon'?3:4
    if(all.some(n=>n>4))return null
    const pure=all.every((n,i)=>!n||Math.floor(i/9)===Math.floor(tileIndex(hand[0])/9))
    const allPongs=parts.find(part=>part.melds.every(m=>m.type!=='sequence'))
    const yao=parts.find(part=>terminal(part.pair) && part.melds.every(m=>m.type==='sequence'
      ? m.start%9===0 || m.start%9===6 : terminal(m.tile)))
    const jiang=all.every((n,i)=>!n||[1,4,7].includes(i%9))
    let roots=all.filter(n=>n===4).length
    let base=entry('plain','平胡',0)
    const expanded=!context.legacy
    const opening=expanded && context.self && (context.heavenly || context.earthly)
    if(opening) base=context.heavenly?entry('heavenly','天胡',cap):entry('earthly','地胡',cap)
    else if(expanded && melds.length===4 && melds.every(m=>m.kind!=='pon')){
      base=entry('four-kongs','十八罗汉',6)
      roots=0
    } else if(seven){
      base=entry('pairs','七对',2)
      if(roots){base=entry('dragon','龙七对',3);roots--}
    } else if(jiang && allPongs) base=entry('jiang','将对',3)
    else if(yao) base=entry('yao','带幺九',2)
    else if(melds.length===4) base=entry('hook','金钩钓',2)
    else if(allPongs) base=entry('pongs','碰碰胡',1)
    const qualifications=[base],bonuses=[]
    if(!opening){
      if(pure)qualifications.push(entry('pure','清一色',2))
      if(expanded && !seven && melds.every(m=>m.kind==='concealedKan'))bonuses.push(entry('closed','门清',1))
      if(expanded && !all.some((n,i)=>n && terminal(i)))bonuses.push(entry('middle','中张',1))
      if(roots)bonuses.push(entry('root',roots+'根',roots))
      if(context.self)bonuses.push(entry('self','自摸',1))
      if(context.kong)bonuses.push(entry('kong',context.self?'杠上花':'杠上炮',1))
      if(context.rob)bonuses.push(entry('robbing-kan','抢杠胡',1))
      if(context.last)bonuses.push(entry('last',context.self?'海底捞月':'海底炮',1))
    }
    const rawFan=qualifications.concat(bonuses).reduce((n,b)=>n+b.fan,0)
    const totalFan=Math.min(rawFan,cap)
    return {qualifications,bonuses,totalFan,rawFan,pointsPerPayer:2**totalFan,
      shape:seven?'seven-pairs':'standard',decomposition:seven?null:base.code==='yao'?yao:allPongs||parts[0]}
  }
  function waits(player,hand,cap,bloodVersion=2) {
    if(player.won || !player.missing || hand.length+player.melds.length*3!==13 ||
      hand.some(t=>t[1]===player.missing))return []
    const out=[]
    for(const tile of faces){
      if(tile[1]===player.missing)continue
      const result=score(player,hand.concat(tile),cap,{legacy:bloodVersion!==2})
      if(result)out.push({tile,fan:result.totalFan,amount:result.pointsPerPayer})
    }
    return out
  }
  function payment(g,bill) {
    for(const i of bill.payers){
      g.players[i].score-=bill.amount
      g.players[bill.to].score+=bill.amount
    }
  }
  function adjust(g,label,from,to,amount) {
    const bill={label,to,payers:[from],amount}
    payment(g,bill)
    g.adjustments.push(bill)
  }
  function endWall(g) {
    const remaining=active(g)
    const pigs=remaining.filter(i=>g.players[i].hand.some(t=>t[1]===g.players[i].missing))
    const ready=remaining.map(i=>({i,amount:Math.max(0,...waits(g.players[i],g.players[i].hand,g.cap,g.bloodVersion||1).map(w=>w.amount))}))
    for(const i of pigs)for(const j of seats)if(!pigs.includes(j))adjust(g,'查花猪',i,j,2**g.cap)
    for(const {i,amount} of ready){
      if(amount)continue
      if(!pigs.includes(i))for(const w of ready)if(w.amount)adjust(g,'查大叫',i,w.i,w.amount)
      for(const k of g.kongPayments)if(k.to===i)for(const payer of k.payers)adjust(g,'退税',i,payer,k.amount)
    }
    g.phase='ended'
    g.drawn=null
    g.event={seat:g.turn,text:'牌墙摸完',drawReason:'wall'}
  }
  function draw(g,seat,supplement=false) {
    if(!g.wall.length)return endWall(g)
    const p=g.players[seat]
    g.drawn=supplement?g.wall.pop():g.wall.shift()
    if(g.bloodVersion===2)p.draws++
    p.hand=p.hand.concat(g.drawn)
    p.passed=-1
    g.turn=seat
    g.phase='turn'
    g.supplement=supplement
  }
  function advance(g,from) {
    let next=(from+1)%4
    while(g.players[next].won)next=(next+1)%4
    draw(g,next)
  }
  function winScore(g,seat,source,tile,rob=false) {
    const p=g.players[seat]
    return score(p,source===null?p.hand:p.hand.concat(tile),g.cap,
      {self:source===null,kong:!rob&&g.supplement,rob,last:!g.wall.length,
        legacy:g.bloodVersion!==2,
        heavenly:seat===g.dealer && !g.discards && p.draws===0,
        earthly:seat!==g.dealer && p.draws===1})
  }
  function win(g,winners,source,tile,rob=false) {
    if(!g.results.length)g.nextDealer=winners.length>1?source:winners[0]
    if(rob){
      g.players[source].hand=sorted(remove(g.players[source].hand,tile))
      g.players[source].river.push(tile)
    }
    for(const seat of winners){
      const p=g.players[seat], result=winScore(g,seat,source,tile,rob)
      const payers=source===null?active(g).filter(i=>i!==seat):[source]
      payment(g,{payers,to:seat,amount:result.pointsPerPayer})
      result.totalIncome=result.pointsPerPayer*payers.length
      p.won=true
      g.results.push({seat,source,tile,riverIndex:source===null?null:g.players[source].river.length-1,extra:[],payers,result,concealed:sorted(source===null?p.hand:p.hand.concat(tile))})
    }
    g.drawn=null
    g.event={seat:winners[0],text:source===null?'自摸':'胡牌',voice:'win',fromDiscard:source!==null&&!rob,winners}
    if(g.results.length===3)g.phase='ended'
    else advance(g,winners[winners.length-1])
  }
  function kong(g,seat,kind,tile,source) {
    const p=g.players[seat]
    if(kind==='addedKan'){
      p.hand=sorted(remove(p.hand,tile))
      p.melds.find(m=>m.kind==='pon' && m.tile===tile).kind=kind
    }else{
      p.hand=sorted(remove(p.hand,tile,kind==='openKan'?3:4))
      p.melds.push({kind,tile})
    }
    const payers=kind==='openKan'?[source]:active(g).filter(i=>i!==seat)
    const bill={kind,to:seat,payers,amount:kind==='addedKan'?1:2}
    payment(g,bill)
    g.kongPayments.push(bill)
    g.event={seat,text:{openKan:'明杠',addedKan:'加杠',concealedKan:'暗杠'}[kind],voice:'kong'}
    draw(g,seat,true)
  }
  function activeResponses(g) {
    if(!g.pending)return []
    const {seats:offers,answers}=g.pending
    const left=offers.filter(o=>!answers.some(a=>a.seat===o.seat))
    const wins=left.filter(o=>o.options.includes('win'))
    if(wins.length)return wins.map(o=>({seat:o.seat,options:['win'],
      ...(o.options.length>1?{meldsAfterWin:o.options.filter(k=>k!=='win')}:{} )}))
    if(answers.some(a=>a.choice==='win'))return []
    return left.slice(0,1)
  }
  function actor(g) {
    return g.phase==='turn'?g.turn:activeResponses(g)[0]?.seat ?? null
  }
  function resolve(g) {
    const {source,kind,tile,seats:offers,answers}=g.pending
    g.pending=null
    const winners=offers.filter(o=>answers.some(a=>a.seat===o.seat && a.choice==='win')).map(o=>o.seat)
    if(winners.length)return win(g,winners,source,tile,kind==='addedKan')
    if(kind==='addedKan')return kong(g,source,kind,tile)
    const claim=answers.find(a=>a.choice==='pon'||a.choice==='openKan')
    if(!claim)return advance(g,source)
    g.players[source].river.pop()
    if(claim.choice==='openKan')return kong(g,claim.seat,'openKan',tile,source)
    const p=g.players[claim.seat]
    p.hand=remove(p.hand,tile,2)
    p.melds.push({kind:'pon',tile})
    g.phase='turn'
    g.turn=claim.seat
    g.drawn=null
    g.supplement=false
    g.event={seat:g.turn,text:'碰',voice:'pon'}
  }
  function offer(g,tile,kind) {
    const source=g.turn,offers=[]
    const rob=kind==='addedKan'
    for(let distance=1;distance<=3;distance++){
      const seat=(source+distance)%4,p=g.players[seat]
      if(p.won || tile[1]===p.missing)continue
      const options=[]
      const result=winScore(g,seat,source,tile,rob)
      if(result && result.totalFan>p.passed)options.push('win')
      if(!rob && g.wall.length && count(p.hand,tile)>=2){
        options.push('pon')
        if(count(p.hand,tile)===3)options.push('openKan')
      }
      if(options.length)offers.push({seat,options})
    }
    g.pending={kind,source,tile,seats:offers,answers:[]}
    g.phase=rob?'rob':'response'
    if(!offers.length)resolve(g)
  }
  function respond(g,choice,seat,passWin=false) {
    const info=activeResponses(g).find(o=>o.seat===seat)
    if(!info || !(choice==='pass'||info.options.includes(choice)||passWin&&info.meldsAfterWin?.includes(choice)))
      throw Error('当前不可执行该操作')
    const q=g.pending
    if(choice!=='win' && info.options.includes('win')){
      g.players[seat].passed=winScore(g,seat,q.source,q.tile,q.kind==='addedKan').totalFan
      if(choice==='pass' && info.meldsAfterWin && !passWin){
        q.seats.find(o=>o.seat===seat).options=info.meldsAfterWin
        return
      }
    }
    q.answers.push({seat,choice})
    if(!activeResponses(g).length)resolve(g)
  }
  function mustDiscard(p,tile) {
    return tile[1]===p.missing || !p.hand.some(t=>t[1]===p.missing)
  }
  function turnOptions(g) {
    if(g.phase!=='turn')return []
    const p=g.players[g.turn],options=[]
    if(g.drawn && winScore(g,g.turn,null,g.drawn))options.push({kind:'win',tile:g.drawn})
    if(g.drawn && g.wall.length){
      for(const tile of new Set(p.hand)){
        if(tile[1]===p.missing)continue
        if(count(p.hand,tile)===4)options.push({kind:'concealedKan',tile})
        else if(p.melds.some(m=>m.kind==='pon' && m.tile===tile))options.push({kind:'addedKan',tile})
      }
    }
    return options
  }
  function takeTurn(g,{kind,tile}) {
    if(g.phase!=='turn')throw Error('还没轮到出牌')
    const p=g.players[g.turn]
    if(kind==='discard'){
      if(!p.hand.includes(tile)||!mustDiscard(p,tile))throw Error('请先打完定缺花色')
      p.hand=sorted(remove(p.hand,tile))
      p.river.push(tile)
      g.discards++
      g.drawn=null
      g.event={seat:g.turn,tile,text:tileLabel(tile),voice:tile}
      return offer(g,tile,kind)
    }
    if(!turnOptions(g).some(o=>o.kind===kind&&o.tile===tile))throw Error('当前不可执行该操作')
    if(kind==='win')return win(g,[g.turn],null,g.drawn)
    if(kind==='addedKan')return offer(g,tile,kind)
    kong(g,g.turn,kind,tile)
  }
  function discard(player) {
    const counts=countsFromTiles(player.hand)
    function weight(t) {
      const i=tileIndex(t)
      let value=(counts[i]-1)*5
      for(const d of [-2,-1,1,2]){
        if(Math.floor((i+d)/9)===Math.floor(i/9) && counts[i+d])value+=3-Math.abs(d)
      }
      return value
    }
    return player.hand.filter(t=>mustDiscard(player,t)).sort((a,b)=>weight(a)-weight(b))[0]
  }
  function autoStep(g,seat=actor(g),record) {
    if(g.phase==='turn'){
      const action=turnOptions(g)[0] || {kind:'discard',tile:discard(g.players[seat])}
      record?.(['takeTurn',action])
      return takeTurn(g,action)
    }
    const options=activeResponses(g).find(o=>o.seat===seat).options
    const choice=['win','openKan','pon'].find(kind=>options.includes(kind))||'pass'
    record?.(['respond',choice,seat])
    respond(g,choice,seat)
  }
  const guide=require('./guide')
  return {guide,guideFor:version=>version===2?guide:guide.filter(row=>!row.expanded),
    newRound,exchangeAll,validExchange,suggestExchange,chooseSuit,suggestSuit,score,waits,winScore,
    turnOptions,activeResponses,actor,respond,takeTurn,autoStep,mustDiscard}
}
