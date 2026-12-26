import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {localTable} from './local-room.mjs'
import game from '../miniprogram/mahjong/engine/table.js'
import audit from '../miniprogram/mahjong/fair/verify.js'
import announcement from '../miniprogram/weekend-notice.js'

const hour = 3600000
const friday = Date.UTC(2026,0,2,10)
const featured = Date.UTC(2026,11,18,10)
function seedDeals(db,startsAt,count) {
  const deals=Array.from({length:count},(_,i)=>({ticket:'test'+i,secret:i.toString(16).padStart(64,'0')}))
  db.prepare('INSERT INTO mahjong_weekend_deals VALUES(?,?)').run(startsAt,JSON.stringify(deals))
}
async function event(t,startsAt=friday) {
  let file
  const h = await localTable(t, path => { file=path })
  const db = new DatabaseSync(file)
  t.after(()=>db.close())
  h.advance(startsAt-friday)
  const players = [h.device(),h.device()]
  await Promise.all(players.map(d=>d.boot()))
  const [call,other] = players.map(d=>(action,body)=>d.page.call(action,body))
  const start = (roundLimit=8,played=0) => call('mjweekendstart',{startsAt,roundLimit,played})
  return {h,db,call,other,start}
}

test('周末赛按北京时间开关，微信身份限一次，关赛后仅完赛者争冠',async t=>{
  const {h,db,call,other,start}=await event(t)
  h.advance(24*hour-1)
  assert.equal((await call('mjweekend')).open,false)
  await assert.rejects(start(),/未开放/)
  h.advance(1)
  const live=await call('mjweekend')
  assert.equal(live.startsAt,friday)
  assert.equal(live.total,48)
  assert.equal(live.open,true)
  const guest=h.device()
  await guest.boot()
  db.prepare('DELETE FROM wechat_accounts WHERE person=?').run(guest.page.profile.id)
  assert.equal((await h.post('mjweekend',{},guest.page.profile.token)).status,403)
  assert.equal((await h.post('mjweekendstart',{startsAt:friday,roundLimit:8,played:0},guest.page.profile.token)).status,403)
  await assert.rejects(start(4),/局数/)
  const {room}=await start(16)
  assert.equal((await start()).room.id,room.id)
  assert.equal(room.roundLimit,16)
  assert.equal(room.drawConsent,null)
  assert.equal(room.game.wallProof.secret,undefined)
  assert.equal(room.game.players.filter(p=>p.hand).length,1)
  await assert.rejects(other('mjstate',{id:room.id}),e=>e.status===403)
  await assert.rejects(other('mjwatchfind',{id:room.id}),/观战/)
  for(const action of ['mjdrawrequest','mjprivatedraw','mjrematch','mjwalloffer'])
    await assert.rejects(call(action,{id:room.id}),/周末/)
  await call('mjleave',{id:room.id})
  h.advance(2*hour)
  await h.restart()
  assert.deepEqual((await start()).room.game,room.game)
  assert.equal((await call('mjcurrent')).room,null)
  await other('mjweekendstart',{startsAt:friday,roundLimit:8,played:0})
  const entries=db.prepare('SELECT * FROM mahjong_weekend_entries').all()
  assert.equal(entries.length,2)
  assert.notEqual(entries[0].sequence,entries[1].sequence)
  for(const entry of entries)
    assert.deepEqual(JSON.parse(entry.sequence).sort((a,b)=>a-b),Array.from({length:48},(_,i)=>i))
  db.prepare('UPDATE mahjong_weekend_entries SET played=48, score=-5 WHERE room=?').run(room.id)
  h.advance(52*hour-1)
  const board=await other('mjweekend')
  assert.equal(board.open,true)
  assert.deepEqual(board.rows.map(r=>r.score),[0,-5])
  assert.ok(board.rows.every(r=>!r.champion && !r.person && !r.sequence && !r.room))
  h.advance(1)
  const final=await call('mjweekend')
  assert.equal(final.open,false)
  assert.deepEqual(final.rows.map(r=>[r.rank,r.champion]),[[1,true],[null,false]])
  await assert.rejects(start(),/未开放/)
  await assert.rejects(call('mjstate',{id:room.id}))
  h.advance(114*hour)
  assert.deepEqual((await call('mjweekend')).rows,[])
  await assert.rejects(start(),/未开放/)
})

