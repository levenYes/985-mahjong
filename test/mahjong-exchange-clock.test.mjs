import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import game from '../miniprogram/mahjong/engine/table.js'
import {localTable} from './local-room.mjs'

for(const [scenario,clients,delay] of [
  ['新版同桌',[true,true,true,true],2000],
  ['旧版先换',[undefined,true,true,true],4900],
  ['旧版最后换',[true,true,true,undefined],4900],
  ['非布尔值不能缩短时间',[true,'true',true,true],4900],
  ['升级前已开局',[true],4900],
  ['旧版练习桌',[undefined],4900],
  ['新版练习桌',[true],2000],
]){
  test(scenario+'，换完才开始首打倒计时，重进不重置',async t=>{
    const h=await localTable(t)
    const players=clients.map(()=>h.device())
    await Promise.all(players.map(p=>p.boot()))
    const call=(i,action,data)=>players[i].page.call(action,data)
    const {room:{id,number}}=await call(0,players.length===1?'mjsolo':'mjcreate',{})
    if(players.length>1){
      for(let i=1;i<players.length;i++)await call(i,'mjjoin',{number})
      let version
      for(let i=0;i<players.length;i++)version=(await call(i,'mjready',{id})).room.version
      await call(0,'mjstart',{id,version})
    }
    const db=new DatabaseSync(h.file)
    t.after(()=>db.close())
    if(scenario==='升级前已开局'){
      db.prepare("UPDATE mahjong_rooms SET data=json_remove(data,'$.quickExchange') WHERE id=?").run(id)
    }
    const read=async i=>(await call(i,'mjstate',{id})).room
    let room
    for(const [i,quickExchange] of clients.entries()){
      const hand=(await read(i)).game.players[0].hand
      const indices=[]
      for(const tile of game.suggestExchange(hand))indices.push(hand.findIndex((v,j)=>v===tile&&!indices.includes(j)))
      room=(await call(i,'mjexchange',{id,round:1,indices,quickExchange})).room
    }
    assert.equal(room.turnRemainingMs,delay+10000)
    const data=JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(id).data)
    assert.equal(data.due-data.exchangedAt,delay)
    h.advance(delay-1)
    await h.restart()
    const before=await read(0)
    assert.equal(before.version,room.version)
    assert.equal(before.turnRemainingMs,10001)
    h.advance(1)
    const landed=await read(0)
    if(before.game.actor<players.length)assert.equal(landed.turnRemainingMs,10000)
    else assert.equal(landed.version,room.version+1)
  })
}
