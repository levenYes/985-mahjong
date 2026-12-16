import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import game from '../miniprogram/mahjong/engine/table.js'
import audit from '../miniprogram/mahjong/fair/verify.js'
import {localTable} from './local-room.mjs'

function indices(hand) {
  const result=[]
  for(const tile of game.suggestExchange(hand))
    result.push(hand.findIndex((t,i)=>t===tile && !result.includes(i)))
  return result
}
for (const humans of [1,2,3,4]) test(humans+' 个独立微信身份按一位房号同桌，换牌、出牌和重进房间',async t=>{
  const h=await localTable(t)
  const clients=Array.from({length:humans+1},()=>h.device())
  await Promise.all(clients.map(c=>c.boot()))
  const call=(i,action,body)=>clients[i].page.call(action,body)
  const {room:lobby}=await call(0,'mjcreate')
  const {id,number}=lobby
  assert.match(number,/^[1-9]$/)
  const ledger=await call(0,'create',{key:'mahjong-room-score-overlap'})
  assert.notEqual(ledger.number,number)
  assert.equal((await h.post('mjstate',{id})).status,401)
  await assert.rejects(call(humans,'mjstate',{id}),e=>e.status===403)
  await Promise.all(clients.slice(1,humans).map(c=>c.page.call('mjjoin',{number})))
  if(humans===4) await assert.rejects(call(4,'mjjoin',{number}),/已满/)
  const current=async i=>(await call(i,'mjstate',{id})).room
  const ready=await current(0)
  assert.equal(ready.seats.filter(s=>s.name).length,humans)
  if(humans>1) await assert.rejects(call(1,'mjstart',{id,version:ready.version}),e=>e.status===403)
  assert.equal(ready.selfReady,false)
  assert.equal(ready.allReady,false)
  await assert.rejects(call(0,'mjstart',{id,version:ready.version}),/准备/)
  await assert.rejects(call(humans,'mjready',{id}),e=>e.status===403)
  const hostReady=(await call(0,'mjready',{id})).room
  assert.equal(hostReady.seats[0].ready,true)
  const repeated=(await call(0,'mjready',{id})).room
  assert.equal(repeated.version,hostReady.version)
  if(humans>1) {
    assert.equal(hostReady.allReady,false)
    await assert.rejects(call(0,'mjstart',{id,version:hostReady.version}),/准备/)
    await Promise.all(clients.slice(1,humans).map(c=>c.page.call('mjready',{id})))
  }
  const prepared=await current(0)
  assert.equal(prepared.allReady,true)
  assert.equal(prepared.seats.filter(s=>s.ready).length,humans)
  await call(0,'mjstart',{id,version:prepared.version})
  await assert.rejects(call(0,'mjready',{id}),e=>e.status===409)
  await assert.rejects(call(humans,'mjjoin',{number}),/已开局|已经开局/)
  const views=await Promise.all(Array.from({length:humans},(_,i)=>current(i)))
  for(const {game:g} of views){
    assert.equal(g.dealerMaCount,20)
    assert.ok(g.players[0].hand.length>=13)
    assert.ok(!('wall' in g) && !('receivedBySeat' in g))
    assert.ok(g.players.slice(1).every(p=>!('hand' in p) && p.handCount>=13))
  }
  const submit=(r,i)=>call(i,'mjexchange',{id,round:1,indices:indices(r.game.players[0].hand)})
  await submit(views[0],0)
  for(let i=1;i<humans;i++) {
    const other=(await current(i)).game
    assert.equal(other.exchangeSelection,null)
    assert.deepEqual(other.players.map(p=>p.progress),other.players.map((_,rel)=>{
      const seat=(other.viewSeat+rel)%4
      return seat===0?'chosen':seat<humans?'choosing':'auto'
    }))
  }
  await Promise.all(views.slice(1).map((r,i)=>submit(r,i+1)))
  await h.restart()
  const samePhone=h.device(clients[0].storage)
  await samePhone.boot()
  assert.equal((await samePhone.page.call('mjcurrent')).room.id,id)
  const own=await current(0)
  assert.ok(own.game.players.every(p=>p.progress===undefined))
  assert.equal(own.game.marks.length,3)
  assert.equal(own.game.received.length,3)
  assert.ok(!own.game.names.some(n=>!n))
  const discards=clients.map(()=>[])
  let played=0
  for(let i=0;i<350;i++){
    h.advance(3000)
    const state=await current(0), g=state.game
    if(g.phase==='ended'){
      assert.equal(g.players.reduce((sum,p)=>sum+p.score,0),0)
      assert.ok(g.results.every(w=>w.concealed.length>0))
      const history=await call(0,'mjreplays',{})
      assert.equal(history.items[0].id,id)
      const items=(await call(0,'mjreplay',{id,round:1})).frames
      assert.deepEqual(items.flatMap(f=>f.ownDiscard || []),discards[0])
      assert.ok(!JSON.stringify(g.wallProof).includes('discardSource'))
      assert.ok(items.every(frame=>frame.dealerMaCount===20))
      assert.equal(items[0].phase,'exchange')
      assert.equal(items.at(-1).phase,'ended')
      assert.deepEqual(items.at(-1).results,g.results)
      assert.ok(items.filter(frame=>frame.phase!=='ended').every(frame=>frame.players.every(p=>!('revealedHand' in p))))
      assert.ok(items.at(-1).players.every(p=>Array.isArray(p.revealedHand) && p.revealedHand.length===p.handCount))
      assert.deepEqual(items.at(-1).players.map(p=>p.revealedHand),g.players.map(p=>p.revealedHand))
      assert.ok(items.slice(0,-1).every(frame=>!frame.dealerMa))
      assert.deepEqual(items.at(-1).kongPayments,g.kongPayments)
      assert.deepEqual(items.at(-1).dealerMa,g.dealerMa)
      if (g.results.length) {
        assert.equal(g.dealerMa.cards.length,20)
        assert.equal(g.dealerMa.delta.reduce((a,b)=>a+b,0),0)
      } else assert.equal(g.dealerMa,null)
      assert.ok(items.every(frame=>frame.players.slice(1).every(p=>!('hand' in p))))
      await assert.rejects(call(humans,'mjreplay',{id,round:1}),e=>e.status===404)
      for(let viewer=0;viewer<humans;viewer++){
        const [match]=(await call(viewer,'mjmatches')).items
        assert.deepEqual(match.participants.map(p=>p.key),[0,1,2,3].map(relative=>{
          const seat=(viewer+relative)%4
          return state.seats[seat].playerId || 'bot:'+g.names[seat]
        }))
        assert.deepEqual(match.participants.map(p=>p.score),[0,1,2,3].map(i=>g.players[(viewer+i)%4].score))
      }
      const hands=audit.replayHands(items,id,1)
      assert.equal(hands.length,items.length)
      for(const [i,frame] of items.entries()){
        assert.deepEqual(hands[i].map(h=>h.length),frame.players.map(p=>p.handCount))
        assert.deepEqual(hands[i][0],frame.players[0].hand)
      }
      if(humans===4){
        const other=(await call(2,'mjreplay',{id,round:1})).frames
        assert.equal(other.length,items.length)
        assert.ok(other.every(frame=>frame.viewSeat===2))
        assert.deepEqual(other.flatMap(f=>f.ownDiscard || []),discards[2])
        const rotated=audit.replayHands(other,id,1)
        for(const [i,frame] of other.entries()){
          assert.deepEqual(hands[i][2],frame.players[0].hand)
          assert.deepEqual(rotated[i],[hands[i][2],hands[i][3],hands[i][0],hands[i][1]])
        }
        assert.deepEqual(other.at(-1).kongPayments,g.kongPayments.map(b=>({...b,to:(b.to+2)%4,payers:b.payers.map(i=>(i+2)%4)})))
        if(g.dealerMa){
          assert.deepEqual(other.at(-1).dealerMa.kongDelta,[2,3,0,1].map(i=>g.dealerMa.kongDelta[i]))
          assert.deepEqual(other.at(-1).dealerMa.cards,g.dealerMa.cards.map(c=>({...c,seat:(c.seat+2)%4})))
          assert.deepEqual(other.at(-1).dealerMa.delta,[2,3,0,1].map(i=>g.dealerMa.delta[i]))
        }
      }
      assert.deepEqual(state.nextReadySeats,[0,1,2,3].map(i=>i>=humans))
      assert.equal(state.nextReadyCount,4-humans)
      assert.equal(state.selfNextReady,false)
      const confirm = i => call(i,'mjnext',{id,round:g.round,version:state.version})
      if(humans>1) {
        await assert.rejects(call(0,'mjleave',{id}),e=>e.status===409)
        const first=(await confirm(0)).room
        assert.equal(first.game.phase,'ended')
        assert.equal(first.selfNextReady,true)
        assert.equal(first.nextReadyCount,5-humans)
        assert.equal((await confirm(0)).room.version,first.version)
        await h.restart()
        assert.equal((await current(0)).selfNextReady,true)
        assert.equal((await current(1)).selfNextReady,false)
        await Promise.all(Array.from({length:humans-2},(_,i)=>confirm(i+1)))
        const waiting=await current(humans-1)
        assert.deepEqual(waiting.game.players.map(p=>p.progress),waiting.game.players.map((_,rel)=>
          waiting.nextReadySeats[(waiting.game.viewSeat+rel)%4]?'ready':'unready'))
        assert.equal(waiting.game.round,1)
        assert.equal(waiting.nextReadyCount,3)
        assert.equal(waiting.nextReadySeats[waiting.seats.findIndex(s=>s.self)],false)
        assert.equal((await call(0,'mjreplay',{id,round:1})).frames.length,items.length)
        await assert.rejects(call(humans-1,'mjnext',{id,round:0,version:waiting.version}),e=>e.status===409)
      }
      await confirm(humans-1)
      const next=(await current(0)).game
      await assert.rejects(confirm(0),e=>e.status===409)
      assert.equal(next.dealerMaCount,next.dealer===g.dealer ? 22 : 20)
      assert.equal(next.round,2)
      assert.equal(next.phase,'exchange')
      break
    }
    if(!played) await assert.rejects(call(0,'mjreplay',{id,round:1}),e=>e.status===404)
    let seat=g.actor
    if(seat===null) {
      const views=await Promise.all(clients.slice(0,humans).map(c=>c.page.call('mjcurrent')))
      seat=views.findIndex(v=>v.room.game.actor===0)
    }
    if(seat<0 || seat>=humans) continue
    const r=await current(seat)
    assert.equal(r.game.actor,0)
    const responding=r.game.phase!=='turn'
    const action=responding?'mjrespond':'mjturn'
    const win=r.game.options.find(o=>o.kind==='win')
    const command={id,version:r.version,kind:win?'win':responding?'pass':'discard',index:r.game.players[0].hand.length-1}
    if(humans>1 && !played) await assert.rejects(call((seat+1)%humans,action,command),e=>e.status===403)
    if(command.kind==='discard') {
      const source=seat===0?'fold':'manual'
      command.discardSource=source
      discards[seat].push({source,tile:r.game.players[0].hand[command.index]})
    }
    const result=await call(seat,action,command)
    assert.equal(result.room.game.ownDiscard,undefined)
    await assert.rejects(call(seat,action,command),e=>e.status===409)
    played++
    if(humans!==1 && humans!==4 && played>=6) break
    assert.ok(i<349)
  }
  assert.ok(played>0)
  if(humans===1) {
    await call(0,'mjleave',{id})
    assert.equal((await call(0,'mjcurrent')).room,null)
  } else {
    const before=(await call(0,'mjcurrent')).room
    for (let i=0;i<humans;i++)
      await assert.rejects(call(i,'mjleave',{id}),e=>e.status===409 && /整场结束/.test(e.message))
    const after=(await samePhone.page.call('mjcurrent')).room
    assert.deepEqual(after,before)
    assert.equal(after.leaveLocked,true)
  }
  if(humans===1 || humans===4){
    await h.restart()
    assert.equal((await call(0,'mjreplay',{id,round:1})).frames.at(-1).phase,'ended')
  }
  if(humans>1) assert.equal((await current(0)).host,true)
})