test('周末赛通过真实行牌结算，下一局固定庄码，退桌和重复请求不改分',async t=>{
  const {h,call,other,start}=await event(t)
  h.advance(24*hour)
  let {room}=await start()
  const {id}=room
  room=await play(h,call,room)
  const score=room.game.players[0].score
  await call('mjvoice',{id,speaker:'dylan'})
  const result=await other('mjweekend')
  assert.deepEqual(result.rows.map(r=>[r.played,r.score,r.rank]),[[1,score,1]])
  const next=(await call('mjnext',{id,round:1})).room
  assert.equal(next.game.round,2)
  assert.equal(next.game.dealerMaCount,20)
  assert.equal(next.game.openingScores[0],score)
  await assert.rejects(call('mjnext',{id,round:1}))
  assert.equal((await call('mjweekend')).rows[0].played,1)
})

async function exchange(call,room,quickExchange) {
  const {id}=room, hand=room.game.players[0].hand
  const indices=[]
  for(const tile of game.suggestExchange(hand))
    indices.push(hand.findIndex((v,i)=>v===tile && !indices.includes(i)))
  return (await call('mjexchange',{id,round:room.game.round,indices,quickExchange})).room
}

async function play(h,call,room) {
  const {id}=room
  room=await exchange(call,room)
  for(let i=0;i<450 && room.game.phase!=='ended';i++){
    h.advance(5000)
    const g=room.game, version=room.version
    if(g.actor!==0) room=(await call('mjstate',{id})).room
    else if(g.phase==='turn')
      room=(await call('mjturn',{id,version,kind:'discard',index:g.players[0].hand.length-1,discardSource:'fold'})).room
    else room=(await call('mjrespond',{id,version,kind:'pass',passWin:true})).room
  }
  assert.equal(room.game.phase,'ended')
  return room
}

function prepareFinish(db,entries,total) {
  const order=db.prepare('SELECT sequence FROM mahjong_weekend_entries WHERE room=?').get(entries[0].room.id).sequence
  db.prepare('UPDATE mahjong_weekend_entries SET sequence=?,played=?,target=?').run(order,total-1,total)
  for(const {room} of entries){
    const r=JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(room.id).data)
    r.weekend.offset=total-r.roundLimit
    r.game.round=r.roundLimit-1
    r.game.phase='ended'
    db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify(r),room.id)
  }
}

test('相同牌跨场次保持起手、庄位与骰子，同分由先完赛者获胜',async t=>{
  const {h,db,call,other,start}=await event(t)
  h.advance(24*hour)
  const first=await start()
  const second=await other('mjweekendstart',{startsAt:friday,roundLimit:16,played:0})
  prepareFinish(db,[first,second],48)
  const results=[]
  for(const [player,{room}] of [[other,second],[call,first]]){
    const last=(await player('mjnext',{id:room.id,round:room.roundLimit-1})).room
    const final=await play(h,player,last)
    assert.equal(final.game.matchFinished,true)
    assert.equal(final.rematch,undefined)
    assert.equal(final.weekend.bonus,undefined)
    results.push([last.game.players[0].hand,last.game.wallProof.header.wallHash,last.game.dealer,
      final.game.dice,final.game.players[0].score])
  }
  assert.deepEqual(results[0],results[1])
  assert.ok((await call('mjweekend')).rows.every(row=>row.score===results[0][4]))
  await assert.rejects(start(),/已完赛/)
  h.advance(54*hour)
  assert.deepEqual((await other('mjweekend')).rows.map(r=>[r.mine,r.champion,r.rank]),[[true,true,1],[false,false,2]])
})

