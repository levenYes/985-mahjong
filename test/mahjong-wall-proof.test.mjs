import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import protocol from '../miniprogram/mahjong/fair/protocol.js'
test('固定种子可重建完整136张牌，随机源域分离',()=>{
 const seed='f'.repeat(64)
 assert.equal(protocol.hash(['牌墙',1]),createHash('sha256').update(JSON.stringify(['牌墙',1])).digest('hex'))
 const wall=protocol.wall(seed)
 assert.equal(wall.length,136)
 assert.deepEqual(wall,protocol.wall(seed))
 assert.equal(new Set(wall).size,34)
 assert.ok(wall.every(tile=>wall.filter(x=>x===tile).length===4))
 assert.notDeepEqual(wall,protocol.wall(seed,'ma0'))
})

import audit from '../miniprogram/mahjong/fair/verify.js'
import {localTable} from './local-room.mjs'
import engine from '../miniprogram/mahjong/engine/table.js'

test('手机保留开局凭证，提交随机数；真实摸打一局，局后独立复算及篡改检出',async t=>{
  const table=await localTable(t), device=table.device()
  await device.boot()
  const call=(a,b)=>device.page.call(a,b)
  const offer=await call('mjwalloffer',{for:'mjsolo'}),share='1'.repeat(64)
  const {room:first}=await call('mjsolo',{wallShare:{ticket:offer.ticket,share}})
  const id=first.id,seen={seat:0,observed:{},opened:true,high:0,lock:audit.fingerprint(first.game.wallProof.header)}
  const see=g=>{
    const {header,index,...reveal}=g.wallProof
    if (g.phase!=='ended') assert.deepEqual(reveal,{})
    assert.equal(header.commit,offer.commit);assert.equal(header.shares[0],share)
    const pos=merkle.position(g)
    if (pos) assert.ok(merkle.check(header.wallHash,pos.start,pos.tiles,g.wallWitness,pos.deal))
    seen.observed[index]=audit.stateDigest(g,0,false);seen.high=index
  }
  let room=first;see(room.game)
  const hand=room.game.players[0].hand, indices=[]
  for(const tile of engine.suggestExchange(hand)) indices.push(hand.findIndex((v,i)=>v===tile&&!indices.includes(i)))
  ;({room}=await call('mjexchange',{id,round:1,indices}));see(room.game)
  for(let i=0;i<600 && room.game.phase!=='ended';i++){
    const g=room.game
    table.advance(12000)
    if(g.actor===0 && g.phase==='kokushiRoll')({room}=await call('mjkokushiroll',{id,round:1,version:room.version}))
    else if(g.actor===0){
      const kind=g.options.some(o=>o.kind==='win')?'win':g.phase==='turn'?'discard':'pass'
      ;({room}=await call(g.phase==='turn'?'mjturn':'mjrespond',{id,round:1,version:room.version,kind,index:g.players[0].hand.length-1}))
    } else ({room}=await call('mjstate',{id}))
    see(room.game)
  }
  assert.equal(room.game.phase,'ended')
  assert.ok(audit.verify(seen,room.game)>5)
  const fake=structuredClone(seen);fake.observed[2]='0'.repeat(64)
  assert.throws(()=>audit.verify(fake,room.game),/不符/)
  const modified=structuredClone(room.game)
  modified.wallProof.secret='0'.repeat(64)
  assert.throws(()=>audit.verify(seen,modified),/封条/)
  assert.throws(()=>audit.verify({...seen,opened:false},room.game),/开局凭证/)
})

import merkle from '../miniprogram/mahjong/fair/wall-tree.js'
import receipts from '../miniprogram/mahjong/fair/receipts.js'
test('四个座位的起手位置、杠补墙尾与普通摸牌；换牌不冒充新摸牌',()=>{
 const tree=merkle.build('a'.repeat(64)),root=tree.nodes[1]
 for(let dealer=0;dealer<4;dealer++){
   let first=0
   for(let seat=0;seat<4;seat++){
     const length=13+Number(seat===dealer)
     const hand=tree.deck.slice(first,first+length).reverse()
     const pos=merkle.position({phase:'exchange',viewSeat:seat,dealer:(dealer-seat+4)%4,players:[{hand}]})
     assert.equal(pos.start,first)
     const proof=merkle.open(tree,first,length)
     assert.ok(merkle.check(root,first,hand,proof,true))
     assert.ok(!merkle.check(root,first+1,hand,proof,true))
     first+=length
   }
 }
 const check=(g,expected)=>{
   const pos=merkle.position({phase:'turn',actor:0,drawn:tree.deck[expected],...g})
   assert.equal(pos.start,expected)
   assert.ok(merkle.check(root,expected,pos.tiles,merkle.open(tree,expected,1)))
 }
 check({wallCount:81,indicators:['east'],event:{seat:1}},53)
 check({wallCount:79,indicators:['east','west'],event:{seat:0,voice:'kong'}},133)
 assert.equal(merkle.position({phase:'turn',actor:0,drawn:'1p',event:{text:'换牌完成'}}),null)
})
test('本机证据跨重连保留；位置或牌面变化后持续报警，未提前留证不能补造通过',async t=>{
 const saved=new Map();globalThis.wx={getStorageSync:k=>structuredClone(saved.get(k)),setStorageSync:(k,v)=>saved.set(k,structuredClone(v))}
 t.after(()=>delete globalThis.wx)
 const h=await localTable(t),d=h.device();await d.boot()
 const call=(a,b)=>d.page.call(a,b),{room}=await call('mjsolo')
 assert.equal(receipts.observe(room).status,'pending')
 const bad=structuredClone(room);bad.game.players[0].hand[0]='fake'
 assert.equal(receipts.observe(bad).status,'failed')
 assert.equal(receipts.observe(room).status,'failed')
 assert.equal(receipts.lookup(room.id,1,0).status,'failed')
 saved.clear();const first=receipts.observe(room);assert.ok(first.opened)
 receipts.abandon(room.id);assert.equal(receipts.lookup(room.id,1,0).status,'incomplete')
})

