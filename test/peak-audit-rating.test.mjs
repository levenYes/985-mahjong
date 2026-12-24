import {settlement} from '../miniprogram/mahjong/peak-display.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import {peakContest,peakDelta,peakRank} from '../server/mahjong-peak.mjs'
import {sequence} from '../tools/peak-audit/experiment.mjs'

test('定位期按实际净分保护，1000 分时从差额 ±183 起饱和，高段持平不扣分',()=>{
  for (const [rating,expected] of [
    [900,[-18,-18,-12,6,21,24,24,24]],
    [1000,[-24,-23,-18,0,15,18,23,24]],
    [1300,[-24,-24,-24,0,1,3,8,8]],
  ]) {
    assert.deepEqual([-183,-182,-80,0,60,80,182,183].map(x=>peakDelta(x,0,rating)),expected)
  }
  for (const r of [500,900,980,1000,1050,1120,1200,1300,1600]) {
    let previous=-24
    for (let x=-2000;x<=2000;x++) {
      const delta=peakDelta(x,0,r)
      assert.ok(Number.isInteger(delta) && delta>=previous && delta<=24)
      assert.equal(peakDelta(x+12345,12345,r),Math.max(1,delta))
      previous=delta
    }
  }
  assert.equal(peakDelta(100,180,1000),1)
  assert.equal(peakDelta(-100,-180,1000),18)
})

test('同样十局总差为零，次序可影响积分；重复同一个差额不会产生独立信息',()=>{
  const a=[80,-80,80,-80,80,-80,80,-80,80,-80]
  assert.equal(sequence(a),996)
  assert.equal(sequence(a.reverse()),1004)
  assert.equal(sequence(Array(10).fill(0)),1000)
  assert.equal(peakRank(1240,9).tier,'定位中')
  assert.equal(peakRank(sequence(Array(10).fill(1000)),10).tier,'铂金')
})

function fixture(t) {
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('CREATE TABLE mahjong_rooms (id TEXT PRIMARY KEY, data TEXT)')
  const run=(sql,...args)=>db.prepare(sql).run(...args)
  const one=(sql,...args)=>db.prepare(sql).get(...args)
  const all=(sql,...args)=>db.prepare(sql).all(...args)
  const fail=(message,status)=>{throw Object.assign(Error(message),{status})}
  const api=peakContest({db,run,one,all,fail})
  const now=Date.UTC(2026,11,12), me={id:'me',name:'甲'}
  const board=()=>api.board(me,now)
  const {season}=board()
  function add(person,rating,played) {
    run('INSERT INTO mahjong_peak_entries(season,person,name,played,rating,best,room) VALUES(?,?,?,?,?,?,?)',
      season,person,person,played,rating,Math.max(rating,1000),person)
  }
  return {api,add,board,now,me,season,run}
}

test('榜单排除未满二十局的高分，满二十局同分并列后跳位，分差只看最近高分',t=>{
  const {add,board}=fixture(t)
  for (const args of [['short',1200,9],['leader',1150,40],['equal',1150,20],
    ['me',1100,20],['other',1100,60],['last',970,22]]) add(...args)
  const b=board()
  assert.deepEqual(b.rows.map(r=>r.rank),[1,1,3,3,5])
  assert.equal(b.mine.rank,3)
  assert.equal(b.mine.gap,50)
  assert.equal(b.mine.tier,'黄金')
})

test('结算仅取本局净分，重复结算和旧进度请求均拒绝，换季后清空排名',t=>{
  const {api,add,board,now,me,season}=fixture(t)
  add('me',1000,9)
  const room={game:{players:[{score:1900}],openingScores:[2000],round:2},roundLimit:4,
    peak:{number:10},peakReference:-180}
  api.settle('me',room)
  const first=board()
  assert.deepEqual([first.last.score,first.last.delta,first.mine.played,first.mine.rating,
    first.mine.best,first.mine.rank,first.mine.provisionalRank],[-100,18,10,1018,1018,null,1])
  assert.throws(()=>api.settle('me',room),e=>e.status===409)
  assert.throws(()=>api.enter(me,{season,played:9},now),e=>e.status===409)
  assert.deepEqual(board(),first)
  assert.equal(api.board(me,first.endsAt-1).mine.played,10)
  const next=api.board(me,first.endsAt)
  assert.deepEqual([next.mine.played,next.mine.rating,next.mine.rank,next.last],[0,1000,null,null])
})

