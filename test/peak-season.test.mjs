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
      assert.equal(peakDelta(score,reference,rating,played),change(score,reference,rating,played,1040))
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
