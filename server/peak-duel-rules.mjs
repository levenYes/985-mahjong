// The caller supplies the standings after regular play and the preceding
// challenge have settled. Only issued letters consume season quotas.
const qualified=p=>p.completed>=5 && Number.isFinite(p.rating)

export function reserveLeaders(players){
  const ranked=players.filter(p=>(p.played??p.completed*4)>=4).sort((a,b)=>b.rating-a.rating)
  // Competition ranks: a tie for first leaves no second place.
  const cutoff=ranked[1]?.rating ?? -Infinity
  return ranked.filter(p=>p.rating>=cutoff).map(p=>p.person)
}

export function duelRound({round,players,history=[],reserved=[],draw=[],viewer}){
  const candidates=new Map(),counts=new Map(),opponents=new Map()
  for(const {person} of players){
    candidates.set(person,[])
    counts.set(person,{sent:0,received:0})
    opponents.set(person,new Set())
  }
  const pairs=[], busy=new Set()
  const blocked=new Set(round===11 || round===12 ? reserved : [])
  const windowStart=round<=10 ? 8 : 11
  for(const {round:day,attacker,defender} of history){
    if(counts.has(attacker)) counts.get(attacker).sent++
    if(counts.has(defender)) counts.get(defender).received++
    opponents.get(attacker)?.add(defender)
    opponents.get(defender)?.add(attacker)
    if(day>=windowStart || day===round-1) blocked.add(defender)
    if(day===round){
      busy.add(attacker)
      busy.add(defender)
    }
  }
  if(!Number.isInteger(round) || round<8 || round>13) return {candidates,counts,pairs}

  const order=new Map(draw.map((person,i)=>[person,i]))
  for(const {person} of players) if(!order.has(person)) order.set(person,order.size)
  const byDraw=(a,b)=>order.get(a.person)-order.get(b.person)
  const byPriority=(a,b)=>counts.get(a.person).sent-counts.get(b.person).sent || byDraw(a,b)
  const ranked=players.filter(p=>qualified(p) && !busy.has(p.person))
    .sort((a,b)=>a.rating-b.rating || byDraw(a,b))
  const defenders=ranked.filter(p=>!blocked.has(p.person))
  const names=defenders.map(p=>p.person)
  const applications=new Map(names.map(person=>[person,[]]))

  // Everyone at the same score starts with the same strictly higher targets.
  // Only actual picks (at most two per person) enter the draw.
  let start=0
  for(const attacker of ranked){
    const {person,rating,picks}=attacker
    if((viewer!=null && person!==viewer) || counts.get(person).sent>=3) continue
    while(start<defenders.length && defenders[start].rating<=rating) start++
    const past=opponents.get(person)
    const higher=names.slice(start)
    const eligible=past.size ? higher.filter(id=>!past.has(id)) : higher
    candidates.set(person,eligible)
    if(!Array.isArray(picks) || picks.length>2) continue
    for(const id of new Set(picks)){
      if(id!==person && eligible.includes(id)) applications.get(id).push(attacker)
    }
  }

  for(const {person:target,rating} of defenders){
    if(busy.has(target)) continue
    let winner
    for(const attacker of applications.get(target)){
      if(busy.has(attacker.person)) continue
      if(!winner || byPriority(attacker,winner)<0) winner=attacker
    }
    if(winner){
      pairs.push({attacker:winner.person,defender:target,stake:Math.min(20,rating-winner.rating)})
      busy.add(winner.person)
      busy.add(target)
    }
  }
  return {candidates,counts,pairs}
}

export function duelAward({stake,reply,attackNet,defenseNet}){
  if(attackNet==null) return {attackDelta:-stake,defenseDelta:0,outcome:'forfeit'}
  if(reply==='pending' || reply==='refuse'){
    const cost=Math.ceil(stake/2)
    return {attackDelta:cost,defenseDelta:-cost,outcome:reply==='pending'?'timeout':'refused'}
  }
  if(reply!=='accept') throw Error('未知战书回复')
  if(defenseNet==null) return {attackDelta:stake,defenseDelta:-stake,outcome:'unfinished'}
  if(attackNet>defenseNet) return {attackDelta:stake,defenseDelta:-stake,outcome:'won'}
  if(attackNet<defenseNet) return {attackDelta:-stake,defenseDelta:0,outcome:'lost'}
  return {attackDelta:0,defenseDelta:0,outcome:'tie'}
}
