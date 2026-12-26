import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {createRequire} from 'node:module'
import {setTimeout as delay} from 'node:timers/promises'
import test from 'node:test'
import {localTable} from './local-room.mjs'

test('同版本状态请求等到提交后才送出，唤醒时重新校验成员身份',async t=>{
  const h=await localTable(t), a=h.device(), b=h.device(), stranger=h.device()
  await Promise.all([a.boot(),b.boot(),stranger.boot()])
  const {room:{id,number}}=await a.page.call('mjcreate')
  const {room}=await b.page.call('mjjoin',{number})
  const body={id,version:room.version,wait:true}
  await assert.rejects(stranger.page.call('mjstate',body),e=>e.status===403)
  let delivered=false
  const reading=a.page.call('mjstate',body).then(r=>{delivered=true;return r})
  await delay(45)
  assert.equal(delivered,false)
  await b.page.call('mjready',{id})
  const updated=await reading
  assert.ok(updated.liveWait)
  assert.ok(updated.room.seats[1].ready)
  const leaving=b.page.call('mjstate',{...body,version:updated.room.version})
  const rejected=assert.rejects(leaving,e=>e.status===403)
  await delay(45);await b.page.call('mjleave',{id});await rejected
})

const require=createRequire(import.meta.url)
let page
globalThis.Page=p=>{page=p}
require('../miniprogram/mahjong/pages/table/table')
delete globalThis.Page
test('上滑松手只出一张，拉回、触摸取消、跨版本和长按均不能误出，过胡仍需确认',()=>{
  const sent=[],p={...page,g:{actor:0,phase:'turn',round:1,eventNumber:2,drawn:'1m',players:[{hand:['1m']}],options:[]},
    version:4,active:true,data:{showUnseenCopies:true,hand:[{}]},setData(x){Object.assign(this.data,x)},render(){},send(a,b){sent.push([a,b])}}
  function event(y,end=false) {
    const touch={identifier:1,clientX:40,clientY:y}
    return {currentTarget:{dataset:{index:0}},touches:end?[]:[touch],changedTouches:[touch]}
  }
  p.startSwipe(event(100));p.moveSwipe(event(40));assert.ok(p.data.swipeArmed)
  p.moveSwipe(event(92));assert.equal(p.data.swipeArmed,false)
  p.endSwipe(event(92,true));p.pick(event(92));assert.equal(sent.length,0)
  p.startSwipe(event(100));p.cancelSwipe();p.endSwipe(event(35,true));p.pick(event(35));assert.equal(sent.length,0)
  p.startSwipe(event(100));p.version++;p.endSwipe(event(35,true));assert.equal(sent.length,0)
  p.startSwipe(event(100));p.toggleUnseenCopies();p.endSwipe(event(35,true));p.pick(event(35));assert.equal(sent.length,0)
  p.startSwipe(event(100));p.endSwipe(event(35,true));p.pick(event(35));assert.deepEqual(sent,[['mjturn',{kind:'discard',discardSource:'manual',index:0}]])
  p.g.options=[{kind:'win'}];p.startSwipe(event(100));p.endSwipe(event(35,true))
  assert.ok(p.data.passWinDialog);assert.equal(sent.length,1)
})

test('重启后无客户端查询，机器人仍按截止时间出牌且只记一份牌谱',async t=>{
  let path
  const h=await localTable(t,p=>{path=p}),me=h.device()
  await me.boot()
  const {room:{id}}=await me.page.call('mjsolo')
  const db=new DatabaseSync(path)
  t.after(()=>db.close())
  const get=()=>db.prepare('SELECT data,version FROM mahjong_rooms WHERE id=?').get(id)
  const r=JSON.parse(get().data),engine=require('../miniprogram/mahjong/engine/table')
  // Dealer and wall from this isolated table. Give the imminent turn to a robot.
  engine.exchangeAll(r.game,r.game.players.map(p=>engine.suggestExchange(p.hand)))
  if (r.game.turn===0) {
    ;[r.game.players[1],r.game.players[0]]=[r.game.players[0],r.game.players[1]]
    r.game.dealer=r.game.turn=1
  }
  const previous=get().version
  r.due=Date.UTC(2026,0,1,10)+40
  db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify(r),id)
  await h.restart()
  h.advance(100)
  for(let i=0;i<40 && get().version===previous;i++) await delay(10)
  assert.equal(get().version,previous+1)
  assert.equal(db.prepare('SELECT count(*) AS n FROM mahjong_frames WHERE room=? AND version=?').get(id,previous+1).n,1)
})

