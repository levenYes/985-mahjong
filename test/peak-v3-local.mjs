// Synthetic standings only. This fixture is confined to localTable's throwaway store.
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {localTable} from './local-room.mjs'
import game from '../miniprogram/mahjong/engine/table.js'

export const start=Date.parse('2027-01-05T00:00:00+08:00'), day=86400000
export const date=n=>start+(n-1)*day
export const entry=b=>({season:b.season,day:b.day,played:b.mine.played,roundLimit:4,...(b.v3?{rulesVersion:3}:{})})
export const letter=b=>({season:b.season,day:b.day,duelId:b.v3.duel.id,roundLimit:4})
export function application(b,kind,...names){
  const {candidates,revision}=b.v3.registration
  const keys=names.map(name=>{
    const target=candidates.find(p=>p.name===name)
    assert.ok(target,name+' 应在候选中')
    return target.key
  })
  return {season:b.season,day:b.day,revision,kind,keys}
}
export function seedPlayer(db,person,name,rating,completed=5,played=4*completed){
  db.prepare('INSERT INTO mahjong_peak_entries(season,person,name,rating,played,best) VALUES(?,?,?,?,?,?)')
    .run(start,person,name,rating,played,Math.max(1000,rating))
  for(let i=0;i<completed;i++)
    db.prepare('INSERT INTO mahjong_peak_v3_matches(day,person,slot,room,net,delta) VALUES(?,?,?,?,0,0)')
      .run(date(1+Math.floor(i/4)),person,i%4,randomUUID())
}
export async function season(t,n,...ratings){
  const h=await localTable(t)
  const db=new DatabaseSync(h.file)
  t.after(()=>db.close())
  let time=Date.UTC(2026,0,1,10)
  const move=ms=>{time+=ms;h.advance(ms)}
  const at=stamp=>{assert.ok(stamp>=time,'不回拨时钟');move(stamp-time)}
  at(date(n))
  const users=[]
  for(const [i,score] of ratings.entries()){
    const device=h.device()
    await device.boot()
    const who=device.page.profile.id, name='玩家'+(i+1)
    const call=(action,body={})=>device.page.call(action,body)
    await call('rename',{name})
    if(score!=null)seedPlayer(db,who,name,...(Array.isArray(score)?score:[score]))
    users.push({who,name,device,call,board:()=>call('mjpeak',{rulesVersion:3})})
  }
  return {users,h,db,at,move}
}

export async function play(move,call,room){
  const {id}=room
  const tickets=[]
  while(true){
    const {round,players,wallProof}=room.game
    tickets.push(wallProof.header.ticket)
    const {hand}=players[0],indices=[]
    for(const tile of game.suggestExchange(hand))indices.push(hand.findIndex((v,i)=>v===tile&&!indices.includes(i)))
    ;({room}=await call('mjexchange',{id,round,indices}))
    for(let i=0;i<600 && room.game.phase!=='ended';i++){
      move(9000)
      const g=room.game
      const v={id,version:room.version}
      if(g.actor!==0) ({room}=await call('mjstate',{id}))
      else if(g.phase==='kokushiRoll') ({room}=await call('mjkokushiroll',{...v,round}))
      else if(g.phase==='turn') ({room}=await call('mjturn',{...v,kind:'discard',index:g.players[0].hand.length-1,discardSource:'fold'}))
      else ({room}=await call('mjrespond',{...v,kind:'pass',passWin:true}))
    }
    assert.equal(room.game.phase,'ended')
    assert.equal(room.game.wallProof.secret,undefined)
    assert.equal(room.peak.today%4,round%4)
    if(round===4)return {room,tickets}
    for(let i=0;;i++){
      try{({room}=await call('mjnext',{id,round}));break}
      catch(e){
        if(!e.message.includes('同牌分计算中')||i>600)throw e
        await new Promise(resolve=>setTimeout(resolve,100))
      }
    }
  }
}
