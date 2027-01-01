// Run via wechat_trial.mjs exercise, after the silent practice exchange.
// Only the temporary server and synthetic identity created by wechat_smoke.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'

export default async function newYear({m,device,until,wait,shot,current}) {
  assert.equal(await m.evaluate(()=>{
    const app=getApp(), f=app.trialFixture
    if(!f?.pending || app.pokerAudio || wx.getStorageSync('practice-sound')!==false ||
       wx.getSystemInfoSync().platform!=='devtools'||app.account.profile.token||app.account.call===f.call)return false
    wx.setStorageSync('985-poker-view-v1',{sound:false,unit:'points',green:true,autoNext:true})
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
    await wait(510)
    await until(()=>page.$('.year-entry'),'返回后未显示挑战赛入口')
  }
  await tap('poker-link')
  page=await current('poker/index')
  await see(s=>!s.isYear&&!s.room&&!s.sound,'打开 985Poker')
  const size=await until(()=>m.evaluate(()=>{
    const {windowHeight:h,windowWidth:w}=wx.getWindowInfo()
    return h>w && {w,h}
  }),'竖屏')
  console.log('个人试玩，隔离微信模拟器，声音关闭',size)
  await capture('01-home')
  const ready=await chooseYear()
  assert.equal(ready.year.phase,'ready')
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
  assert.equal(first.room.deadline,null)
  assert.equal(first.room.hand.runout,undefined)
  assert.equal(first.year.rows.length,0)
  assert.equal(first.seconds,0)
  assert.equal(first.room.wholePoints,true)
  assert.equal(first.sound,false)
  console.log('首手实际控件就绪含演出 ms',Date.now()-before)
  await capture('04-first')
  await tap('show-raise')
  await see(s=>s.sheet==='raise','加注面板')
  await capture('05-raise')
  await tap('close-sheet')
  await see(s=>!s.sheet,'取消加注')
  await tap('show-menu')
  await see(s=>s.sheet==='menu','独立设置')
  await capture('06-menu')
  await tap('year-pause')
  const paused=await see(s=>!s.room&&s.year.phase==='playing','暂停')
  assert.equal(paused.year.completed,0)
  await capture('07-paused')
  await goBack()
  const again=await chooseYear()
  assert.equal(again.year.id,first.room.id)
  await tap('year-play')
  const resumed=await see(s=>s.room?.number===1&&s.room.options,'同牌恢复')
  assert.deepEqual(resumed.room.hand,first.room.hand)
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
  await until(async()=>{
    const {error,uncertain,year}=await page.data()
    return !error&&!uncertain&&year.completed===1
  },'同一笔操作尚未核对成功',5000)
  const settled=await see(s=>s.year.completed===1&&s.room?.phase==='settled','确认第一手')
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
  await see(s=>s.room?.number===2,'第二手')
  await tap('year-stop')
  await see(s=>!s.room,'回到赛程')
  await goBack()
  const call=body=>device.page.call('poker',{op:'newYear',...body})
  let s=await call({step:'state'}), elapsed=[]
  // Play intermediate hands through the same HTTP handler. No state injection.
  while(s.completed<63) {
    const t=Date.now()
    s=await call({id:s.id,version:s.version,key:randomUUID(),...(s.phase==='playing'?{step:'act',action:'fold'}:{step:'next'})})
    assert.equal(s.standings,null)
    elapsed.push(Date.now()-t)
    assert.ok(elapsed.length<129)
  }
  elapsed.sort((a,b)=>a-b)
  console.log('第 2 至 63 手 HTTP，次数',elapsed.length,'p95 毫秒',elapsed[Math.floor(.95*elapsed.length)])
  const late=await chooseYear()
  assert.equal(late.year.completed,63)
  assert.equal(late.year.mine,null)
  await capture('10-before-final')
  await tap('year-play')
  const final=await see(x=>x.room?.number===64,'第 64 手')
  await capture('11-last-hand')
  if(final.room.options) {
    await tap('fold-action')
    if(!final.room.options.toCall)await tap('confirm-fold')
  }
  const done=await see(x=>x.year.phase==='complete','第 64 手结算')
  assert.equal(done.year.mine,null)
  assert.equal(done.nextSeconds,0)
  assert.equal((await page.$$('.next-hand')).length,0)
  await capture('12-complete')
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
  console.log('NY2027 native: play, pause, resume, second, 64th, hidden scores, reveal, 20 rows, re-entry PASS')
  await tap('start-solo')
  const normal=await see(x=>x.room?.mode==='solo'&&x.room?.options,'原练习桌仍能开局')
  assert.ok(!normal.isYear&&normal.room.turnSeconds===12)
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
