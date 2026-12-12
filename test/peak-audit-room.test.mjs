import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mahjongRooms} from '../server/mahjong.mjs'
import {localTable} from './local-room.mjs'
import {position} from '../tools/985-audit/fixtures.mjs'
import {play} from '../tools/peak-audit/model.mjs'
import game from '../miniprogram/mahjong/engine/table.js'
import bot from '../miniprogram/mahjong/engine/bot.js'
import fair from '../miniprogram/mahjong/fair/protocol.js'

test('真人普通决策和可胡牌都要等，立直且无选项的摸牌由服务端自动打出',t=>{
  const db = new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const sql = method => (query,...params)=>db.prepare(query)[method](...params)
  const api = mahjongRooms({db,one:sql('get'),run:sql('run'),all:sql('all')})
  const make = tile => position({
    hands:['1122m 3344p 5566s E'+tile,'134789m 256p 347s E','2244m 5566p 7788s N','134679m 2379p 358s'],
    head:'8m E',count:20,
  })
  const room = {game:make('P'),people:[{id:'test'},null,null,null],due:1234,
    peak:{number:1,endsAt:10000},marks:[[],[],[],[]],eventNumber:1}
  assert.equal(api.nextDue(room),null)
  room.game.players[0].riichi=true
  assert.equal(api.nextDue(room),1234)
  db.prepare('INSERT INTO mahjong_rooms VALUES(?,NULL,0,1,?)').run('local',JSON.stringify(room))
  const read=()=>db.prepare('SELECT * FROM mahjong_rooms WHERE id=?').get('local')
  api.tick(read(),1233)
  assert.equal(read().version,1)
  api.tick(read(),1234)
  const advanced=JSON.parse(read().data)
  assert.equal(read().version,2)
  assert.equal(advanced.game.players[0].river.at(-1),'white')
  assert.equal(advanced.game.turn,1)
  assert.equal(advanced.peak.result,undefined)
  room.game=make('E')
  room.game.players[0].riichi=true
  assert.ok(game.turnOptions(room.game).some(o=>o.kind==='win'))
  assert.equal(api.nextDue(room),null)
  room.game=make('P')
  for (const tile of ['white','east']) game.takeTurn(room.game,{kind:'discard',tile})
  assert.deepEqual(game.responseOptions(room.game,0),['win'])
  assert.equal(api.nextDue(room),null)
})

test('本机真实参考工作线程与四局同策略实战逐局相符，断线重启不换牌、不补分',async t=>{
  let path
  const h=await localTable(t,p=>{path=p})
  h.advance(Date.UTC(2026,11,12)-Date.UTC(2026,0,1,10))
  const device=h.device()
  await device.boot()
  const call=(op,body={})=>device.page.call(op,body)
  const {season}=await call('mjpeak')
  const enter=played=>call('mjpeakstart',{season,played,roundLimit:4})
  let {room}=await enter(0)
  const {id}=room
  const tickets=new Set()
  const header=room.game.wallProof.header
  await call('mjleave',{id})
  h.advance(2*3600000)
  await h.restart()
  room=(await enter(0)).room
  assert.equal(room.id,id)
  assert.equal(room.game.phase,'exchange')
  assert.deepEqual(room.game.wallProof.header,header)
  assert.equal((await call('mjpeak')).mine.played,0)

  // Read only the disposable room to make seat 0 take the actual fixed bot's
  // choices. The independently replayed reference below uses the final proof.
  const db=new DatabaseSync(path,{readOnly:true})
  t.after(()=>db.close())
  const read=db.prepare('SELECT data FROM mahjong_rooms WHERE id=?')
  let running=0,wins=0
  for (let round=1;round<=4;round++) {
    const initial=room.game
    const h0=initial.wallProof.header
    assert.equal(initial.round,round)
    assert.equal(initial.dealerMaCount,20)
    assert.equal(initial.openingScores[0],running)
    assert.deepEqual(h0.shares,[null,null,null,null])
    assert.ok(!tickets.has(h0.ticket))
    tickets.add(h0.ticket)
    assert.equal(initial.wallProof.secret,undefined)
    assert.equal(room.peak.result,undefined)
    assert.equal(room.peak.reference,undefined)
    assert.equal(room.peakReference,undefined)
    const hand=initial.players[0].hand,indices=[]
    for (const tile of game.suggestExchange(hand)) indices.push(hand.findIndex((v,i)=>v===tile && !indices.includes(i)))
    room=(await call('mjexchange',{id,round,indices})).room
    for (let step=0;room.game.phase!=='ended';step++) {
      assert.ok(step<600)
      h.advance(9000)
      const {version,game:view}=room
      const g=JSON.parse(read.get(id).data).game
      assert.equal(room.peak.result,undefined)
      if (view.actor!==0 || (g.phase==='turn' && g.players[0].riichi && !view.options.length)) {
        room=(await call('mjstate',{id})).room
      } else if (g.phase==='kokushiRoll') {
        room=(await call('mjkokushiroll',{id,round,version})).room
      } else {
        const responding=g.phase!=='turn'
        const opts=responding ? game.responseOptions(g,0).map(kind=>({kind})) : game.turnOptions(g)
        const action=bot.chooseAction(g,0,opts,responding)
        const index=g.players[0].riichi ? g.players[0].hand.length-1 : g.players[0].hand.indexOf(action.tile)
        room=(await call(responding?'mjrespond':'mjturn',{id,version,...action,index,manualKokushiRoll:true})).room
      }
    }
    const {secret,header:end}=room.game.wallProof
    assert.deepEqual(end,h0)
    assert.equal(fair.commitment(h0.ticket,secret),h0.commit)
    const key=fair.derive(h0.ticket,secret,h0.shares)
    const reference=play(key).g
    assert.equal(reference.dealer,initial.dealer)
    assert.deepEqual(reference.dice,room.game.dice)
    assert.deepEqual(reference.dealerMa?.cards,room.game.dealerMa?.cards)
    const result=room.peak.result
    assert.equal(result.reference,reference.players[0].score)
    assert.equal(result.score,result.reference)
    if (result.score>0) wins++
    assert.equal(result.delta,result.score>0 ? 1 : 0)
    assert.equal(result.rating,1000+wins)
    running+=result.score
    assert.equal(room.game.players[0].score,running)
    assert.equal((await call('mjpeak')).mine.played,round)
    await assert.rejects(enter(round-1),e=>e.status===409)
    if (round<4) room=(await call('mjnext',{id,round})).room
  }
  assert.equal(room.peak.summary.delta,wins)
})
