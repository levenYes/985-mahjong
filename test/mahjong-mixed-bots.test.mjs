import test from 'node:test'
import assert from 'node:assert/strict'
import {localTable} from './local-room.mjs'
import {mounted} from './wechat-page.mjs'
import game from '../miniprogram/mahjong/engine/table.js'
import {DatabaseSync} from 'node:sqlite'
import {easy,botName,chooseBot,exchangeBot,playBot} from '../server/peak-bots.mjs'
import {replayDeal} from '../miniprogram/mahjong/fair/verify.js'

async function table(t,n=2,variant='985'){
  const h=await localTable(t)
  const devices=Array.from({length:n},()=>h.device())
  await Promise.all(devices.map(d=>d.boot()))
  const {room:{id,number}}=await devices[0].page.call('mjcreate',{roundLimit:4,variant,confirmBotFill:true})
  const call=(i,action,body={})=>devices[i].page.call(action,{id,...body})
  for(const d of devices.slice(1))await d.page.call('mjjoin',{number,supportsSichuan:true,bloodVersion:2})
  for(const i of devices.keys())await call(i,'mjready')
  const current=async i=>(await devices[i].page.call('mjcurrent')).room
  const start=async (botLevel,i=0)=>call(i,'mjstart',{version:(await current(i)).version,confirmedBots:4-n,botLevel})
  return {h,call,current,start}
}
test('混合桌省略档位默认降级，房主才可选择，换局保留，续桌由房主重新选择',async t=>{
  const {h,call,current,start}=await table(t)
  await assert.rejects(start('classic',1),e=>e.status===403)
  for(const bad of ['','unknown','toString',null,[],{}])await assert.rejects(start(bad),e=>e.status===400)
  const {room}=await start()
  assert.deepEqual(room.game.players.slice(2).map(p=>p.botLabel),['降级3','降级4'])
  assert.deepEqual(room.game.names.slice(2),['机器人3','机器人4'])
  for(let round=1;round<=4;round++){
    assert.equal((await current(1)).game.players[1].botLabel,'降级3')
    const {room:{drawConsent:{proposal}}}=await call(0,'mjdrawrequest',{round,revision:0})
    await call(1,'mjdrawvote',{round,proposal,agree:true})
    if(round<4)for(const i of [0,1])await call(i,'mjnext',{round})
  }
  await assert.rejects(call(1,'mjrematch',{botLevel:'classic'}),e=>e.status===403)
  await call(0,'mjrematch',{botLevel:'tianjiang',confirmedBots:2})
  await call(0,'mjrematch',{botLevel:'classic',confirmedBots:2})
  await h.restart()
  const next=(await call(1,'mjrematch')).room
  assert.notEqual(next.id,room.id)
  assert.equal(next.game.players[1].botLabel,'天降3')
  assert.equal((await call(0,'mjmatches')).items[0].participants[2].key,'bot:机器人3')
})
test('真人满桌、单人好友桌与川麻不能设置混合档位',async t=>{
  for(const [n,v] of [[4,'985'],[1,'985'],[2,'sichuan']]){
    const {start}=await table(t,n,v)
    await assert.rejects(start('tianjiang'),e=>e.status===400)
    assert.ok((await start()).room.game.players.every(p=>!p.botLabel))
  }
})
test('三人混合四档均能换牌、机器人行动、读回同桌档位并重演牌局',async t=>{
  for(const [botLevel,label] of Object.entries({easy:'降级',classic:'初代',terminator:'终结者',tianjiang:'天降'})){
    const {h,start,current,call}=await table(t,3)
    await start(botLevel)
    for(const i of [0,1,2]){
      const g=(await current(i)).game, hand=g.players[0].hand, indices=[]
      assert.equal(g.players[3-i].botLabel,label+'4')
      for(const tile of game.suggestExchange(hand))indices.push(hand.findIndex((v,k)=>v===tile&&!indices.includes(k)))
      await call(i,'mjexchange',{round:1,indices})
    }
    // Use the room scheduler, including delayed bot replies, through settlement.
    for(let step=0;step<450;step++){
      h.advance(12000)
      const room=(await call(0,'mjstate')).room, g=room.game
      if(g.phase==='ended')break
      const views=g.actor===0?[room]:[room,await current(1),await current(2)]
      const i=views.findIndex(v=>v.game.actor===0 && v.version===room.version)
      if(i===-1)continue
      const view=views[i]
      const params={round:1,version:view.version}
      if(g.phase==='kokushiRoll')await call(i,'mjkokushiroll',params)
      else{
        const turn=g.phase==='turn'
        const kind=view.game.options.some(o=>o.kind==='win')?'win':turn?'discard':'pass'
        await call(i,turn?'mjturn':'mjrespond',{...params,kind,index:view.game.players[0].hand.length-1})
      }
    }
    const end=(await current(0)).game
    assert.equal(end.phase,'ended')
    replayDeal(end,0,()=>{})
  }
})
test('新桌自动补位和手选降级均锁定新版，重启后旧桌仍保留旧版',async t=>{
  for(const level of [undefined,'easy']){
    const {h,start,current}=await table(t)
    const {room}=await start(level)
    const db=new DatabaseSync(h.file)
    try{
      const version=()=>JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(room.id).data).mixedBotVersion
      assert.equal(version(),'easy-v2')
      db.prepare("UPDATE mahjong_rooms SET data=json_set(data, '$.mixedBotVersion', 'easy-v1') WHERE id=?").run(room.id)
      await h.restart()
      assert.equal((await current(0)).game.players[2].botLabel,'降级3')
      assert.equal(version(),'easy-v1')
    }finally{db.close()}
  }
})
for(const version of ['easy-v1',easy])test(version+' 降级机器人照常胡牌，能合法打完每局',()=>{
  assert.equal(botName(version),'降级')
  for(let n=1;n<=10;n++){
    const g=game.newRound(null,20,{key:n.toString(16).padStart(64,'0')})
    game.exchangeAll(g,g.players.map(p=>exchangeBot(version,p.hand)))
    g.pending={tile:'east',kind:'discard'}
    for(const response of [true,false])assert.equal(chooseBot(version,g,0,[{kind:'win'}],response).kind,'win')
    g.pending=null
    for(let i=0;i<500&&g.phase!=='ended';i++)playBot(game,g,game.actor(g),version)
    assert.equal(g.phase,'ended')
  }
})
test('选档不会立即开局，取消后重开默认降级，确认时提交当前档位',async()=>{
  const ui=mounted('table',{},{}),p=ui.page,calls=[]
  p.active=true;p.send=(...args)=>calls.push(args)
  p.setData({waiting:true,host:true,allReady:true,emptySeats:1,selfReady:true})
  p.startRoom()
  assert.equal(p.data.choiceCard.botLevel,'easy')
  await ui.use('selectBot',{match:{'data-value':'terminator'}})
  assert.equal(calls.length,0)
  p.closeChoice();p.startRoom()
  assert.equal(p.data.choiceCard.botLevel,'easy')
  await ui.use('selectBot',{match:{'data-value':'classic'}})
  await ui.use('submitChoice')
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[['mjstart',{confirmedBots:1,botLevel:'classic'}]])
})

