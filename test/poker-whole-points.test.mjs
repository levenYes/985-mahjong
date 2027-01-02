import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { act, deal, options } from '../server/poker/engine.mjs'
import { createPoker } from '../server/poker/rooms.mjs'

const whole = { wholePoints:true }
const timed = { edition:3, turnSeconds:12 }
const sum = values => values.reduce((a,b) => a+b, 0)
function checkMoney(hand, total) {
  const { stacks, pot, streetBets, committed, history, result } = hand
  const amounts = [pot, ...stacks, ...streetBets, ...committed, ...history.flatMap(h => [h.paid,h.to,h.potBefore])]
  assert.equal(sum(committed), pot)
  assert.equal(sum(history.map(h => h.paid)), pot)
  assert.equal(sum(stacks) + (result ? 0 : pot), total)
  if (result) {
    amounts.push(...result.payouts, ...result.net, ...result.pots.map(p => p.amount))
    assert.equal(sum(result.payouts), pot)
    assert.equal(sum(result.pots.map(p => p.amount)), pot)
    assert.equal(sum(result.net), 0)
  }
  assert.ok(amounts.every(n => Number.isSafeInteger(n) && n % 50 === 0))
}

function play(hand, ...moves) {
  for (const move of moves) {
    act(hand, hand.actor, typeof move === 'number' ? {action:'raise', raiseTo:move} : {action:move})
  }
}

test('PK-W1 整分发牌及每街加注均由引擎校验，序列化后仍拒绝且不扣筹或让位', () => {
  const hand = JSON.parse(JSON.stringify(deal([1000,1000],0,whole)))
  for (const street of [0,1]) {
    assert.equal(hand.street, street)
    const before = structuredClone(hand)
    for (const raiseTo of [251,199.9,249,999,'250']) {
      assert.throws(() => act(hand,hand.actor,{action:'raise',raiseTo,wholePoints:false,bot:true}), {status:400})
      assert.deepEqual(hand, before)
    }
    play(hand,250,'call')
    checkMoney(hand,2000)
  }
  play(hand,'check','check','check','check')
  checkMoney(hand,2000)
  assert.throws(() => deal([499,501],0,whole), {status:400})
  for (const wholePoints of [null,1,'true']) {
    assert.throws(() => deal([500,500],0,{wholePoints}), {status:400})
  }
})

test('PK-W2 同一主池按庄左第一位赢家分一整分，无标记手牌保留旧分法', () => {
  for (const rules of [whole,{}]) {
    const hand = deal([150,150,150],0,rules)
    hand.holes = [['Ks','Kc'],['Qs','Qc'],['Kd','Kh']]
    hand.runout = ['2s','3d','7h','9s','Tc']
    play(hand,150,'call','call')
    assert.deepEqual(hand.result.pots,[{amount:450,winners:[2,0],refund:false}])
    assert.deepEqual(hand.result.payouts,rules.wholePoints ? [200,0,250] : [225,0,225])
    if (rules.wholePoints) checkMoney(hand,450)
  }
})

test('PK-W3 多人短跟注后，主池、边池的余分和未跟注退回分别归账', () => {
  const hand = deal([400,250,200,250],0,whole)
  hand.holes = [['Qs','Qc'],['Ks','Kc'],['As','Ac'],['Kd','Kh']]
  hand.runout = ['2s','3d','7h','9s','Tc']
  play(hand,250,400,'call','call')
  assert.deepEqual(hand.result.pots,[
    {amount:800,winners:[2],refund:false},
    {amount:150,winners:[1,3],refund:false},
    {amount:150,winners:[0],refund:true}
  ])
  assert.deepEqual(hand.result.payouts,[150,100,800,50])
  checkMoney(hand,1100)
})