test('新进房要准备，退出清除本人准备，重连保留，房主转移以在座真人为准',async t=>{
  const h=await localTable(t), host=h.device(), guest=h.device()
  await Promise.all([host.boot(),guest.boot()])
  const {room:{id,number}}=await host.page.call('mjcreate')
  const alone=(await host.page.call('mjready',{id})).room
  assert.equal(alone.allReady,true)
  const joined=(await guest.page.call('mjjoin',{number})).room
  assert.equal(joined.selfReady,false)
  assert.equal(joined.allReady,false)
  await assert.rejects(host.page.call('mjstart',{id,version:alone.version}),e=>e.status===409)
  await assert.rejects(host.page.call('mjstart',{id,version:joined.version}),/准备/)
  await guest.page.call('mjready',{id})
  await h.restart()
  assert.equal((await guest.page.call('mjcurrent')).room.selfReady,true)
  await guest.page.call('mjleave',{id})
  assert.equal((await host.page.call('mjstate',{id})).room.allReady,true)
  assert.equal((await guest.page.call('mjjoin',{number})).room.selfReady,false)
  await host.page.call('mjleave',{id})
  const successor=(await guest.page.call('mjstate',{id})).room
  assert.equal(successor.host,true)
  await assert.rejects(guest.page.call('mjstart',{id,version:successor.version}),/准备/)
})

