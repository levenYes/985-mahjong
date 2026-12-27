import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import * as peak from '../server/peak-daily.mjs'
import {classic,terminator,currentTianjiang} from '../server/peak-bots.mjs'

const start=Date.parse('2027-01-05T00:00:00+08:00'),end=Date.parse('2027-01-19T00:00:00+08:00')
const dayMs=86400000,opponents=[classic,classic,terminator,currentTianjiang]
function setup(t,scores=[-3,0,1,3]){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const one=(sql,...args)=>db.prepare(sql).get(...args)
  const run=(sql,...args)=>db.prepare(sql).run(...args)
  const fail=(message,status)=>{throw Object.assign(Error(message),{status})}
  const calls=[]
  const computeGroup=async (deals,opponent)=>{
    calls.push({deals,opponent})
    return {ticket:deals[0].ticket,totals:scores}
  }
  return {daily:peak.dailyPeak({db,one,run,fail,computeGroup}),one,run,calls}
}
function room(offset,deal,total=0,day=start){
  return {peak:{day,today:offset,botVersion:deal.botVersion},roundLimit:4,
    game:{round:offset%4+1,players:[{score:total}],wallAudit:{header:{ticket:deal.ticket}}}}
}

test('仅北京时间 1 月 5 日零点至 19 日零点前执行四场，新旧入口各守边界',()=>{
  assert.equal(peak.v3Season,start)
  assert.equal(peak.v3Season,peak.launch+14*dayMs)
  for(const time of [start,start+7*dayMs,end-1]){
    assert.equal(peak.isV3(time),true)
    for(let n=0;n<16;n++)assert.equal(peak.dailyOpponent(n,time),opponents[Math.floor(n/4)])
    for(const n of [-1,0.5,16,63,NaN])assert.throws(()=>peak.dailyOpponent(n,time),/范围/)
  }
  for(const time of [undefined,start-1,end]){
    assert.equal(peak.isV3(time),false)
    assert.deepEqual([8,15,16,31,32,63].map(i=>peak.dailyOpponent(i,time)),
      [classic,classic,terminator,terminator,currentTianjiang,currentTianjiang])
    assert.equal(peak.dailySequence(time).length,64)
  }
})

test('两人各打满四场，同组不换墙、不换对手，参考只算一次，第 17 把及旧回包被拒',async t=>{
  const {daily,one,calls}=setup(t)
  const walls=[]
  for(const person of ['甲','乙']){
    const tickets=[]
    for(let offset=0;offset<16;offset++){
      const deal=daily.prepare(start,person,offset)
      const idx=Math.floor(offset/4)
      assert.equal(deal.botVersion,opponents[idx])
      assert.deepEqual(daily.prepare(start,person,offset,deal.botVersion,true),deal)
      await Promise.resolve()
      tickets.push(deal.ticket)
      const current=room(offset,deal,10)
      const result=daily.finish(person,current,start+1)
      assert.equal(current.peak.today,offset+1)
      assert.equal(daily.progress(start,person),offset+1)
      assert.throws(()=>daily.finish(person,room(offset,deal),start+1),{status:409})
      if(offset%4===3){
        assert.equal(result.average,0.25)
        assert.equal(result.delta,offset===3?6:0)
        const pack=one('SELECT deals FROM mahjong_peak_groups WHERE day=? AND idx=?',start,idx)
        assert.deepEqual(tickets.slice(-4).sort(),JSON.parse(pack.deals).map(d=>d.ticket).sort())
      }else assert.equal(result,null)
    }
    assert.equal(new Set(tickets).size,16)
    walls.push(tickets.sort())
    assert.throws(()=>daily.prepare(start,person,16),{status:409})
    assert.throws(()=>daily.prepare(start,person,16,classic,true),{status:409})
    assert.throws(()=>daily.finish(person,room(16,{ticket:tickets[0],botVersion:classic}),start+1),{status:409})
    assert.equal(daily.progress(start,person),16)
  }
  assert.deepEqual(walls[0],walls[1])
  assert.equal(one('SELECT COUNT(*) n FROM mahjong_peak_groups').n,4)
  assert.deepEqual(calls.map(c=>c.opponent),opponents)
  assert.deepEqual(calls.flatMap(c=>c.deals.map(d=>d.ticket)).sort(),walls[0])
  const tomorrow=daily.prepare(start+dayMs,'甲',0)
  assert.equal(walls[0].includes(tomorrow.ticket),false)
  assert.equal(one('SELECT COUNT(*) n FROM mahjong_peak_groups WHERE day=?',start+dayMs).n,4)
})

test('首场加六后保底，其余三场保留负分；均值不取整，正负半分一律远离零',async t=>{
  // Each row gives the table total, four reference scores and expected base points.
  for(const [total,scores,average,base] of [
    [10,[0,0,0,0],0,1],[-10,[0,0,0,0],0,-1],[-30,[-3,-2,1,4],0,-2],
    [10,[0,0,0,1],0.25,0],[-10,[0,0,0,-1],-0.25,0],
    [40,[3,4,5,10],5.5,2],[-170,[-40,-30,-20,-10],-25,-7],
    [900,[0,0,0,0],0,12],[-900,[0,0,0,0],0,-12]
  ]){
    const {daily}=setup(t,scores)
    for(let offset=0;offset<16;offset++){
      const deal=daily.prepare(start,'甲',offset)
      await Promise.resolve()
      const result=daily.finish('甲',room(offset,deal,total),start+1)
      if(offset%4!==3)continue
      const first=offset===3
      assert.deepEqual(result,{total,references:['降级','初代','终结者','天降'].map((name,i)=>({name,score:scores[i]})),
        average,baseDelta:base,firstBonus:first?6:0,delta:first?Math.max(0,base+6):base})
    }
  }
})

test('拒绝错档开局、错档续局和串组牌序，不推进进度',async t=>{
  const {daily,run,one}=setup(t)
  assert.throws(()=>daily.prepare(start,'甲',0,terminator),{status:409})
  const deal=daily.prepare(start,'甲',0)
  await Promise.resolve()
  assert.throws(()=>daily.prepare(start,'甲',0,currentTianjiang,true),{status:409})
  assert.throws(()=>daily.finish('甲',room(0,{...deal,botVersion:terminator}),start),{status:409})
  assert.throws(()=>daily.finish('甲',room(0,{...deal,ticket:'另一局'}),start),{status:409})
  assert.throws(()=>daily.finish('甲',room(0,deal),start+dayMs),{status:409})
  const seq=JSON.parse(one('SELECT sequence FROM mahjong_peak_days').sequence)
  assert.equal(seq.length,16)
  for(const slot of [seq[1],seq[4]]){
    run('UPDATE mahjong_peak_days SET sequence=?',JSON.stringify([slot,...seq.slice(1)]))
    assert.throws(()=>daily.prepare(start,'甲',0),{status:409})
  }
  assert.equal(daily.progress(start,'甲'),0)
})
