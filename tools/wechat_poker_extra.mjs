// Extra checks use only wechat_smoke's isolated, temporary accounts.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'

// The isolated accounts only open new v3 tables. Rebuild the pot from the
// action log, including dead money, and settle each seat in whole points.
const point=50
const firstStacks=new Map()

// Start the elapsed-time check only once the draft is confirmed.
export async function startCash(tap,see,hands=1) {
  await tap('start-solo')
  await see(s=>!s.room && s.sheet==='buyin' && s.menu.choices.length===10,'显示 1–10 手买入')
  await tap('buyin-'+hands)
  await see(s=>!s.room && s.sheet==='buyin' && s.amount===hands*50000,'选择 '+hands+' 手买入')
  const start=Date.now()
  await tap('confirm-buyin')
  return start
}

function whole(n) {
  assert.ok(Number.isSafeInteger(n)&&n%point===0,'金额未对齐整积分 '+n)
}

function ledger(room) {
  if(!room)return
  assert.equal(room.edition,3)
  assert.equal(room.wholePoints,true)
  const {hand:h,players,options}=room
  for(const n of [room.price,room.topUpMax,options?.toCall,options?.minRaiseTo,options?.maxRaiseTo])
    if(n!=null)whole(n)
  for(const p of players) {
    whole(p.total)
    whole(p.pending)
    whole(p.added)
    if(p.balance!=null)whole(p.balance)
  }
  if(!h)return
  if(room.cash) {
    assert.equal(room.mode,'solo')
    assert.equal(room.straddle,true)
    assert.equal(players.length,8)
    assert.ok(players.slice(1).every(p=>p.bot && p.model==='z4t'))
    for(const a of h.history)if(a.seat!==0 && ['check','call','fold','raise'].includes(a.action))
      assert.equal(a.model,'z4t')
    if(!firstStacks.has(room.id)){
      assert.equal(room.number,1)
      assert.deepEqual(h.history.map(a=>[a.action,a.paid]),[['sb',250],['bb',500],['straddle',1000]])
      const initial=h.stacks.map((n,i)=>n+h.committed[i])
      assert.ok(initial.every(n=>n>=50000 && n<=500000 && n%50000===0))
      firstStacks.set(room.id,initial)
    }
  }
  const paid=players.map(()=>0),bets=players.map(()=>0),awards=players.map(()=>0)
  let pot=0,street=0
  for(const a of h.history) {
    if(street!==a.street)bets.fill(0)
    street=a.street
    whole(a.paid)
    assert.equal(a.potBefore,pot)
    pot+=a.paid
    paid[a.seat]+=a.paid
    if(a.action!=='ante')bets[a.seat]+=a.paid
    assert.equal(a.to,bets[a.seat])
  }
  assert.equal(h.pot,pot)
  assert.deepEqual(h.committed,paid)
  if(street!==h.street)bets.fill(0)
  assert.deepEqual(h.streetBets,bets)
  if(h.result) {
    for(const {amount,winners} of h.result.pots) {
      whole(amount)
      const units=amount/point
      winners.forEach((seat,i)=>{
        awards[seat]+=point*(Math.floor(units/winners.length)+Number(i<units%winners.length))
      })
    }
    assert.equal(awards.reduce((a,b)=>a+b,0),pot)
    assert.deepEqual(h.result.payouts,awards)
    assert.deepEqual(h.result.net,awards.map((n,i)=>n-paid[i]))
  }
  players.forEach((p,i)=>{
    whole(h.stacks[i])
    if(p.departed||p.awayUntil||p.balance!=null)return
    // Only legacy practice resets. Cash seats can start with different
    // stacks. Carry winnings and credited rebuys, never a pending top-up.
    const base=room.cash?firstStacks.get(room.id)[i]:10000
    const start=room.mode==='solo'&&!room.cash?base:base+p.added+p.total-(h.result?.net[i]||0)
    assert.equal(h.stacks[i],start-paid[i]+awards[i],'第 '+room.number+' 手座位 '+i+' 余量')
  })
}

