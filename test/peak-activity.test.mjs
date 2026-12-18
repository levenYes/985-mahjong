import assert from 'node:assert/strict'
import test from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {peakContest} from '../server/mahjong-peak.mjs'
import {localTable} from './local-room.mjs'

const day=86400000, start=Date.UTC(2026,11,13)
function setup(t){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE mahjong_rooms(id TEXT PRIMARY KEY,version INTEGER,data TEXT)')
  const sql=op=>(s,...args)=>db.prepare(s)[op](...args)
  const one=sql('get'),run=sql('run')
  const make=()=>peakContest({db,one,run,all:sql('all'),fail:msg=>{throw Error(msg)}})
  let api=make()
  const board=(id='a',now=start)=>api.board({id},now)
  const {season,endsAt}=board()
  const add=(id,rating,played=20,level=1)=>{
    const last={rankVersion:2,number:played,rating,level,delta:1}
    run('INSERT INTO mahjong_peak_entries(season,person,name,rating,best,played,last,room) VALUES(?,?,?,?,?,?,?,?)',
      season,id,id,rating,rating,played,JSON.stringify(last),id)
    run('INSERT INTO mahjong_peak_totals VALUES(?,?,?,?,?,?)',season,id,played,played,55,level)
  }
  const settle=(id,round,at,limit=4,score=0)=>{
    const row=one('SELECT * FROM mahjong_peak_entries WHERE person=?',id)
    const room={peak:{season,number:row.played+1},peakReference:0,roundLimit:limit,
      peakStart:{rating:1020,level:1},game:{round,players:[{score}],openingScores:[0]}}
    api.settle(id,room,at)
    return room.peak
  }
  return {board,add,run,one,settle,season,endsAt,restart:()=>{api=make()}}
}

test('只计正式前三含并列，同一时刻统一扣分，被动补位从补位时刻开始',t=>{
  const {add,board}=setup(t)
  add('a',1000);add('b',999);add('c',998);add('d',998);add('e',997);add('p',1200,19)
  for(const id of ['a','b','c','d'])assert.equal(board(id).activity.dueAt,start+day)
  for(const id of ['e','p'])assert.equal(board(id).activity.dueAt,null)
  assert.equal(board('d',start+day-1).mine.rating,998)
  const b=board('e',start+day)
  assert.deepEqual(b.rows.map(r=>[r.name,r.rating,r.rank]),[['e',997,1],['a',990,2],['b',989,3],['c',988,4],['d',988,4]])
  assert.equal(b.activity.dueAt,start+day*2)
  assert.equal(board('c',start+day).activity.dueAt,null)
  assert.equal(board('c',start+day*2).mine.rating,988)
  assert.equal(board('c',start+day*2).activity.dueAt,start+day*3)
  assert.equal(board('p',start+day*2).activity.history.length,0)
})

test('只在第四局结算重置，旧单局不能重置，恰好到期先扣后结且可查本场分差',t=>{
  const {add,board,settle}=setup(t)
  add('a',1020);add('b',1000)
  board()
  for(let i=1;i<=3;i++){
    settle('a',i,start+i)
    assert.equal(board('a',start+i).activity.dueAt,start+day)
  }
  settle('b',1,start+day/2,1)
  assert.equal(board('b',start+day/2).activity.dueAt,start+day)
  const peak=settle('a',4,start+day,4,10)
  const b=board('a',start+day)
  assert.equal(b.activity.dueAt,start+2*day)
  assert.equal(b.activity.history.length,1)
  assert.equal(peak.summary.idlePenalty,10)
  assert.equal(peak.summary.bonus,4)
  assert.equal(peak.summary.delta,peak.result.delta+4-10)
  assert.equal(peak.result.previous,1010)
  assert.equal(b.mine.net,65)
  assert.equal(b.mine.played,24)
  assert.equal(board('b',start+day).mine.rating,990)
  settle('a',4,start+day+1000)
  assert.equal(board('a',start+day+1000).activity.dueAt,start+2*day+1000)
})

test('重启补扣逐个截止时刻重排，保段、历史和赛季边界正确，不追扣上线前时间',t=>{
  const {add,board,restart,endsAt}=setup(t)
  add('a',1020,40,2)
  const now=endsAt-day*3
  assert.equal(board('a',now).activity.dueAt,now+day)
  restart()
  const kept=board('a',now+day)
  assert.deepEqual([kept.mine.rating,kept.mine.tier,kept.mine.protected],[1010,'黄金',true])
  restart()
  const lowered=board('a',endsAt-1)
  assert.deepEqual([lowered.mine.rating,lowered.mine.tier,lowered.mine.stars],[1000,'白银',2])
  assert.equal(lowered.mine.best,1020)
  assert.equal(lowered.mine.highestTier,'黄金')
  assert.equal(lowered.last.rating,1020)
  assert.equal(lowered.mine.net,55)
  assert.deepEqual(lowered.activity.history.map(h=>h.at),[now+day*2,now+day])
  assert.equal(lowered.activity.dueAt,null)
  assert.deepEqual(board('a',endsAt).activity.history,[])
})