test('房主续桌档位无效时旧场不变，离桌真人不显示为机器人',async t=>{
  const {call,start,current}=await table(t)
  await start('terminator')
  for(let round=1;round<=4;round++){
    const {room:{drawConsent:{proposal}}}=await call(0,'mjdrawrequest',{round,revision:0})
    await call(1,'mjdrawvote',{round,proposal,agree:true})
    if(round<4)for(const i of [0,1])await call(i,'mjnext',{round})
  }
  await call(1,'mjrematch')
  await assert.rejects(call(0,'mjrematch',{confirmedBots:2,botLevel:'bad'}))
  assert.equal((await current(0)).game.players[2].botLabel,'终结者3')
  await call(1,'mjleave')
  const g=(await current(0)).game
  assert.equal(g.players[1].botLabel,undefined)
  assert.equal(g.players[2].botLabel,'终结者3')
})

test('新版降级按初代换牌，旧版保留原换牌，两者都只使用自己的手牌和公开信息',()=>{
  let different=false
  for(let n=0;n<12;n++){
    const g=game.newRound(null,20,{key:n.toString(16).padStart(64,'0')})
    const hand=g.players[0].hand
    const picks=exchangeBot(easy,hand)
    assert.deepEqual(picks,exchangeBot('classic-v1',hand))
    assert.ok(game.validExchange(picks))
    if(picks.join()!==exchangeBot('easy-v1',hand).join())different=true
    game.exchangeAll(g,g.players.map(p=>game.suggestExchange(p.hand)))
    const k=g.turn, options=game.turnOptions(g)
    const versions=['easy-v1',easy]
    const expected=versions.map(v=>chooseBot(v,g,k,options,false))
    for(const [i,p] of g.players.entries())if(i!==k)
      Object.defineProperty(p,'hand',{get(){throw Error('读取了其他人的手牌')}})
    g.wall={length:g.wall.length}
    assert.deepEqual(versions.map(v=>chooseBot(v,g,k,options,false)),expected)
  }
  assert.equal(different,true)
})
test('房主续桌可选档，其他人确认不带档位，满桌与川麻无选择入口',async()=>{
  const ui=mounted('table',{},{}),p=ui.page,calls=[]
  p.active=true;p.g={matchFinished:true};p.send=(...args)=>calls.push(args)
  p.setData({host:true,rematch:{total:2}})
  p.rematch()
  await ui.use('selectBot',{match:{'data-value':'tianjiang'}})
  await ui.use('submitChoice')
  assert.equal(calls[0][1].botLevel,'tianjiang')
  p.setData({host:false});p.rematch()
  assert.equal(calls.length,1)
  await ui.use('submitChoice')
  assert.equal(calls[1][1].botLevel,undefined)
  p.setData({host:true,waiting:true,allReady:true,emptySeats:0});p.startRoom()
  assert.equal(calls[2][0],'mjstart')
  p.setData({blood:true,emptySeats:1});p.startRoom()
  assert.equal(p.data.choiceCard.botLevels,undefined)
})