export function checkDisplay({room,v,bb,sheet,menu,invalid,amount}) {
  if(!room)return
  ledger(room)
  const units=n=>String(n/(bb?(room.cash?500:100):point))
  const value=n=>units(n)+(bb?' BB':' 积分')
  for(const q of v.quick||[]) {
    whole(q.n)
    assert.equal(q.text,units(q.n))
  }
  if(room.hand) {
    assert.equal(v.pot,value(room.hand.pot))
    const live=room.hand.result?0:room.hand.streetBets.reduce((a,b)=>a+b,0)
    assert.equal(v.banked,value(room.hand.pot-live))
    assert.equal(v.callText,units(room.options?.toCall||0))
    for(const p of v.seats) {
      assert.equal(p.stack,units(room.players[p.seat].balance??room.hand.stacks[p.seat]))
      assert.equal(p.wager,units(room.hand.streetBets[p.seat]))
    }
  }
  if(sheet==='topup' && room.cash) {
    assert.equal(menu.choices.length,room.topUpMax/50000)
    menu.choices.forEach((q,i)=>assert.equal(q.n,50000*(i+1)))
    assert.ok(menu.choices.some(q=>q.n===amount))
  } else if(sheet==='topup'||sheet==='raise') {
    whole(menu.lo)
    whole(menu.hi)
    assert.equal(menu.step,point)
    assert.equal(menu.railMax,menu.hi)
    for(const q of menu.choices)whole(q.n)
    if(!invalid)whole(amount)
  }
}

export async function invalidEntry(page,see,sheet,text,version) {
  const field=await page.$('.amount-input')
  // A number keyboard can reject the dot before the page sees it. Exercise
  // the input handler as well, including malformed paste/IME events.
  if((await page.data()).bb)await field.input(text)
  else {
    assert.equal(await field.property('type'),'number')
    await field.trigger('input',{value:text})
  }
  const d=await see(s=>s.sheet===sheet&&s.invalid&&s.edit===text,'拒绝无效金额 '+text,2000)
  assert.equal(d.room.version,version)
  assert.equal(d.summary,'')
  assert.equal(sheet==='raise'?d.raiseLeft:d.topupTotal,'')
  const disabled=await (await page.$('.confirm-'+sheet)).property('disabled')
  assert.ok(disabled===true || disabled==='true','无效金额必须禁用确认')
}

export async function friend(local,name) {
  const device=local.device()
  await device.boot()
  await device.page.call('saveprofile',{name,gender:'private',avatar:''})
  const call=async(op,params={})=>device.page.call('poker',{
    op,...(['state','stats','peek'].includes(op)?{}:{key:randomUUID()}),
    ...(['create','join'].includes(op)?{edition:3}:{}),...params
  })
  return {call,room:async(op,params)=>{
    const {room}=await call(op,params)
    ledger(room)
    return room
  }}
}

export async function box(page,selector) {
  const el=await page.$(selector)
  assert.ok(el,'未找到 '+selector)
  const {left,top}=await el.offset()
  const {width,height}=await el.size()
  const rect=[left,top,width,height].map(Number)
  assert.ok(rect.every(Number.isFinite)&&rect[2]>0&&rect[3]>0,selector+' 尺寸无效 '+rect)
  return rect
}

export async function anchors(page,selectors) {
  const points={}
  for(const name of selectors)points[name]=await box(page,name)
  return points
}

export async function unchanged(page,before) {
  for(const [name,rect] of Object.entries(before)){
    const now=await box(page,name)
    assert.ok(now.every((v,i)=>Math.abs(v-rect[i])<=1),name+' 位置或尺寸改变 '+rect+' → '+now)
  }
  console.log('[985Poker] 原位检查 (x,y,w,h)',before)
}

