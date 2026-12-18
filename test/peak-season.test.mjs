import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import test from 'node:test'
import {peakContest,peakDelta} from '../server/mahjong-peak.mjs'
import {change,runSeason} from '../tools/peak-audit/season.mjs'

function fixture(t){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE mahjong_rooms(id TEXT PRIMARY KEY,data TEXT); CREATE TABLE mahjong_peak_frames(person TEXT,frame TEXT,finished INTEGER)')
  const sql=op=>(s,...args)=>db.prepare(s)[op](...args)
  const run=sql('run')
  const make=()=>peakContest({db,one:sql('get'),run,all:sql('all'),fail:msg=>{throw Error(msg)}})
  const now=Date.UTC(2026,11,13)
  const me={id:'me'}, api=make()
  const {season}=api.board(me,now)
  const add=(id,played,rating,last=null)=>run(`INSERT INTO mahjong_peak_entries
    (season,person,name,played,rating,best,room,last) VALUES(?,?,?,?,?,?,?,?)`,
    season,id,id,played,rating,Math.max(1000,rating),id,JSON.stringify(last))
  return {db,api,now,me,season,run,add,make}
}

test('同牌评分与赛季模拟一致，定位十局不变，之后只封顶预期',()=>{
  for(const played of [0,9,10,20,300])for(const rating of [900,1000,1040,1041,1060,1300,1540]){
    for(const score of [-1000,-50,-1,0,1,50,1000])for(const reference of [-200,0,200]){
      assert.equal(peakDelta(score,reference,rating,played),change(score,reference,rating,played,rating<1280?1000:1040))
    }
  }
  assert.equal(peakDelta(80,0,1420,10),7)
  assert.equal(peakDelta(-80,-80,1420,10),-1)
  assert.equal(peakDelta(1000,0,1540,10),9)
  const win=[0,1000,0,0]
  const run=n=>runSeason(Array.from({length:n},(_,i)=>[i,win,win,win]),1,1040)
  assert.deepEqual(run(10).faced,[10,0,0])
  assert.ok(run(80).faced.every(n=>n>0))
})

test('暂定仅本人可见，正式名次只计算更高分的正式玩家，满二十局才入榜',t=>{
  const {api,now,me,add,run}=fixture(t)
  add('leader',22,1200);add('tie',20,1100);add('other',13,1444);add('me',9,1100)
  const board=()=>api.board(me,now)
  assert.equal(board().mine.provisionalRank,null)
  for(const n of [10,19]){
    run("UPDATE mahjong_peak_entries SET played=? WHERE person='me'",n)
    const b=board()
    assert.deepEqual([b.mine.rank,b.mine.provisionalRank,b.official],[null,2,20])
    assert.deepEqual(b.rows.map(r=>r.name),['leader','tie'])
  }
  run("UPDATE mahjong_peak_entries SET played=20 WHERE person='me'")
  assert.deepEqual(board().rows.map(r=>r.rank),[1,2,2])
  assert.deepEqual([board().mine.rank,board().mine.provisionalRank],[2,null])
})

test('旧局按赛季、局号去重，未结局用开局分，缺口不补零，重启不重复累计',t=>{
  const {make,me,season,now,add,run}=fixture(t)
  add('me',20,1000,{number:20,score:9,level:1,rankVersion:2})
  const frame=(number,score,level)=>JSON.stringify({peak:{season,result:{number,score,level}}})
  for(const f of [frame(12,41,3),frame(12,41,3),frame(20,9,1)])run('INSERT INTO mahjong_peak_frames VALUES(?,?,1)',me.id,f)
  run('INSERT INTO mahjong_rooms VALUES(?,?)',me.id,JSON.stringify({peak:{season,number:21},game:{
    phase:'turn',round:3,openingScores:[-11],players:[{score:599}]}}))
  for(let i=0;i<2;i++){
    const b=make().board(me,now)
    for(const r of [b.mine,b.rows[0]])assert.deepEqual([r.highestTier,r.partialHistory,r.net,r.recorded],['铂金',true,30,3])
  }
  const api=make()
  const room={peak:{number:21},peakReference:10,roundLimit:4,game:{round:3,openingScores:[-11],players:[{score:-10}]}}
  api.settle('me',room)
  assert.equal(room.peak.result.delta,1)
  assert.ok(room.peak.result.baseDelta<1)
  assert.throws(()=>api.settle('me',room))
  const b=make().board(me,now)
  assert.deepEqual([b.mine.net,b.mine.recorded],[31,4])
  const next=api.board(me,b.endsAt)
  assert.deepEqual([next.mine.highestTier,next.mine.net,next.mine.recorded],['铂金',0,0])
})