test('开房局数固定，到局自动总结束，重进和回放保留四家总分',async t=>{
  const h=await localTable(t), me=h.device()
  await me.boot()
  const call=(a,b={})=>me.page.call(a,b)
  for (const invalid of [0,1,5,33,'8',null]) await assert.rejects(call('mjcreate',{roundLimit:invalid}),/局数/)
  for (const invalid of [-1, 137, 1.5, '6', null])
    await assert.rejects(call('mjcreate',{minDealerMa:invalid}),/码量/)
  for (const limit of [8,12,16,32]) {
    const {room}=await call('mjcreate',limit===8?{}:{roundLimit:limit})
    assert.equal(room.roundLimit,limit)
    assert.equal(room.minDealerMa,20)
    await call('mjleave',{id:room.id})
  }
  let {room}=await call('mjcreate',{roundLimit:8})
  const {id}=room
  assert.equal((await call('mjcreate',{roundLimit:32})).room.roundLimit,8)
  room=(await call('mjready',{id})).room
  for(let round=1;round<=8;round++){
    room=(await call(round===1?'mjstart':'mjnext',{id,version:room.version,roundLimit:32})).room
    assert.equal(room.game.roundLimit,8)
    assert.equal(room.game.round,round)
    assert.equal(room.game.matchFinished,false)
    await call('mjexchange',{id,round,indices:indices(room.game.players[0].hand)})
    for(let i=0;i<450;i++){
      h.advance(3000)
      room=(await call('mjstate',{id})).room
      const g=room.game
      if(g.phase==='ended') break
      if(g.actor===0){
        const react=g.phase!=='turn'
        await call(react?'mjrespond':'mjturn',{id,version:room.version,kind:g.options.some(o=>o.kind==='win')?'win':react?'pass':'discard',index:g.players[0].hand.length-1})
      }
    }
    assert.equal(room.game.phase,'ended')
    assert.equal(room.game.matchFinished,round===8)
  }
  await assert.rejects(call('mjnext',{id,version:room.version}),/已结束/)
  await h.restart()
  const last=(await call('mjcurrent')).room.game
  assert.deepEqual(last,room.game)
  await call('mjleave',{id})
  const frames=(await call('mjreplay',{id,round:8})).frames
  assert.deepEqual(frames.at(-1).players.map(p=>p.score),last.players.map(p=>p.score))
  assert.equal(frames.at(-1).matchFinished,true)
  const summary=(await call('mjmatches')).items
  assert.equal(summary.length,1)
  assert.equal(summary[0].id,id)
  assert.equal(summary[0].round,8)
  assert.equal(summary[0].total,last.players[0].score)
  assert.deepEqual(summary[0].participants.map(p=>p.score),last.players.map(p=>p.score))
  assert.deepEqual(summary[0].participants.map(p=>p.name),last.names)
  assert.equal(new Set(summary[0].participants.map(p=>p.key)).size,4)
  const ledger=await call('mjmatches',{byRound:true})
  assert.equal(ledger.byRound,true)
  assert.equal(ledger.items.length,8)
  assert.ok(ledger.items.every(item=>item.humansOnly===false))
  assert.equal(ledger.items.reduce((sum,r)=>sum+r.total,0),last.players[0].score)
  for(const [seat,player] of summary[0].participants.entries()){
    const score=ledger.items.reduce((sum,r)=>sum+r.participants.find(p=>p.key===player.key).score,0)
    assert.equal(score,frames.at(-1).players[seat].score)
  }
  const {items:details,avatars}=await call('mjmatchrounds',{id})
  assert.equal(avatars.length,4)
  for(const hand of details) {
    const recorded=ledger.items.find(r=>r.round===hand.round)
    assert.deepEqual(hand.points,recorded.participants.map(p=>p.score))
  }
  assert.deepEqual(details.map(r=>r.round),[1,2,3,4,5,6,7,8])
  assert.equal(details.reduce((sum,r)=>sum+r.delta,0),summary[0].total)
  assert.equal((await call('mjreplay',{id,round:1})).frames[0].phase,'exchange')
  const outsider=h.device()
  await outsider.boot()
  assert.deepEqual((await outsider.page.call('mjmatches')).items,[])
  await assert.rejects(outsider.page.call('mjmatchrounds',{id}),e=>e.status===404)
  assert.equal((await call('mjcreate')).room.roundLimit,8)
})