// Exercise coordinate input, then the native fallback. A release may only
// change the draft. Read the other account as well to rule out a hidden bet.
export async function slide(page,see,asGuest,sheet,first,last) {
  const before=(await page.data()).room
  const {menu:{lo,hi}}=await see(s=>s.sheet===sheet&&s.slideId>0,'滑杆热区准备')
  const selector=sheet==='raise'?'.wager-slider':'.topup-slider'
  const slider=await page.$(selector)
  assert.equal(Number(await slider.property('step')),point)
  const hit=await page.$('.'+sheet+'-hit')
  const [left,,width,nativeHeight]=await box(page,selector)
  const [,top,,height]=await box(page,'.'+sheet+'-hit')
  assert.ok(height>=30 && height>nativeHeight,'触摸区需大于轨道高度')
  const moved=[]
  for(const [event,fraction] of [['touchstart',.15],['touchmove',.77],['touchmove',.53],['touchend',.41]]) {
    const x=left+width*fraction, y=top+3
    const changedTouches=[{identifier:7,clientX:x,clientY:y,pageX:x,pageY:y}]
    await hit[event]({touches:event==='touchend'?[]:changedTouches,changedTouches})
    const wanted=lo+point*Math.round((hi-lo)*fraction/point)
    const draft=await see(s=>s.sheet===sheet&&!s.invalid&&s.amount===wanted,'滑杆触摸 '+event+' → '+wanted,2400)
    moved.push(draft.amount)
    assert.equal(draft.room.version,before.version)
  }
  assert.equal((await asGuest('state')).version,before.version)
  console.log('[985Poker]',sheet,'扩大触摸区',nativeHeight,'→',height,'按下 / 拖动 / 拖动 / 松手',moved)
  for(const [event,value] of [['changing',first],['change',last]]) {
    await slider.trigger(event,{value})
    const draft=await see(s=>s.sheet===sheet&&s.amount===value&&!s.invalid,'滑杆 '+event+' 更新金额')
    assert.equal(draft.room.version,before.version)
    assert.equal(draft.edit,String(value/100))
    assert.equal(draft.summary,value/100+' BB')
    assert.equal(draft.v.self.chips,before.hand.stacks[before.me])
    assert.equal((await asGuest('state')).version,before.version,'滑动和松手均不应提交')
    if(sheet==='topup') {
      assert.equal(draft.topupTotal,(draft.v.self.chips+value)/100+' BB')
      assert.ok(await page.$('.topup-estimate'))
    } else {
      assert.equal(draft.raiseLeft,(draft.v.self.chips+draft.v.self.bet-value)/100+' BB')
    }
  }
  console.log('[985Poker]',sheet,'changing / change 事件只更新草稿',first,last)
}

export async function advanced(page,counts,net) {
  assert.equal((await page.$$('.stats-row')).length,7)
  assert.equal(counts.hands,2)
  assert.deepEqual(counts.rows.slice(4).map(x=>[x.n,x.total,x.rate]),[
    [1,1,'100%'],[Number(net>0),1,net>0?'100%':'0%'],[0,0,'—']
  ])
  assert.equal(counts.ties,Number(net===0))
}

