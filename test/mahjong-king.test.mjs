import {existsSync} from 'node:fs'
import {mounted,compiler} from './wechat-page.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {localTable} from './local-room.mjs'
import game from '../miniprogram/mahjong/engine/table.js'

async function fixture(t) {
  const h=await localTable(t)
  const db=new DatabaseSync(h.file)
  t.after(()=>db.close())
  const users=Array.from({length:9},()=>h.device())
  for(const user of users) await user.boot()
  const call=(i,action='mjking',data={})=>users[i].page.call(action,{event:1,...data})
  const join=i=>call(i,'mjkingjoin')
  const start=i=>call(i,'mjkingstart',{played:0,roundLimit:8})
  const fill=async()=>{for(let i=0;i<8;i++)await join(i)}
  return {h,db,users,call,join,start,fill}
}

test('王者赛只接受微信身份，取消、重试、抢末位和跨期报名',async t=>{
  const {db,users,call,join,start,h}=await fixture(t)
  assert.equal((await call(0)).state,'waiting')
  await join(0)
  assert.equal((await join(0)).rows.length,1)
  assert.equal((await call(0,'mjkingcancel')).rows.length,0)
  await assert.rejects(start(0),/未开赛/)
  for(let i=0;i<7;i++)await join(i)
  const results=await Promise.allSettled([join(7),join(8)])
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  const cup=await call(0)
  assert.equal(cup.state,'playing')
  assert.equal(cup.endsAt-cup.startsAt,48*3600000)
  assert.equal(cup.rows.length,8)
  assert.equal(cup.waiting,2)
  assert.ok(cup.rows.every(r=>!r.sequence && !r.person && !r.room))
  await assert.rejects(call(0,'mjkingcancel'),/已开赛/)
  await call(0,'mjkingjoin',{event:2})
  assert.equal((await call(0,'mjking',{event:2})).rows.length,1)
  const outsider=results[0].status==='rejected'?7:8
  await assert.rejects(start(outsider),/未报名/)
  db.prepare('DELETE FROM wechat_accounts WHERE person=?').run(users[outsider].page.profile.id)
  assert.equal((await h.post('mjkingjoin',{event:2},users[outsider].page.profile.token)).status,403)
})

test('王者赛同牌不同序、真实结算、封存回放、重启续打、48小时截止',async t=>{
  const {h,call,fill,start,db}=await fixture(t)
  await fill()
  const seq=db.prepare('SELECT sequence FROM king_entries').all().map(x=>JSON.parse(x.sequence))
  assert.notDeepEqual(seq[0],seq[1])
  assert.ok(seq.every(a=>a.length===64 && new Set(a).size===64 && Math.min(...a)===0 && Math.max(...a)===63))
  let {room}=await start(0)
  const {id}=room
  assert.equal(room.weekend.king,1)
  assert.equal(room.game.dealerMaCount,20)
  assert.equal(room.weekend.timeouts,undefined)
  await assert.rejects(call(1,'mjstate',{id}),e=>e.status===403)
  await assert.rejects(call(1,'mjwatchfind',{id}),/观战/)
  await h.restart()
  assert.deepEqual((await start(0)).room.game,room.game)
  const hand=room.game.players[0].hand,indices=[]
  for(const tile of game.suggestExchange(hand))indices.push(hand.findIndex((v,i)=>v===tile&&!indices.includes(i)))
  room=(await call(0,'mjexchange',{id,round:1,indices})).room
  for(let n=0;n<450 && room.game.phase!=='ended';n++){
    h.advance(5000)
    const {game:g,version}=room
    room=(g.actor!==0 ? await call(0,'mjstate',{id}) : g.phase==='turn' ?
      await call(0,'mjturn',{id,version,kind:'discard',index:g.players[0].hand.length-1,discardSource:'fold'}) :
      await call(0,'mjrespond',{id,version,kind:'pass',passWin:true})).room
  }
  assert.equal(room.game.phase,'ended')
  const board=await call(0)
  assert.equal(board.mine.score,room.game.players[0].score)
  assert.equal(board.mine.played,1)
  const replay=()=>call(0,'mjkingreplay',{slot:1,round:1})
  const history=i=>call(i,'mjcupreplays',{mode:'king'})
  assert.deepEqual((await history(0)).items,[])
  await assert.rejects(replay(),/揭榜/)
  assert.equal((await call(0,'mjnext',{id,round:1})).room.game.round,2)
  h.advance(board.endsAt-board.now)
  const final=await call(0)
  assert.equal(final.state,'closed')
  assert.ok(final.rows.every(row=>row.rank===null))
  await assert.rejects(start(0),/结束/)
  await assert.rejects(call(0,'mjstate',{id}))
  await assert.rejects(call(1,'mjkingreplay',{slot:1,round:1}),e=>e.status===403)
  await assert.rejects(call(8,'mjkingreplay',{slot:1,round:1}),e=>e.status===403)
  assert.deepEqual((await history(1)).items,[])
  const [item]=(await history(0)).items
  assert.deepEqual(item.rounds,[1])
  assert.equal(item.event,1)
  assert.equal(item.slot,1)
  assert.ok(!item.person)
  const {frames}=await replay()
  assert.equal(frames[0].phase,'exchange')
  assert.equal(frames.at(-1).phase,'ended')
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM mahjong_frames WHERE room=?').get(id).n,0)
})