test('升级前的房间默认8局，超过8局的旧桌可打完当前局',async t=>{
  let file
  const h=await localTable(t,path=>{file=path}), me=h.device()
  await me.boot()
  const call=(a,b={})=>me.page.call(a,b)
  const {room:{id}}=await call('mjcreate',{})
  const ready=(await call('mjready',{id})).room
  await call('mjstart',{id,version:ready.version})
  const {DatabaseSync}=await import('node:sqlite')
  const db=new DatabaseSync(file)
  try {
    const stored=JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(id).data)
    delete stored.roundLimit
    const save=()=>db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify(stored),id)
    save()
    assert.equal((await call('mjstate',{id})).room.roundLimit,8)
    stored.game.round=11
    save()
    assert.equal((await call('mjstate',{id})).room.game.matchFinished,false)
    stored.game.phase='ended'
    save()
    const final=(await call('mjstate',{id})).room
    assert.equal(final.roundLimit,11)
    assert.equal(final.game.matchFinished,true)
    await assert.rejects(call('mjnext',{id,version:final.version}),/已结束/)
  } finally {db.close()}
})

test('牌桌和大厅的成员轮询保持房间在线，停止轮询后照常回收',async t=>{
  const h=await localTable(t),player=h.device()
  await player.boot()
  const call=(action,body)=>player.page.call(action,body)
  const {room:{id,version}}=await call('mjsolo',{})
  for(const action of ['mjstate','mjcurrent']) {
    for(let i=0;i<13;i++) {
      h.advance(5*60_000)
      const result=await call(action,{id,version})
      if(action==='mjstate') assert.equal(result.unchanged,true)
      else assert.equal(result.room.version,version)
    }
    await h.restart()
  }
  h.advance(61*60_000)
  assert.equal((await call('mjcurrent',{})).room,null)
})

