import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate} from 'node:timers/promises'
import {tableHarness,pageSource} from '../tools/table-perf/render.mjs'
import clock from '../miniprogram/mahjong/exchange-clock.js'

const old='1m 2m 3m 4m 5m 6m 7m 8m 9m 2p 2p 3p 4p'.split(' ')
const hand='4m 5m 6m 7m 8m 9m 2p 2p 2p 2p 3p 3p 4p'.split(' ')
const selection={indices:[0,1,2],tiles:old.slice(0,3)}
const seats=[0,1,2,3].map(i=>({self:i===0,name:'seat'+i,ready:true}))
const game={round:1,dealer:1,turn:1,actor:null,phase:'exchange',eventNumber:0,options:[],results:[],
  openingScores:[0,0,0,0],dice:[],received:[],marks:[],indicators:[],submitted:false,wallCount:83,
  viewSeat:0,names:seats.map(x=>x.name),event:{seat:1,text:'开局'},kongPayments:[],
  players:seats.map((s,i)=>({handCount:i===1?14:13,score:0,river:[],melds:[],riichi:false,...(!i?{hand:old}:{})}))}
const before={version:2,game,seats,id:'demo',number:'offline',host:true}
const after={...before,version:3,exchangeAge:0,turnRemainingMs:12000,
  game:{...game,phase:'turn',eventNumber:1,actor:1,event:{seat:1,text:'换牌完成'},dice:[1,4],
    received:['2p','3p','2p'],marks:[11,9,8],exchangeSelection:selection,indicators:['2m'],wallCount:82,
    players:game.players.map((p,i)=>i?p:{...p,hand})}}

function table(watchMode=false) {
  const calls=[]
  const api={call(action,body){
    const req=Promise.withResolvers()
    calls.push({action,body,...req})
    return req.promise
  }}
  const {page:p,advance,measure}=tableHarness({api,callbackMs:22},'wx.showToast=()=>{};\n'+pageSource)
  Object.assign(p,{id:before.id,watchMode,watchGeneration:0,version:0,picks:[],audioPackReady:true,
    syncMusic(){},returnToScore(){this.returning=true},measureTable(){},
    tableSize:{windowWidth:844,windowHeight:390,safeArea:{left:50,right:794,bottom:353}}})
  p.data.vibration=false
  const accept=room=>measure(()=>p.accept(structuredClone(room)))
  accept(before)
  if(!watchMode){p.picks=selection.indices.slice();p.updateExchange()}
  const submit=()=>p.send('mjexchange',{indices:selection.indices,quickExchange:true,quickBotTurns:true})
  return {p,calls,accept,advance,submit}
}
const respond=async (req,room)=>{req.resolve({room:structuredClone(room)});await setImmediate()}
const present=p=>Array.from(p.data.hand,c=>c.ghost?null:c.tile)

test('回前台，旧换牌回包先到也不重摇骰子，复用正在读取的快照',async()=>{
  const {p,calls,submit,advance}=table()
  const sent=submit()
  p.onHide();advance(1050);p.onShow()
  assert.equal(calls[1].body.version,0)
  await respond(calls[0],after);await sent
  assert.ok(!p.data.motionStage)
  assert.equal(p.resumePending,true)
  assert.equal(calls.length,2)
  await respond(calls[1],{...after,exchangeAge:1100})
  assert.equal(p.data.motionStage,'flip')
  advance(1050+clock.landed-1100)
  assert.deepEqual(present(p),hand)
  assert.ok(p.data.exchangeGlow)
  assert.equal(calls.filter(c=>c.action==='mjexchange').length,1)
})

test('回前台的读请求若早于换牌生效，已确认的版本不能被旧快照解锁',async()=>{
  const {p,calls,submit,advance}=table()
  const sent=submit()
  p.onHide();p.onShow()
  await respond(calls[0],after);await sent
  await respond(calls[1],before)
  assert.equal(p.resumePending,true)
  submit()
  advance(0)
  assert.equal(calls[2].action,'mjstate')
  assert.equal(calls[2].body.version,0)
  await respond(calls[2],{...after,exchangeAge:1830})
  assert.equal(p.data.motionStage,'land')
  assert.equal(calls.filter(c=>c.action==='mjexchange').length,1)
})

