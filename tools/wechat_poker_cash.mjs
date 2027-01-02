// Only passed to tools/wechat_trial.mjs exercise, after its isolated, muted
// Mahjong exchange and first discard. Never launch the IDE or sign a receipt.
import assert from 'node:assert/strict'

const POINT=50, BUY=1000*POINT, CALL=20*POINT
const moves=new Set(['check','call','raise','fold'])

function lineup(room) {
  assert.deepEqual([room.cash,room.mode,room.me,room.edition,room.turnSeconds],[true,'solo',0,3,12])
  assert.equal(room.players.length,8)
  assert.ok(room.players.slice(1).every(p=>p.bot && p.model==='z4t'),'应有 7 个 Z4-T 席位')
  const botMoves=room.hand.history.filter(a=>a.seat!==0 && moves.has(a.action))
  assert.ok(botMoves.every(a=>a.model==='z4t'),'出现非 Z4-T 的陪练行动')
  return botMoves
}

export default async function cash({m,device,local,until,wait,current,shot}) {
  assert.ok(process.env.POKER_MODELS,'验收须配置本地模型')
  assert.match(local.api(),/^http:\/\/127\.0\.0\.1:\d+\/api\/$/)
  assert.equal(await m.evaluate(id=>{
    const app=getApp(), f=app.trialFixture, a=app.account
    if(!f?.pending || app.pokerAudio || wx.getStorageSync('practice-sound')!==false ||
       wx.getSystemInfoSync().platform!=='devtools' || a.signingIn || a.profile?.id!==id ||
       a.profile.token || a.call===f.call || a.ensureProfile===f.ensure)return false
    const key='985-poker-view-v1'
    if(!f.keys.includes(key))return false
    const pending='985-poker-pending:'+id
    f.keys.push(pending)
    f.storage.push(wx.getStorageSync(pending))
    wx.removeStorageSync(pending)
    wx.setStorageSync(key,{sound:false,unit:'points',green:true,autoNext:false})
    // Fail closed even if the page disregards the saved mute setting.
    f.audioAttempts=0
    f.pokerAudio=app.pokerAudio={createInnerAudioContext(){
      f.audioAttempts++
      throw Error('静音验收禁止播放')
    }}
    return wx.getStorageSync(key).sound===false
  },device.page.profile.id),true,'需要已静音且账号隔离的验收模拟器')

  const lobby=await m.reLaunch('/hall/pages/lobby/lobby')
  const link=await until(()=>lobby.$('.poker-link'),'未显示 985Poker')
  await link.tap()
  const page=await current('poker/index')
  const size=await until(()=>m.evaluate(()=>{
    const {windowWidth:w,windowHeight:h}=wx.getWindowInfo()
    return h>w && {w,h}
  }),'扑克未切为竖屏',8000)
  console.log('[985Poker] 模拟器竖屏、练习与扑克静音、隔离账号和本地服务',size)
  const photo=async name=>{await wait(310); await shot('cash-'+name)}
  const stats=await drive({page,until,photo})
  assert.equal(await m.evaluate(()=>{
    const a=getApp(),f=a.trialFixture
    return !!f && f.audioAttempts===0 && a.pokerAudio===f.pokerAudio && a.account.call!==f.call &&
      wx.getStorageSync('practice-sound')===false && wx.getStorageSync('985-poker-view-v1').sound===false
  }),true,'静音和隔离状态须保持到结束')
  console.log('[985Poker] 1–10 手、取消重选、5/10/20 三盲、七席 Z4-T、局中买入、跟注与累计额度 PASS',
    stats)
}