test('公开部署快照嵌入小程序实际使用的整段换牌时钟',async()=>{
  const {readFile}=await import('node:fs/promises')
  const source=await readFile(new URL('../miniprogram/mahjong/exchange-clock.js',import.meta.url),'utf8')
  const bundle=await readFile(new URL('../deployed/mahjong.mjs',import.meta.url),'utf8')
  assert.ok(bundle.includes(source.trim().split('\n').map(line=>'    '+line).join('\n')))
})

test('准备桌及局间同版本读取都等待房间变化，首次快照后立即订阅',async t=>{
  const api=require('../miniprogram/mahjong/room')
  const calls=[],delays=[]
  t.mock.method(api,'call',async(_,body)=>{calls.push(body);return {unchanged:true,liveWait:body.wait}})
  const p={...page,id:'test',version:1,active:true,data:{waiting:true},schedule:ms=>delays.push(ms),setData(){},updateWatchInfo(){},updateDrawConsent(){}}
  await p.refresh(false)
  assert.equal(delays[0],0)
  await p.refresh(true)
  assert.equal(calls[1].wait,true)
  p.g={phase:'ended',matchFinished:false};p.data.waiting=false
  await p.refresh(true)
  assert.equal(calls[2].wait,true)
})

test('回前台立即读取完整牌桌，旧的等待请求不能覆盖状态或重设定时器',async t=>{
  const api=require('../miniprogram/mahjong/room')
  const calls=[],accepted=[],delays=[]
  t.mock.method(api,'call',(_,body)=>new Promise(resolve=>calls.push({body,resolve})))
  const p={...page,id:'test',version:3,active:true,data:{},audioPackReady:true,
    setData(x){Object.assign(this.data,x)},syncMusic(){},schedule:ms=>delays.push(ms),
    accept:r=>accepted.push(r.version),updateWatchInfo(){}}
  const old=p.refresh(true)
  p.onHide()
  p.onShow()
  assert.equal(calls.length,2)
  assert.equal(calls[1].body.version,0)
  calls[0].resolve({room:{version:4},liveWait:true})
  await old
  assert.deepEqual(delays,[])
  assert.ok(p.reading)
  calls[1].resolve({room:{version:5}})
  await Promise.resolve()
  assert.deepEqual(accepted,[5])
  assert.equal(delays.length,1)
})