function crossPlacement(t,rating) {
  const {api,add,board,run}=fixture(t)
  add('me',rating,8)
  const room={game:{players:[{score:0}],openingScores:[0]},roundLimit:4,
    peakStart:{rating},peak:{},peakReference:0}
  const results=[]
  for (const [i,score] of [-10,80,80,80].entries()) {
    room.peakReference=i===0 ? -10 : 0
    room.game.round=i+1
    room.game.openingScores[0]=room.game.players[0].score
    room.game.players[0].score+=score
    room.peak.number=i+9
    api.settle('me',room)
    results.push(room.peak.result)
  }
  room.game.phase='ended'
  run('INSERT INTO mahjong_rooms VALUES(?,?)','me',JSON.stringify(room))
  const save=()=>run('UPDATE mahjong_rooms SET data=? WHERE id=?',JSON.stringify(room),'me')
  return {results,room,board,save,view:()=>api.view('me',room)}
}

test('第 9–12 局跨首次定段，分别核对巅峰分、榜单段内星与整场星数字段',t=>{
  const {results,room,board}=crossPlacement(t,1049)
  const {mine}=board()
  assert.deepEqual(results.map(r=>r.rating),[1046,1062,1070,1082])
  assert.deepEqual(results.map(r=>r.starsEarned),[0,0,0,1])
  assert.deepEqual([mine.rating,mine.stars,mine.tier,mine.rank],[1082,2,'黄金',null])
  assert.deepEqual([room.peak.summary.delta,room.peak.result.stars],[33,2])
  // Observe this legacy summary field without freezing a discrepancy as a rule.
  const earned=results.reduce((sum,r)=>sum+r.starsEarned,0)
  t.diagnostic('跨定段，逐局 starsEarned 合计 '+earned+'，summary.starsEarned '+room.peak.summary.starsEarned)
})

test('跨定段汇总随新版房间返回，旧版会重算，榜单独立读取末局与当前积分',t=>{
  const {room,results,board,save,view}=crossPlacement(t,1070)
  const original=structuredClone(view()), snapshot=board()
  assert.deepEqual(results.map(r=>r.stars),[0,2,3,3])
  assert.deepEqual(results.map(r=>r.starsEarned),[0,0,1,0])
  assert.deepEqual([snapshot.mine.rating,snapshot.mine.stars,snapshot.last.starsEarned],[1100,3,0])
  t.diagnostic('定段起始 2 星，末局 3 星，逐局净增 1，场汇总 '+original.summary.starsEarned)
  room.peak.summary.starsEarned=987
  save()
  assert.equal(view().summary.starsEarned,987)
  assert.deepEqual(board(),snapshot)
  delete room.peak.rankVersion
  room.peak.result.starsEarned=-987
  const legacy=view()
  assert.deepEqual(legacy.summary,original.summary)
  assert.deepEqual(legacy.result,original.result)
})

function rendered(ui,patch) {
  ui.page.setData({...patch,peak:settlement(patch.peak)})
  const text=node=>typeof node==='string' ? node : (node.children || []).map(text).join('')
  return text(ui.draw())
}

test('离线渲染跨定段结算与榜单，单改获星字段不影响文字，改段内星会改变显示',
  {skip:!existsSync(compiler) && '缺少本机 WXML 编译器'},t=>{
    const {board,view}=crossPlacement(t,1070)
    const peak=view(), data=board()
    const table=mounted('table',{},{}), ranking=mounted('peak',{},{})
    const end=()=>rendered(table,{phase:'ended',matchFinished:true,round:4,sheet:'result',peak})
    const list=()=>rendered(ranking,{board:data})
    const bill=end(), summary=list()
    assert.match(bill,/本场巅峰分 \+30（1070 → 1100）四局净赢奖励 \+4定位中 → 黄金 · 段内 3 星/)
    assert.match(summary,/1100 巅峰分黄金段内 3 星/)
    assert.match(summary,/上局巅峰分 \+8/)
    peak.summary.starsEarned=987
    assert.equal(end(),bill)
    peak.result.starsEarned=-987
    data.last.starsEarned=-987
    assert.equal(end(),bill)
    assert.equal(list(),summary)
    peak.result.stars=4
    data.mine.stars=4
    assert.match(end(),/段内 4 星/)
    assert.match(list(),/段内 4 星/)
  })