for (const day of [11,18]) {
  test(`12 月 ${day} 日周末赛按开赛日启用出牌超时扣分，重连保留、逐局重置`,async t=>{
    const startsAt=Date.UTC(2026,11,day,10)
    const timed=day===18
    const {h,db,call,other,start}=await event(t,startsAt)
    h.advance(24*hour)
    const deal={ticket:'test',secret:'0'.repeat(64)}
    db.prepare('INSERT INTO mahjong_weekend_deals VALUES(?,?)').run(startsAt,JSON.stringify(Array(timed?64:48).fill(deal)))
    assert.equal((await call('mjweekend')).timed,timed)
    let {room}=await start()
    const {id}=room
    h.advance(30000)
    room=await exchange(call,room,timed)
    assert.equal(room.game.actor,0)
    assert.equal(room.turnRemainingMs,timed?12000:14900)
    const lateBy=[0,1,1,30000,1,1,1,1]
    const penalties=[0,0,0,1,3,7,13,19]
    let turns=0
    for(let i=0;i<450 && room.game.phase!=='ended';i++){
      const g=room.game, version=room.version
      if(g.actor!==0) {
        h.advance(1000)
        room=(await call('mjstate',{id})).room
      } else if(g.phase==='turn') {
        // First move on the exact deadline, seven late moves, then normal speed.
        h.advance(room.turnRemainingMs+(lateBy[turns] ?? 0))
        const move={id,version,kind:'discard',index:g.players[0].hand.length-1}
        if(turns===3) {
          await assert.rejects(call('mjturn',{...move,index:-1}))
          await h.restart()
          assert.deepEqual((await start()).room.weekend,room.weekend)
        }
        room=(await call('mjturn',move)).room
        if(turns===3) await assert.rejects(call('mjturn',move))
        turns++
      } else {
        h.advance(15000)
        room=(await call('mjrespond',{id,version,kind:'pass',passWin:true})).room
      }
      const count=Math.min(7,turns-1)
      if(timed) {
        assert.equal(room.weekend.timeouts,count)
        assert.equal(room.weekend.penalty,penalties[count])
      } else assert.equal(room.weekend.timeouts,undefined)
    }
    assert.equal(room.game.phase,'ended')
    assert.ok(turns>=8)
    const raw=room.game.players[0].score
    const deduction=timed ? 19 : 0
    await call('mjstate',{id})
    const record=db.prepare('SELECT net,timeouts,penalty FROM mahjong_weekend_records').get()
    if (timed) {
      assert.deepEqual([record.net,record.timeouts,record.penalty],[raw-deduction,7,deduction])
    } else {
      assert.equal(record,undefined)
      assert.ok(room.game.wallProof.moves.length)
    }
    const [row]=(await other('mjweekend')).rows
    assert.deepEqual([row.played,row.score,row.penalty],[1,raw-deduction,deduction])
    if(timed) assert.equal(room.weekend.net,raw-deduction)
    const next=(await call('mjnext',{id,round:1})).room
    assert.equal(next.game.openingScores[0],raw)
    assert.equal(next.weekend.timeouts,timed ? 0 : undefined)
    assert.equal(next.weekend.penalty,timed ? 0 : undefined)
    assert.equal(next.weekend.net,undefined)
  })
}

