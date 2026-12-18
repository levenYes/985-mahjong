import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {localTable} from './local-room.mjs'
import game from '../miniprogram/mahjong/engine/table.js'
import bot from '../miniprogram/mahjong/engine/bot.js'
import fair from '../miniprogram/mahjong/fair/protocol.js'
import {classic,terminator,original,upgraded,versionFor,chooseBot,exchangeBot,playBot} from '../server/peak-bots.mjs'
import {peakRank} from '../server/mahjong-peak.mjs'

test('定位至最强王者依已定段位选择，保段和待升段不提前切换',()=>{
  for(const [rating,played,policy] of [[1500,9,classic],[819,10,classic],[960,12,classic],
    [1040,12,classic],[1120,12,terminator],[1200,12,terminator],[1280,12,upgraded],[1360,12,upgraded]]){
    assert.equal(versionFor(peakRank(rating,played).tier),policy)
  }
  assert.equal(versionFor(peakRank(1281,15,4).tier),terminator)
  assert.equal(versionFor(peakRank(1250,15,5).tier),upgraded)
  assert.equal(peakRank(1359,12).stars,4)
  assert.equal(peakRank(1360,12).nextTier,'')
  assert.equal(peakRank(1330,12,6).protected,true)
  assert.equal(peakRank(1329,12,6).pending,true)
})

test('天降原版可复演，V2 只替换合法七对听口，不能读取暗手、牌墙及种子',()=>{
  const g=game.newRound(null,20,{key:fair.hash(['985-peak-seven-v2',0])})
  game.exchangeAll(g,g.players.map(p=>exchangeBot(original,p.hand)))
  for(let step=0;step<600&&g.phase!=='ended';step++){
    const s=game.actor(g)
    if(g.phase==='turn'){
      const options=game.turnOptions(g)
      const v1=chooseBot(original,g,s,options,false)
      const v2=chooseBot(upgraded,g,s,options,false)
      if(v1.tile!==v2.tile){
        assert.equal(s,1)
        assert.equal(v1.kind,'riichi')
        assert.equal(v2.kind,'riichi')
        assert.ok(options.some(o=>o.kind==='riichi'&&o.tile===v2.tile))
        g.wall={length:g.wall.length}
        const forbidden=()=>assert.fail('读取隐藏信息')
        for(const [i,p] of g.players.entries())if(i!==s)Object.defineProperty(p,'hand',{get:forbidden})
        Object.defineProperty(g,'wallKey',{get:forbidden})
        assert.deepEqual(chooseBot(upgraded,g,s,options,false),v2)
        assert.deepEqual(chooseBot(original,g,s,options,false),v1)
        chooseBot(terminator,g,s,options,false)
        return
      }
      assert.deepEqual(v1,v2)
    }
    playBot(game,g,s,original)
  }
  assert.fail('未复现七对分歧')
})

for(const [rating,version,name] of [[1040,classic,'初代'],[1120,terminator,'终结者'],[1200,terminator,'终结者'],
    [1280,upgraded,'天降'],[1360,upgraded,'天降']]){
  test('匹配、续局、同牌参考和下一局 '+rating+' '+name,async t=>{
    let file
    const h=await localTable(t,path=>{file=path}), player=h.device()
    await player.boot()
    const call=(a,b={})=>player.page.call(a,b)
    const {season}=await call('mjpeak')
    const db=new DatabaseSync(file)
    t.after(()=>db.close())
    db.prepare('INSERT INTO mahjong_peak_entries(season,person,name,played,rating) VALUES(?,?,?,12,?)')
      .run(season,player.page.profile.id,'测试',rating)
    const enter=()=>call('mjpeakstart',{season,played:12,roundLimit:4,botVersion:'not-allowed'})
    let {room}=await enter()
    const {id}=room
    const read=()=>JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(id).data)
    assert.equal(room.peak.botVersion,version)
    assert.deepEqual(room.game.names.slice(1),[2,3,4].map(n=>name+n))
    assert.equal(room.peakReference,undefined)
    const indices=[],hand=room.game.players[0].hand
    for(const tile of game.suggestExchange(hand))indices.push(hand.findIndex((v,i)=>v===tile&&!indices.includes(i)))
    room=(await call('mjexchange',{id,round:1,indices})).room
    const picks=read().game.wallAudit.moves[0]
    assert.equal(picks[0],'exchangeAll')
    if(rating===1120 || rating===1280)await h.restart()
    room=(await enter()).room
    assert.equal(room.peak.botVersion,version)
    for(let n=0;room.game.phase!=='ended';n++){
      assert.ok(n<600)
      h.advance(9000)
      const view=room.game, g=read().game
      if(view.actor!==0 || (g.phase==='turn'&&g.players[0].riichi&&!view.options.length))
        room=(await call('mjstate',{id})).room
      else if(g.phase==='kokushiRoll')room=(await call('mjkokushiroll',{id,round:1,version:room.version})).room
      else {
        const response=g.phase!=='turn'
        const opts=response?game.responseOptions(g,0).map(kind=>({kind})):game.turnOptions(g)
        const a=bot.chooseAction(g,0,opts,response)
        const index=g.players[0].riichi?g.players[0].hand.length-1:g.players[0].hand.indexOf(a.tile)
        room=(await call(response?'mjrespond':'mjturn',{id,version:room.version,...a,index,manualKokushiRoll:true})).room
      }
    }
    const result=room.peak.result
    assert.equal(result.score,result.reference)
    const {secret,header}=room.game.wallProof
    const g=game.newRound(null,20,{key:fair.derive(header.ticket,secret,header.shares)})
    assert.deepEqual(picks[1],g.players.map((p,i)=>exchangeBot(i?version:classic,p.hand)))
    room=(await call('mjnext',{id,round:1})).room
    assert.equal(room.peak.botVersion,version)
    assert.equal(room.game.round,2)
  })
}
