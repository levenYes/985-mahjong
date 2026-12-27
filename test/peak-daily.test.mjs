import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {localTable} from './local-room.mjs'
import game from '../miniprogram/mahjong/engine/table.js'
const start=Date.UTC(2026,11,21,16),day=86400000
async function ready(db){
  for(let i=0;i<600;i++){
    const pack=db.prepare('SELECT * FROM mahjong_peak_groups WHERE totals IS NOT NULL').get()
    if(pack)return pack
    await new Promise(r=>setTimeout(r,50))
  }
  assert.fail('同牌参考未入库')
}
async function setup(t){
  const h=await localTable(t)
  h.advance(start-Date.UTC(2026,0,1,10)+1000)
  const db=new DatabaseSync(h.file)
  t.after(()=>db.close())
  const player=h.device(), peer=h.device()
  await player.boot();await peer.boot()
  const call=(a,b={})=>player.page.call(a,b)
  const board=await call('mjpeak')
  assert.equal(board.season,start)
  assert.equal(board.endsAt,start+14*day)
  assert.equal(board.today,0)
  assert.equal(board.prize,288)
  assert.equal(board.transitionDay,true)
  const body={season:start,day:start,played:0,roundLimit:4}
  return {h,db,call,body,peer,player}
}
async function playHand(h,call,first) {
  const id=first.id
  const hand=first.game.players[0].hand,indices=[]
  for(const tile of game.suggestExchange(hand)) indices.push(hand.findIndex((v,i)=>v===tile&&!indices.includes(i)))
  let {room}=await call('mjexchange',{id,round:first.game.round,indices})
  for(let i=0;i<600 && room.game.phase!=='ended';i++){
    h.advance(9000)
    const g=room.game
    if(g.actor!==0) ({room}=await call('mjstate',{id}))
    else if(g.phase==='kokushiRoll') ({room}=await call('mjkokushiroll',{id,round:first.game.round,version:room.version}))
    else if(g.phase==='turn') ({room}=await call('mjturn',{id,version:room.version,kind:'discard',index:g.players[0].hand.length-1,discardSource:'fold'}))
    else ({room}=await call('mjrespond',{id,version:room.version,kind:'pass',passWin:true}))
  }
  assert.equal(room.game.phase,'ended')
  return room
}
test('新赛季四局才计分，断线重启和重复开桌不换牌，新日清场',async t=>{
  const {h,db,call,body,peer}=await setup(t)
  await assert.rejects(call('mjpeakstart',{...body,roundLimit:1}),/四局/)
  const open=()=>call('mjpeakstart',body)
  const [{room:first},{room:retry}]=await Promise.all([open(),open()])
  assert.equal(first.id,retry.id)
  assert.equal(first.peak.botVersion,'classic-v1')
  assert.doesNotMatch(JSON.stringify(first),/"secret"|"references"|"sequence"/)
  await assert.rejects(peer.page.call('mjstate',{id:first.id}),/不在/)
  await h.restart()
  let room=(await open()).room
  assert.equal(room.game.wallProof.header.ticket,first.game.wallProof.header.ticket)
  const id=room.id
  for(let round=1;round<=4;round++){
    room=await playHand(h,call,room)
    assert.equal(room.game.wallProof.secret,undefined)
    const b=await call('mjpeak')
    assert.equal(b.today,round)
    assert.equal(b.mine.rank,round===4?1:null)
    assert.equal(b.mine.prizeEligible,false)
    assert.equal((await peer.page.call('mjpeak')).rows.length,round===4?1:0)
    if(round<4){
      assert.equal(b.mine.rating,1000)
      assert.equal(room.peak.summary,undefined)
      if(round===3)await ready(db)
      room=(await call('mjnext',{round,id})).room
    }
  }
  const s=room.peak.summary
  assert.equal(s.references.length,4)
  const total=room.game.players[0].score
  const w=s.references.reduce((n,b)=>n+(b.score<total?1:b.score===total?0.5:0),0)
  assert.equal(s.wins,w)
  assert.equal(s.delta,[-2,1,3,5,6,8,10,13,15][w*2])
  assert.equal((await call('mjpeak')).mine.rating,1000+s.delta)
  assert.deepEqual((await call('mjstate',{id})).room.peak.summary,s)
  const next=(await call('mjpeakstart',{...body,played:4})).room
  h.advance(day)
  const fresh=await call('mjpeak')
  assert.equal(fresh.today,0)
  assert.equal(fresh.mine.rating,1000+s.delta)
  assert.equal(fresh.active,false)
  await assert.rejects(call('mjstate',{id:next.id}))
  await assert.rejects(call('mjpeakstart',{...body,played:4}),/刷新/)
  assert.equal(db.prepare('select count(*) n from mahjong_peak_deductions').get().n,0)
})