test('两人开局后都不能单退或强制解散，表决解散保留已结算各局',async t=>{
  const h=await localTable(t), host=h.device(), guest=h.device()
  await Promise.all([host.boot(),guest.boot()])
  const call=(client,action,body)=>client.page.call(action,body)
  const {room:{id,number}}=await call(host,'mjcreate')
  await call(guest,'mjjoin',{number})
  await call(host,'mjready',{id})
  const {room:ready}=await call(guest,'mjready',{id})
  const {room:started}=await call(host,'mjstart',{id,version:ready.version})
  assert.equal(started.leaveLocked,true)
  for (const client of [host,guest]) {
    assert.equal((await call(client,'mjstate',{id})).room.dissolveConsent.revision,0)
    await assert.rejects(call(client,'mjdissolve',{id}),e=>e.status===404)
  }
  for (const client of [host,guest]) await assert.rejects(call(client,'mjleave',{id}),e=>e.status===409)
  const {room:vote}=await call(host,'mjdrawrequest',{id,round:1,revision:0})
  await call(guest,'mjdrawvote',{id,round:1,agree:true,proposal:vote.drawConsent.proposal})
  await assert.rejects(call(guest,'mjleave',{id}),e=>e.status===409)
  await call(host,'mjnext',{id,round:1})
  await call(guest,'mjnext',{id,round:1})
  const {room:ballot}=await call(guest,'mjdissolverequest',{id,revision:0})
  assert.equal(ballot.dissolveConsent.agreed,3)
  assert.equal((await call(host,'mjdissolvevote',{id,proposal:ballot.dissolveConsent.proposal,agree:true})).room,null)
  await h.restart()
  for (const client of [host,guest]) {
    assert.equal((await call(client,'mjcurrent')).room,null)
    await assert.rejects(call(client,'mjnext',{id,round:2}))
    assert.deepEqual((await call(client,'mjmatchrounds',{id})).items.map(v=>v.round),[1])
    assert.ok((await call(client,'mjreplay',{id,round:1})).frames.length)
    await assert.rejects(call(client,'mjreplay',{id,round:2}))
  }
  const {room:fresh}=await call(guest,'mjcreate')
  await assert.rejects(call(host,'mjdissolve',{id}))
  assert.equal((await call(guest,'mjcurrent')).room.id,fresh.id)
})

