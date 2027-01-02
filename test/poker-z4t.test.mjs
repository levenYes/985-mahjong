import assert from 'node:assert/strict'
import {test} from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {createPoker} from '../server/poker/rooms.mjs'
import {createBots} from '../server/poker/bots.mjs'

const directory=process.env.POKER_TEST_Z4T
test('真实 Z4-T 连续跨手，逐席行动、补入、轮庄与净额守恒',{skip:!directory},async t=>{
  const bots=createBots({directory})
  const db=new DatabaseSync(':memory:')
  let stamp=100000, seq=0, actions=0
  const table=createPoker({db,now:()=>stamp,bots})
  t.after(()=>{table.close(); bots.close(); db.close()})
  const me={id:'sim',name:'模拟'}
  const send=async body=>(await table.request(me,body)).room
  await assert.rejects(send({op:'create',key:'old',mode:'solo',edition:3,turnSeconds:12}),{status:409})
  let r=await send({op:'create',key:'start',mode:'solo',edition:3,turnSeconds:12,buyIn:50000})
  const move=async (op,params={})=>{r=await send({op,id:r.id,version:r.version,key:String(++seq),...params})}
  let buy=r.hand.stacks.map((n,i)=>n+r.hand.committed[i])
  const seen=new Set()
  let big=6
  for(let n=1;n<=24;n++){
    const live=r.players.flatMap((p,i)=>r.hand.stacks[i]+r.hand.committed[i]?[i]:[])
    assert.ok(live.length>=2)
    if(r.number>1)assert.equal(r.hand.bb,live.find(i=>i>big)??live[0])
    big=r.hand.bb
    assert.equal(r.hand.history.some(a=>a.action==='straddle'),live.length>=3)
    for(const a of r.hand.history)assert.ok(live.includes(a.seat))
    if(r.topUpMax&&n===2)await move('topup',{amount:50000})
    for(let step=0;r.phase==='playing';step++){
      assert.ok(step<400)
      if(r.options){
        if(n%4===0 && r.options.legal.includes('raise'))await move('act',{action:'raise',raiseTo:r.options.maxRaiseTo})
        else await move('act',{action:r.options.toCall?'call':'check'})
      }else{
        stamp+=2500
        r=await send({op:'state',cashVersion:1})
      }
    }
    for(const h of r.hand.history)if(h.seat && ['fold','check','call','raise'].includes(h.action)){
      assert.equal(h.model,'z4t')
      actions++
      seen.add(h.seat)
    }
    assert.equal(r.players.reduce((s,p)=>s+p.total,0),0)
    r.players.forEach((p,i)=>assert.equal(r.hand.stacks[i],buy[i]+p.added+p.total))
    r.players.forEach((p,i)=>{
      assert.equal(p.invested,buy[i]+p.added)
      assert.ok(p.invested+(p.pending||0)<=500000)
    })
    if(r.phase==='finished'){
      await move('leave')
      r=await send({op:'create',key:'start'+n,mode:'solo',edition:3,turnSeconds:12,buyIn:50000})
      buy=r.hand.stacks.map((v,i)=>v+r.hand.committed[i])
      continue
    }
    await move('ante',{enabled:!!(n%2)})
    if(!r.hand.stacks[0] && r.topUpMax)await move('topup',{amount:50000})
    await move('next')
  }
  assert.equal(seen.size,7)
  t.diagnostic('24 手实打，7 席，Z4-T 决策 '+actions+' 次')
})