import {compareGroup,dailySequence,referenceTotals} from '../server/peak-daily.mjs'
test('四档对照同分半胜，所有档位、全负与全正',()=>{
  for(let i=0;i<=8;i++){
    const scores=Array.from({length:4},(_,j)=>Math.sign(2*j+1-i)*100-500)
    assert.equal(compareGroup(-500,scores).delta,[-2,1,3,5,6,8,10,13,15][i])
  }
  assert.equal(compareGroup(0,[0,0,0,0]).delta,6)
  assert.throws(()=>compareGroup(0,[1,2,3]))
  for(let j=0;j<50;j++){
    const seq=dailySequence()
    assert.deepEqual([...seq].sort((a,b)=>a-b),Array.from({length:64},(_,i)=>i))
    for(let i=0;i<64;i+=4)assert.equal(new Set(seq.slice(i,i+4).map(n=>n>>2)).size,1)
  }
})

test('两人同组同席同墙，四档参考固定，无人在打也不扣分；同分并列封存，满 64 局拒绝再开',async t=>{
  const {h,db,call,body,peer,player}=await setup(t)
  const who=player.page.profile.id
  const {room}=await call('mjpeakstart',body)
  const seq=db.prepare('SELECT sequence FROM mahjong_peak_days WHERE person=?').get(who).sequence
  const pack=await ready(db)
  assert.equal(db.prepare('SELECT COUNT(*) n FROM mahjong_peak_groups').get().n,16)
  assert.deepEqual(JSON.parse(pack.totals),referenceTotals(JSON.parse(pack.deals)))
  db.prepare('INSERT INTO mahjong_peak_days(day,person,sequence) VALUES(?,?,?)').run(start,peer.page.profile.id,seq)
  const other=(await peer.page.call('mjpeakstart',body)).room
  assert.equal(other.game.wallProof.header.wallHash,room.game.wallProof.header.wallHash)
  assert.deepEqual(other.game.players[0].hand,room.game.players[0].hand)
  assert.equal(other.game.dealer,room.game.dealer)
  assert.equal(other.game.dealerMaCount,room.game.dealerMaCount)
  db.exec('UPDATE mahjong_peak_days SET played=64;UPDATE mahjong_peak_entries SET room=NULL,played=64,rating=1222')
  await assert.rejects(call('mjpeakstart',{...body,played:64}),/64/)
  assert.equal((await call('mjpeak')).today,64)
  h.advance(13*day)
  const b=await call('mjpeak')
  assert.deepEqual(b.rows.map(r=>r.rank),[1,1])
  assert.equal(b.mine.rating,1222)
  assert.equal(b.activity.dueAt,null)
  h.advance(day)
  // Only the previous (December) standings retain the old prize policy.
  await assert.rejects(call('mjpeak'),/更新小程序/)
  const after=await call('mjpeak',{rulesVersion:3})
  assert.equal(after.season,start+14*day)
  assert.equal(after.mine.rating,1000)
  assert.equal(after.mine.played,0)
  assert.equal(after.previousPrize,true)
  assert.equal(after.prize,undefined)
  assert.equal(after.previous[0].prizeEligible,true)
  assert.deepEqual(after.previous.map(r=>r.rank),[1,1])
  assert.equal(after.previous[0].rating,1222)
})

test('旧赛季保留原榜，取消旧计时，不发旧季奖金，不允许旧版单局开桌',async t=>{
  const {h,db,call,body}=await setup(t)
  db.prepare('INSERT INTO mahjong_peak_entries(season,person,name,played,rating,idleDue) VALUES(?,?,?,?,?,?)')
    .run(start-10*day,'old','旧榜首',44,1111,start-1000)
  await h.restart()
  const b=await call('mjpeak')
  assert.equal(b.previousPrize,false)
  assert.equal(b.previous[0].rating,1111)
  assert.equal(b.mine.rating,1000)
  assert.equal(b.rows.length,0)
  await assert.rejects(call('mjpeakstart',{...body,day:undefined}),/更新小程序/)
  assert.equal(db.prepare('SELECT count(*) n FROM mahjong_peak_deductions').get().n,0)
})

