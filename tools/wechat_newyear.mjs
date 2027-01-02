// Run via wechat_trial.mjs exercise, after the silent practice exchange.
// Only the temporary server and synthetic identity created by wechat_smoke.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {startCash} from './wechat_poker_extra.mjs'
import {grantTrial,read,poll,hands,setSize} from '../test/newyear-fixture.mjs'

export default async function newYear({m,device,local,until,wait,shot,current}) {
  assert.equal(await m.evaluate(()=>{
    const app=getApp(), f=app.trialFixture
    if(!f?.pending || app.pokerAudio || wx.getStorageSync('practice-sound')!==false ||
       wx.getSystemInfoSync().platform!=='devtools'||app.account.profile.token||app.account.call===f.call)return false
    wx.setStorageSync('985-poker-view-v1',{sound:false,unit:'points',green:true,autoNext:false})
    const key='985-poker-ny2027:'+app.account.profile.id
    f.keys.push(key)
    f.storage.push(wx.getStorageSync(key))
    wx.removeStorageSync(key)
    f.pokerAudio=app.pokerAudio={
      createInnerAudioContext(){
        const player=wx.createInnerAudioContext()
        player.volume=0
        if(player.volume!==0){player.destroy();throw Error('音效未静音')}
        return player
      }
    }
    return wx.getStorageSync('985-poker-view-v1').sound===false
  }),true)
  const lobby=await m.reLaunch('/hall/pages/lobby/lobby')
  const capture=async name=>{await wait(360);await shot('year-'+name)}
  let page=lobby
  async function tap(name) {
    const target=await until(()=>page.$('.'+name),'未显示 '+name,9500)
    await target.tap()
  }
  const see=(predicate,label)=>until(async()=>{
    const data=await page.data()
    if(data.error)throw Error(label+' '+data.error)
    if(!data.loading&&!data.busy&&!data.controlsPending&&!data.motion&&predicate(data))return data
  },label,13500)
  // Both pages use poker/index. A page ID from just before a push or pop
  // can already be off the stack when the IDE resolves its data request.
  // Poll only the active page identity. Never repeat the navigation tap.
  const pokerPage=(year,label)=>until(async()=>{
    const ready=await m.evaluate(expected=>{
      const p=getCurrentPages().slice(-1)[0]
      return !!p?.active && p.route==='poker/index' && p.data.isYear===expected
    },year)
    if(!ready)return
    const p=await m.currentPage()
    if(p?.path!=='poker/index')return
    try{return (await p.data()).isYear===year && p}
    catch(e){if(!/page is not on top of page stack/i.test(e.message))throw e}
  },label,9500)
  const chooseYear=async()=>{
    await tap('year-entry')
    page=await pokerPage(true,'未转到元旦挑战赛')
    return see(s=>s.year&&s.room===null,'赛程首页')
  }
  const goBack=async()=>{
    // The simulator accepts taps before the incoming webview is visible.
    // Let each slide finish so a fast re-entry cannot hit the departing page.
    await wait(325)
    await tap('back')
    page=await pokerPage(false,'未返回 985Poker')
    await see(s=>!s.room,'保留比赛，返回扑克首页')
    await wait(950)
    await until(()=>page.$('.year-entry'),'返回后未显示挑战赛入口')
  }
  await tap('poker-link')
  page=await current('poker/index')
  await see(s=>!s.isYear&&!s.room&&!s.sound,'打开 985Poker')
  assert.equal(await page.$('.year-entry'),null)
  await capture('00-private')
  await m.navigateTo('/poker/index?event=ny2027')
  page=await pokerPage(true,'验证未开放的直达入口')
  await see(s=>s.yearDenied&&!s.year&&!s.room,'未开放账号应被拒绝')
  assert.equal(await page.$('.year-play'),null)
  await capture('00-denied')
  await grantTrial(local,device)
  await goBack()
  console.log('个人试玩默认关闭，直达拒绝，授权后入口出现 PASS')
  const size=await until(()=>m.evaluate(()=>{
    const {windowHeight:h,windowWidth:w}=wx.getWindowInfo()
    return h>w && {w,h}
  }),'竖屏')
  console.log('个人试玩，隔离微信模拟器，声音关闭',size)
  await capture('01-home')
  const ready=await chooseYear()
  assert.equal(ready.year.phase,'ready')
  assert.equal(ready.year.setSize,setSize)
  assert.equal(ready.year.hands,hands)
  assert.equal(ready.autoNext,false)
  assert.deepEqual(ready.year.rows,[])
  await capture('02-ready')
  await tap('show-help')
  await see(s=>s.sheet==='help','规则')
  await capture('03-rules')
  await tap('close-sheet')
  await see(s=>!s.sheet,'关闭规则')
  // Drop the start before delivery, then repeat only when absence is confirmed.
  device.faults.push({action:'poker',phase:'before'})
  await tap('year-play')
  await until(()=>device.faults.length===0,'未发出首次开始请求')
  const notStarted=await see(s=>s.year.phase==='ready'&&s.year.version>0,'未送达不消耗次数')
  assert.equal(notStarted.room,null)
  console.log('未送达开赛已确认，仍可开始 PASS')
  await capture('03b-retry')
  const before=Date.now()
  await tap('year-play')
  const first=await see(s=>s.room?.number===1&&s.room.options,'开始第一手')
  assert.deepEqual(first.room.hand.holes.map(h=>h.length),[2,0,0,0,0,0,0,0])
  assert.equal(new Set(first.room.players.slice(1).map(p=>p.name)).size,7)
  assert.equal(first.room.turnSeconds,12)
  assert.ok(first.room.deadline>0)
  assert.ok(await page.$('.turn-clock'))
  assert.equal(first.room.hand.runout,undefined)
  assert.equal(first.year.rows.length,0)
  assert.ok(first.seconds>=8&&first.seconds<=12)
  assert.equal(first.room.wholePoints,true)
  assert.equal(first.sound,false)
  console.log('首手实际控件就绪含演出 ms',Date.now()-before)
  await capture('04-first')
  await tap('show-raise')
  await see(s=>s.sheet==='raise','加注面板')
  assert.ok(await page.$('.context-time'))
  await capture('05-raise')
  await tap('close-sheet')
  await see(s=>!s.sheet,'取消加注')
  await tap('show-menu')
  await see(s=>s.sheet==='menu','独立设置')
  await capture('06-menu')
  await tap('year-pause')
  const paused=await see(s=>!s.room&&s.year.phase==='playing','暂停')
  assert.equal(paused.year.completed,0)
  assert.equal(paused.year.paused,true)
  assert.equal(paused.seconds,0)
  await capture('07-paused')
  await goBack()
  const again=await chooseYear()
  assert.equal(again.year.id,first.room.id)
  await tap('year-play')
  const resumed=await see(s=>s.room?.number===1&&s.room.options,'同牌恢复')
  assert.deepEqual(resumed.room.hand,first.room.hand)
  assert.ok(resumed.seconds>0&&resumed.seconds<=first.seconds)
  assert.equal(resumed.year.paused,false)
  console.log('离开，回 985Poker 重新进入同牌同决策 PASS')
  // The action committed. Drop the reply and the automatic state query,
  // then use the same recovery control as a player on a weak connection.
  device.faults.push({action:'poker',phase:'after'},{action:'poker',phase:'before'})
  await tap('fold-action')
  const verify=await until(()=>page.$('.verify'),'核对操作入口',5000)
  await until(()=>device.faults.length===0,'核对请求未触发')
  await capture('07b-recover')
  const pending=await page.data()
  assert.equal(pending.uncertain,true)
  assert.match(pending.error,/核对赛程/)
  await verify.tap()
  // Read the real UI, without tapping refresh or advancing the clock. Observe
  // the visible seat before every decision while the human is still in.
  async function watchBots(state,name) {
    const beats=[]
    let previous=Date.now()
    while(state.v.botTurn) {
      const {room}=state, {actor,history}=room.hand
      assert.equal(state.seconds,0)
      assert.equal(room.options,null)
      assert.equal(room.deadline,null)
      assert.equal((await page.$$('.acting')).length,1)
      if(name && beats.length<3)await capture(name+'-seat-'+actor)
      state=await until(async()=>{
        const n=await page.data()
        if(n.error)throw Error(n.error)
        if(n.room?.version!==room.version)return n
      },'未自动轮到下一位',9000)
      const now=Date.now()
      assert.equal(state.room.hand.history.length,history.length+1)
      const move=state.room.hand.history.at(-1)
      assert.equal(move.seat,actor)
      beats.push({actor,action:move.action,ms:now-previous})
      previous=now
    }
    console.log('逐席实测',state.room.number,JSON.stringify(beats))
    assert.ok(beats.slice(1).every(x=>x.ms>=1200),'相邻两位陪练不应瞬间行动')
    return state
  }
  // Tapping Verify starts a request. Until the reply arrives the prior
  // error and its retry button are still present in the current frame.
  const settled=await until(async()=>{
    const s=await page.data()
    return !s.uncertain&&!s.error&&!s.busy&&!s.loading&&!s.controlsPending&&!s.motion&&
      s.year?.completed===1&&s.room?.phase==='settled'&&s
  },'确认第一手',6500)
  assert.ok(settled.room.hand.history.length>3)
  assert.equal(settled.room.hand.history[2].action,'fold')
  assert.equal(settled.room.hand.folded[0],true)
  assert.equal(settled.year.mine,null)
  assert.equal(settled.year.net,'0')
  assert.equal(settled.nextSeconds,0)
  console.log('失去操作回包和自动查询，点击核对后只结算一手 PASS')
  await capture('08-settled')
  await tap('result-detail')
  await see(s=>s.sheet==='record','查看结算明细')
  await capture('09-details')
  await tap('close-sheet')
  await see(s=>!s.sheet,'收起本手')
  await tap('next-hand')
  const initialStacks=hand=>hand.stacks.map((n,i)=>n+hand.committed[i])
  const carry=hand=>hand.stacks.map(n=>n||10000)
  const second=await see(s=>s.room?.number===2,'第二手')
  assert.deepEqual(initialStacks(second.room.hand),carry(settled.room.hand))
  await tap('year-stop')
  await see(s=>!s.room&&s.year.paused,'回到赛程')
  await goBack()
  const call=body=>device.page.call('poker',{...read,...body})
  const elapsed=[]
  // Only the isolated clock is accelerated between the sampled hands.
  async function through(end) {
    let s=await call({})
    while(s.completed<end) {
      const t=Date.now()
      if(s.phase==='playing'&&!s.paused&&!s.room.options) {
        local.advance(2500)
        s=await call(poll(s))
      } else {
        const step=s.paused?{step:'resume'}:s.phase==='playing'?{step:'act',action:'fold'}:
          {step:s.completed%setSize?'next':'nextSet'}
        s=await call({id:s.id,version:s.version,key:randomUUID(),...step})
      }
      assert.equal(s.standings,null)
      elapsed.push(Date.now()-t)
      assert.ok(elapsed.length<5000)
    }
  }
  await through(4)
  const four=await chooseYear()
  assert.equal(four.year.completed,4)
  assert.equal(four.year.action,'继续第 1 场 · 第 5 手')
  await capture('09a-four')
  await tap('year-play')
  const fifth=await until(async()=>{
    const x=await page.data()
    return x.room?.number===5&&x.v.botTurn&&x
  },'第五手由陪练先动')
  assert.equal(fifth.room.hand.actor,4)
  const human=await watchBots(fifth,'09a')
  assert.equal(human.room.hand.actor,0)
  assert.equal(human.seconds,12)
  assert.ok(human.room.options.toCall>0)
  const decision=Date.now()
  await see(x=>x.room?.options,'等待操作区就绪')
  await capture('09b-time')
  await until(async()=>{
    const x=await page.data()
    return x.urgent&&x.seconds===3
  },'最后三秒提醒',12000)
  await capture('09c-urgent')
  const timed=await until(async()=>{
    const x=await page.data()
    return x.room?.hand.history.some(a=>a.seat===0&&a.timeout)&&x
  },'自动弃牌',6500)
  const ms=Date.now()-decision
  assert.ok(ms>=11000&&ms<=15000,String(ms))
  assert.equal(timed.room.hand.history.find(a=>a.seat===0&&a.timeout).action,'fold')
  assert.equal(timed.seconds,0)
  assert.equal(timed.year.phase,'settled')
  const settled5=await see(s=>s.year.completed===5&&s.nextSeconds>0,'场内自动发牌倒数')
  assert.equal(settled5.autoNext,false)
  await shot('year-09d-timeout')
  console.log('第 5 手从 4 手进度续打，陪练先行动，本人 12 秒、最后 3 秒和超时弃牌 PASS',ms)
  await tap('result-detail')
  await see(s=>s.sheet==='record'&&!s.nextSeconds,'查看明细时暂停自动发牌')
  await wait(2300)
  assert.equal((await page.data()).room.number,5)
  const closing=Date.now()
  await tap('close-sheet')
  const sixth=await until(async()=>{
    const x=await page.data()
    return x.room?.number===6&&x
  },'关闭明细后自动发第 6 手',6000)
  assert.ok(Date.now()-closing>=1900)
  assert.equal(sixth.year.index,6)
  assert.deepEqual(initialStacks(sixth.room.hand),carry(timed.room.hand))
  console.log('未开普通自动发牌，明细停留，关闭后场内自动发牌并续筹 PASS',Date.now()-closing)
  await tap('year-stop')
  await see(s=>!s.room&&s.year.paused,'自动开牌后暂停')
  await goBack()
  async function endSet(end,label) {
    await through(end-1)
    const prior=await chooseYear()
    assert.equal(prior.year.completed,end-1)
    assert.equal(prior.year.mine,null)
    if(end===hands)await capture('10-before-final')
    await tap('year-play')
    const last=await until(async()=>{
      const x=await page.data()
      return x.room?.number===end&&x
    },'本场最后一手')
    const final=await watchBots(last)
    if(final.room.options) {
      await see(x=>x.room.options,'本场最后一次本人选择')
      if(end===hands)await capture('11-last-hand')
      await tap('fold-action')
      if(!final.room.options.toCall)await tap('confirm-fold')
    }
    const done=await see(x=>x.year.completed===end&&x.year.setEnd,'整圈结算')
    assert.equal(done.year.mine,null)
    assert.equal(done.nextSeconds,0)
    assert.equal(await page.$('.next-hand'),null)
    assert.ok(await page.$('.year-break'))
    assert.equal(!!(await page.$('.next-set')),end<hands)
    assert.equal(!!(await page.$('.year-reveal')),end===hands)
    await capture(label)
    await wait(2150)
    assert.equal((await page.data()).year.version,done.year.version)
    return done
  }
  const eight=await endSet(8,'09e-break')
  assert.equal(eight.year.net,eight.year.setNet)
  await tap('result-detail')
  await see(s=>s.sheet==='record'&&s.room.number===8,'本场最后一手的明细')
  await tap('close-sheet')
  await tap('year-exit')
  page=await pokerPage(false,'场间返回大厅')
  await see(s=>!s.room,'保留已完成场次')
  await wait(950)
  const reenter=await chooseYear()
  assert.equal(reenter.year.action,'开始第 2 场')
  assert.equal(reenter.year.net,eight.year.net)
  await capture('09f-resume')
  async function startSet(button,done) {
    await tap(button)
    const next=await see(s=>s.room?.number===done.year.completed+1&&s.room.options,'开新一场')
    assert.equal(next.year.set,done.year.set+1)
    assert.equal(next.year.index,1)
    assert.equal(next.year.net,done.year.net)
    assert.equal(next.year.setNet,'0')
    assert.deepEqual(initialStacks(next.room.hand),Array(8).fill(10000))
    assert.equal(next.seconds>0,true)
    await tap('year-stop')
    await see(s=>!s.room&&s.year.paused,'暂停本场首手')
    await goBack()
  }
  await startSet('year-play',eight)
  const sixteen=await endSet(16,'09g-break')
  await startSet('next-set',sixteen)
  console.log('第 8 手停场、退出再进，第 16 手直接再打，开场重置筹码并保留总分 PASS')
  const done=await endSet(hands,'12-complete')
  elapsed.sort((a,b)=>a-b)
  console.log('中间各手 HTTP，次数',elapsed.length,'p95 毫秒',elapsed[Math.floor(.95*elapsed.length)])
  assert.equal(done.year.phase,'complete')
  assert.equal(done.year.set,25)
  await tap('year-reveal')
  const ranked=await see(x=>x.year.mine&&!x.room,'揭榜')
  assert.equal(ranked.year.rows.length,20)
  assert.equal((await page.$$('.year-row')).length,20)
  assert.equal(ranked.year.rows.filter(x=>x.me).length,1)
  assert.equal(ranked.year.net,ranked.year.mine.net)
  await capture('13-ranking')
  const list=await page.$('.year-list')
  await list.scrollTo(0,3000)
  await capture('14-bottom')
  await goBack()
  assert.equal((await device.page.call('poker',{op:'state'})).room,null)
  const repeat=await chooseYear()
  assert.deepEqual(repeat.year.rows,ranked.year.rows)
  await capture('15-repeat')
  await goBack()
  for(let i=0;i<3;i++) {
    const latest=await chooseYear()
    assert.deepEqual(latest.year.rows,ranked.year.rows)
    assert.equal(latest.year.version,ranked.year.version)
    await goBack()
  }
  console.log('重进四次，名次、分数、份额和存档版本一致 PASS')
  console.log('NY2027 native: play, pause, resume, eighth, 200th, hidden scores, reveal, 20 rows, re-entry PASS')
  await startCash(tap,see)
  const normal=await see(x=>x.room?.mode==='solo'&&x.room?.options,'原练习桌仍能开局')
  assert.ok(!normal.isYear && normal.room.turnSeconds===12 && normal.room.cash)
  assert.equal(normal.room.players.length,8)
  assert.ok(normal.room.players.slice(1).every(p=>p.bot && p.model==='z4t'))
  assert.deepEqual([normal.v.self.chips,normal.room.hand.pot,normal.room.options.toCall],[50000,1750,1000])
  assert.deepEqual(normal.room.hand.history.map(a=>[a.action,a.paid]),[['sb',250],['bb',500],['straddle',1000]])
  assert.notEqual(normal.room.id,first.room.id)
  await capture('16-solo')
  await tap('show-menu')
  await see(x=>x.sheet==='menu','原有菜单')
  await tap('show-leave')
  await see(x=>x.sheet==='leave','离开原练习桌')
  await tap('confirm-leave')
  await see(x=>!x.room,'回到扑克首页')
  assert.equal((await device.page.call('poker',{op:'state'})).room,null)
  assert.equal((await call({step:'state'})).phase,'revealed')
  console.log('原单人桌 12 秒、普通离桌与比赛独立 PASS')
}
