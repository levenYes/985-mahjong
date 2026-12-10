import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import {DatabaseSync} from 'node:sqlite'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {localTable} from './local-room.mjs'
import {responseHistory} from '../server/mahjong-responses.mjs'
import game from '../miniprogram/mahjong/engine/table.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'

const cases = [['win','win'], ['win','pass'], ['pass','win'], ['pass','pass']]
for (const choices of cases) for (const [first, second] of [[2,3],[3,2]]) {
  test('一索同时能杠和胡，两名胡家先独立选择 '+choices.join('/')+'，座位 '+first+' 先答', async t=>{
    let path
    const h=await localTable(t,file=>{path=file})
    const clients=Array.from({length:4},()=>h.device())
    await Promise.all(clients.map(c=>c.boot()))
    const call=(i,a,b={})=>clients[i].page.call(a,b)
    const {room:{id,number}}=await call(0,'mjcreate')
    const state=async i=>(await call(i,'mjstate',{id})).room
    for(const i of [1,2,3]) await call(i,'mjjoin',{number})
    for(const i of [0,1,2,3]) await call(i,'mjready',{id})
    await call(0,'mjstart',{id,version:(await state(0)).version})
    const db=new DatabaseSync(path)
    t.after(()=>db.close())
    const room=JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(id).data)
    const g=room.game
    const hands=['123456m 234567p E 1s','111s 789m 789p 245p N','2344556678999s','23s CCC FFF PPP EE'].map(tiles.parseCompactTiles)
    const wall=tiles.TILE_IDS.flatMap(tile=>Array(4).fill(tile))
    for(const tile of hands.flat().concat('white')){
      const index=wall.indexOf(tile)
      assert.notEqual(index,-1)
      wall.splice(index,1)
    }
    Object.assign(g,{phase:'turn',turn:0,dealer:1,drawn:'1s',dice:[4,2],discards:8,indicators:['white'],wall})
    g.players.forEach((p,i)=>{p.hand=hands[i]})
    g.players[3].riichi=true
    db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify(room),id)
    const {room:{version}}=await call(0,'mjturn',{id,version:(await state(0)).version,kind:'discard',index:13})
    const screens=existsSync(compiler) ? clients.map(()=>{
      const screen=mounted('table',{}, {})
      screen.page.onLoad({id})
      screen.page.setData({sound:false})
      return screen
    }) : []
    const options=async i=>{
      const room=await state(i)
      const expected=room.game.options.map(o=>o.kind)
      if (screens[i]) {
        const screen=screens[i]
        screen.page.accept(room)
        const buttons=[]
        function visit(node) {
          if (node?.attr?.bindtap==='action') buttons.push(screen.page.data.actions[node.attr['data-index']].kind)
          for (const child of node?.children || []) visit(child)
        }
        visit(screen.draw())
        assert.deepEqual(buttons,expected,'rendered actions for seat '+i)
      }
      return expected
    }
    const views=()=>Promise.all([0,1,2,3].map(options))
    const win=['win','pass']
    assert.deepEqual(await views(),[[],[],win,win])
    const answer=(i,kind,v=version)=>call(i,'mjrespond',{id,version:v,kind})
    await assert.rejects(answer(1,'openKan'),e=>e.status===403)
    h.advance(250)
    await answer(first,choices[first-2])
    await assert.rejects(answer(first,choices[first-2]),e=>[403,409].includes(e.status))
    await h.restart()
    assert.deepEqual(await views(),[[],[],second===2?win:[],second===3?win:[]])
    h.advance(500)
    const {room:after}=await answer(second,choices[second-2])
    const winners=[2,3].filter(seat=>choices[seat-2]==='win')
    if(winners.length){
      for (const observer of [0,1,2,3]) {
        const final=(await state(observer)).game
        const rel=i=>(i+4-observer)%4
        assert.equal(final.phase,'ended')
        assert.deepEqual(final.results.map(w=>[w.seat,w.source,w.tile,w.payers]),
          winners.map(i=>[rel(i),rel(0),'1s',[rel(0)]]))
        assert.deepEqual(final.kongPayments,[])
        assert.equal(final.players.reduce((sum,p)=>sum+p.score,0),0)
      }
    } else {
      assert.deepEqual(await views(),[[],['pon','openKan','pass'],[],[]])
      await assert.rejects(answer(1,'pass'),e=>e.status===409)
      await answer(1,'openKan',after.version)
      assert.equal((await state(1)).game.players[0].melds[0].kind,'openKan')
    }
    const entries=db.prepare('SELECT at,offer_version,detail FROM mahjong_responses WHERE room=? AND round=1 AND discard=9 ORDER BY version').all(id)
    assert.ok(entries.every(row=>row.offer_version===version))
    const events=entries.map(row=>JSON.parse(row.detail))
    assert.deepEqual(events[0].offers,[[],[],win,win])
    assert.deepEqual(events[0].candidates[1],['pon','openKan'])
    assert.deepEqual(events.filter(e=>e.decision).map(e=>[e.decision.seat,e.decision.kind,e.decision.by]),
      [[first,choices[first-2],'human'],[second,choices[second-2],'human'],...(winners.length?[]:[[1,'openKan','human']])])
    assert.deepEqual(entries.slice(0,3).map(row=>row.at-entries[0].at),[0,250,750])
    assert.deepEqual(events.at(-1).outcome,winners.length?{kind:'win',seats:winners}:{kind:'openKan',seats:[1]})
    assert.equal(events.length,winners.length?3:4)
    if (winners.length===2 && first===2) {
      const {frames}=await call(0,'mjreplay',{id,round:1})
      assert.ok(frames.every(f=>!f.options.length && !('candidates' in f)))
      const tool=fileURLToPath(new URL('../tools/read_mahjong_responses.mjs',import.meta.url))
      const read=key=>execFileSync(process.execPath,[tool,path,key,'1','9'],{encoding:'utf8',env:{...process.env,NODE_NO_WARNINGS:'1'}})
      assert.equal(read(id),read(number))
      assert.deepEqual(read(id).trim().split('\n').map(line=>JSON.parse(line).version),[version,version+1,version+2])
      h.advance(31*86400000)
      const fresh=h.device()
      await fresh.boot()
      await fresh.page.call('mjcurrent',{})
      assert.equal(db.prepare('SELECT count(*) AS n FROM mahjong_responses WHERE room=?').get(id).n,0)
    }

  })
}