import {classic,terminator,currentTianjiang} from '../server/peak-bots.mjs'

test('新牌序只在同一难度内洗场，前四场初代、接着四场终结者、最后八场天降',()=>{
  for(let sample=0;sample<50;sample++){
    const seq=dailySequence()
    for(const [lo,hi] of [[0,16],[16,32],[32,64]])
      assert.deepEqual(seq.slice(lo,hi).sort((a,b)=>a-b),Array.from({length:hi-lo},(_,i)=>lo+i))
  }
})

// Simulate an existing daily order. The very same pack can still appear in
// different bands on migration day. A player's season count must not matter.
async function seedProgress(t,today){
  const ctx=await setup(t)
  const {db,body,player}=ctx,who=player.page.profile.id
  body.played=64+today
  db.prepare('INSERT INTO mahjong_peak_entries(season,person,name,played) VALUES(?,?,?,?)').run(start,who,'玩家',body.played)
  const seq=Array.from({length:64},(_,i)=>(i+64-today)%64)
  db.prepare('INSERT INTO mahjong_peak_days(day,person,sequence,played) VALUES(?,?,?,?)').run(start,who,JSON.stringify(seq),today)
  const deals=Array.from({length:4},(_,i)=>({ticket:'test-'+i,secret:String(i+1).repeat(64)}))
  db.prepare('INSERT INTO mahjong_peak_groups(day,idx,deals,totals) VALUES(?,0,?,?)')
    .run(start,JSON.stringify(deals),JSON.stringify([9001,9002,9003,9004]))
  return ctx
}
for(const [offset,version,name,next] of [[12,classic,'初代','终结者'],[16,terminator,'终结者','终结者'],
  [28,terminator,'终结者','天降'],[32,currentTianjiang,'天降','天降'],[60,currentTianjiang,'天降',null]]){
  test('每日第 '+(offset+1)+' 局开启四局，对手、重连、参考与下一档 '+name,async t=>{
    const {h,db,body,call}=await seedProgress(t,offset)
    const enter=()=>call('mjpeakstart',{...body,botVersion:'easy-v2',today:0})
    let {room}=await enter()
    assert.equal(room.peak.botVersion,version)
    assert.equal((await call('mjpeak')).opponent,name)
    const id=room.id
    for(let round=1;round<=4;round++){
      assert.equal(room.peak.botVersion,version)
      assert.deepEqual(room.game.names.slice(1),[2,3,4].map(n=>name+n))
      room=await playHand(h,call,room)
      if(round===1){
        await h.restart()
        assert.equal((await call('mjpeakstart',{...body,played:body.played+1})).room.id,id)
      }
      if(round===3&&version!==classic){
        for(let i=0;i<600&&!db.prepare('SELECT 1 FROM mahjong_peak_references WHERE opponent=?').get(version);i++)
          await new Promise(resolve=>setTimeout(resolve,50))
      }
      if(round<4)room=(await call('mjnext',{id,round})).room
    }
    const scores=room.peak.summary.references.map(r=>r.score)
    // Fixed walls above give [49,-4,-4,2] against classic if recomputed.
    // The stored classic sentinel must survive and the stronger tables
    // must use their own exact replay scores, including exchange decisions.
    const expected={[classic]:[9001,9002,9003,9004],[terminator]:[49,-4,-4,-178],[currentTianjiang]:[136,24,24,106]}
    assert.deepEqual(scores,expected[version])
    assert.equal((await call('mjpeak')).opponent,next)
    assert.equal(db.prepare('SELECT totals FROM mahjong_peak_groups').get().totals,'[9001,9002,9003,9004]')
    h.advance(day)
    const fresh=await call('mjpeak')
    assert.equal(fresh.today,0)
    assert.equal(fresh.opponent,'初代')
    assert.equal(fresh.transitionDay,false)
  })
}