function table(t, decide) {
  const db = new DatabaseSync(':memory:')
  let clock = 1000, serial = 0
  const bots = { roster:() => Array.from({length:7},(_,i) => ({name:'陪练'+i,model:'evo'})), decide }
  const open = () => createPoker({ db, bots, now:() => clock })
  let poker = open()
  t.after(() => { poker.close(); db.close() })
  const send = (i, body) => poker.request({id:'p'+i,name:'玩家'+i},body)
  const state = async (i=0) => (await send(i,{op:'state'})).room
  const write = async (i, op, fields, room={}) => (await send(i,{
    key:'k'+ ++serial, op, id:room.id, version:room.version, ...fields
  })).room
  const read = () => JSON.parse(db.prepare('SELECT data FROM poker_rooms').get().data)
  function reopen(legacy=false) {
    poker.close()
    if (legacy) {
      const stored = read()
      delete stored.wholePoints
      if (stored.hand) delete stored.hand.wholePoints
      db.prepare('UPDATE poker_rooms SET data=?').run(JSON.stringify(stored))
    }
    poker = open()
  }
  async function friends(rules=timed) {
    const lobby = await write(0,'create',{mode:'friends',wholePoints:false,...rules})
    const joined = await write(1,'join',{code:lobby.code,edition:3,wholePoints:false})
    return write(0,'start',{},joined)
  }
  return {db,send,state,write,read,reopen,friends,advance:ms => { clock+=ms }}
}

test('PK-W4 各版新建好友桌和练习桌由服务端锁定整分，与计时独立，不允许创建者或加入者关闭', async t => {
  for (const mode of ['friends','solo']) for (const rules of [{},{edition:2},{edition:3},timed]) {
    const x = table(t)
    const lobby = await x.write(0,'create',{mode,...rules,wholePoints:false,key:'create'})
    assert.equal(lobby.wholePoints,true)
    assert.equal(x.read().wholePoints,true)
    const game = mode === 'solo' ? lobby : await x.write(0,'start',{},
      await x.write(1,'join',{edition:3,code:lobby.code,wholePoints:false}))
    assert.equal(game.wholePoints,true)
    assert.ok(game.hand.stacks.every((n,i) => n + game.hand.committed[i] === 10000))
    assert.deepEqual(game.hand.history.filter(h => ['sb','bb'].includes(h.action)).map(h => h.paid), [50,100])
    assert.equal(game.turnSeconds,rules.turnSeconds)
    x.reopen()
    assert.deepEqual(await x.write(0,'create',{mode,...rules,key:'create'}),game)
  }
})

for (const rules of [{},{edition:2}]) test('PK-W11 旧版入口新开桌也只能下整分，版本 '+(rules.edition||1), async t => {
  const x = table(t)
  const game = await x.friends(rules)
  const before = x.read()
  await assert.rejects(x.write(0,'act',{action:'raise',raiseTo:251,wholePoints:false},game), {status:400})
  if (rules.edition === 2) await assert.rejects(x.write(0,'topup',{amount:5},game), {status:400})
  assert.deepEqual(x.read(),before)
  const raised = await x.write(0,'act',{action:'raise',raiseTo:250},game)
  assert.equal(raised.hand.streetBets[0],250)
  const end = await x.write(1,'act',{action:'fold'},raised)
  assert.ok(end.hand.stacks.every(n => n%50 === 0))
})

for (const op of ['act','topup']) test('PK-W5 新桌拒绝非整分 '+op+'，无扣款、换人、推进、回执或自动凑整', async t => {
  const x = table(t)
  const game = await x.friends()
  const before = x.read()
  for (const n of [251,199.9,249,1,0,-50,'250',null]) {
    const fields = op === 'act' ? {action:'raise',raiseTo:n} : {amount:n}
    await assert.rejects(x.write(0,op,{...fields,wholePoints:false,bot:true,key:'bad'},game), {status:400})
    assert.deepEqual(x.read(),before)
    assert.deepEqual(await x.state(),game)
    assert.equal((await x.send(0,{op:'state',key:'bad'})).accepted,false)
  }
  x.advance(12000)
  const invalid = op === 'act' ? {action:'raise',raiseTo:251} : {amount:251}
  await assert.rejects(x.write(0,op,invalid,game), {status:400})
  assert.deepEqual(x.read(),before)
  const timedOut = await x.state()
  assert.equal(timedOut.hand.history.at(-1).timeout,true)
  assert.equal(timedOut.version,game.version+1)
})