test('牌谱记全胡牌时可选的碰杠，且只列当前可响应的座位', t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const history=responseHistory(db)
  const g=game.newRound()
  const room={game:g,people:[true,true,true,true]}
  const row={id:'offers',number:'01',version:1}
  const before={round:g.round,turn:0,discards:g.discards,pending:null}
  g.phase='response'
  g.pending={source:0,tile:'1s',kind:'discard',answers:[],seats:[
    {seat:1,options:['win','pon','openKan'],fan:6},{seat:2,options:['win'],fan:6}]}
  history.record(row,room,1,before,null,'mjturn')
  const read=version=>JSON.parse(db.prepare('SELECT detail FROM mahjong_responses WHERE version=?').get(version).detail)
  assert.deepEqual(read(1).offers,[[],['win','pon','openKan','pass'],['win','pass'],[]])
  assert.deepEqual(read(1).candidates[1],['win','pon','openKan'])
  before.pending=g.pending
  game.respond(g,'pon',1,true)
  history.record({...row,version:2},room,2,before,1,'mjrespond')
  assert.deepEqual(read(2).decision,{seat:1,kind:'pon',by:'human'})
  assert.deepEqual(read(2).offers,[[],[],['win','pass'],[]])
})

test('同一人过胡仍能碰；只有再过碰才记过碰',()=>{
  const g=game.newRound()
  g.phase='response'
  g.pending={source:3,tile:'1s',kind:'discard',answers:[],seats:[
    {seat:1,options:['win','pon'],fan:6},{seat:2,options:['win'],fan:6}]}
  game.respond(g,'pass',1)
  assert.equal(g.players[1].missedFan,6)
  assert.deepEqual(g.players[1].missedPon,[])
  game.respond(g,'pass',2)
  assert.equal(game.actor(g),1)
  assert.deepEqual(game.responseOptions(g),['pon'])
  game.respond(g,'pass',1)
  assert.deepEqual(g.players[1].missedPon,['1s'])
})

test('旧房间已报胡只剩碰杠时，恢复后直接结算',()=>{
  const g=game.newRound()
  Object.assign(g,{phase:'response',dice:[4,2],indicators:['white'],discards:5})
  g.players[2].hand=tiles.parseCompactTiles('2344556678999s')
  g.pending={source:0,tile:'1s',kind:'discard',seats:[
    {seat:2,options:['win'],fan:6},{seat:3,options:['pon']}],answers:[{seat:2,choice:'win'}]}
  assert.equal(game.actor(g),null)
  game.autoStep(g)
  assert.equal(g.phase,'ended')
  assert.deepEqual(g.results.map(w=>w.seat),[2])
})