test('场中越线不换段，场末 1040 晋升，1010 保住黄金，1009 才降，同分仍并列',t=>{
  const {api,add,board,run}=fixture(t)
  add('me',1039,20)
  add('peer',1010,20)
  const room={game:{players:[{}],openingScores:[0]},roundLimit:4,peak:{number:20},peakReference:0}
  function hand(delta) {
    const {rating,level}=board().mine
    room.game.round=room.peak.number++%4+1
    if (room.game.round===1) room.peakStart={rating,level}
    room.peakReference=-80
    const score=Array.from({length:601},(_,i)=>i-300).find(s=>peakDelta(s,room.peakReference,rating,room.peak.number-1)===delta)
    assert.ok(Number.isFinite(score))
    room.game.players[0].score=score
    api.settle('me',room)
    const b=board(), result=room.peak.result
    assert.equal(b.mine.level,result.level)
    assert.equal(b.last.tier,result.tier)
    assert.equal(b.rows.find(r=>r.mine).tier,result.tier)
    assert.ok(b.mine.remaining>=0 && b.mine.stars<=4)
    return [result.rating,result.tier,result.change?.kind]
  }
  assert.deepEqual(hand(1),[1040,'白银',undefined])
  hand(0);hand(0)
  assert.deepEqual(hand(-1),[1039,'白银',undefined])
  hand(1);hand(0);hand(0)
  assert.deepEqual(hand(0),[1040,'黄金','up'])
  hand(-10);hand(-10);hand(-10)
  assert.deepEqual(hand(0),[1010,'黄金',undefined])
  assert.deepEqual(board().rows.map(r=>[r.rank,r.tier]),[[1,'黄金'],[1,'白银']])
  hand(0);hand(0);hand(0)
  assert.deepEqual(hand(-1),[1009,'白银','down'])
  assert.equal(room.peak.summary.previousTier,'黄金')
  run("UPDATE mahjong_peak_entries SET rating=1050,last=? WHERE person='me'",JSON.stringify({level:2,tier:'黄金'}))
  assert.equal(board().mine.tier,'黄金')
})

test('第十局仍按 24 倍结算，第十一局起改为 10 倍并双向封顶，续局不重置',t=>{
  for(const [played,limit,step] of [[9,24,18],[10,10,8],[11,10,8],[800,10,8]]){
    for(const sign of [-1,1]){
      assert.equal(peakDelta(80*sign,0,1000,played),step*sign)
      assert.equal(peakDelta(2000*sign,0,1000-300*sign,played),limit*sign)
    }
  }
  const {api,add,board}=fixture(t)
  add('me',1000,9)
  const room={game:{players:[{}],openingScores:[0]},roundLimit:4,peak:{},peakReference:0}
  for (const [number,score,delta] of [[10,2000,24],[11,-2000,-10],[12,2000,10],[13,-80,-8]]) {
    room.peak.number=number
    room.game.round=(number-1)%4+1
    room.game.players[0].score=score
    api.settle('me',room)
    assert.equal(room.peak.result.delta,delta)
    assert.equal(board().last.delta,delta)
  }
  assert.deepEqual([board().mine.played,board().mine.rating,board().mine.best],[13,1016,1024])
})