test('升级前已开场不改对手，午夜前心跳取整到零点也要清场',async t=>{
  const {h,db,body,call}=await seedProgress(t,16)
  const {room}=await call('mjpeakstart',body)
  db.prepare("UPDATE mahjong_rooms SET data=json_set(data,'$.peak.botVersion',?) WHERE id=?").run(classic,room.id)
  await h.restart()
  const resumed=(await call('mjpeakstart',body)).room
  assert.equal(resumed.peak.botVersion,classic)
  assert.equal((await call('mjpeak')).opponent,'初代')
  await playHand(h,call,resumed)
  const second=(await call('mjnext',{id:room.id,round:1})).room
  assert.equal(second.peak.botVersion,classic)
  db.prepare('UPDATE mahjong_rooms SET updated=? WHERE id=?').run(start+day,room.id)
  h.advance(day)
  const next=await call('mjpeak')
  assert.equal(next.active,false)
  assert.equal(next.today,0)
  assert.equal(next.opponent,'初代')
})

test('赛季累计四局公开排名，十局定段，二十局才有奖金资格，换日保留',async t=>{
  const {h,db,call,peer,player}=await setup(t)
  const id=player.page.profile.id
  const insert=db.prepare('INSERT INTO mahjong_peak_entries(season,person,name,played,rating) VALUES(?,?,?,?,?)')
  insert.run(start,'other','牌友',20,1050)
  insert.run(start,id,'我',3,1060)
  const update=db.prepare('UPDATE mahjong_peak_entries SET played=? WHERE season=? AND person=?')
  for(const n of [3,4,9,10,19,20]){
    update.run(n,start,id)
    const b=await call('mjpeak')
    assert.deepEqual([b.official,b.qualify,b.prizeMinimum],[4,10,20])
    assert.equal(b.mine.rank,n<4?null:1)
    assert.equal(b.mine.provisionalRank,null)
    assert.equal(b.mine.prizeEligible,n>=20)
    assert.equal(b.mine.tier==='定位中',n<10)
    const publicBoard=await peer.page.call('mjpeak')
    assert.deepEqual(publicBoard.rows.map(r=>[r.name,r.rank,r.prizeEligible]),n<4?
      [['牌友',1,true]]:[['我',1,n>=20],['牌友',2,true]])
    if(n===4)h.advance(day)
  }
  const b=await call('mjpeak')
  assert.equal(b.today,0)
  assert.equal(b.mine.rank,1)
  assert.equal(b.mine.prizeEligible,true)
})

test('上季排行保留四局上榜名次和各自资格，旧赛季名单不追溯变更',async t=>{
  const {h,db,call}=await setup(t)
  const add=db.prepare('INSERT INTO mahjong_peak_entries(season,person,name,played,rating) VALUES(?,?,?,?,?)')
  for(const season of [start-10*day,start]){
    for(const [name,n,score] of [['A',3,1200],['B',4,1150],['C',19,1100],['D',20,1100],['E',24,1100],['F',30,1030]])
      add.run(season,name,name,n,score)
  }
  const old=await call('mjpeak')
  assert.equal(old.previousPrize,false)
  assert.deepEqual(old.previous.map(r=>r.name),['D','E','F'])
  assert.deepEqual(old.rows.map(r=>r.rank),[1,2,2,2,5])
  h.advance(14*day)
  const b=await call('mjpeak',{rulesVersion:3})
  assert.equal(b.previousPrize,true)
  assert.deepEqual(b.previous.map(r=>[r.name,r.rank,r.prizeEligible]),[
    ['B',1,false],['C',2,false],['D',2,true],['E',2,true],['F',5,true]])
  assert.equal(b.mine.prizeEligible,false)
  assert.equal(b.mine.rank,null)
})

