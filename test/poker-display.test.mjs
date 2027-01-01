import {test} from 'node:test'
import {existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {score,rankName} from '../server/poker/hands.mjs'

const {madeHand,format,raiseMenu,describe}=createRequire(import.meta.url)('../miniprogram/poker/view.js')
test('成牌只取本人和公共牌，覆盖 A 低顺、双三条、公共顺和皇家同花顺',()=>{
  assert.equal(madeHand([]),'')
  assert.equal(madeHand(['Ac','Kd']),'高牌')
  assert.equal(madeHand(['Ac','Ah']),'一对')
  for(const line of ['Ah 2s 3c 4d 5s','Th Qh Ks Jh Ah Kh','2s 3s 4s 5s 6s As',
    '7s 7c 7d 4d 4s 4c Jd','Ts 9s 8s 4s 3s 7h 6c','3d 3c 6s 6d 7s 7d',
    '2d 2c Qc Qs Qh Qd 8s','9d 8d Jc Tc Qd Kd Ah','9s 9h 9c 2s 3c','Ac Kc 6s 7c 2d']){
    const cards=line.split(' ')
    assert.equal(madeHand(cards),rankName(score(cards)),line)
  }
})
test('BB 显示精确到 0.01，快捷档不会小于最小额或越过全下',()=>{
  assert.equal(format(250,true),'2.5 BB')
  assert.equal(format(99,true),'0.99 BB')
  assert.equal(format(0,true),'0 BB')
  assert.equal(format(0,false),'0 积分')
  assert.equal(format(-705,true),'-7.05 BB')
  const turn=(minRaiseTo,maxRaiseTo,toCall=0,bet=0)=>({me:0,options:{minRaiseTo,maxRaiseTo,toCall},hand:{street:1,pot:501,streetBets:[bet,bet+toCall]}})
  assert.deepEqual(raiseMenu(turn(100,1200)).quick.map(v=>v.n),[150,250,300,500,600])
  const facing=raiseMenu(turn(250,2000,100,50))
  assert.equal(facing.value,450)
  assert.deepEqual(facing.quick.map(v=>v.n),[350,450,550,750,850])
  assert.deepEqual(raiseMenu(turn(100,100)).quick,[])
  assert.deepEqual(raiseMenu(turn(100,100)).choices.map(c=>c.n),[100])
  for(const [min,max] of [[100,301],[300,306],[100,501],[452,999],[330,330]]){
    const menu=raiseMenu(turn(min,max))
    const values=menu.quick.map(q=>q.n)
    assert.equal(new Set(values).size,values.length)
    assert.ok(values.every(n=>n>=min&&n<max))
    assert.ok(menu.value>=min && menu.value<=max)
  }
})

test('P01、03、10 逐街还原已收底池，弃牌仍有投入，53 BB 只剩 59 时补全下档',()=>{
  const {describe}=createRequire(import.meta.url)('../miniprogram/poker/view.js')
  const turn={edition:2,me:0,mode:'friends',phase:'playing',
    players:[{name:'自己',total:0},{name:'甲',total:0},{name:'乙',total:0}],
    options:{legal:['check','fold','raise'],minRaiseTo:100,maxRaiseTo:5900,toCall:0},
    hand:{history:[],street:2,pot:5300,button:1,sb:2,bb:0,streetBets:[0,0,0],actor:0,
      holes:[['8s','4s'],[],[]],board:['5s','9c','Th','Tc'],folded:[false,false,true],
      stacks:[5900,5400,1600],committed:[2000,2000,1300]}}
  const menu=raiseMenu(turn,true)
  assert.deepEqual(menu.quick.map(x=>x.n),[1750,2650,3500,5300,5900])
  assert.equal(menu.quick.at(-1).all,true)
  assert.equal(menu.choices.filter(x=>x.n===5900).length,1)
  assert.equal(describe(turn,true).banked,'53 BB')
  Object.assign(turn.hand,{pot:9200,streetBets:[0,3800,100]})
  const v=describe(turn,true)
  assert.equal(v.banked,'53 BB')
  assert.equal(v.seats[2].wager,'1')
  assert.equal(v.seats[2].holding,false)
  assert.equal(v.seats[1].holding,true)
  assert.equal(v.pot,'92 BB')
  assert.equal(describe(turn,false).banked,'106 积分')
})

test('P18 满桌退出的人保留本手投入，候补可见，没拿到本手牌的旧座为空',async()=>{
  const {describe}=createRequire(import.meta.url)('../miniprogram/poker/view.js')
  const {act,deal,perspective}=await import('../server/poker/engine.mjs')
  const hand=deal(Array(8).fill(10000),4,{straddle:true,freeFold:true})
  act(hand,0,{action:'raise',raiseTo:500})
  for(let i=1;i<6;i++)act(hand,i,{action:'fold'})
  const room={edition:2,phase:'playing',mode:'friends',me:0,players:hand.stacks.map((_,i)=>({name:'玩家'+i,total:0,departed:i===5})),
    hand:perspective(hand,0),queue:[{name:'候补朋友',balance:10000}]}
  const v=describe(room,true)
  assert.equal(v.slotsLeft,0)
  assert.equal(v.reserved[0].slot,5)
  assert.equal(v.seats[5].name,'玩家5')
  assert.equal(v.seats[5].bet,50)
  assert.equal(v.seats[5].incoming.name,'候补朋友')
  room.queue=[]
  room.hand=perspective(deal([10000,10000,10000,10000,10000,0,10000,10000],4),0)
  assert.deepEqual(describe(room,true).extra,[{slot:5}])
})

test('扑克专用头像覆盖默认和系统麻雀，固定座位不同动物，好友自己的照片保留',()=>{
  const {sparrows,avatarUrl}=createRequire(import.meta.url)('../miniprogram/profile-avatar.js')
  const players=sparrows.map((bird,i)=>({name:'同名',bot:i>0,place:i,avatar:i%2?bird.key:''}))
  const seats=rows=>describe({players:rows,me:1,edition:3,mode:'friends',phase:'waiting'}).seats.map(p=>p.photo)
  const photos=seats(players)
  assert.equal(new Set(photos).size,8)
  for(const photo of photos) {
    assert.match(photo,/^\/poker\/animals\/[a-z-]+\.(jpg|png)$/)
    assert.ok(existsSync(new URL('../miniprogram'+photo,import.meta.url)))
  }
  assert.deepEqual(seats(players.map((p,i)=>({...p,bot:false,avatar:sparrows[i].key})).reverse()),photos.slice().reverse())
  players[0].avatar='a'.repeat(64)
  assert.equal(seats(players)[0],avatarUrl(players[0].avatar))
  players[0].avatar='../../image'
  assert.equal(seats(players)[0],photos[0])
})