test('封榜仅用前48局公开数据排序，最后一人完赛即揭榜，同分按净赢局、放铳、完赛先后',async t=>{
  const {call,db,fill}=await fixture(t)
  await fill()
  db.exec(`UPDATE king_entries SET played=64, score=100, wins=22, fires=3, finish=slot,
    shown=slot, shownWins=0, shownFires=1;
    UPDATE king_entries SET wins=23 WHERE slot=1;
    UPDATE king_entries SET fires=2 WHERE slot=2;
    UPDATE king_entries SET played=63,score=999,finish=NULL WHERE slot=8`)
  const board=await call(7)
  assert.equal(board.mine.score,999)
  assert.deepEqual(board.rows.map(r=>r.score),[8,7,6,5,4,3,2,1])
  assert.ok(board.rows.every(r=>r.played===48 && r.wins===0 && r.fires===1))
  assert.equal((await call(8)).mine,null)
  db.exec('UPDATE king_entries SET played=64,finish=8 WHERE slot=8')
  const final=await call(0)
  assert.equal(final.state,'closed')
  assert.deepEqual(final.rows.map(r=>r.slot),[8,1,2,3,4,5,6,7])
  assert.deepEqual(final.rows.map(r=>r.prize),[200,125,75,0,0,0,0,0])
  assert.equal(final.stats.silver,1)
  assert.equal((await call(0,'myprofile')).king.silver,1)
  assert.equal((await call(7)).stats.crowns,1)
})


test('王者赛页面从确认报名、取消、满员到开桌、返回续打和下一届', {skip:!existsSync(compiler)},async t=>{
  const {call,join}=await fixture(t)
  const routes=[]
  const {page,use,find,draw}=mounted('king',{call:(action,body)=>call(0,action,body)},{
    navigateTo:({url})=>routes.push(url),showToast:({title})=>assert.fail(title)
  })
  t.after(()=>page.onUnload())
  page.visible=true
  await page.read()
  assert.equal(page.data.seats.length,8)
  await use('confirmJoin')
  await use('act',{match:{'data-action':'mjkingjoin'}})
  assert.ok(page.data.board.mine)
  await use('act',{match:{'data-action':'mjkingcancel'}})
  assert.equal(page.data.board.mine,null)
  for(let i=1;i<8;i++)await join(i)
  await use('confirmJoin')
  await use('act',{match:{'data-action':'mjkingjoin'}})
  assert.equal(page.data.board.state,'playing')
  assert.ok(find(draw(),'data-size',16))
  await use('act',{match:{'data-size':8}})
  assert.match(routes[0],/pages\/table\/table\?id=/)
  await page.read(1)
  assert.equal(page.data.resume,true)
  await use('act',{match:{'data-size':8}})
  assert.equal(routes[0],routes[1])
  await page.read(2)
  assert.equal(page.data.board.state,'waiting')
  assert.equal(page.data.board.active[0].event,1)
})

