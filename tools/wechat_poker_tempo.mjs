// Real-time turns in the muted simulator and the local HTTP fixture. Drive
// the same controls as a player. Do not change the room clock or the page.
import assert from 'node:assert/strict'
import {rankName,score} from '../server/poker/hands.mjs'
import {friend,invalidEntry,startCash} from './wechat_poker_extra.mjs'

export async function practiceTurn({page,tap,see,capture,exit,still,checkPref}) {
  const start=await startCash(tap,see)
  const first=await see(s=>s.room?.options&&s.seconds>0,'练习首手计时')
  const {id,deadline,version}=first.room
  assert.equal(first.room.turnSeconds,12)
  assert.equal(first.room.cash,true)
  assert.ok(first.seconds>=11&&first.seconds<=12)
  assert.deepEqual([first.bb,first.v.self.stack,first.v.pot,first.v.callText],[false,'1000','35 积分','20'])
  assert.deepEqual(first.v.quick.map(q=>q.text),['38','48','57','75','86'])
  const photos=first.v.seats.map(p=>p.photo)
  assert.equal(new Set(photos).size,8)
  for(const url of photos)assert.match(url,/^\/poker\/animals\/[a-z]+\.jpg$/)
  await still()
  assert.ok(await page.$('.fold-action .turn-clock'))
  assert.ok(!Object.hasOwn(first,'compact'))
  assert.equal(first.v.stakes,'5/10/20')
  assert.ok(await page.$('.turn-clock .turn-marker'))
  assert.ok(await page.$('.history-link'))
  assert.ok(await page.$('.stats-link'))
  assert.equal((await (await page.$('.pot')).text()).trim(),'35')
  await capture('points')
  await tap('alarm')
  await see(s=>s.room.deadline===deadline && !s.sheet && s.room.version===version,'闹钟不改时限或牌局')
  await tap('my-stack')
  await see(s=>s.bb&&!s.sheet&&s.v.self.balance==='100 BB'&&s.v.pot==='3.5 BB','点自己余额切换 BB',2500)
  await capture('big-blinds')
  await tap('rival-stack')
  await see(s=>!s.bb&&!s.sheet&&s.v.callText==='20','点对方余量切回积分',2500)
  await checkPref('points')
  await tap('show-raise')
  await see(s=>s.sheet==='raise'&&s.edit==='48','按积分自由加注')
  await invalidEntry(page,see,'raise','45.01',version)
  await invalidEntry(page,see,'raise','45.02',version)
  await capture('invalid-points')
  await (await page.$('.amount-input')).input('45')
  await see(s=>s.amount===2250&&!s.invalid&&s.summary==='45 积分'&&s.raiseLeft==='955 积分','加到整 45 积分')
  await tap('pot')
  const bb=await see(s=>s.bb&&s.sheet==='raise'&&s.amount===2250&&s.edit==='4.5','点底池等值切换',3000)
  await checkPref('bb')
  assert.equal(bb.room.deadline,deadline)
  assert.equal(bb.room.version,version)
  assert.equal(bb.raiseLeft,'95.5 BB')
  assert.deepEqual(bb.v.seats.map(p=>p.photo),photos)
  await capture('unit-draft')
  const due=await see(s=>s.urgent&&s.seconds<=3&&s.seconds>0,'最后 3 秒提醒',12000)
  assert.equal(due.sheet,'raise')
  assert.ok(await page.$('.context-time.hurry'))
  await capture('last-three')
  const closed=await see(s=>s.room?.hand?.history.some(a=>a.timeout),'超时自动弃牌',5500)
  const waited=Date.now()-start
  assert.ok(waited>=11700&&waited<=14500,'真实倒计时 '+waited+'ms')
  assert.equal(closed.room.id,id)
  assert.equal(closed.room.version,version+1)
  assert.equal(closed.v.myLast,'超时弃牌')
  assert.equal(closed.room.hand.stacks[0],50000)
  assert.deepEqual([closed.seconds,closed.sheet,closed.prefold],[0,'',false])
  assert.equal(await page.$('.confirm-raise'),null)
  const times=[Date.now()]
  await capture('time-fold')
  const seats=[]
  for(let i=1;i<=3;i++) {
    const step=await see(s=>s.room?.version>=closed.room.version+i,'弃牌后陪练第 '+i+' 步',6500)
    times.push(Date.now())
    assert.equal(step.room.version,closed.room.version+i)
    const last=step.room.hand.history.at(-1)
    seats.push([last.seat,last.action,last.paid])
    assert.equal(last.model,'z4t')
    assert.equal(step.room.deadline,null)
    assert.equal(step.room.options,null)
    assert.deepEqual(step.v.seats.map(p=>p.photo),photos)
    await capture('pace-'+i)
  }
  const gaps=times.slice(1).map((n,i)=>n-times[i])
  console.log('[985Poker] 练习首手超时毫秒',waited,'弃牌后三次陪练席位/动作/金额',JSON.stringify(seats),'画面间隔毫秒',gaps)
  assert.ok(gaps.every(ms=>ms>=1270),'机器人动作不能挤在一起')
  // Encoding the third screenshot can use nearly the entire next bot turn.
  // Confirm on a fresh version without retrying or bypassing a stale click.
  await see(s=>s.v.done||s.room?.version>closed.room.version+3,'离桌前确认新的陪练动作或结算',6500)
  await exit()
}

