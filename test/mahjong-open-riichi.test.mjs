import assert from 'node:assert/strict'
import test from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import game from '../miniprogram/mahjong/engine/table.js'
import {parseCompactTiles} from '../miniprogram/mahjong/engine/tiles.js'
import {waitHint} from '../miniprogram/mahjong/engine/wait-hint.js'
import {stateDigest,fingerprint,verify} from '../miniprogram/mahjong/fair/verify.js'
import {localTable} from './local-room.mjs'

function deal(g) {
  Object.assign(g,{turn:0,phase:'turn',discards:7,drawn:'west',indicators:['south'],dice:[1,2]})
  g.players[0].hand=parseCompactTiles('111555999m NNN EW')
  g.players[1].hand=['west','west','2m']
  g.players[2].hand=['3m']
  g.players[3].hand=['4m']
  return g
}

test('明牌立直与普通立直同一组合法弃牌，只公开锁定的牌，胡牌加四番且不叠加',()=>{
  const wins=[]
  for(const kind of ['riichi','openRiichi']){
    const g=deal(game.newRound()),p=g.players[0]
    assert.throws(()=>game.takeTurn(g,{kind,tile:'1m'}),/当前不可执行/)
    game.takeTurn(g,{kind,tile:'west'})
    assert.ok(p.riichi)
    assert.equal(p.riichiRiverIndex,0)
    assert.equal(g.phase,'response')
    const open=kind==='openRiichi'
    assert.deepEqual(p.openHand,open?p.hand:undefined)
    g.phase='turn';g.drawn='east';g.pending=null;p.hand=p.hand.concat(g.drawn)
    if(open)assert.equal(p.openHand.length,13)
    assert.throws(()=>game.takeTurn(g,{kind:'discard',tile:'north'}),/合法手牌/)
    g.wall=['2p','3s','4m','8p','8s']
    game.takeTurn(g,{kind:'win'})
    const {result}=g.results[0]
    assert.deepEqual(result.bonuses.filter(b=>b.code==='riichi'||b.code==='open-riichi').map(b=>b.fan),[open?4:2])
    wins.push(result.totalFan)
    assert.equal(game.newRound(g).players[0].openHand,undefined)
  }
  assert.equal(wins[1]-wins[0],2)
})

test('明牌立直的预览多两番，余张扣掉已经公开的牌',()=>{
  const g=deal(game.newRound())
  g.actor=0;g.options=game.turnOptions(g)
  const peek=mode=>waitHint(g,13,mode).cards.find(c=>c.tile==='east')
  const before=peek(true)
  g.players[2].openHand=['east','east']
  const after=peek('open')
  assert.equal(after.remaining,before.remaining-2)
  assert.equal(parseInt(after.fan),parseInt(before.fan)+2)
})

test('房间要求明牌确认，普通立直不亮牌，对手只收到公开的牌，验牌覆盖亮牌信息',async t=>{
  let file
  const table=await localTable(t,path=>{file=path})
  const a=table.device(),b=table.device()
  await a.boot();await b.boot()
  const call=(name,data)=>a.page.call(name,data)
  const {room:{id,number}}=await call('mjcreate',{})
  await b.page.call('mjjoin',{number})
  await call('mjready',{id})
  const {room:ready}=await b.page.call('mjready',{id})
  await call('mjstart',{id,version:ready.version})
  const db=new DatabaseSync(file)
  t.after(()=>db.close())
  const load=()=>JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(id).data)
  const room=load()
  deal(room.game)
  const save=()=>db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify(room),id)
  save()
  const turn=async(kind,options={})=>{
    const {room:{version}}=await call('mjstate',{id})
    return call('mjturn',{id,version,round:1,kind,index:13,...options})
  }
  const other=async()=>(await b.page.call('mjstate',{id})).room.game
  await assert.rejects(turn('openRiichi'),/确认/)
  assert.ok((await other()).players.every(p=>!p.openHand))
  await turn('riichi')
  assert.ok((await other()).players.every(p=>!p.openHand))
  save()
  await turn('openRiichi',{confirmOpenRiichi:true})
  const view=await other(),live=load().game
  const shown=view.players.find(p=>p.openHand)
  assert.deepEqual(shown.openHand,game.sorted(room.game.players[0].hand.slice(0,-1)))
  assert.equal(shown.hand,undefined)
  assert.equal(view.players.filter(p=>p.openHand).length,1)
  assert.equal(view.players.filter(p=>p.hand).length,1)
  assert.equal(live.wallAudit.moves.at(-1)[1].kind,'openRiichi')
  assert.equal(stateDigest(live,view.viewSeat,true),stateDigest(view,view.viewSeat,false))
  shown.openHand.pop()
  assert.notEqual(stateDigest(live,view.viewSeat,true),stateDigest(view,view.viewSeat,false))
})

