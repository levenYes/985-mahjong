// Points arrive as whole numbers. Keep transfers in hundredths of a point,
// and percentages in basis points. Human transfers never feed into another transfer.
const amount=n=>(n>0?'+':'')+n/100
const percent=n=>n/100+'%'
const sum=values=>values.reduce((a,b)=>a+b,0)
function parsePercent(value) {
  if (!/^\d{1,3}(\.\d{0,2})?$/.test(value) || Number(value)>100)
    throw Error('请输入 0 到 100，最多两位小数')
  return Math.round(Number(value)*100)
}

function people(seats,guests,batch) {
  if ((batch?seats.length<4:seats.length!==4) || seats.some(p=>typeof p.bot!=='boolean' || !p.name ||
      !Number.isSafeInteger(p.score) || Math.abs(p.score)>1e9) ||
      sum(seats.map(p=>p.score))!==0 || seats.every(p=>p.bot)) throw Error('请核对原分和座位')
  const labels=seats.map((p,i)=>seats.some((q,j)=>j!==i && q.name===p.name) ? p.name+'·'+(i+1) : p.name)
  const names=labels.concat(guests)
  if (guests.some(name=>!name.trim()) || new Set(names).size!==names.length) throw Error('请换个不同的名字')
  return names.map((name,id)=>({id,name,bot:seats[id]?.bot||false,raw:(seats[id]?.score||0)*100,
    robot:0,change:0,guest:id>=seats.length,members:seats[id]?.members}))
}

// Split one robot score or one human balance. Unassigned robot shares go equally to the
// remaining seated humans. Remainders use a stable order across viewers.
function divide(source,people,fixed,base) {
  const explicit=Object.keys(fixed).map(key=>{
    const person=people[key],bp=fixed[key]
    if (!person || person===source || person.bot || !Number.isInteger(bp) || bp<0 || bp>10000)
      throw Error('请核对占股人和比例')
    return {person,bp}
  })
  const rest=10000-sum(explicit.map(p=>p.bp))
  if (rest<0) throw Error('合计超过 100%，请调低比例')
  const others=source.bot?people.filter(p=>!p.bot && !p.guest && (!source.members || source.members.includes(p.id)) && fixed[p.id]==null):[source]
  if (rest && !others.length) throw Error('还剩 '+percent(rest)+' 未分配')
  const scale=others.length || 1, divisor=10000*scale
  const parts=explicit.map(p=>({...p,weight:p.bp*scale,label:percent(p.bp)}))
  if (rest) for (const person of others) parts.push({person,weight:rest,
    label:scale===1?percent(rest):'平分'})
  const total=Math.abs(base)
  for (const p of parts) {
    const value=total*p.weight
    p.cents=Math.floor(value/divisor)
    p.remainder=value%divisor
  }
  const missing=total-sum(parts.map(p=>p.cents))
  parts.sort((a,b)=>b.remainder-a.remainder || (a.person.name<b.person.name?-1:1))
  parts.forEach((p,i)=>{p.cents=(p.cents+(i<missing?1:0))*Math.sign(base)})
  parts.sort((a,b)=>a.person.id-b.person.id)
  const assigned=explicit.filter(p=>p.bp>0).map(p=>p.person.name+' '+percent(p.bp))
  if (source.bot && rest) {
    const all=!explicit.length && scale===people.filter(p=>!p.bot && !p.guest).length
    const who=all ? scale+' 人' : others.map(p=>p.name).join('、')
    assigned.push(scale===1 ? others[0].name+' '+percent(rest) : who+'平分'+(rest<10000?' '+percent(rest):''))
  }
  const quarters=!source.bot && people.length===4 && explicit.length===3 && explicit.every(p=>p.bp===2500)
  return {parts,summary:quarters?'四人各占 25%':assigned.join(' · ') || '本人 100%'}
}

function ranked(rows) {
  rows.sort((a,b)=>b.net-a.net || a.id-b.id)
  return rows.map((p,i)=>({
    id:p.id,name:p.name,guest:p.guest,rank:rows.findIndex(r=>r.net===p.net)+1,
    raw:amount(p.raw),robot:amount(p.robot),change:amount(p.change),final:amount(p.net),
    tone:p.net>0?'gain':p.net<0?'loss':'even'
  }))
}

function settle(seats,plan={},guests=[],batch) {
  const all=people(seats,guests,batch), originals=all.slice(0,seats.length)
  if (Object.keys(plan).some(k=>!originals[k])) throw Error('找不到这个座位')
  const notes=[], sources=[]
  // Finish robot allocations before sharing human balances, regardless of seat order.
  const bots=originals.filter(p=>p.bot)
  for (const p of bots.concat(originals.filter(p=>!p.bot))) {
    const base=p.raw+p.robot
    const {parts,summary}=divide(p,all,plan[p.id]||{},base)
    for (const {person,cents,weight} of parts) {
      if (weight) person.used=true
      if (p.bot) person.robot+=cents
      else if (person!==p) {
        p.change-=cents
        person.change+=cents
      }
    }
    const detail=parts.filter(s=>s.weight && s.person!==p).map(s=>({
      id:s.person.id,name:s.person.name,ratio:s.label,amount:amount(s.cents)
    }))
    const source={id:p.id,name:p.name,base:amount(base),bot:p.bot,summary,detail,
      long:p.name.length>5 || summary.length>9}
    sources[p.id]=source
    if (p.bot || detail.length) notes.push(source)
  }
  const humans=all.filter(p=>!p.bot && (!p.guest || p.used))
  const rows=ranked(humans.map(p=>({...p,net:p.raw+p.robot+p.change})))
  const rawRows=ranked(originals.map(p=>({...p,robot:0,change:0,net:p.raw})))
  const stacked=rows.some(p=>p.name.length>5 || p.final.length>7 ||
    [p.raw,p.robot,p.change].some(s=>s.length>5))
  return {rows,rawRows,sources,notes,stacked,...(batch?{batch}:{}),robots:bots.length,
    shared:notes.some(n=>!n.bot),changed:Object.values(plan).some(row=>Object.keys(row).length>0)}
}
module.exports={settle,parsePercent,percent}