test('抢暗杠两家国士：机器人先胡，真人重连后过，诊断按同一个抢杠机会查到',async t=>{
  let file
  const h=await localTable(t,path=>{file=path})
  const host=h.device(), guest=h.device()
  await Promise.all([host.boot(),guest.boot()])
  const {room:{id,number}}=await host.page.call('mjcreate',{})
  const a=(op,body={})=>host.page.call(op,{id,...body})
  const b=(op,body={})=>guest.page.call(op,{id,...body})
  await guest.page.call('mjjoin',{number}); await a('mjready'); await b('mjready')
  await a('mjstart',{version:(await a('mjcurrent')).room.version})
  const db=new DatabaseSync(file)
  t.after(()=>db.close())
  const room=JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(id).data)
  const g=room.game, pool=tiles.TILE_IDS.flatMap(tile=>Array(4).fill(tile))
  const hands=['EEE 123456m 789p N E','19m 19p 19s SS W N C F P','19m 19p 19s S WW N C F P'].map(tiles.parseCompactTiles)
  for(const tile of hands.flat().concat('5s')){
    const index=pool.indexOf(tile)
    assert.notEqual(index,-1)
    pool.splice(index,1)
  }
  hands.push(pool.splice(0,13))
  Object.assign(g,{phase:'turn',turn:0,dealer:2,discards:8,drawn:'east',dice:[3,4],indicators:['5s'],wall:pool})
  g.players.forEach((p,i)=>{p.hand=hands[i]})
  db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify(room),id)
  const {room:offered}=await a('mjturn',{version:(await a('mjcurrent')).room.version,kind:'concealedKan',tile:'east'})
  assert.deepEqual(offered.game.options,[])
  h.advance(1000)
  assert.deepEqual((await b('mjstate')).room.game.options.map(o=>o.kind),['win','pass'])
  await h.restart()
  await b('mjrespond',{version:offered.version,kind:'pass'})
  const rows=db.prepare('SELECT offer_version,detail FROM mahjong_responses WHERE room=? ORDER BY version').all(id)
  assert.deepEqual(rows.map(r=>r.offer_version),Array(3).fill(offered.version))
  const events=rows.map(r=>JSON.parse(r.detail))
  assert.deepEqual(events[0].offers,[[],['win','pass'],['win','pass'],[]])
  assert.equal(events[0].kind,'concealedKan')
  assert.deepEqual(events[1].decision,{seat:2,kind:'win',by:'robot'})
  assert.deepEqual(events[2].decision,{seat:1,kind:'pass',by:'human'})
  assert.deepEqual(events[2].outcome,{kind:'win',seats:[2]})
})

test('同牌可胡可碰：确认碰后其他胡家仍可胡，全部过胡才碰', () => {
  const source=0, claimant=1, other=3
  for(const [choice,otherChoice] of [['pon','pass'],['pon','win'],['pass','pass']]) {
    const g=game.newRound()
    Object.assign(g,{phase:'turn',turn:source,drawn:'1s',discards:8,firstDiscard:false,indicators:['white']})
    g.players[source].hand=tiles.parseCompactTiles('123456m 234567p E 1s')
    g.players[claimant].hand=tiles.parseCompactTiles('11s 222333444m NN')
    g.players[2].hand=tiles.parseCompactTiles('345678m 234p 456s E')
    g.players[other].hand=tiles.parseCompactTiles('23s CCC FFF PPP EE')
    game.takeTurn(g,{kind:'discard',tile:'1s'})
    assert.deepEqual(game.activeResponses(g).find(e=>e.seat===claimant).meldsAfterWin,['pon'])
    assert.throws(()=>game.respond(g,'openKan',claimant,true))
    game.respond(g,choice,claimant,true)
    assert.equal(g.phase,'response')
    assert.equal(g.players[claimant].melds.length,0)
    assert.ok(g.players[claimant].missedFan>=0)
    assert.equal(g.players[claimant].missedPon.includes('1s'),choice==='pass')
    assert.throws(()=>game.respond(g,choice,claimant,true))
    game.respond(g,otherChoice,other)
    if(otherChoice==='win') {
      assert.equal(g.phase,'ended')
      assert.deepEqual(g.results.map(w=>w.seat),[other])
    } else {
      assert.equal(g.phase,'turn')
      assert.equal(g.players[claimant].melds.length,choice==='pon'?1:0)
    }
  }
})