test('好友桌机器人补位须按当前人数由房主确认，练习桌即开',async t=>{
  const h=await localTable(t),host=h.device(),guest=h.device()
  await host.boot(); await guest.boot()
  const {room:{id,number}}=await host.page.call('mjcreate',{confirmBotFill:true})
  const start=async count=>{
    const {room}=await host.page.call('mjcurrent')
    return host.page.call('mjstart',{id,version:room.version,confirmedBots:count})
  }
  await host.page.call('mjready',{id})
  await assert.rejects(start(),e=>e.status===409)
  await guest.page.call('mjjoin',{number}); await guest.page.call('mjready',{id})
  await assert.rejects(start(3),e=>e.status===409)
  assert.equal((await start(2)).room.game.phase,'exchange')
})

test('好友通过房号入座，已分享的旧链接不能预览或入座',async t=>{
  const h=await localTable(t),host=h.device(),guest=h.device()
  await Promise.all([host.boot(),guest.boot()])
  const {room:{id,number}}=await host.page.call('mjcreate')
  assert.equal((await fetch(h.api()+'seat-invite/'+id)).status,404)
  await assert.rejects(guest.page.call('mjseatpreview',{id}),e=>e.status===403 || e.status===404)
  await assert.rejects(guest.page.call('mjjoin',{id,number}),e=>e.status===410)
  assert.equal((await guest.page.call('mjcurrent')).room,null)
  assert.equal((await guest.page.call('mjjoin',{number})).room.id,id)
})