test('回前台，已核实快照优先于跨后台迟到的成功或丢包，均不重发换牌',async()=>{
  for(const lost of [false,true]){
    const {p,calls,submit,advance}=table()
    const sent=submit()
    p.onHide();advance(830);p.onShow()
    await respond(calls[1],{...after,exchangeAge:830})
    assert.equal(p.data.motionStage,'flight')
    if(lost) calls[0].reject(Object.assign(Error('offline'),{connection:true}))
    else calls[0].resolve({room:after})
    await setImmediate()
    assert.equal(calls.length,2)
    await sent
    assert.equal(p.data.motionStage,'flight')
    advance(clock.landed)
    assert.deepEqual(present(p),hand)
    assert.equal(calls.filter(c=>c.action==='mjstate' && c.body.version===0).length,1)
    assert.equal(calls.filter(c=>c.action==='mjexchange').length,1)
  }
})

test('普通换牌未送达和回包丢失都只查一次当前状态，不擅自再提交',async()=>{
  for(const confirmed of [false,true]){
    const {p,calls,submit}=table()
    const sent=submit()
    calls[0].reject(Object.assign(Error('offline'),{connection:true}))
    await setImmediate()
    assert.deepEqual(calls.map(c=>c.action),['mjexchange','mjstate'])
    await respond(calls[1],confirmed?{...after,exchangeAge:1300}:before)
    await sent
    assert.equal(p.sending,false)
    assert.equal(p.data.canExchange,!confirmed)
    assert.equal(p.data.motionStage,confirmed?'hold':'')
    assert.equal(calls.length,2)
  }
})

test('切后台时清除飞行空位，恢复后按最新换入时间继续，旧计时器不再回写',async()=>{
  const {p,calls,accept,advance}=table()
  accept(after);advance(650)
  assert.equal(p.data.motionStage,'flight')
  p.onHide()
  assert.deepEqual(present(p),hand)
  advance(1830);p.onShow()
  await respond(calls[0],{...after,exchangeAge:1830})
  assert.equal(p.data.motionStage,'land')
  advance(clock.landed)
  assert.deepEqual(present(p),hand)
  assert.ok(p.data.exchangeGlow)
})

test('下一次出牌一到即让出换牌层，不让旧换牌计时器盖回牌桌',()=>{
  const {p,accept,advance}=table()
  accept(after);advance(670)
  accept({...after,version:4,exchangeAge:2010,game:{...after.game,eventNumber:2,turn:2,actor:2,
    exchangeSelection:null,event:{seat:1,text:'出牌',tile:'5m',voice:'5m'},
    players:after.game.players.map((x,i)=>i===1?{...x,river:['5m'],handCount:13}:x)}})
  assert.ok(!p.data.motionStage)
  assert.deepEqual(present(p),hand)
  advance(clock.revealEnd)
  assert.ok(!p.data.motionStage)
  assert.equal(p.data.players[1].river[0].tile,'5m')
})

test('同一事件服务端已落手时立即交还手牌，迟到的旧年龄不重放',()=>{
  const {p,accept,advance}=table()
  accept(after);advance(230)
  accept({...after,exchangeAge:2050})
  assert.deepEqual(present(p),hand)
  assert.ok(!p.data.motionStage)
  accept(after);advance(1400)
  assert.ok(!p.data.motionStage)
  assert.deepEqual(present(p),hand)
})

test('观战帧没有换出位置，直接看授权手牌与换入标记，不虚构发出的三张',()=>{
  const {p,accept,advance}=table(true)
  accept({...after,game:{...after.game,exchangeSelection:null}})
  advance(640)
  assert.equal(p.data.flightTiles.length,0)
  assert.deepEqual(present(p),hand)
  assert.deepEqual(Array.from(p.data.hand,(c,i)=>c.received?i:-1).filter(i=>i>=0),[8,9,11])
  assert.ok(p.data.exchangeGlow)
})