// The local WCC check reuses only controls and accounting assertions.
// It cannot create screenshots or substitute for the simulator check.
export async function drive({page,until,photo}) {
  const tap=async selector=>{
    const button=await until(()=>page.$(selector),'未显示 '+selector,6500)
    await button.tap()
  }
  const see=(condition,label,ms=13000)=>until(async()=>{
    const d=await page.data()
    if(d.error || d.uncertain)throw Error(label+' '+(d.error||'状态待核对'))
    if(!d.loading && !d.busy && !d.controlsPending && !d.motion && condition(d)){
      assert.equal(d.sound,false,'扑克必须静音')
      assert.equal(d.autoNext,false,'必须手动确认下一手')
      if(d.room)lineup(d.room)
      return d
    }
  },label,ms)
  await see(s=>!s.room&&!s.isYear,'普通 985Poker 首页')
  await photo('00-home')
  await tap('.start-solo')
  await see(d=>!d.room && d.sheet==='buyin','选择买入手数')
  assert.equal(await page.$('.buyin-11'),null)
  for(let n=1;n<=10;n++){
    await tap('.buyin-'+n)
    await see(d=>!d.room && d.sheet==='buyin' && d.amount===n*BUY,'选择 '+n+' 手')
  }
  await photo('01-max')
  await tap('.close-sheet')
  await see(d=>!d.room && !d.sheet,'取消后没有开桌')
  await tap('.start-solo')
  await see(d=>!d.room && d.sheet==='buyin','重新选择买入')
  await tap('.buyin-1')
  await see(d=>!d.room && d.amount===BUY,'一手 1000 积分')
  await photo('02-one')
  await tap('.confirm-buyin')
  const first=await see(d=>d.room?.options && d.seconds>0,'首手轮到真人')
  const {room:r,v}=first
  assert.deepEqual([r.number,r.hand.actor,r.hand.stacks[0],r.hand.pot,r.options.toCall],[1,0,BUY,1750,CALL])
  assert.deepEqual(r.hand.history.map(a=>[a.action,a.paid]),[['sb',250],['bb',500],['straddle',1000]])
  assert.ok(r.hand.stacks.every((n,i)=>{
    const buy=n+r.hand.committed[i]
    return buy>=BUY && buy<=10*BUY && buy%BUY===0
  }),'每席按整手入场')
  assert.deepEqual([first.bb,v.self.chips,v.self.stack,v.stakes,v.pot,v.callText],
    [false,BUY,'1000','5/10/20','35 积分','20'])
  await photo('03-first')
  await tap('.desk-unit')
  const bb=await see(d=>d.bb,'按大盲显示')
  assert.deepEqual([bb.v.self.balance,bb.v.pot,bb.v.callText,bb.room.version,bb.room.deadline],
    ['100 BB','3.5 BB','2',r.version,r.deadline])
  assert.equal(bb.v.stakes,'0.5/1/2')
  await photo('04-bb')
  await tap('.desk-unit')
  await see(d=>!d.bb && d.room.version===r.version && d.room.deadline===r.deadline,'切回积分')
  await tap('.mid-buyin')
  const sheet=await see(d=>d.sheet==='topup','牌局中买入')
  assert.equal(sheet.menu.choices.length,9)
  assert.equal(await page.$('.buyin-10'),null)
  await tap('.buyin-2')
  await see(d=>d.amount===2*BUY,'局中买入 2000')
  await photo('04-mid')
  await tap('.confirm-topup')
  const queued=await see(d=>!d.sheet&&d.v.self.pending===2*BUY,'本手申请成功')
  assert.deepEqual([queued.room.hand,queued.room.options,queued.room.deadline],[r.hand,r.options,r.deadline])
  assert.equal(queued.room.topUpMax,0)
  await photo('04-queued')
  await tap('.call-action')
  const called=await see(d=>d.room?.version>queued.room.version,'跟注 20 积分')
  assert.equal(called.room.hand.stacks[0],BUY-CALL)
  assert.ok(called.room.hand.history.some(a=>a.seat===0&&a.action==='call'&&a.paid===CALL&&!a.timeout))
  await photo('05-call')
  // Let the real table settle: no injected bot moves, synthetic elapsed time
  // or server writes. If a free fold requires confirmation, tap that as well.
  const turn=await see(d=>d.room?.options || d.v.done,'等待首轮陪练和真人下一次决定',125000)
  if(!turn.v.done){
    await tap('.fold-action')
    if(!turn.room.options.toCall){
      await see(d=>d.sheet==='freeFold','可过牌时需要二次确认弃牌')
      await tap('.confirm-fold')
    }
  }
  const end=await see(d=>d.v.done && d.room?.hand.result,'首手结算',240000)
  const {room:done}=end
  assert.deepEqual([done.id,done.number,end.nextSeconds],[r.id,1,0])
  const bots=lineup(done)
  assert.equal(new Set(bots.map(a=>a.seat)).size,7,'7 位陪练均实际行动')
  assert.ok(!done.hand.history.some(a=>a.timeout),'不能用超时替代操作')
  const balance=done.hand.stacks[0]
  assert.equal(balance,BUY+done.hand.result.net[0])
  if(!turn.v.done){
    assert.ok(done.hand.history.some(a=>a.seat===0&&a.action==='fold'))
    assert.equal(balance,BUY-CALL)
  }
  assert.ok(balance>0 && balance!==BUY && done.topUpMax===0)
  assert.equal(end.v.self.chips,balance)
  await photo('06-settled')
  assert.equal(await page.$('.result .show-topup'),null)
  assert.equal(done.players[0].pending,2*BUY)
  await tap('.next-hand')
  const next=await see(d=>d.room?.number===2,'下一手')
  const {hand}=next.room
  assert.equal(next.room.id,r.id)
  assert.equal(hand.stacks[0]+hand.committed[0],balance+2*BUY,'结算余额加一次补入再扣本手盲注')
  assert.deepEqual([next.v.self.chips,next.v.self.pending,next.room.players[0].pending],[hand.stacks[0],0,0])
  assert.equal(next.room.players[0].total,done.players[0].total,'补入不能改变累计输赢')
  assert.equal(next.room.players[0].added-done.players[0].added,2*BUY,'只补入一次')
  for(let i=1;i<8;i++){
    const chips=hand.stacks[i]+hand.committed[i]
    if(done.hand.stacks[i])assert.equal(chips,done.hand.stacks[i],'陪练非空余额原样带入 '+i)
    else if(done.players[i].invested===10*BUY)assert.equal(chips,0)
    else assert.ok(chips>=BUY && chips+done.players[i].invested<=10*BUY && chips%BUY===0,'陪练空栈重新买入 '+i)
  }
  assert.equal(next.room.topUpMax,7*BUY)
  assert.equal(next.room.players[0].invested,3*BUY)
  await photo('09-next')
  await tap('.mid-buyin')
  const remaining=await see(d=>d.sheet==='topup','下一手买入剩余额度')
  assert.equal(remaining.menu.choices.length,7)
  await tap('.buyin-7')
  await see(d=>d.amount===7*BUY,'选满本桌剩余额度')
  await photo('10-limit')
  await tap('.confirm-topup')
  const full=await see(d=>!d.sheet&&d.v.self.pending===7*BUY,'额度已占用')
  assert.equal(full.room.topUpMax,0)
  return {actions:bots.length,opening:BUY/POINT,result:balance/POINT,topup:2*BUY/POINT,
      beforeBlinds:(hand.stacks[0]+hand.committed[0])/POINT,posted:hand.committed[0]/POINT,stack:hand.stacks[0]/POINT}
}