test('首届锁牌保留报名和倒计时，重启及第八人报名不重抽，实发来自原牌组',async t=>{
  const {h,db,call,join,start}=await fixture(t)
  await join(0)
  const deals=Array.from({length:64},(_,i)=>({ticket:'fixture-'+i,secret:i.toString(16).padStart(64,'0')}))
  const frozen=JSON.stringify(deals)
  db.prepare('UPDATE king_cups SET deals=? WHERE event=1').run(frozen)
  await h.restart()
  const waiting=await call(0)
  assert.equal(waiting.state,'waiting')
  assert.equal(waiting.startsAt,null)
  assert.equal(waiting.endsAt,null)
  assert.ok(!JSON.stringify(waiting).includes('fixture-'))
  await call(0,'mjkingcancel')
  for(let i=0;i<8;i++)await join(i)
  const live=await call(0)
  assert.equal(live.endsAt-live.startsAt,48*3600000)
  assert.ok(db.prepare('SELECT deals FROM king_cups WHERE event=1').get().deals===frozen,'开赛需沿用已锁定的牌组')
  assert.equal(db.prepare('SELECT deals FROM king_cups WHERE event=2').get().deals,null)
  const {room}=await start(0)
  const first=db.prepare('SELECT json_extract(sequence,\'$[0]\') AS idx FROM king_entries WHERE room=?').get(room.id).idx
  assert.equal(room.game.wallProof.header.ticket,deals[first].ticket)
  assert.equal(room.game.wallProof.secret,undefined)
})

test('预锁牌组不完整时拒绝开赛，保留原牌组和前七人',async t=>{
  const {db,call,join}=await fixture(t)
  db.exec("UPDATE king_cups SET deals='[]' WHERE event=1")
  for(let i=0;i<7;i++)await join(i)
  await assert.rejects(join(7),/牌组/)
  assert.equal((await call(0)).rows.length,7)
  assert.equal(db.prepare('SELECT deals FROM king_cups WHERE event=1').get().deals,'[]')
})

test('王者锦标赛报名、规则和揭榜统一显示兑换点', {skip:!existsSync(compiler)},async t=>{
  const {call}=await fixture(t)
  const {page,use,draw}=mounted('king',{call:()=>call(0)},{})
  t.after(()=>page.onUnload())
  page.visible=true
  await page.read()
  const label=node=>typeof node==='string'?node:node.children.map(label).join('')
  const text=()=>{
    const value=label(draw())
    assert.doesNotMatch(value,/元|奖金|现金|扣款|收款|转账|[¥￥]/)
    return value
  }
  assert.match(text(),/冠军200\s*兑换点亚军125\s*兑换点季军75\s*兑换点/)
  assert.match(text(),/报名费 50 兑换点/)
  await use('toggleRules')
  assert.match(text(),/赛事规则返回报名费 50 兑换点/)
  await use('close')
  await use('confirmJoin')
  assert.match(text(),/确认报名 · 第 1 届返回报名费 50 兑换点/)
  await use('close')
  const rows=[200,125,75,0].map((prize,i)=>({slot:i+1,name:'牌友',rank:i+1,played:64,score:0,prize}))
  page.setData({board:{...page.data.board,state:'closed',rows}})
  assert.match(text(),/净分奖励.*200 兑换点.*125 兑换点.*75 兑换点.*—/)
})