test('好友桌共用 1 到 9 号，满桌不挤占练习和记分房，解散和超时后可复用',async t=>{
  const h=await localTable(t)
  const clients=Array.from({length:12},()=>h.device())
  await Promise.all(clients.map(c=>c.boot()))
  const call=(i,a,b)=>clients[i].page.call(a,b)
  const tables=await Promise.all(Array.from({length:9},(_,i)=>call(i,'mjcreate',i%2?{variant:'sichuan'}:{})))
  assert.deepEqual(tables.map(t=>t.room.number).sort(),Array.from('123456789'))
  const {room}=tables[0]
  assert.equal((await call(0,'mjcreate')).room.number,room.number)
  await assert.rejects(call(9,'mjcreate'),e=>e.status===409 && /9/.test(e.message))
  assert.equal((await call(9,'mjcurrent')).room,null)
  for(const number of ['','0','01','10a','123',' 1',1,null]) {
    await assert.rejects(call(9,'mjjoin',{number}),e=>e.status===400)
  }
  const practice=(await call(10,'mjsolo')).room
  const ledger=await call(11,'create',{key:'nine-room-ledger'})
  assert.match(practice.number,/^[1-9]\d$/)
  assert.match(ledger.number,/^[1-9]\d$/)
  assert.notEqual(practice.number,ledger.number)
  await call(0,'mjleave',{id:room.id})
  const next=(await call(9,'mjcreate')).room
  assert.equal(next.number,room.number)
  assert.notEqual(next.id,room.id)
  assert.equal((await call(0,'mjjoin',{number:next.number})).room.id,next.id)
  h.advance(62*60000)
  assert.match((await call(0,'mjcreate')).room.number,/^[1-9]$/)
})

test('升级前的两位好友桌继续按原号入座，不占用新号',async t=>{
  let file
  const h=await localTable(t,path=>{file=path}), host=h.device(), guest=h.device()
  await Promise.all([host.boot(),guest.boot()])
  const {room}=await host.page.call('mjcreate')
  const db=new DatabaseSync(file)
  try {
    db.prepare("UPDATE mahjong_rooms SET number='68' WHERE id=?").run(room.id)
  } finally { db.close() }
  await h.restart()
  assert.equal((await guest.page.call('mjjoin',{number:'68'})).room.id,room.id)
  assert.equal((await host.page.call('mjcurrent')).room.number,'68')
})

test('大厅只列一位好友房状态，满员、离桌、开局与解散可见，不泄露牌桌信息',async t=>{
  const h=await localTable(t)
  const devices=Array.from({length:6},()=>h.device())
  await Promise.all(devices.map(d=>d.boot()))
  const call=(i,action,body)=>devices[i].page.call(action,body)
  const list=async()=> (await call(5,'mjcurrent',{includeTables:true})).tables
  await call(4,'mjsolo')
  assert.deepEqual(await list(),{})
  const {room:{id,number}}=await call(0,'mjcreate')
  const tables=await list()
  assert.deepEqual(Object.keys(tables),[number])
  const tableKey=tables[number].key
  assert.match(tableKey,/^[a-f0-9]{16}$/)
  assert.deepEqual(tables[number],{state:'open',key:tableKey})
  assert.equal((await call(5,'mjcurrent')).tables,undefined)
  for(const action of ['mjjoin','mjwatchfind'])
    await assert.rejects(call(5,action,{number,tableKey:'stale'}),e=>e.status===409)
  for(const i of [1,2,3]) await call(i,'mjjoin',{number,tableKey})
  assert.equal((await list())[number].state,'full')
  await call(3,'mjleave',{id})
  assert.deepEqual(await list(),tables)
  for(const i of [0,1,2]) await call(i,'mjready',{id})
  const {room}=await call(0,'mjcurrent')
  await call(0,'mjstart',{id,version:room.version})
  assert.equal((await list())[number].state,'playing')
  assert.equal((await call(5,'mjwatchfind',{number,tableKey})).id,id)
  const {room:ballot}=await call(0,'mjdissolverequest',{id,revision:0})
  for (const i of [1,2]) await call(i,'mjdissolvevote',{id,proposal:ballot.dissolveConsent.proposal,agree:true})
  assert.deepEqual(await list(),{})
})