async function reactions({page,tap,menu,see,capture,wait,asGuest}) {
  const stats=async()=>{
    await tap('seat-stats')
    const s=await see(d=>d.sheet==='stats'&&d.profile?.table,'查看本桌朋友')
    assert.equal(s.focusPlayer.seat,0)
    assert.equal(s.profile.history,null)
    assert.equal((await page.$$('.stats-row')).length,7)
    return s
  }
  await tap('friends-link')
  await see(d=>d.sheet==='people'&&d.v.contacts.includes(0),'从右下角选牌友')
  await capture('table-friends')
  await tap('person-link')
  const start=await see(d=>d.sheet==='stats'&&d.focusPlayer.seat===0&&d.profile?.table,'牌友入口进入同一位的资料')
  assert.equal(start.profile.history,null)
  assert.equal(start.contact.picks.length,18)
  assert.equal((await page.$$('.reaction-picks button')).length,18)
  assert.equal(start.profile.table.rows[6].n,2)
  assert.equal(start.profile.table.rows[6].total,0)
  await capture('react-options')
  for(const kind of ['like','heart','nice','fox']) {
    if(kind!=='like') {
      await wait(1100) // Room cooldown is one second per sender.
      await stats()
    }
    await tap('react-'+kind)
    const sent=await see(s=>!s.sheet&&s.room.social?.events.some(e=>(e.prop||e.kind)===kind&&e.target===0&&e.seat===1),'回应 '+kind)
    assert.deepEqual(sent.room.social.liked,[0])
    assert.equal(sent.room.social.likes[0],1)
    const remote=await asGuest('state')
    assert.equal(remote.social.likes[0],1)
    assert.ok(remote.social.events.some(e=>(e.prop||e.kind)===kind&&e.target===0&&e.seat===1))
    assert.ok(await page.$('.reactions'))
    await capture('respond-'+kind)
  }
  await menu()
  await tap('toggle-responses')
  await see(s=>s.quiet,'关闭本机桌内回应')
  assert.equal(await page.$('.reactions'),null)
  await tap('toggle-responses')
  await see(s=>!s.quiet,'恢复本机桌内回应')
  await tap('close-sheet')
  await stats()
  await tap('mute-seat')
  const muted=await see(s=>!s.sheet&&s.room.social?.muted.includes(0),'屏蔽同桌玩家')
  const {id,number,version}=muted.room
  const echo=await asGuest('react',{id,number,version,seat:1,kind:'clap'})
  assert.ok(echo.social.events.some(e=>e.kind==='clap'&&e.target===1))
  const hidden=await see(s=>s.room.version===echo.version,'同步屏蔽后的回应')
  assert.deepEqual(hidden.room.social.events,[])
  assert.equal(await page.$('.reactions'),null)
  await stats()
  await tap('show-report')
  await see(s=>s.sheet==='report'&&!s.room.social.reported.length,'举报前二次确认')
  await capture('report')
  await tap('confirm-report')
  await see(s=>!s.sheet&&s.room.social?.reported.includes(0),'举报已记入隔离桌')
  assert.deepEqual((await asGuest('state')).social.reported,[],'被举报方看不到举报记录')
  await stats()
  await tap('mute-seat')
  const again=await see(s=>!s.sheet&&!s.room.social.muted.length,'取消屏蔽')
  assert.equal(again.room.social.likes[0],1)
  assert.deepEqual(again.room.hand,start.room.hand,'互动不改变原手账本')
  console.log('[985Poker] 隔离账号收发点赞、图案、短语，定向屏蔽和举报回读 PASS')
}