test('巅峰榜、单局和四局结算标明下段差距，保段与待晋升不混淆',
  {skip:!existsSync(compiler) && '缺少本机 WXML 编译器'},()=>{
    const ranking=mounted('peak',{},{}), table=mounted('table',{},{})
    const render=(rating,level,played=12)=>{
      const result={rating,...peakRank(rating,played,level)}
      const board={mine:{...result,played},qualify:10,rows:[]}
      const list=rendered(ranking,{board})
      const bill=summary=>rendered(table,{phase:'ended',sheet:'result',round:summary?4:1,
        matchFinished:!!summary,peak:{result,summary:summary?{previousTier:result.tier}:null}})
      const next=rendered(table,{phase:"ended",sheet:"",round:1,matchFinished:false,peak:{result}})
      return [list,next,bill(false),bill(true)]
    }
    for (const text of render(1022,1)) assert.match(text,/距黄金还差 18 分/)
    const kept=render(1010,2)
    for (const text of kept) assert.doesNotMatch(text,/段内 0 星|★0/)
    assert.match(kept[0],/保段线 1010 分/)
    for (const text of kept) assert.match(text,/距铂金还差 110 分/)
    for(const text of render(1041,1).slice(0,2)) assert.match(text,/已达黄金晋升线，场末判定/)
    for (const text of render(1280,5)) assert.match(text,/距最强王者还差 80 分/)
    for (const text of [...render(1540,6),...render(1000,-1,9)]) assert.doesNotMatch(text,/还差|晋升线/)
  })

test('净赢保底加一、持平不扣、净输仍可超过同牌预期，定位前后均生效',()=>{
  for (const played of [0,9,10,62]) {
    assert.equal(peakDelta(70,84,1050,played),1)
    assert.equal(peakDelta(1,999,1420,played),1)
    assert.equal(peakDelta(1,1,1000,played),1)
    assert.equal(peakDelta(0,80,1300,played),0)
    assert.ok(peakDelta(0,-80,1000,played)>0)
    assert.ok(peakDelta(-40,-120,1000,played)>0)
    assert.ok(peakDelta(-40,40,1000,played)<0)
  }
})

test('保底按本局净分判断，计入榜单和全场总分，重试不重复加分',t=>{
  const {api,add,board}=fixture(t)
  add('me',1050,12)
  const room={game:{players:[{score:-200}],openingScores:[0]},roundLimit:4,
    peakStart:{rating:1050,level:1},peak:{}}
  for (const [i,[score,ref,delta]] of [[70,84,1],[0,84,0],[-40,-120,8],[-40,40,-8]].entries()){
    room.game.round=i+1
    room.game.openingScores[0]=room.game.players[0].score
    room.game.players[0].score+=score
    room.peak.number=i+13
    room.peakReference=ref
    api.settle('me',room)
    assert.equal(room.peak.result.delta,delta)
    assert.equal(board().last.delta,delta)
    assert.throws(()=>api.settle('me',room),e=>e.status===409)
  }
  assert.equal(room.peak.summary.delta,1)
  assert.equal(board().mine.rating,1051)
})

test('座位沿用段内星，旧房续打和结算与榜单一致，保段零星区别于未定段',t=>{
  const {api,add,board,me,now,season,run}=fixture(t)
  add('me',1003,12)
  let room
  api.enter(me,{season,played:12},now,{botVersion:'classic-v1'},(id,peak)=>{
    room={peak,roundLimit:4,game:{round:1,players:[{score:100}],openingScores:[0]},peakReference:0}
    run("UPDATE mahjong_peak_entries SET room='me' WHERE room=?",id)
  })
  assert.equal(room.peak.stars,2)
  delete room.peak.stars
  assert.equal(api.view('me',room).stars,2)
  api.settle('me',room)
  assert.equal(room.peak.stars,3)
  assert.equal(room.peak.stars,board().mine.stars)
  delete room.peak.stars
  assert.equal(api.view('me',room).stars,3)
  delete room.peak.result
  run("UPDATE mahjong_peak_entries SET rating=1050,last=? WHERE person='me'",JSON.stringify({level:2,rankVersion:2,number:13}))
  assert.equal(api.view('me',room).stars,0)
  run("UPDATE mahjong_peak_entries SET played=9,last=NULL WHERE person='me'")
  assert.equal(api.view('me',room).stars,null)
  run("UPDATE mahjong_peak_entries SET played=15,rating=1540 WHERE person='me'")
  assert.equal(api.view('me',room).stars,null)
})