test('周末赛赛中封存，截止且清理房间后仅本人可逐步回放',async t=>{
  const startsAt=Date.UTC(2026,11,18,10)
  const {h,db,call,other,start}=await event(t,startsAt)
  seedDeals(db,startsAt,64)
  h.advance(24*hour)
  const {room:first}=await start()
  const {id}=first
  const final=await play(h,call,first)
  assert.equal(final.replayAvailable,false)
  const history=player=>player('mjcupreplays',{mode:'weekend'})
  const playSaved=(player,extra={})=>player('mjweekendreplay',{event:startsAt,round:1,...extra})
  assert.deepEqual((await history(call)).items,[])
  await assert.rejects(playSaved(call),e=>e.status===403)
  await assert.rejects(playSaved(other),e=>e.status===403)
  const {header,index}=final.game.wallProof
  assert.deepEqual(final.game.wallProof,{header,index})
  assert.deepEqual((await call('mjstate',{id})).room.game.wallProof,{header,index})
  for (const player of [call,other]) {
    await assert.rejects(player('mjreplay',{id,round:1}),e=>e.status===404)
    await assert.rejects(player('mjmatchrounds',{id}),e=>e.status===404)
    await assert.rejects(player('mjwatchfind',{id}),e=>e.status===403)
    for (const action of ['mjreplays','mjmatches'])
      assert.deepEqual((await player(action,{byRound:true})).items,[])
  }
  await call('mjnext',{id,round:1})
  h.advance(54*hour)
  await assert.rejects(call('mjstate',{id}))
  await h.restart()
  assert.equal(db.prepare('SELECT id FROM mahjong_rooms WHERE id=?').get(id),undefined)
  const records=db.prepare('SELECT * FROM mahjong_weekend_records').all()
  assert.equal(records.length,1)
  const [record]=records
  const entry=db.prepare('SELECT * FROM mahjong_weekend_entries').get()
  assert.deepEqual([record.event,record.person,record.played,record.net],[startsAt,entry.person,1,entry.score])
  const saved=JSON.parse(record.game)
  assert.deepEqual(saved.wallAudit.header,header)
  assert.equal(final.game.ownDiscards,undefined)
  assert.ok(saved.ownDiscards.length>0)
  for(const {source,tile,moveIndex} of saved.ownDiscards){
    assert.equal(source,'fold')
    assert.deepEqual(saved.wallAudit.moves[moveIndex],['takeTurn',{kind:'discard',tile}])
  }
  const proof={...saved.wallAudit,index}
  const seen={seat:0,opened:true,high:index,lock:audit.fingerprint(header),
    observed:{0:audit.stateDigest(first.game,0,false),[index]:audit.stateDigest(final.game,0,false)}}
  assert.equal(audit.verify(seen,{...final.game,wallProof:proof}),2)
  const [item]=(await history(call)).items
  assert.equal(item.event,startsAt)
  assert.deepEqual(item.rounds,[1])
  assert.deepEqual((await history(other)).items,[])
  await assert.rejects(playSaved(other,{person:record.person}),e=>e.status===404)
  await assert.rejects(playSaved(call,{round:2}),e=>e.status===404)
  const {frames}=await playSaved(call)
  assert.equal(frames.length,index+1)
  assert.ok(frames.every(f=>!f.wallProof && !f.wallAudit && !f.wallKey && !f.wall))
  assert.deepEqual(frames[0].players[0].hand,first.game.players[0].hand)
  assert.deepEqual(frames[1].received,final.game.received)
  assert.notDeepEqual(frames[0].players[0].river,frames.at(-1).players[0].river)
  assert.equal(frames.filter(f=>f.ownDiscard).length,saved.ownDiscards.length)
  assert.equal(audit.stateDigest(frames.at(-1),0,false),audit.stateDigest(final.game,0,false))
  h.advance(7*24*hour)
  assert.deepEqual((await history(call)).items[0].rounds,[1])
  assert.equal((await playSaved(call)).frames.length,frames.length)
})

