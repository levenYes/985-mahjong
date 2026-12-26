const {beijingMinute}=require('../../history-window')
const {roles}=require('./settlement')

function eligible(card) {
  const bots=roles(card?.seats)
  return !!bots && !bots.every(Boolean) && !card.unbalanced && card.round>0 && new Set(card.seats.map(p=>p.key)).size===4 &&
    card.seats.every(p=>p.name && Number.isSafeInteger(Number(p.amount))) &&
    card.seats.reduce((sum,p)=>sum+Number(p.amount),0)===0
}

// Map identities to local row numbers before opening the editor. A robot with
// the same name but a different set of human owners is a separate source.
function combine(cards) {
  const ordered=cards.slice().sort((a,b)=>b.finished-a.finished)
  if (ordered.length<2 || !ordered.every(eligible) || new Set(ordered.map(c=>c.id)).size!==ordered.length)
    throw Error('请选择至少两场完整战绩')
  const ids=new Map(),seats=[],games=[]
  const index=(key,name,bot,members)=>{
    if (!ids.has(key)) {
      ids.set(key,seats.length)
      seats.push({name,bot,score:0,...(bot?{members}:{})})
    }
    return ids.get(key)
  }
  let rounds=0
  for (const card of ordered) {
    const bots=roles(card.seats)
    const members=card.seats.filter((_,i)=>!bots[i]).map(p=>index(p.key,p.name,false)).sort((a,b)=>a-b)
    const points=card.seats.map((p,i)=>{
      const id=bots[i] ? index(JSON.stringify([p.key,members]),p.name,true,members) : ids.get(p.key)
      const score=Number(p.amount)
      seats[id].score+=score
      return {id,score}
    })
    rounds+=card.round
    games.push({time:beijingMinute(card.finished).slice(5).replace('-','/'),round:card.round,points})
  }
  games.reverse()
  const first=games[0].time,last=games[games.length-1].time
  const period=first.slice(0,5)===last.slice(0,5) ? first.slice(0,5) : first.slice(0,5)+' – '+last.slice(0,5)
  const detail=games.length+' 场 · '+rounds+' 局  ·  '+period
  return {seats,detail,batch:{games,rounds}}
}
module.exports={eligible,combine}