export async function checkOnReturn({legacyFriends,local,see,tap,wait,capture,exit,enter,back,still,menu}) {
  const {room:peer}=await friend(local,'计时测试')
  const move=async action=>{
    const r=await peer('state')
    assert.equal(r.hand.actor,r.me)
    return peer('act',{id:r.id,version:r.version,action})
  }
  await legacyFriends()
  const {room:table}=await see(s=>s.room?.phase==='waiting','回桌测试开桌')
  assert.equal(table.turnSeconds,12)
  await peer('join',{code:table.code,invite:table.id})
  await see(s=>s.room?.players.length===2,'测试牌友入座')
  await tap('start-table')
  const {room:first}=await see(s=>s.room.options?.toCall===50,'回桌测试起手')
  await still()
  await menu()
  await tap('show-away-next')
  await tap('confirm-away-next')
  const planned=await see(s=>!s.sheet&&s.room.awayNext&&s.room.options,'下手暂离不影响当前手')
  assert.equal(planned.room.deadline,first.deadline)
  assert.equal((await peer('state')).awayNext,false)
  await capture('scheduled-away')
  await menu()
  await tap('cancel-away-next')
  const cancelled=await see(s=>!s.sheet&&!s.room.awayNext&&s.room.options,'本手结算前撤销暂离')
  assert.equal(cancelled.room.deadline,first.deadline)
  assert.equal(cancelled.room.actionVersion,first.actionVersion)
  await tap('call-action')
  await see(s=>s.room.hand.actor===1,'补齐小盲')
  await move('check')
  await move('check')
  const before=await see(s=>s.room.options?.legal.includes('check')&&s.room.hand.street===1,'翻牌可过牌')
  await still()
  await tap('fold-action')
  await see(s=>s.sheet==='freeFold','确认弃牌时仍然计时')
  await capture('check-confirm')
  await tap('close-sheet')
  const leftAt=Date.now()
  await back()
  await wait(Math.max(0,12300-(Date.now()-leftAt)))
  const after=await enter()
  assert.equal(after.room.id,table.id)
  assert.equal(after.room.hand.street,2)
  assert.equal(after.room.hand.actor,1)
  assert.equal(after.room.version,before.room.version+1)
  assert.equal(after.room.deadline,before.room.deadline+12000)
  assert.equal(after.room.hand.history.at(-1).action,'check')
  assert.equal(after.room.hand.history.at(-1).timeout,true)
  assert.equal(after.sheet,'')
  assert.equal(after.v.myLast,'超时过牌')
  assert.equal(after.v.self.chips,before.v.self.chips)
  await capture('time-check')
  await menu()
  await tap('show-record')
  await see(s=>s.sheet==='record'&&s.v.history.at(-1).move==='超时过牌','回桌后可核对记录')
  await capture('time-record')
  await tap('close-sheet')
  await move('fold')
  const end=await see(s=>s.v.done,'对手随后弃牌')
  assert.equal(end.nextSeconds,0)
  console.log('[985Poker] 好友桌离屏后过牌，回桌、核对记录及结算 PASS',Date.now()-leftAt,'ms 含回桌后操作')
  await exit()
}