test('两名真人各自锁定同一副牌，拒绝更换已提交的随机数和隐藏开局凭证',async t=>{
  const table=await localTable(t),a=table.device(),b=table.device()
  await a.boot();await b.boot()
  const {room}=await a.page.call('mjcreate',{roundLimit:4})
  const {id,number}=room
  await b.page.call('mjjoin',{number})
  const saved=new Map()
  globalThis.wx={getStorageSync:k=>structuredClone(saved.get(k)),setStorageSync:(k,v)=>saved.set(k,structuredClone(v)),
    getRandomValues:({success})=>success({randomValues:new Uint8Array(32).fill(9).buffer})}
  t.after(()=>delete globalThis.wx)
  const offer=await receipts.contribution((op,data)=>a.page.call(op,data),'mjready',{id})
  const other=await b.page.call('mjwalloffer',{for:'mjready',id})
  assert.equal(other.commit,offer.commit)
  await a.page.call('mjready',{id,wallShare:offer})
  await assert.rejects(a.page.call('mjready',{id,wallShare:{...offer,share:'8'.repeat(64)}}))
  await b.page.call('mjready',{id,wallShare:{ticket:other.ticket,share:'7'.repeat(64)}})
  const ready=(await a.page.call('mjcurrent')).room
  const first=(await a.page.call('mjstart',{id,version:ready.version,confirmedBots:2})).room
  const second=(await b.page.call('mjcurrent')).room
  assert.deepEqual(first.game.wallProof.header.shares,[offer.share,'7'.repeat(64),null,null])
  assert.deepEqual(first.game.wallProof,second.game.wallProof)
  assert.notDeepEqual(first.game.wallWitness.start,second.game.wallWitness.start)
  const stripped=structuredClone(first);delete stripped.game.wallProof
  assert.equal(receipts.observe(stripped).status,'failed')
  assert.equal(receipts.observe(first).status,'failed')
})

test('本机记录按七天及四十八局清理，旧记录获得一次迁移宽限，清理不影响其他存储',t=>{
  const data=new Map()
  globalThis.wx={getStorageSync:k=>structuredClone(data.get(k)),setStorageSync:(k,v)=>data.set(k,structuredClone(v))}
  t.after(()=>delete globalThis.wx)
  const store=requireStorage,day=86400000,now=Date.now()
  data.set(store.storage,[{key:'expired',retainedAt:now-7*day},{key:'legacy'},...Array.from({length:50},(_,i)=>({key:'g'+i,retainedAt:now-1000}))])
  data.set(store.pendingKey,[{ticket:'expired',retainedAt:now-7*day},{ticket:'active',retainedAt:now}])
  data.set('user-setting',true)
  store.prune()
  assert.equal(store.read(store.storage).length,48)
  assert.equal(store.read(store.storage)[0].key,'legacy')
  assert.deepEqual(store.read(store.pendingKey).map(r=>r.ticket),['active'])
  const legacyDate=store.read(store.storage)[0].retainedAt
  assert.equal(store.read(store.storage,legacyDate+day)[0].retainedAt,legacyDate)
  assert.deepEqual(store.read(store.storage,legacyDate+7*day),[])
  assert.equal(data.get('user-setting'),true)
})
import requireStorage from '../miniprogram/wall-receipt-storage.js'
import receiptView from '../miniprogram/mahjong/pages/proofs/detail.js'
test('验牌详情兼容无日期的旧记录，区分冲突和证据不足，页面数据不携带手牌摘要',()=>{
 const old={key:'game/1',round:1,number:'67',observed:{0:'private'},status:'verified',count:45}
 const card=receiptView.detail(old)
 assert.equal(card.title,'本机验牌通过')
 assert.match(card.message,/45 次/)
 assert.equal(card.time,'')
 assert.ok(!Object.hasOwn(card,'observed'))
 assert.equal(receiptView.detail({...old,status:'failed',message:'牌面不符'}).reason,'牌面不符')
 assert.equal(receiptView.detail(null,{round:2}).title,'未完成验证')
})