test('机器人过碰在150毫秒后执行，碰牌仍等600毫秒，验牌动作只记一次',async t=>{
  let file,db
  // Close our SQLite handle before localTable removes the test database.
  t.after(()=>db?.close())
  const h=await localTable(t,path=>{file=path}),me=h.device()
  await me.boot()
  const {room}=await me.page.call('mjsolo')
  db=new DatabaseSync(file)
  const read=()=>JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(room.id).data)
  const base=read()
  const {parseCompactTiles}=require('../miniprogram/mahjong/engine/tiles')
  const bot=require('../miniprogram/mahjong/engine/bot')
  const choose=t.mock.method(bot,'chooseAction')
  for(const [kind,delayMs] of [['pass',150],['pon',600]]){
    const r=structuredClone(base),g=r.game
    Object.assign(g,{phase:'turn',dealer:0,turn:0,discards:7,drawn:'6s',dice:[2,4],indicators:['south']})
    g.players[0].hand=parseCompactTiles('123456789m EEE W 6s')
    g.players[1].hand=parseCompactTiles('11223456789p 66s')
    for(const i of [2,3])g.players[i].hand=parseCompactTiles('11223456789m 78p')
    db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify(r),room.id)
    const current=(await me.page.call('mjcurrent',{})).room
    // The practice snapshot also asks the bot about seat 0. Stub only seat 1's response.
    choose.mock.mockImplementationOnce(()=>({kind}))
    const {room:after}=await me.page.call('mjturn',{id:room.id,version:current.version,round:g.round,kind:'discard',index:13})
    assert.equal(after.game.phase,'response')
    const moves=read().game.wallAudit.moves.length
    h.advance(delayMs-1)
    const state=()=>me.page.call('mjstate',{id:room.id,version:after.version})
    assert.equal((await state()).unchanged,true)
    h.advance(1)
    const next=(await state()).room
    assert.equal(next.version,after.version+1)
    const saved=read()
    assert.equal(saved.game.wallAudit.moves.length,moves+1)
    assert.deepEqual(saved.game.wallAudit.moves.at(-1),['respond',kind,1])
  }
  assert.deepEqual(choose.mock.calls.map(call=>[call.arguments[1],call.arguments[3]]),
    [[0,false],[1,true],[0,false],[1,true]])
})

test('机器人普通弃牌只等一段，自动过碰包含在内，旧桌和碰后出牌仍用原节奏',async t=>{
  const h=await localTable(t),me=h.device()
  await me.boot()
  const {room:{id}}=await me.page.call('mjsolo')
  const db=new DatabaseSync(h.file)
  t.after(()=>db.close())
  const read=()=>JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(id).data)
  const base=read(),start=Date.UTC(2026,0,1,10)
  const {parseCompactTiles:tiles}=require('../miniprogram/mahjong/engine/tiles')
  const choose=t.mock.method(require('../miniprogram/mahjong/engine/bot'),'chooseAction')
  let elapsed=0
  const advance=ms=>{h.advance(ms);elapsed+=ms}
  for(const [quick,practice,claim,total] of [
    [true,false,'',370],[true,true,'',370],[true,false,'pass',370],[true,true,'pass',370],
    [false,true,'pass',550],[undefined,false,'',450],[false,true,'',400],[true,false,'pon',1050],
  ]){
    const r=structuredClone(base),g=r.game
    r.quickBotTurns=quick
    r.practice=practice
    r.eventNumber=8
    Object.assign(g,{phase:'turn',dealer:0,turn:0,discards:7,drawn:'6s',dice:[2,4],indicators:['south']})
    g.players[0].hand=tiles('123456789m EEE W 6s')
    g.players[1].hand=tiles(claim?'147m 147p 29s ESW 66s':'147m 147p 259s ESWN')
    for(const i of [2,3])g.players[i].hand=tiles('258m 258p 147s ESWN')
    g.wall[0]='3s'
    db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify(r),id)
    const current=(await me.page.call('mjcurrent',{})).room
    if(claim)choose.mock.mockImplementationOnce(()=>({kind:claim}))
    const at=start+elapsed
    let {room}=await me.page.call('mjturn',{id,version:current.version,round:g.round,kind:'discard',index:13})
    const state=()=>me.page.call('mjstate',{id,version:room.version})
    if(claim){
      const wait=claim==='pass'?150:600
      assert.equal(read().due-at,wait)
      advance(wait)
      room=(await state()).room
      assert.deepEqual(read().game.wallAudit.moves.at(-1),['respond',claim,1])
    }
    assert.equal(room.game.actor,1)
    assert.equal(read().due-at,total)
    const version=room.version
    if(quick && claim==='pass' && !practice)await h.restart()
    advance(at+total-1-(start+elapsed))
    assert.equal((await state()).unchanged,true)
    advance(1)
    const next=(await state()).room
    assert.equal(next.version,version+1)
    assert.equal(next.game.players[1].river.length,1)
    assert.equal(read().game.wallAudit.moves.filter(m=>m[0]==='takeTurn').length,2)
    assert.ok((await me.page.call('mjstate',{id,version:next.version})).unchanged)
  }
})