test('机器人只按已公开的手牌避开听口，已经立直仍须摸打',()=>{
  const g=deal(game.newRound())
  game.takeTurn(g,{kind:'openRiichi',tile:'west'})
  const p=g.players[1]
  p.hand=['east','9s']
  Object.defineProperty(g.players[0],'hand',{get(){throw Error('不得查看他家暗手')}})
  const play={kind:'discard',tile:'east'}
  assert.equal(game.avoidOpenWait(g,1,play).tile,'9s')
  p.riichi=true
  assert.equal(game.avoidOpenWait(g,1,play),play)
  p.riichi=false
  delete g.players[0].openHand
  assert.equal(game.avoidOpenWait(g,1,play),play)
})

test('固定练习牌墙从换三张、明牌立直到自摸，回放只在宣告后亮牌且整局可复验',async t=>{
  let file
  const table=await localTable(t,path=>{file=path})
  const me=table.device()
  await me.boot()
  const call=(action,body)=>me.page.call(action,body)
  await call('mjwalloffer',{for:'mjsolo'})
  const db=new DatabaseSync(file)
  t.after(()=>db.close())
  const fixture={ticket:'open-riichi-fixture',secret:(5252).toString(16).padStart(64,'0'),byPlayer:{}}
  db.prepare("UPDATE mahjong_wall_offers SET data=? WHERE scope LIKE 'solo/%'").run(JSON.stringify(fixture))
  let {room}=await call('mjsolo',{})
  const {id,game:first}=room
  const receipt={seat:0,observed:{},opened:true,high:0,lock:fingerprint(first.wallProof.header)}
  function observe(g){
    receipt.high=g.wallProof.index
    receipt.observed[receipt.high]=stateDigest(g,0,false)
  }
  observe(first)
  const indices=game.suggestExchange(first.players[0].hand).map(tile=>first.players[0].hand.indexOf(tile))
  room=(await call('mjexchange',{id,round:1,indices})).room
  observe(room.game)
  assert.equal(room.game.players[0].hand[5],'9p')
  room=(await call('mjturn',{id,round:1,index:5,version:room.version,kind:'openRiichi',discardSource:'manual',confirmOpenRiichi:true})).room
  observe(room.game)
  for(let i=0;i<200 && room.game.phase!=='ended';i++){
    table.advance(10000)
    const g=room.game
    const turn=g.actor===0 && g.options.length>0
    const kind=g.options.some(o=>o.kind==='win')?'win':g.phase==='turn'?'discard':'pass'
    room=(await call(turn?(g.phase==='turn'?'mjturn':'mjrespond'):'mjstate',
      {id,round:1,version:room.version,kind,index:g.players[0].hand.length-1})).room
    observe(room.game)
  }
  assert.equal(room.game.phase,'ended')
  assert.ok(verify(receipt,room.game)>5)
  const win=room.game.results[0]
  assert.equal(win.seat,0)
  assert.ok(win.result.bonuses.some(b=>b.label==='明牌立直' && b.fan===4))
  const {frames}=await call('mjreplay',{id,round:1})
  const firstOpen=frames.findIndex(f=>f.players[0].openHand)
  assert.ok(firstOpen>0)
  assert.equal(frames[firstOpen].event.text,'明牌立直')
  assert.deepEqual(frames[firstOpen].ownDiscard,{source:'manual',tile:'9p'})
  const auto=frames.filter(f=>f.ownDiscard?.source==='riichiAuto')
  assert.ok(auto.length>0)
  assert.ok(auto.every(f=>f.event.seat===0 && f.ownDiscard.tile===f.event.tile))
  assert.ok(!JSON.stringify(room.game).includes('riichiAuto'))
  assert.ok(frames.slice(firstOpen).every(f=>f.players[0].openHand.length===13))
  assert.ok(frames.every(f=>f.players.slice(1).every(p=>!p.hand && !p.openHand)))
})