test('PK-W6 合法一分补入、加注回包丢失、围观、候补与重新发牌沿用同一余额和规则', async t => {
  const x = table(t)
  const game = await x.friends()
  const add = {op:'topup',amount:50,id:game.id,version:game.version,key:'add'}
  const raise = {op:'act',action:'raise',raiseTo:250,id:game.id,version:game.version,key:'raise'}
  await x.send(0,add)
  await x.send(0,raise)
  x.reopen()
  const after = await x.state()
  for (const request of [add,raise]) {
    assert.deepEqual((await x.send(0,request)).room,after)
    assert.equal((await x.send(0,{op:'state',key:request.key,resolve:true})).accepted,true)
  }
  assert.equal(after.players[0].pending,50)
  assert.equal(after.hand.history.at(-1).to,250)
  const done = await x.write(1,'act',{action:'fold'},after)
  checkMoney(done.hand,20000)
  assert.deepEqual(done.hand.stacks,[10150,9850])
  const watcher = await x.write(1,'watch',{},done)
  const queued = await x.write(1,'sit',{},watcher)
  assert.equal(watcher.watching,true)
  assert.equal(queued.phase,'queued')
  assert.equal(queued.players[queued.me].balance,9850)
  x.reopen()
  assert.deepEqual(await x.state(1),queued)
  x.advance(4000)
  const next = await x.state()
  for (const view of [after,done,watcher,queued,next]) assert.equal(view.wholePoints,true)
  assert.deepEqual(next.hand.stacks.map((n,i) => n + next.hand.committed[i]), [10200,9850])
  assert.deepEqual(next.players.map(p => [p.total,p.added,p.pending]),[[150,50,0],[-150,0,0]])
  checkMoney(next.hand,20050)
  assert.deepEqual((await x.send(0,add)).room,next)
})

test('PK-W7 未标记的旧桌保留小额、计时和历史回执，重连和下一手不迁移', async t => {
  for (const rules of [{},{edition:2},timed]) {
    const x = table(t)
    const game = await x.friends(rules)
    x.reopen(true)
    const old = await x.state()
    assert.equal('wholePoints' in old,false)
    const ante = rules.edition === 3 ? 50 : 0
    const topup = rules.edition ? 20 : 0
    if (topup) await x.write(0,'topup',{amount:topup,wholePoints:true},old)
    const command = {op:'act',key:'original',action:'raise',raiseTo:251,id:old.id,version:old.version}
    const raised = (await x.send(0,command)).room
    x.reopen()
    assert.equal(raised.hand.stacks[0],10000-ante-251)
    assert.deepEqual((await x.send(0,{...command,wholePoints:true})).room,raised)
    const done = await x.write(1,'act',{action:'fold'},raised)
    await x.write(0,'next',{},done)
    const next = await x.write(1,'next',{},done)
    assert.equal('wholePoints' in next,false)
    assert.equal('wholePoints' in x.read(),false)
    assert.equal(next.hand.stacks[0]+next.hand.committed[0],10000+ante+100+topup)
    assert.deepEqual((await x.send(0,command)).room,await x.state(0))
    const end = await x.write(1,'act',{action:'fold'},next)
    await x.write(0,'leave',{},end)
    const fresh = await x.write(0,'create',{mode:'solo',...timed})
    assert.deepEqual((await x.send(0,command)).room,fresh)
  }
})

