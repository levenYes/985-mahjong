import {readFileSync} from 'node:fs'

// Private, server-only account IDs. Never return a link to an absent person.
export function scoreGrouping(filename) {
  let config
  try { config=JSON.parse(readFileSync(filename+'.pairs.json','utf8')) }
  catch(error) {
    if(error.code==='ENOENT')return ()=>undefined
    throw error
  }
  const {since,pairs}=config
  if(!Number.isSafeInteger(since) || since<0 || !Array.isArray(pairs))throw Error('无效的合计配置')
  const partners=new Map()
  for(const pair of pairs){
    if(!Array.isArray(pair) || pair.length!==2 || pair[0]===pair[1] ||
      pair.some(id=>typeof id!=='string' || !id || partners.has(id)))throw Error('无效或重复的合计成员')
    partners.set(pair[0],pair[1])
    partners.set(pair[1],pair[0])
  }
  return (players,stamp)=>{
    if(stamp<since)return
    // A spectator with a balance or advance keeps their stake in the bill.
    const eligible=new Map(players.filter(p=>!p.spectator || p.points || p.reimbursement).map(p=>[p.id,p]))
    const groups=[],seen=new Set()
    for(const p of players){
      if(seen.has(p.id))continue
      const other=eligible.has(p.id) && eligible.get(partners.get(p.id))
      const group={id:p.id,ids:[p.id],points:p.points,reimbursement:p.reimbursement||0,spectator:!!p.spectator}
      if(other){
        seen.add(other.id)
        group.ids.push(other.id)
        group.points+=other.points
        group.reimbursement+=other.reimbursement||0
        group.spectator=group.spectator && !!other.spectator
      }
      groups.push(group)
    }
    if(groups.length<players.length)return groups
  }
}