async function leaveSeat({page,device,see,tap,menu,until,capture,asGuest},end) {
  const {id,number,me}=end
  const away=async enabled=>{
    const {version}=await asGuest('state')
    const changed=await asGuest('away',{id,version,enabled})
    return see(s=>s.room.version===changed.version,'同桌朋友'+(enabled?'暂离':'回桌'))
  }
  const out=await away(true)
  assert.ok(out.room.players[0].awayUntil)
  const readClock=async()=>{
    const clock=await page.$('.away-clock')
    return clock&&Number((await clock.text()).match(/\d+/)?.[0])
  }
  const seconds=await until(readClock,'同桌暂离倒计时')
  assert.ok(seconds>0&&seconds<=60)
  await until(async()=>{
    const left=await readClock()
    return left>0&&left<seconds
  },'暂离倒计时递减',3500)
  await capture('friend-away')
  await away(false)
  assert.equal(await page.$('.away-clock'),null)
  await menu()
  await tap('show-away')
  await tap('confirm-away')
  const paused=await see(s=>!s.sheet&&s.room.players[me]?.awayUntil,'本人暂离保座')
  assert.equal(paused.room.hand.holes.flat().length,0)
  assert.ok(await page.$('.away-seat'))
  assert.equal(await page.$('.next-hand'),null)
  await capture('away')
  await tap('resume-seat')
  const returned=await see(s=>!s.room.players[me].awayUntil&&s.room.canWatch,'保座后回桌')
  assert.deepEqual(returned.room.hand.holes,end.hand.holes)
  assert.equal(returned.v.self.chips,end.hand.stacks[me])
  await menu()
  await tap('show-watch')
  await capture('watch-confirm')
  await tap('confirm-watch')
  const view=await see(s=>s.room.watching&&s.room.me===-1,'让出座位继续旁观')
  assert.equal(view.room.hand.holes.flat().length,0)
  assert.ok(view.room.canSit&&!view.room.options&&!view.room.social&&!view.profile&&!view.peek.length&&!view.prefold)
  for(const name of ['my-cards','hand-value','pre-fold','pre-check','pre-checkfold','next-hand','peek','seat-stats','show-raise'])
    assert.equal(await page.$('.'+name),null,'旁观仍出现 '+name)
  for(const op of ['peek','stats'])await assert.rejects(
    device.page.call('poker',{op,id,number,...(op==='stats'?{seat:0}:{})}),err=>[403,409].includes(err.status))
  await capture('watch')
  await menu()
  for(const name of ['show-topup','invite-live','show-away','my-stats','toggle-auto'])
    assert.equal(await page.$('.'+name),null,'围观菜单仍出现 '+name)
  assert.ok(await page.$('.show-leave'))
  await capture('watch-menu')
  await tap('close-sheet')
  await tap('sit-down')
  const {room:q}=await see(s=>s.room.phase==='queued'&&!s.room.hand,'重新入座等候下一手')
  assert.equal(q.players[q.me].balance,end.hand.stacks[me])
  assert.equal(q.players[q.me].total,end.players[me].total)
  await capture('sit')
  return q.players[q.me].place
}