// Practice opponents are free to fold. Use another local account to call a
// real preflop shove, without changing a clock, a deck or a page field.
export async function lockedRunout({legacyFriends,page,local,see,tap,wait,shot,capture,exit,still,sounds,until,menu}) {
  const {room:peer}=await friend(local,'全下测试')
  await legacyFriends()
  const {room:table}=await see(s=>s.room?.phase==='waiting','全下测试开桌')
  assert.equal(table.turnSeconds,12)
  await tap('ante-option')
  await see(s=>!s.room.ante,'单挑只收大小盲')
  await peer('join',{code:table.code,invite:table.id})
  await see(s=>s.room.players.length===2,'全下测试好友入座')
  await tap('start-table')
  const opening=await see(s=>s.room.options?.toCall===50,'全下测试翻前决策')
  await still()
  if(opening.bb)await tap('pot')
  await see(s=>!s.bb&&s.v.self.balance==='199 积分','小盲余量')
  await menu()
  await tap('show-topup')
  await see(s=>s.sheet==='topup','积分补入')
  await invalidEntry(page,see,'topup','5.02',opening.room.version)
  await (await page.$('.amount-input')).input('5')
  await see(s=>s.amount===250&&!s.invalid&&s.topupTotal==='204 积分','按当前余量补入 5 积分')
  await tap('close-sheet')
  await see(s=>!s.sheet&&!s.v.self.pending,'取消积分补入')
  assert.equal((await peer('state')).players[0].pending,0)
  await tap('show-raise')
  await tap('size-max')
  await see(s=>s.summary==='200 积分'&&s.raiseLeft==='0 积分','全下包含已付小盲')
  await tap('confirm-raise')
  const openingBet=await see(s=>s.room.hand.actor===1&&s.v.self.chips===0,'全下后等好友决定')
  assert.equal(openingBet.v.pot,'202 积分')
  assert.equal(openingBet.room.hand.history.at(-1).paid,9950)
  assert.equal(openingBet.room.hand.board.length,0)
  assert.ok(!openingBet.motion?.runout)
  await still()
  const other=await peer('state')
  assert.equal(other.options.toCall,9900)
  assert.equal(other.version,openingBet.room.version)
  const from=(await sounds()).length
  const settled=await peer('act',{id:table.id,version:other.version,action:'call'})
  const {room,motion}=await see(s=>s.room.version===settled.version&&s.v.done,'全下跟注锁定牌局')
  assert.equal(motion.runout,true)
  assert.deepEqual(room.hand,settled.hand)
  assert.deepEqual(room.hand.committed,[10000,10000])
  assert.equal(room.hand.pot,20000)
  assert.equal(room.hand.result.showdown,true)
  assert.equal(room.phase,room.hand.result.net[0]===0?'settled':'finished')
  assert.deepEqual(room.hand.holes.map(pair=>pair.length),[2,2])
  assert.deepEqual(motion.collection.map(t=>t.amount),[10000,10000])
  const {board:b,reveals,awardAt,controlsAt}=motion
  const payout=motion.transfers.find(t=>t.kind==='payout').at
  const announce=motion.victoryAt||payout
  assert.equal(controlsAt,awardAt)
  assert.equal(reveals[0],reveals[1])
  assert.ok(reveals[1]>motion.sweepAt)
  assert.equal(b.length,5)
  assert.deepEqual([b[1].flip-b[0].flip,b[2].flip-b[1].flip],[125,125])
  assert.equal(b[4].faceUp,true)
  const gaps=[b[0].at-reveals[1],b[3].at-b[2].flip,b[4].at-b[3].flip,announce-b[4].at-245]
  assert.ok(gaps.every((ms,i)=>Math.abs(ms-[1300,1376,1776,800][i])<=100),'全下各街停顿异常 '+gaps)

  // Request each screenshot at an absolute offset from the *same* observed
  // audio callback. A slow screenshot cannot push every subsequent one back.
  const cue=await until(async()=>(await sounds()).slice(from).find(([t,n])=>t==='play'&&n==='allin.mp3'),
    '全下跟注静音回调',2000)
  const origin=cue[3],frames=[]
  for(const [name,count,start,end] of [
    ['reveal',0,reveals[1]+360,b[0].at],
    ['flop',3,b[2].flip+155,b[3].at],
    ['turn',4,b[3].flip+155,b[4].at],
    ['river',5,b[4].at+245,announce]
  ]) {
    // The simulator captures a frame before it finishes encoding and
    // returning the PNG. Validate the displayed street and issue the
    // screenshot within that street. Keep the return time separately.
    await wait(Math.max(0,origin+start+50-Date.now()))
    const at=Date.now()-origin
    const [d,label,detail]=await Promise.all([
      page.data(),page.$('.made-hand').then(e=>e.text()),page.$('.result-detail')
    ])
    const made=count?rankName(score([...room.hand.holes[0],...room.hand.board.slice(0,count)])):opening.v.made
    assert.equal(label.trim(),made,name+' 只能使用当前已翻开的公共牌')
    assert.equal(d.room.version,room.version)
    assert.equal(d.runout?.count,count)
    assert.ok(d.motion?.runout&&d.controlsPending&&!d.nextSeconds)
    assert.equal(detail,null)
    const requested=Date.now()-origin
    assert.ok(at>=start&&requested<end-100,'错过全下截图时段 '+name+' '+requested+' ms')
    await shot('poker-runout-'+name)
    frames.push([name,at,requested,Date.now()-origin,made])
  }
  const paid=await still(12000)
  assert.equal(paid.room.version,settled.version)
  assert.equal(paid.v.pot,'400 积分')
  assert.equal(paid.controlsPending,false)
  assert.ok(await page.$('.result-detail'))
  const played=(await sounds()).slice(from).filter(([type])=>type==='play')
  assert.deepEqual(played.map(([,name])=>name),['allin.mp3','sweep.mp3','board.mp3','board.mp3','board.mp3','win.mp3'])
  const times=played.map(c=>c[3]-origin)
  const plan=[0,motion.sweepAt,b[0].at,b[3].at,b[4].at,payout]
  assert.ok(times.every((t,i)=>Math.abs(t-plan[i])<150),'全下静音回调偏离计划 '+times+' / '+plan)
  assert.deepEqual((await peer('state')).hand,paid.room.hand)
  await capture('runout-paid')
  console.log('[985Poker] 两人翻前全下，分街间隔、静音回调计划与实测、截取时段和牌型 (ms)',gaps,plan,times,frames)
  await exit()
}