for (const [day,total] of [[18,64],[25,72]]) test(`12 月 ${day} 日只用预设的 ${total} 副牌，打完 48 局可继续，未满 ${total} 局无最终名次`,async t=>{
  const startsAt=Date.UTC(2026,11,day,10)
  const {h,db,call,start}=await event(t,startsAt)
  h.advance(24*hour)
  const live=await call('mjweekend')
  assert.deepEqual([live.startsAt,live.endsAt,live.total,live.preselected,live.timed],[startsAt,startsAt+(day===25?48:54)*hour,total,true,true])
  await assert.rejects(start(),/用牌/)
  seedDeals(db,startsAt,48)
  await assert.rejects(start(),/用牌/)
  db.prepare('DELETE FROM mahjong_weekend_deals WHERE event=?').run(startsAt)
  seedDeals(db,startsAt,total)
  const first=await start()
  const {id}=first.room
  const entry=db.prepare('SELECT sequence FROM mahjong_weekend_entries').get()
  assert.deepEqual(JSON.parse(entry.sequence).sort((a,b)=>a-b),Array.from({length:total},(_,i)=>i))
  prepareFinish(db,[first],48)
  const last=await play(h,call,(await call('mjnext',{id,round:7})).room)
  assert.equal(last.weekend.finishOrder,undefined)
  assert.equal(last.weekend.bonus,undefined)
  const next=await start(16,48)
  assert.equal(next.room.weekend.total,total)
  assert.equal(next.room.weekend.offset,48)
  h.advance(54*hour)
  assert.equal((await call('mjweekend')).rows[0].rank,null)
  h.advance(114*hour)
  const nextWeek=await call('mjweekend')
  assert.equal(nextWeek.startsAt,startsAt+168*hour)
  assert.deepEqual([nextWeek.total,nextWeek.preselected],day===18?[72,true]:[48,false])
})

for (const [day,total] of [[18,64],[25,72]]) test(`12 月 ${day} 日周末赛按第 ${total} 局结算顺序一次性奖励前三位，技术加扣分共同决定冠军`,async t=>{
  const startsAt=Date.UTC(2026,11,day,10)
  const {h,db,call,other}=await event(t,startsAt)
  seedDeals(db,startsAt,total)
  h.advance(24*hour)
  const players=[other,call]
  for(let i=0;i<2;i++){
    const d=h.device()
    await d.boot()
    players.push((action,body)=>d.page.call(action,body))
  }
  const entries=[]
  for(const player of players)
    entries.push(await player('mjweekendstart',{startsAt,roundLimit:8,played:0}))
  prepareFinish(db,entries,total)
  // The fastest player already lost 19 points in earlier hands.
  db.prepare('UPDATE mahjong_weekend_entries SET score=-19,penalty=19 WHERE room=?').run(entries[0].room.id)
  const awards=[20,16,12,0]
  let raw
  for(const [i,player] of players.entries()){
    const {id}=entries[i].room
    const last=(await player('mjnext',{id,round:7})).room
    assert.equal(last.weekend.bonus,undefined)
    const final=await play(h,player,last)
    raw=final.game.players[0].score
    assert.equal(final.weekend.finishOrder,i+1)
    assert.equal(final.weekend.bonus,awards[i])
    assert.equal(final.weekend.net,raw+awards[i])
    await player('mjstate',{id})
    await assert.rejects(player('mjnext',{id,round:7}))
  }
  await h.restart()
  const records=db.prepare('SELECT played,bonus,net FROM mahjong_weekend_records ORDER BY bonus DESC').all()
  assert.deepEqual(records.map(r=>[r.played,r.bonus,r.net]),awards.map(b=>[total,b,raw+b]))
  const live=await call('mjweekend')
  assert.deepEqual(live.rows.map(r=>r.technical),[16,12,1,0])
  assert.deepEqual(live.rows.map(r=>r.score),[raw+16,raw+12,raw+1,raw])
  h.advance(54*hour)
  const final=await call('mjweekend')
  assert.ok(final.rows[0].mine && final.rows[0].champion)
  assert.deepEqual(final.rows.map(r=>r.score),live.rows.map(r=>r.score))
})