test('离线跨多天重算与逐日处理一致，重启和反复读取不重复扣分',t=>{
  const a=setup(t),b=setup(t)
  for(const x of [a,b]){
    for(const [id,r] of Object.entries({a:1004,b:1001,c:1000,d:999,e:998}))x.add(id,r)
    x.board()
    x.settle('b',4,start+day/2)
    x.restart()
  }
  for(let i=1;i<=12;i++)a.board('a',start+i*day/2)
  for(const id of 'abcde'){
    const now=start+day*6
    assert.deepEqual(b.board(id,now),a.board(id,now))
    b.restart()
    assert.deepEqual(b.board(id,now),a.board(id,now))
  }
})

test('无请求时服务端独立触发，到期扣分后刷新未完牌桌，保持原局对手与前三局进度',async t=>{
  const table=await localTable(t),me=table.device()
  await me.boot()
  const call=(n,b)=>me.page.call(n,b)
  const {season}=await call('mjpeak',{})
  const db=new DatabaseSync(table.file)
  t.after(()=>db.close())
  const id=me.page.profile.id
  db.prepare('INSERT INTO mahjong_peak_entries(season,person,name,rating,played,last) VALUES(?,?,?,?,?,?)')
    .run(season,id,'甲',1099,20,JSON.stringify({rankVersion:2,number:20,rating:1099,level:3}))
  const before=await call('mjpeak',{})
  const {room}=await call('mjpeakstart',{season,played:20,roundLimit:4})
  table.advance(day)
  const read=()=>db.prepare('SELECT rating FROM mahjong_peak_entries WHERE person=?').get(id).rating
  for(let i=0;i<35 && read()===1099;i++)await new Promise(r=>setTimeout(r,100))
  assert.equal(read(),1089)
  const next=(await call('mjstate',{id:room.id})).room
  assert.equal(next.peak.tier,'黄金')
  assert.equal(next.peak.botVersion,room.peak.botVersion)
  const after=await call('mjpeak',{})
  assert.equal(after.activity.history[0].at,before.activity.dueAt)
  assert.equal(after.activity.completed,0)
  assert.equal(after.mine.played,20)
})

test('第三局结束和离桌续打保留三格，打到第四局仍不重置，完场清空本场进度',t=>{
  const {add,board,run,settle,season}=setup(t)
  add('a',1020,23)
  const room={roundLimit:4,peak:{season,number:23},game:{phase:'ended',round:3}}
  const save=()=>run('INSERT OR REPLACE INTO mahjong_rooms VALUES(?,1,?)','a',JSON.stringify(room))
  save()
  const a=board()
  assert.equal(a.activity.completed,3)
  room.game={phase:'turn',round:4}
  save()
  const b=board('a',start+3000)
  assert.equal(b.activity.completed,3)
  assert.equal(b.activity.dueAt,a.activity.dueAt)
  settle('a',4,start+5000)
  room.game.phase='ended'
  save()
  const c=board('a',start+5000)
  assert.equal(c.activity.completed,0)
  assert.equal(c.activity.dueAt,start+5000+day)
})

test('一人打牌超过其他人，跌出前三停止计时，重回前三领取完整一天',t=>{
  const {add,board,settle}=setup(t)
  for(const [id,r] of Object.entries({a:1010,b:1009,c:1000,d:999}))add(id,r)
  assert.equal(board('c').activity.dueAt,start+day)
  settle('d',1,start+2000,4,200)
  assert.equal(board('c',start+2000).activity.dueAt,null)
  assert.equal(board('d',start+2000).activity.dueAt,start+2000+day)
  settle('d',2,start+5000,4,-200)
  assert.equal(board('c',start+5000).activity.dueAt,start+5000+day)
  assert.equal(board('d',start+5000).activity.dueAt,null)
  assert.equal(board('c',start+day).activity.history.length,0)
})

test('同批扣分中途失败整批回滚，恢复后一人只扣一次',t=>{
  const {add,board,one,run}=setup(t)
  add('a',1000);add('b',1000)
  board()
  run("CREATE TRIGGER abort_charge BEFORE INSERT ON mahjong_peak_deductions WHEN NEW.person='b' BEGIN SELECT RAISE(ABORT,'busy'); END")
  assert.throws(()=>board('a',start+day),/busy/)
  assert.equal(one('SELECT min(rating) n FROM mahjong_peak_entries').n,1000)
  assert.equal(one('SELECT count(*) n FROM mahjong_peak_deductions').n,0)
  run('DROP TRIGGER abort_charge')
  assert.equal(board('a',start+day).mine.rating,990)
  assert.equal(board('b',start+day).mine.rating,990)
  assert.equal(one('SELECT count(*) n FROM mahjong_peak_deductions').n,2)
})

test('净赢补分不能抵消四局期间的活跃扣分',t=>{
  const {add,board,settle}=setup(t)
  add('a',1020)
  board()
  for(let i=1;i<=3;i++)settle('a',i,start+i,4,-100)
  const peak=settle('a',4,start+day,4,1)
  assert.equal(peak.summary.idlePenalty,10)
  assert.equal(peak.summary.delta,-6)
  assert.equal(peak.summary.bonus,27)
  assert.equal(board('a',start+day).mine.rating,1014)
})