test('新版降级保留中盘简化取舍，开局做牌和残局防守恢复初代判断',()=>{
  function compare(n,discards,seat,oldTile,classicTile,expected){
    const g=game.newRound(null,20,{key:n.toString(16).padStart(64,'0')})
    game.exchangeAll(g,g.players.map(p=>game.suggestExchange(p.hand)))
    for(let i=0;i<500 && g.phase!=='ended';i++){
      const k=game.actor(g)
      if(g.phase==='turn' && k===seat && g.discards===discards){
        const options=game.turnOptions(g)
        assert.deepEqual(options,[])
        const discard=v=>chooseBot(v,g,k,options,false).tile
        assert.equal(discard('easy-v1'),oldTile)
        assert.equal(discard('classic-v1'),classicTile)
        assert.equal(discard(easy),expected)
        return
      }
      playBot(game,g,k,'classic-v1')
    }
    assert.fail('未到达目标出牌轮次')
  }
  compare(1,0,2,'west','3m','3m')
  compare(2,30,0,'red','5s','red')
  compare(2,32,2,'2s','6m','2s')
  compare(38,41,0,'8m','1s','1s') // 两家已立直，仍在中盘
  compare(6,50,1,'4m','4s','4s')
  compare(6,66,1,'7m','7p','7p')
})

test('快速行牌仅在有机器人且所有真人支持时开启，重发和重进不改变选择',async t=>{
  for(const [flags,quick] of [[[true,true],true],[[undefined,true],false],[[true,'true'],false],[[true,true,true,true],false]]){
    const {h,call,start,current}=await table(t,flags.length)
    await start()
    for(const [i,quickBotTurns] of flags.entries()){
      const {game:g}=await current(i),hand=g.players[0].hand,indices=[]
      for(const tile of game.suggestExchange(hand))indices.push(hand.findIndex((v,k)=>v===tile&&!indices.includes(k)))
      const submit=flag=>call(i,'mjexchange',{round:1,indices,quickExchange:true,quickBotTurns:flag})
      const first=await submit(quickBotTurns)
      if(!i)assert.equal((await submit(!quickBotTurns)).room.version,first.room.version)
    }
    await h.restart()
    const room=await current(0)
    assert.equal(!!room.quickBotTurns,quick)
    assert.equal(room.turnRemainingMs,12000)
  }
})