test('本期预选牌提前就绪，周五北京时间 18:00 才能开桌，周日 24:00 停止开桌',async t=>{
  const {h,db,call,start,other}=await event(t,featured)
  seedDeals(db,featured,64)
  h.advance(24*hour-1)
  const closed=await call('mjweekend')
  assert.equal(closed.open,false)
  assert.equal(closed.startsAt+7*24*hour,featured)
  assert.equal(announcement.showInLobby(featured-1),true)
  assert.equal(announcement.showInLobby(featured),false)
  await assert.rejects(start(),e=>e.status===409 && /未开放/.test(e.message))
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM mahjong_weekend_entries').get().n,0)
  h.advance(1)
  const live=await call('mjweekend')
  assert.deepEqual([live.open,live.startsAt,live.endsAt,live.total,live.preselected,live.timed],
    [true,featured,Date.UTC(2026,11,20,16),64,true,true])
  for (const [field,value] of Object.entries(announcement.notice)) assert.equal(live[field],value,field)
  assert.equal((await start(8)).room.weekend.startsAt,featured)
  assert.equal((await other('mjweekendstart',{startsAt:featured,played:0,roundLimit:16})).room.roundLimit,16)
  h.advance(54*hour)
  assert.equal((await call('mjweekend')).open,false)
  await assert.rejects(start(),e=>e.status===409)
})

test('第三期北京时间 17:59:59.999 仍封存，18:00 关桌并开放本人回放',async t=>{
  const startsAt=Date.UTC(2026,11,25,10)
  const {h,db,call,start,other}=await event(t,startsAt)
  seedDeals(db,startsAt,72)
  h.advance(24*hour)
  const {room}=await start()
  let elapsed=0
  await play({advance(ms){elapsed+=ms;h.advance(ms)}},call,room)
  const replay=player=>player('mjweekendreplay',{event:startsAt,round:1})
  const history=()=>call('mjcupreplays',{mode:'weekend'})
  h.advance(48*hour-elapsed-1)
  assert.equal((await call('mjweekend')).open,true)
  await assert.rejects(replay(call),e=>e.status===403)
  assert.deepEqual((await history()).items,[])
  const next=await call('mjnext',{id:room.id,round:1})
  assert.equal(next.room.weekend.endsAt,Date.UTC(2026,11,27,10))
  h.advance(1)
  const final=await call('mjweekend')
  assert.equal(final.open,false)
  assert.equal(final.rows[0].rank,null)
  await assert.rejects(start(8,1),e=>e.status===409)
  await assert.rejects(call('mjstate',{id:room.id}))
  assert.equal(db.prepare('SELECT room FROM mahjong_weekend_entries').get().room,null)
  assert.deepEqual((await history()).items[0].rounds,[1])
  await replay(call)
  await assert.rejects(replay(other),e=>e.status===404)
})

test('第三期拒收旧牌组，64 局不结算，剩下 8 局可续打且不可超开',async t=>{
  const startsAt=Date.UTC(2026,11,25,10)
  const {h,db,call,start}=await event(t,startsAt)
  h.advance(24*hour)
  seedDeals(db,startsAt,64)
  await assert.rejects(start(),e=>e.status===503)
  db.prepare('DELETE FROM mahjong_weekend_deals WHERE event=?').run(startsAt)
  seedDeals(db,startsAt,72)
  const first=await start(16)
  const {id}=first.room
  prepareFinish(db,[first],64)
  const last=await play(h,call,(await call('mjnext',{id,round:15})).room)
  assert.equal(last.weekend.finishOrder,undefined)
  assert.equal(last.weekend.bonus,undefined)
  assert.equal((await call('mjweekend')).played,64)
  await assert.rejects(start(16,64),/局数/)
  const next=await start(8,64)
  assert.equal(next.room.weekend.offset,64)
  assert.equal(next.room.roundLimit,8)
  assert.equal((await start(8,64)).room.id,next.room.id)
  h.advance(48*hour)
  assert.equal((await call('mjweekend')).rows[0].rank,null)
})