test('换牌中途停止观战或撤权后，清空换入信息并取消未完成的回调',async()=>{
  for(const status of ['closed','revoked','gone']){
    const {p,calls,accept,advance}=table(true)
    accept({...after,game:{...after.game,exchangeSelection:null}})
    advance(600)
    if(status==='gone')p.problem({status:404,message:'房间已结束或不存在'})
    else {
      const stop=p.readWatch()
      calls[0].resolve({status})
      await stop
    }
    assert.doesNotThrow(()=>advance(5500))
    assert.equal(p.g,null)
    assert.equal(p.data.watchVisible,false)
    assert.equal(p.data.hand.length+p.data.players.length+p.data.flightTiles.length+p.data.arrivals.length,0)
    assert.equal(p.data.received,'')
  }
})


const mine={...after,game:{...after.game,dealer:0,turn:0,actor:0,drawn:'5s',
  players:after.game.players.map((p,i)=>i?{...p,handCount:13}:{...p,handCount:14,hand:hand.concat('5s')})}}
const touch={identifier:5,clientX:200,clientY:300}
const start={currentTarget:{dataset:{index:2}},touches:[touch]}
const end={...start,touches:[],changedTouches:[touch]}

test('快照前点击、按住跨快照松手都不构成新牌的第一次选择',async()=>{
  for(const held of [false,true]){
    const {p,calls,accept,advance}=table()
    accept(mine)
    advance(680);p.onHide();advance(2200);p.onShow()
    p.startSwipe(start)
    if(!held){p.endSwipe(end);p.pick(end)}
    assert.equal(p.highlight,-1)
    await respond(calls[0],{...mine,exchangeAge:2200})
    if(held){p.endSwipe(end);p.pick(end)}
    assert.equal(p.highlight,-1)
    p.startSwipe(start);p.endSwipe(end);p.pick(end)
    assert.equal(p.highlight,2)
    assert.ok(calls.every(c=>c.action!=='mjturn'))
  }
})

test('订阅先确认换牌，旧写回包不妨碍下一次出牌，也不解开新操作的锁',async()=>{
  for(const lost of [false,true]){
    const {p,calls,submit,advance}=table()
    const reading=p.refresh(true)
    const sent=submit()
    await respond(calls[0],mine);await reading
    advance(clock.landed)
    p.pick(end)
    assert.equal(p.highlight,2)
    p.pick(end)
    const move=calls.find(c=>c.action==='mjturn')
    assert.ok(move)
    if(lost) calls[1].reject(Object.assign(Error('offline'),{connection:true}))
    else calls[1].resolve({room:mine})
    await sent
    await setImmediate()
    assert.equal(p.sending,true)
    p.pick(end)
    assert.deepEqual(calls.filter(c=>c.action!=='mjstate').map(c=>c.action),['mjexchange','mjturn'])
    await respond(move,{...mine,version:4,game:{...mine.game,eventNumber:2,phase:'turn',turn:1,actor:1}})
    assert.equal(p.sending,false)
  }
})


test('别人先确认不算自己的确认，跨后台丢包后立即查快照，不等旧订阅',async()=>{
  const {p,calls,submit,advance}=table()
  const sent=submit()
  p.onHide();p.onShow()
  await respond(calls[1],{...before,version:3})
  assert.equal(p.sending,true)
  advance(0)
  assert.equal(calls[2].body.wait,true)
  calls[0].reject(Object.assign(Error('offline'),{connection:true}))
  await setImmediate()
  assert.equal(calls[3]?.body.version,0)
  await respond(calls[3],{...after,version:4,exchangeAge:1220})
  await sent
  assert.equal(p.data.motionStage,'hold')
  await respond(calls[2],{...before,version:3})
  assert.equal(p.data.motionStage,'hold')
  assert.equal(calls.filter(c=>c.action==='mjexchange').length,1)
})