// The invited table never modifies a real player. Keep the default ante and
// post-to-straddle options here, independent from the first table's controls.
export async function invitedTable(ctx,invite) {
  const {page,local,asGuest,see,tap,menu,still,capture}=ctx
  const guestMove=async(op,params={})=>{
    const {id,version}=await asGuest('state')
    assert.equal(id,invite.id)
    return asGuest(op,{id,version,...params})
  }
  const prior=(await ctx.sounds()).length
  await guestMove('start')
  const open=await see(s=>s.room?.number===1&&s.v.canPre,'默认前注开桌')
  assert.equal(open.motion.anteTotal,100)
  assert.equal(open.motion.transfers.filter(t=>t.kind==='ante').length,2)
  assert.ok(open.motion.holes.every(h=>h.at>open.motion.anteUntil))
  await ctx.shot('poker-ante-flight')
  assert.deepEqual(open.room.hand.history.map(a=>[a.action,a.paid]),[['ante',50],['ante',50],['sb',50],['bb',100]])
  assert.deepEqual(open.room.hand.streetBets,[50,100])
  assert.equal(open.room.price,0)
  assert.equal(open.v.pot,'2.5 BB')
  assert.equal(open.v.banked,'1 BB')
  await still()
  await capture('ante')
  const sequence=(await ctx.sounds()).slice(prior).filter(([t])=>t==='play')
  assert.deepEqual(sequence.slice(0,2).map(([,name])=>name),['sweep.mp3','deal.mp3'])
  console.log('[985Poker] 前注、发牌声音间隔',sequence[1][3]-sequence[0][3],'ms')
  await menu()
  await tap('toggle-auto')
  await see(s=>!s.autoNext,'在第二桌关闭自动准备')
  await tap('close-sheet')
  await tap('pre-check')
  await see(s=>s.prefold==='check','选中只过牌')
  await guestMove('act',{action:'call'})
  const flop=await see(s=>s.room.hand.street===1&&s.room.options&&!s.prefold,'翻前免费过牌恰好一次')
  assert.deepEqual(flop.room.hand.history.slice(4).map(a=>[a.seat,a.action]),[[0,'call'],[1,'check']])
  for(const [street,mode,raiseTo] of [[1,'check',200],[2,'checkFold',300]]) {
    await still()
    await tap('check-action')
    await see(s=>s.v.canPre&&s.room.hand.street===street,'过牌后等待朋友')
    await tap(mode==='check'?'pre-check':'pre-checkfold')
    await see(s=>s.prefold===mode,'选择 '+mode)
    await capture('pre-'+mode)
    await guestMove('act',{action:'raise',raiseTo})
    if(mode==='check'){
      const decision=await see(s=>s.room.options?.toCall===raiseTo&&!s.prefold,'遇到加注交还决定')
      assert.equal(decision.room.hand.history.at(-1).action,'raise')
      assert.equal(decision.v.self.folded,false)
      await capture('decide')
      await tap('call-action')
      await see(s=>s.room.hand.street===2&&s.room.options,'主动跟注后发转牌')
    }
  }
  const {room:end}=await see(s=>s.room.phase==='settled'&&!s.prefold,'过或弃遇加注自动弃一次')
  assert.deepEqual(end.hand.history.filter(a=>a.action==='fold').map(a=>a.seat),[1])
  assert.equal(end.hand.stacks[1],9650)
  await still()
  await reactions(ctx)
  const myPlace=await leaveSeat(ctx,end)
  const callers=new Map([[0,asGuest]])
  for(let i=0;i<6;i++) {
    const {room:call}=await friend(local,'入桌朋友'+(i+1))
    const r=await call('join',{invite:invite.id,code:invite.code})
    assert.equal(r.phase,'queued')
    callers.set(r.players[r.me].place,call)
  }
  assert.equal(callers.size,7)
  assert.ok(!callers.has(myPlace))
  await guestMove('next')
  const {room:full,v}=await see(s=>s.room.number===2&&s.room.phase==='playing','八人桌重新发牌')
  assert.equal(full.players[full.me].place,myPlace)
  assert.deepEqual(full.players.map(p=>p.place),[0,1,2,3,4,5,6,7])
  assert.deepEqual(v.seats.map(p=>p.slot),full.players.map(p=>(p.place-myPlace+8)%8))
  assert.ok(full.straddle&&full.ante&&full.postStraddle)
  assert.equal(full.hand.history.filter(a=>a.action==='ante'&&a.paid===50).length,8)
  assert.ok(full.hand.history.some(a=>a.action==='straddle'&&a.paid===200))
  assert.ok(full.hand.history.some(a=>a.action==='post'&&a.paid===200))
  assert.equal(v.banked,'4 BB')
  for(let i=1;i<8;i++)assert.equal(full.hand.streetBets[i],200,'新人按实际第三盲补足')
  assert.equal(full.hand.stacks[full.me]+full.hand.committed[full.me],end.hand.stacks[1])
  assert.deepEqual(full.hand.holes.map(c=>c.length),full.players.map((_,i)=>i===full.me?2:0))
  await still()
  await capture('eight')
  const raise=callers.get(full.hand.actor)
  assert.ok(raise)
  const newer=await raise('act',{id:full.id,version:full.version,action:'raise',raiseTo:600})
  const price=await see(s=>s.room.version===newer.version&&s.room.price===400,'未轮到时跟注差额更新')
  assert.equal(price.v.priceText,'4')
  assert.equal(price.room.options,null)
  assert.equal(await page.$('.call-action'),null)
  assert.match(await (await page.$('.wait-price')).text(),/4/)
  assert.ok(price.v.others.every(p=>!['补盲','第三盲','大盲','小盲'].includes(p.label)))
  assert.equal(price.v.seats[full.hand.actor].bet,600)
  await still()
  await capture('eight-raised')
  let state=newer
  while(state.hand.actor!==full.me){
    const call=callers.get(state.hand.actor)
    assert.ok(call)
    state=await call('act',{id:state.id,version:state.version,action:'fold'})
  }
  await see(s=>s.room.options?.toCall===400,'轮到本人后才可跟注')
  await tap('fold-action')
  await see(s=>s.v.self.folded&&s.room.canLeave,'弃牌后可离桌')
  console.log('[985Poker] 过牌与过或弃、保座、旁观、原余额再入座、八人前注与第三盲补盲 PASS')
}
