// Loaded by wechat_trial.mjs exercise. Only synthetic accounts in the local fixture.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'

export default async function poker({m,local,device,until,wait,shot,current}) {
  const root='/hall/pages/lobby/lobby'
  const lobby=await m.reLaunch(root)
  assert.equal(await m.evaluate(()=>wx.getStorageSync('practice-sound')===false && !!getApp().trialFixture),true)
  // Keep real WeChat decoding and callbacks but never send sound to the speakers.
  await m.evaluate(()=>{
    const app=getApp(), state=app.trialFixture
    if(!state || app.pokerAudio || wx.getSystemInfoSync().platform!=='devtools')throw Error('需要独立静音模拟器')
    state.clips=[]
    state.pokerAudio=app.pokerAudio={
      createInnerAudioContext(){
        const player=wx.createInnerAudioContext()
        player.volume=0
        if(player.volume!==0) {
          player.destroy()
          throw Error('无法静音测试音效')
        }
        const log=type=>state.clips.push([type,player.src.split('/').pop(),player.volume,Date.now()])
        player.onPlay(()=>log('play'))
        player.onEnded(()=>log('ended'))
        player.onError(e=>log('error-'+e.errCode))
        return player
      }
    }
    const probe=app.pokerAudio.createInnerAudioContext()
    probe.destroy()
  })
  const sounds=()=>m.evaluate(()=>getApp().trialFixture.clips)
  const finished=async name=>until(async()=>{
    const clips=await sounds()
    assert.ok(clips.every(([type,,volume])=>!type.startsWith('error') && volume===0),JSON.stringify(clips))
    return clips.some(([type,file])=>type==='ended' && file===name+'.mp3')
  },name+' 在微信中没有静音播完',6000)
  let page=lobby
  const capture=async name=>{await wait(300);await shot('poker-'+name)}
  const tap=async name=>{
    const control=await until(()=>page.$('.'+name),'找不到控件 '+name)
    await control.tap()
  }
  const see=async (condition,what,ms)=>until(async()=>{
    const data=await page.data()
    if(data.error)throw Error(data.error)
    if(!data.busy && !data.loading && condition(data))return data
  },what,ms)
  const still=()=>see(s=>!s.motion,'演出结束后清理临时元素',6000)
  const atCue=async(name,from,delay,frame)=>{
    const cue=await until(async()=>(await sounds()).slice(from).find(([type,file])=>type==='play' && file===name+'.mp3'),name+' 未触发',6000)
    await wait(Math.max(0,cue[3]+delay-Date.now()))
    await shot('poker-'+frame)
  }
  const orientation=async portrait=>{
    const size=await until(async()=>{
      const {width,height}=await m.evaluate(()=>{
        const {windowWidth:width,windowHeight:height}=wx.getWindowInfo()
        return {width,height}
      })
      return (portrait?height>width:width>height) && {width,height}
    },portrait?'扑克没有转为竖屏':'麻将馆没有恢复横屏',8000)
    console.log('[985Poker]',portrait?'扑克竖屏':'麻将馆横屏',size)
  }
  const enter=async()=>{
    await tap('poker-link')
    page=await current('poker/index')
    await orientation(true)
    return see(()=>true,'从首页打开扑克')
  }
  const menu=async()=>{
    await tap('show-menu')
    await see(s=>s.sheet==='menu','桌面菜单')
  }
  const exit=async()=>{
    if((await page.data()).room.hand)await menu()
    await tap('show-leave')
    await see(s=>s.sheet==='leave','显示离桌后果')
    await tap('confirm-leave')
    return see(s=>!s.room,'确认离桌')
  }
  const guest=local.device()
  await guest.boot()
  await guest.page.call('saveprofile',{name:'测试朋友',gender:'private',avatar:''})
  const asGuest=async(op,body={})=>(await guest.page.call('poker',{op,...(op==='state'?{}:{key:randomUUID()}),...body})).room
  async function act(action){
    const {id,version,hand}=await asGuest('state')
    assert.equal(hand.actor,1)
    return asGuest('act',{id,version,action})
  }
  await until(()=>page.$('.poker-link'),'大厅里的 985Poker')
  await orientation(false)
  await capture('lobby')
  assert.equal((await enter()).room,null)
  await capture('home')
  await tap('show-help')
  await see(s=>s.sheet==='help','打开玩法')
  await capture('help')
  await tap('close-sheet')
  await tap('start-solo')
  // The developer tool captures a frame a few hundred ms after the
  // request. Request early. Keep timing checks on actual audio callbacks.
  const [{room:solo,motion:deal}]=await Promise.all([
    see(s=>s.room?.mode==='solo' && s.room.options,'单人起手'),
    wait(65).then(()=>shot('poker-dealing'))
  ])
  assert.equal(deal.holes.length,8)
  assert.deepEqual(deal.transfers.map(t=>t.amount),[50,100])
  assert.equal(solo.players.length,8)
  assert.deepEqual(solo.hand.holes.map(x=>x.length),[2,0,0,0,0,0,0,0])
  if(process.env.POKER_MODELS)assert.deepEqual(solo.players.slice(1).map(p=>p.model).sort(),
    ['evo','evo','evo','honest','zero','zero','zero'])
  await see(s=>s.bb && s.green && s.v.self.balance==='100 BB' && s.v.made,'BB 和当前牌型')
  await finished('deal')
  await finished('turn')
  await still()
  await capture('solo')
  await tap('show-raise')
  await see(s=>s.sheet==='raise' && s.amount===250,'起手直接加注')
  await until(()=>page.$('.confirm-raise'),'直接加注须显示确认按钮')
  await tap('close-sheet')
  await see(s=>!s.sheet && !s.motion && s.room.version===solo.version,'取消不重播')
  await tap('toggle-sound')
  await see(s=>s.sound===false,'静音')
  const muted=(await sounds()).length
  await menu()
  await capture('menu')
  await tap('toggle-unit')
  await tap('toggle-felt')
  await tap('close-sheet')
  await see(s=>!s.bb && !s.green && s.v.self.balance==='10000','切换桌布与计量')
  await capture('ocean')
  await tap('quick-size')
  await see(s=>s.sheet==='raise' && s.amount===200 && s.edit==='200','快捷选择 2 BB')
  await capture('quick')
  await tap('close-sheet')
  await see(s=>!s.sheet && s.room.version===solo.version,'快捷金额取消不扣筹码')
  assert.equal((await sounds()).length,muted,'静音期间不能发声')
  await tap('toggle-sound')
  await see(s=>s.sound===true,'恢复声音')
  await until(async()=>(await sounds()).slice(muted).some(([type,file])=>type==='play'&&file==='turn.mp3'),'恢复后提示音')
  await menu()
  await tap('toggle-unit')
  await tap('toggle-felt')
  await tap('close-sheet')
  await see(s=>s.bb && s.green,'恢复个人显示')
  await tap('show-raise')
  await see(s=>s.sheet==='raise','选择下注额')
  const sizes=await page.$$('.size-option')
  assert.equal(await sizes.at(-1).text(),'全下')
  await sizes.at(-1).tap()
  await see(s=>s.amount===10000,'全下数额')
  await capture('all-in')
  const allInFrom=(await sounds()).length
  await tap('confirm-raise')
  const [{motion:push}]=await Promise.all([
    see(s=>s.room?.hand.history.length>2,'全下确认后标记本人座位'),
    shot('poker-throw')
  ])
  assert.deepEqual(push.actions.map(a=>[a.seat,a.kind,a.at]),[[0,'allin',0]])
  assert.equal(push.transfers[0].pieces.length,4)
  await finished('allin')
  await capture('solo-action')
  const {room:end,motion:award}=await see(s=>s.room?.phase==='settled','机器人行动和结算',40000)
  const lastAction=end.hand.history.at(-1)
  const closing=lastAction.allIn?'allin':lastAction.action
  const awardDelay=award.transfers.find(t=>t.kind==='payout').at
  const afterAction=(await sounds()).slice(allInFrom).filter(c=>c[0]==='play' && c[1]===closing+'.mp3').at(-1)
  if(afterAction)await wait(Math.max(0,afterAction[3]+awardDelay-195-Date.now()))
  await shot('poker-payout')
  const actions=end.hand.history.filter(a=>a.model)
  assert.equal(actions.length,7)
  assert.equal(end.hand.result.net.reduce((a,b)=>a+b,0),0)
  if(process.env.POKER_MODELS)for(const row of actions)assert.equal(row.model,solo.players[row.seat].model)
  console.log('[985Poker] 七席独立行动',actions.map(a=>a.model).join(' '),'结算守恒')
  await finished('win')
  await still()
  await capture('solo-end')
  await menu()
  await tap('show-record')
  await see(s=>s.sheet==='record','结算明细')
  await capture('record')
  await tap('close-sheet')
  await tap('next-hand')
  const next=await see(s=>s.room?.number===2,'下一手')
  assert.equal(next.room.hand.button,6)
  assert.equal(next.room.players[0].total,end.hand.result.net[0])
  await exit()
  await tap('create-friends')
  const {room:friends}=await see(s=>s.room?.phase==='waiting','等待好友')
  await capture('waiting')
  const other=await asGuest('join',{invite:friends.id,code:friends.code})
  assert.equal(other.me,1)
  await see(s=>s.room?.players.length===2,'好友已入座')
  await capture('ready')
  await tap('start-table')
  const {room:first}=await see(s=>s.room?.options?.toCall===50,'两人开局')
  assert.deepEqual(first.hand.holes.map(x=>x.length),[2,0])
  assert.deepEqual((await asGuest('state')).hand.holes.map(x=>x.length),[0,2])
  await still()
  await capture('heads-up')
  await tap('show-raise')
  await see(s=>s.sheet==='raise' && s.amount===250,'翻前加注到 250')
  const input=await page.$('.amount-input')
  await input.input('1.99')
  await see(s=>s.invalid && s.room.version===first.version,'低于下限未提交')
  await input.input('2.51')
  await see(s=>s.amount===251 && !s.invalid && s.summary==='2.51 BB','输入两位小数')
  await capture('raise')
  await tap('confirm-raise')
  const {motion:raise}=await see(s=>s.room?.hand.streetBets[0]===251,'按 251 筹码加注完成')
  assert.equal(raise.transfers[0].amount,201)
  await finished('raise')
  await capture('opponent')
  const from=(await sounds()).length
  await act('call')
  const {motion:flop}=await see(s=>s.room?.hand.street===1 && !s.room.options,'等待对手行动')
  assert.deepEqual(flop.collection.map(m=>m.amount),[251,251])
  assert.equal(flop.board.length,3)
  await atCue('sweep',from,57,'flop-backs')
  await still()
  const actual=(await sounds()).slice(from).filter(c=>c[0]==='play')
  assert.deepEqual(actual.map(c=>c[1]),['call.mp3','sweep.mp3','board.mp3'])
  const intervals=actual.map(c=>c[3]-actual[0][3])
  const expected=[0,flop.sweepAt,flop.board[0].at]
  console.log('[985Poker] 跟注、收筹、翻公共牌计划和静音播放开始时间 (ms)',expected,intervals)
  assert.ok(intervals.every((ms,i)=>Math.abs(ms-expected[i])<150))
  await finished('call')
  await finished('sweep')
  await finished('board')
  for(let street=1;street<=3;street++){
    await act('check')
    await see(s=>s.room?.hand.street===street && s.room?.options?.legal.includes('check'),'轮到房主过牌')
    if(street===1) {
      await capture('flop')
      await tap('back')
      page=await current(root.slice(1))
      await orientation(false)
      const resumed=await enter()
      assert.equal(resumed.room.id,friends.id)
      assert.deepEqual(resumed.room.hand.holes,first.hand.holes)
      assert.equal(resumed.room.hand.pot,502)
      const fractions=await page.$$('.quick-size')
      assert.equal(fractions.length,5)
      await fractions[1].tap()
      await see(s=>s.sheet==='raise' && s.amount===251 && s.edit==='2.51','翻牌半池')
      assert.equal((await page.$$('.bet-context .face')).length,5)
      await capture('flop-bet')
      await tap('close-sheet')
      await see(s=>!s.sheet && s.room.hand.pot===502,'取消下注没有扣筹码')
    }
    await still()
    const beforeCheck=(await sounds()).length
    await tap('check-action')
    const [{motion:after}]=await Promise.all([
      see(s=>s.room?.hand.street>street || s.room?.phase==='settled','过牌转到下一街或结算'),
      street===1?shot('poker-check-tap'):null
    ])
    assert.deepEqual(after.actions.map(a=>[a.seat,a.kind,a.at,a.echo]),[[0,'check',0,190]])
    if(street<3) {
      assert.equal(after.board.filter(Boolean).length,1)
      assert.equal(after.transfers.length,0)
      assert.ok(!after.reveals)
    } else {
      const show=after.reveals[1]
      assert.ok(show>after.actions[0].echo)
      assert.equal(after.reveals[0],show)
      await atCue('check',beforeCheck,show-215,'reveal')
      await still()
      const clips=(await sounds()).slice(beforeCheck).filter(c=>c[0]==='play')
      assert.deepEqual(clips.map(c=>c[1]),['check.mp3','showdown.mp3','win.mp3'])
      const times=clips.map(c=>c[3]-clips[0][3])
      const planned=[0,show,after.transfers.find(f=>f.kind==='payout').at]
      console.log('[985Poker] 过牌、摊牌、派奖计划和静音播放开始时间 (ms)',planned,times)
      assert.ok(times.every((ms,i)=>Math.abs(ms-planned[i])<150))
    }
    await still()
  }
  const {room:last}=await see(s=>s.room?.phase==='settled','摊牌')
  assert.equal(last.hand.result.showdown,true)
  assert.deepEqual(last.hand.holes.map(x=>x.length),[2,2])
  assert.equal(last.hand.stacks[0]+last.hand.stacks[1],20000)
  await capture('showdown')
  await finished('check')
  await finished('showdown')
  await tap('next-hand')
  const {room:voted}=await see(s=>s.v.ready,'准备下一手')
  await capture('voted')
  await asGuest('next',{id:voted.id,version:voted.version})
  await see(s=>s.room.number===2,'两人继续')
  const foldFrom=(await sounds()).length
  await act('fold')
  const {room:won,motion:muck}=await see(s=>s.room.phase==='settled','弃牌不展示手牌')
  await shot('poker-collect')
  assert.deepEqual(muck.actions.map(a=>[a.seat,a.kind]),[[1,'fold']])
  assert.ok(!muck.reveals)
  assert.deepEqual(won.hand.holes.map(x=>x.length),[2,0])
  await finished('fold')
  await still()
  await tap('next-hand')
  const {room:third}=await see(s=>s.v.ready,'第三手准备')
  await asGuest('next',{id:third.id,version:third.version})
  await see(s=>s.room.number===3 && s.room.options?.toCall===50,'第三手由本人先行动')
  await still()
  await tap('fold-action')
  const [{motion:drop,room:lost}]=await Promise.all([
    see(s=>s.room.phase==='settled','本人弃牌结算'),
    shot('poker-fold')
  ])
  assert.deepEqual(drop.actions.map(a=>[a.seat,a.kind]),[[0,'fold']])
  assert.ok(!drop.reveals)
  assert.deepEqual(lost.hand.holes.map(x=>x.length),[2,0])
  await still()
  const folded=(await sounds()).slice(foldFrom).filter(c=>c[0]==='play').map(c=>c[1])
  assert.equal(folded.filter(c=>c==='fold.mp3').length,2)
  assert.ok(!folded.includes('showdown.mp3'))
  console.log('[985Poker] 双方分别弃牌，无误亮或重复摊牌',folded.join(' '))
  await exit()
  const alone=await asGuest('state')
  await asGuest('leave',{id:alone.id,version:alone.version})
  const invite=await asGuest('create',{mode:'friends'})
  await tap('join-open')
  await see(s=>s.sheet==='join','输入房号')
  const numbers=await page.$$('.number')
  for(const digit of invite.code)await numbers[digit==='0'?9:Number(digit)-1].tap()
  await see(s=>s.code===invite.code,'六位房号')
  await capture('number')
  await tap('join-table')
  await see(s=>s.room?.id===invite.id && s.room.me===1,'按号入桌')
  await exit()
  page=await m.reLaunch('/poker/index?code='+invite.code+'&invite='+invite.id)
  await orientation(true)
  await see(s=>s.sheet==='join' && !s.room && s.code===invite.code,'打开邀请先确认')
  assert.equal((await asGuest('state')).players.length,1)
  await capture('invited')
  await tap('join-table')
  await see(s=>s.room?.id===invite.id && s.room.me===1,'接受邀请复用原房')
  await capture('joined')
  await exit()
  assert.equal((await device.page.call('poker',{op:'state'})).room,null)
  const list=await sounds()
  const started=new Set(list.filter(a=>a[0]==='play').map(a=>a[1]))
  const completed=new Set(list.filter(a=>a[0]==='ended').map(a=>a[1]))
  for(const name of ['deal','board','turn','check','fold','call','raise','allin','showdown','sweep','win']) {
    assert.ok(started.has(name+'.mp3'),name+' 未触发')
    assert.ok(completed.has(name+'.mp3'),name+' 未完整播完')
  }
  assert.ok(list.every(([type,,volume])=>!type.startsWith('error') && volume===0))
  console.log('[985Poker] 微信静音开始和结束回调',Array.from(completed).sort().join(' '),'自然播放完毕',list.filter(a=>a[0]==='ended').length)
  console.log('[985Poker] 好友开桌、回桌、摊牌、轮庄、按号和邀请加入、离桌 PASS')
}
