// Muted simulator and synthetic local accounts only.
import assert from 'node:assert/strict'
import {mutedPoker,verifyMuted} from './wechat_poker_cash.mjs'
import {friend} from './wechat_poker_extra.mjs'

export default async function friends(ctx) {
  const {m,local,until,wait,shot}=ctx
  const page=await mutedPoker(ctx)
  const {call}=await friend(local,'同桌测试')
  const tap=async name=>(await until(()=>page.$('.'+name),'未显示 '+name)).tap()
  const see=(test,label)=>until(async()=>{
    const s=await page.data()
    if(s.error||s.uncertain)throw Error(label+' '+s.error)
    if(!s.busy&&!s.loading&&!s.controlsPending&&!s.motion&&test(s)) {
      assert.equal(s.sound,false)
      assert.equal(s.autoNext,false)
      return s
    }
  },label,10000)
  const photo=async name=>{await wait(300);await shot('friends-'+name)}
  const buy=async n=>{
    await see(s=>s.sheet==='buyin','选择买入')
    await tap('buyin-'+n)
    await see(s=>s.amount===n*50000,'买入手数')
    await photo('buy-'+n)
    await tap('confirm-buyin')
  }
  const leave=async()=>{
    await tap('show-leave')
    await see(s=>s.sheet==='leave','离桌确认')
    await tap('confirm-leave')
    await see(s=>!s.room&&!s.sheet,'回到大厅')
  }
  await see(s=>!s.room&&!s.isYear,'扑克首页')
  await tap('create-friends')
  await buy(8)
  const {room:r}=await see(s=>s.room?.phase==='waiting','等待牌友')
  assert.match(r.code,/^[1-9]$/)
  assert.equal(r.players[r.me].balance,400000)
  await photo('host')
  await call('join',{code:r.code,invite:r.id,friendBuyIn:100000})
  await see(s=>s.room.players.length===2,'两人入座')
  await tap('start-table')
  await see(s=>s.room?.options&&s.v.topUpMax===100000,'余下两手额度')
  await photo('hand')
  await tap('mid-buyin')
  const draft=await see(s=>s.sheet==='topup'&&s.menu.choices.length===2,'只可再买两手')
  await tap('buyin-2')
  await see(s=>s.amount===100000,'买满')
  await photo('topup')
  await tap('confirm-topup')
  const pending=await see(s=>s.v.self.pending===100000,'申请成功')
  assert.deepEqual(pending.room.hand.stacks,draft.room.hand.stacks)
  await photo('pending')
  await tap('fold-action')
  const {room:end}=await see(s=>s.room.phase==='settled','弃牌结算')
  await call('next',{id:r.id,version:end.version})
  await see(s=>s.room.players[1].ready,'朋友已准备')
  await tap('next-hand')
  const next=await see(s=>s.room.number===2,'第二手')
  assert.equal(next.room.players[0].invested,500000)
  assert.equal(next.v.topUpMax,0)
  assert.equal(next.room.hand.stacks[0]+next.room.hand.committed[0],end.hand.stacks[0]+100000)
  await photo('received')
  await call('act',{id:r.id,version:next.room.version,action:'fold'})
  await see(s=>s.room.phase==='settled','第二手结算')
  await tap('show-menu')
  await see(s=>s.sheet==='menu','桌内菜单')
  await leave()
  const {room:alone}=await call('state')
  await call('leave',{id:r.id,version:alone.version})
  const {room:table}=await call('create',{mode:'friends',turnSeconds:12,friendBuyIn:50000})
  await tap('join-open')
  await see(s=>s.sheet==='join'&&!s.legacyCode,'一位房号')
  await tap('digit-'+table.code)
  await see(s=>s.code===table.code&&!s.room,'仅选择房号')
  await photo('code')
  await tap('join-table')
  await buy(3)
  const joined=await see(s=>s.room?.id===table.id,'受邀入座')
  assert.equal(joined.v.self.chips,150000)
  await photo('guest')
  await leave()
  await verifyMuted(m)
  console.log('[985Poker] 好友桌一位房号，房主 8000 加 2000 下手到账，买满禁用，另一桌输入房号加入买入 3000 PASS')
}