test('PK-W8 陪练按合法范围就近取整，普通加注不得变全下，明确全下和旧桌保持原额', async t => {
  for (const [raw,expected,legacy] of [[251,250],[279,300],[9999,9950],[10000,10000],[251,251,true]]) {
    const x = table(t, model => ({model,action:'raise',raiseTo:raw}))
    const game = await x.write(0,'create',{mode:'solo',...timed})
    if (legacy) x.reopen(true)
    await x.write(0,'act',{action:'call'},game)
    x.advance(1500)
    const next = await x.state()
    const last = next.hand.history.at(-1)
    assert.deepEqual([last.model,last.action,last.to,last.allIn],['evo','raise',expected,raw===10000])
    assert.equal(next.players[last.seat].model,'evo')
    if (!legacy) checkMoney(next.hand,80000)
  }
})

test('PK-W9 陪练的非法金额、无加注权或冒名不会因取整变合法，失败后仅按实际补位者记账', async t => {
  for (const [raw,noRaise,wrongModel] of [[199],[10001],[250.5],['250'],[null],[251,true],[251,false,true]]) {
    let retry = false
    const x = table(t, model => retry ? {model:'honest',action:'fold'} :
      {model:wrongModel ? 'zero' : model,action:'raise',raiseTo:raw})
    const game = await x.write(0,'create',{mode:'solo',...timed})
    const action = noRaise ? {action:'raise',raiseTo:10000} : {action:'call'}
    await x.write(0,'act',action,game)
    const before = x.read()
    if (noRaise) assert.equal(options(before.hand).maxRaiseTo,null)
    x.advance(1500)
    await assert.rejects(x.state(), {status:503})
    assert.deepEqual(x.read(),before)
    retry = true
    const result = await x.state()
    const last = result.hand.history.at(-1)
    assert.deepEqual([last.model,last.action,result.players[last.seat].model], ['honest','fold','honest'])
  }
})

test('PK-W10 三人桌全下平分 403 积分，庄左所得余分与旧桌小数分别写回本人余额并带到下一手', async t => {
  for (const legacy of [false,true]) {
    const x = table(t)
    const lobby = await x.write(0,'create',{mode:'friends',...timed})
    if (legacy) x.reopen(true)
    for (const i of [1,2]) await x.write(i,'join',{edition:3,code:lobby.code})
    const game = await x.write(0,'start',{},await x.state())
    assert.deepEqual(game.players.map(p => p.name),['玩家0','玩家2','玩家1'])
    const stored = x.read()
    stored.hand.holes = [['2c','3c'],['4c','5c'],['6c','7c']]
    stored.hand.runout = ['Ts','Js','Qs','Ks','As']
    x.db.prepare('UPDATE poker_rooms SET data=?').run(JSON.stringify(stored))
    const raised = await x.write(2,'act',{action:'raise',raiseTo:9950},game)
    const folded = await x.write(1,'act',{action:'fold'},raised)
    const end = await x.write(0,'act',{action:'call'},folded)
    assert.deepEqual(end.hand.result.pots,[{amount:20150,winners:[1,0],refund:false}])
    const balances = legacy ? [10075,10075,9850] : [10050,10100,9850]
    assert.deepEqual(end.hand.stacks,balances)
    assert.deepEqual(end.players.map(p => p.total),balances.map(n => n-10000))
    if (!legacy) checkMoney(end.hand,30000)
    x.reopen()
    const saved = x.db.prepare('SELECT chips FROM poker_balances WHERE room=? AND person=?')
    for (const i of [0,1,2]) {
      const own = await x.state(i)
      assert.equal(saved.get(own.id,'p'+i).chips,balances[own.me])
      if (legacy) await x.write(i,'next',{},end)
    }
    if (!legacy) x.advance(9500)
    const next = await x.state()
    assert.equal(next.number,2)
    assert.deepEqual(next.hand.stacks.map((n,i) => n + next.hand.committed[i]),balances)
  }
})