test('完整赛季按单局净分逐局累计，未定段的峰值不能成为历史最高段位',t=>{
  const {api,me,add,now,make}=fixture(t)
  add('me',0,1000)
  const room={peak:{},roundLimit:4,game:{players:[{}],openingScores:[0]}}
  let total=0
  for(let n=1;n<=20;n++){
    room.game.round=(n-1)%4+1
    room.peak.number=n
    const score=n<=5?300:-300
    room.game.players[0].score=score
    room.peakReference=0
    api.settle('me',room)
    total+=score
    if(n===5)assert.equal(api.board(me,now).mine.highestTier,'')
  }
  const b=make().board(me,now)
  assert.ok(b.mine.best>1060)
  assert.deepEqual([b.mine.net,b.mine.recorded,b.mine.partialHistory,b.mine.highestTier],[total,20,false,'白银'])
  assert.equal(b.rows[0].net,b.mine.net)
})

test('新段距与旧积分衔接，保段、升段和跨线时的计分按实际段位处理',t=>{
  const {api,now,me,add}=fixture(t)
  add('me',20,1120,{number:20,level:2,rankVersion:2,rating:1120})
  add('kept',20,938,{number:20,level:1,rankVersion:2,rating:938})
  const b=api.board(me,now)
  assert.deepEqual(b.thresholds.map(x=>x.rating),[960,1040,1120,1200,1280,1360])
  assert.deepEqual([b.mine.rating,b.mine.tier,b.mine.remaining,b.rows[1].tier],[1120,'铂金',80,'白银'])
  assert.equal(b.last.level,2)
  const event={rankVersion:2,tier:'黄金',botVersion:'classic-v1'}
  assert.equal(api.view('me',{peak:event}).botVersion,'classic-v1')
  assert.equal(api.nextVersion('me',event),'terminator-v14')
  assert.equal(api.nextVersion('me',{...event,rankVersion:3}),'classic-v1')
  assert.equal(peakDelta(-20,-20,1282,20,4),0)
  assert.equal(peakDelta(-20,-20,1252,20,5),-1)
})

test('四局净赢 280 即使逐局积分为负也补到 +4，末局独立封顶，重启与重复结算安全',t=>{
  const {api,now,me,add,make}=fixture(t)
  add('me',100,1038)
  let room={peakStart:{rating:1038,level:1},roundLimit:4,game:{players:[{score:0}],openingScores:[0]}}
  let subtotal=0
  for(const [i,[score,ref]] of [[-48,0],[238,344],[132,118],[-42,0]].entries()){
    room.game.round=i+1
    room.peak={number:101+i}
    room.game.openingScores[0]=room.game.players[0].score
    room.game.players[0].score+=score
    room.peakReference=ref
    ;(i===3?make():api).settle('me',room,now+i)
    const r=room.peak.result
    assert.ok(Math.abs(r.delta)<=10)
    subtotal+=r.delta
    if(i<3)assert.equal(r.bonus,undefined)
    room=JSON.parse(JSON.stringify(room))
  }
  assert.ok(subtotal<0)
  assert.equal(room.peak.summary.bonus,4-subtotal)
  assert.equal(room.peak.summary.delta,4)
  assert.equal(room.peak.result.bonus,4-subtotal)
  assert.throws(()=>api.settle('me',room,now+4))
  const b=make().board(me,now+5)
  assert.deepEqual([b.mine.rating,b.mine.best,b.mine.net,b.mine.tier,b.mine.played],[1042,1042,280,'黄金',104])
})

test('四局净赢额外 +4 仅到钻石，场末晋王者仍奖励，定位期、旧单局和整场持平不奖',t=>{
  const {api,add}=fixture(t)
  for(const [id,played,rating,net,round,bonus] of [
    ['a',23,1279,10,4,4],['b',23,1280,10,4,0],['c',7,1000,10,4,0],
    ['d',23,1000,0,4,0],['e',23,1000,-3,4,0],['f',23,1000,10,1,0]]){
    add(id,played,rating)
    const room={peakStart:{rating},roundLimit:round,game:{round,players:[{score:net}],openingScores:[0]},peak:{number:played+1},peakReference:net}
    api.settle(id,room)
    assert.equal(room.peak.result.bonus||0,bonus,id)
    assert.equal(room.peak.summary.delta,room.peak.result.delta+bonus)
    if(id==='a')assert.equal(room.peak.result.tier,'王者')
  }
})