test('旧快照连续早于已确认版本，立即补读一次后沿用原有退避',async()=>{
  const {p,calls,submit,advance}=table()
  const sent=submit()
  p.onHide();p.onShow()
  await respond(calls[0],after);await sent
  await respond(calls[1],before);advance(0)
  await respond(calls[2],before);advance(699)
  assert.equal(calls.length,3)
  advance(700)
  assert.equal(calls[3].body.version,0)
  await respond(calls[3],{...after,exchangeAge:750})
  assert.equal(p.data.motionStage,'flight')
})

test('静态回放保留换入三张，切后台不触发实时换牌或新请求',()=>{
  const {p,calls,advance}=table()
  p.replayRound=1
  p.frames=[before.game,after.game]
  p.showReplayFrame(1)
  p.onHide();advance(6800);p.onShow()
  assert.deepEqual(Array.from(p.data.exchangeFaces,c=>c.tile),after.game.received)
  assert.ok(!p.data.motionStage)
  assert.deepEqual(calls,[])
})


test('返回牌桌先读到提交前同版本，继续单路等换牌确认，不等旧回包',async()=>{
  const {p,calls,submit,advance}=table()
  const pending=submit()
  p.onHide();p.onShow()
  await respond(calls[1],before)
  assert.equal(p.sending,true)
  advance(0)
  assert.equal(calls[2]?.action,'mjstate')
  assert.equal(calls[2].body.version,before.version)
  assert.equal(calls[2].body.wait,true)
  await respond(calls[2],{...mine,exchangeAge:700})
  await pending
  assert.equal(p.sending,false)
  assert.equal(p.data.motionStage,'flight')
  await respond(calls[0],mine)
  assert.equal(p.data.motionStage,'flight')
  assert.equal(calls.filter(c=>c.action==='mjexchange').length,1)
})

test('收回观战时取消未播完的宣告和结算，不再渲染已关闭的牌桌',()=>{
  const {p,advance}=table(true)
  let rendered=0,stopped=0
  p.kokushiIntro={}
  p.winShow={stop(){stopped++}}
  p.render=()=>{rendered++}
  p.closeWatchView('本场观战已结束')
  assert.equal(p.kokushiIntro,null)
  assert.equal(stopped,1)
  assert.equal(p.g,null)
  advance(3700)
  assert.equal(rendered,0)
})

test('摇骰途中切后台，恢复快照到达前不提前展示整理后的新牌',async()=>{
  const {p,accept,advance,calls}=table()
  accept(after)
  advance(320)
  p.onHide();advance(440);p.onShow()
  assert.equal(p.data.restoringExchange,true)
  await respond(calls[0],{...after,exchangeAge:630})
  assert.equal(p.data.restoringExchange,false)
  assert.equal(p.data.motionStage,'flight')
  assert.equal(present(p)[3],old[3])
})

test('横屏刚就绪时重新量牌桌，换入角标与落点按实际手牌位置计算',()=>{
  const {p,accept,advance}=table()
  const measured={windowWidth:844,windowHeight:390,safeArea:{left:51,right:793,bottom:369}}
  p.tableSize={windowWidth:844,windowHeight:346,safeArea:{left:51,right:793,bottom:325}}
  p.measureTable=()=>{p.tableSize=measured}
  accept(after)
  advance(clock.diceEnd)
  assert.equal(p.motion.screen,measured)
  assert.ok(Math.abs(parseFloat(p.data.arrivals[0].style.match(/--hy:([^;]+)/)[1])-85.065)<.01)
  const y=Number(p.data.flightTiles[0].style.match(/--f0:translate3d\([^,]+,([\d.]+)px/)[1])
  assert.ok(Math.abs(y-(369-.191*390/2-8))<.1)
})

test('确认时保留原来三张选牌用于退场，首段后移除，晚入不重现面板',()=>{
  const {p,accept,advance}=table()
  accept(after)
  assert.equal(p.data.canExchange,false)
  assert.deepEqual(Array.from(p.data.swapExit.slots,c=>c.tile),selection.tiles)
  advance(clock.diceEnd)
  assert.equal(p.data.swapExit,null)
  const late=table()
  late.accept({...after,exchangeAge:200})
  assert.equal(late.p.data.motionStage,'dice')
  assert.ok(!late.p.data.swapExit)
})