test('12月23日北京时间零点统一启用，每日按场次折算涨跌，不能提前或跨档',async t=>{
  const {h,db,call,player}=await setup(t)
  const who=player.page.profile.id
  const seq=JSON.stringify(Array.from({length:64},(_,i)=>i))
  const put=db.prepare('INSERT INTO mahjong_peak_days(day,person,sequence,played) VALUES(?,?,?,?) ON CONFLICT(day,person) DO UPDATE SET played=excluded.played')
  h.advance(day-1001)
  for(const n of [0,15,16,31,32,63]){
    put.run(start,who,seq,n)
    const b=await call('mjpeak')
    assert.equal(b.day,start)
    assert.equal(b.weightPercent,100)
  }
  h.advance(1)
  for(const [n,pct] of [[0,100],[15,100],[16,50],[31,50],[32,25],[63,25],[64,null]]){
    put.run(start+day,who,seq,n)
    const b=await call('mjpeak')
    assert.equal(b.day,start+day)
    assert.equal(b.weightPercent,pct)
  }
  h.advance(day)
  assert.equal((await call('mjpeak')).weightPercent,100)
})

test('四局先算同牌基础分再乘权重，分档固定到每场最后一局，重启与换日保留小数',async t=>{
  const {h,db,call,body,player}=await setup(t)
  h.advance(day)
  const who=player.page.profile.id, tomorrow=start+day
  const seq=JSON.stringify(Array.from({length:64},(_,i)=>i))
  db.prepare('INSERT INTO mahjong_peak_entries(season,person,name,played,rating,best) VALUES(?,?,?,?,?,?)')
    .run(start,who,'玩家',64+12,1000,1000)
  db.prepare('INSERT INTO mahjong_peak_days(day,person,sequence,played) VALUES(?,?,?,?)').run(tomorrow,who,seq,12)
  let rating=1000
  for(const [offset,pct,raw] of [[12,100,15],[16,50,-2],[28,50,15],[32,25,-2],[60,25,15]]){
    db.prepare('UPDATE mahjong_peak_entries SET played=? WHERE person=?').run(64+offset,who)
    db.prepare('UPDATE mahjong_peak_days SET played=? WHERE person=?').run(offset,who)
    const deals=Array.from({length:4},(_,i)=>({ticket:'w-'+offset+'-'+i,secret:String(i+1).repeat(64)}))
    const totals=JSON.stringify(Array(4).fill(raw>0?-1000000:1000000))
    db.prepare('INSERT INTO mahjong_peak_groups(day,idx,deals,totals) VALUES(?,?,?,?)').run(tomorrow,offset/4,JSON.stringify(deals),totals)
    if(offset>=16)db.prepare('INSERT INTO mahjong_peak_references VALUES(?,?,?,?)').run(tomorrow,offset/4,offset<32?terminator:currentTianjiang,totals)
    let {room}=await call('mjpeakstart',{...body,played:64+offset,day:tomorrow,today:0,weightPercent:100})
    const id=room.id
    for(let round=1;round<=4;round++){
      room=await playHand(h,call,room)
      if(round<4){
        assert.equal(room.peak.result.delta,0)
        assert.equal((await call('mjpeak')).mine.rating,rating)
        room=(await call('mjnext',{id,round})).room
      }
    }
    const delta=raw*pct/100
    rating+=delta
    for(const item of [room.peak.result,room.peak.summary]){
      assert.deepEqual([item.rawDelta,item.weightPercent,item.delta],[raw,pct,delta])
    }
    assert.equal((await call('mjstate',{id})).room.peak.summary.delta,delta)
    await h.restart()
    const b=await call('mjpeak')
    assert.deepEqual([b.mine.rating,b.rows[0].rating,b.last.delta,b.last.weightPercent],[rating,rating,delta,pct])
  }
  assert.equal(rating,1024.75)
  h.advance(day)
  const b=await call('mjpeak')
  assert.deepEqual([b.mine.best,b.mine.rating,b.today,b.weightPercent],[rating,rating,0,100])
})

import {weightedGroup} from '../server/peak-daily.mjs'
test('上线当天全部原分，次日起九档按每日局号折算，跨赛季继续生效',()=>{
  const raw=[-2,1,3,5,6,8,10,13,15]
  for(const n of [0,1,14,15]){
    for(let i=0;i<64;i++){
      const pct=n===0||i<16?100:i<32?50:25
      for(let j=0;j<9;j++){
        const result=weightedGroup(start+n*day,i,j-1,[0,2,4,6])
        assert.equal(result.delta,raw[j]*pct/100)
        assert.equal(result.wins,j/2)
        if(n===0)assert.deepEqual(result,compareGroup(j-1,[0,2,4,6]))
      }
    }
  }
})
