import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import { compiler, mini } from './wechat-page.mjs'
import { createPoker } from '../server/poker/rooms.mjs'
import { createSocial, socialSignature as sign } from '../server/poker/social.mjs'

const ids = ['private-a','private-b','private-c','private-d']
const people = ids.map(id => ({id, name:'同名牌友'}))
const kinds = ['like','heart','clap','nice','gg','again']
const props = ['fox','actor','oracle','magnet','ice','pepper','popcorn','turtle','tea','clover','rocket','rose']
const cleared = {reactionSet:2, muted:[], reported:[], liked:[], likes:[0,0,0], events:[]}
const bad = error => [400,403,409,429].includes(error.status) && /[\u4e00-\u9fff]/.test(error.message)
const action = (room, data = {}) => ({
  op:'react', id:room.id, number:room.number, version:room.version, seat:1,
  ...(data.op ? {} : {kind:'like'}), ...data
})

function setup(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const room = {
    id:'private-room', mode:'friends', edition:3, number:8, version:90, phase:'settled',
    players:people.slice(0,3).map(({id:person,name}) => ({name,person})),
    hand:{holes:[['As','Ks'],['7d','7h'],['2d','3s']], result:{showdown:false}}
  }
  const social = createSocial(db)
  const send = (index, data, now=10000) => social.apply(room,ids[index],action(room,data),now)
  const see = (index, now=10000) => social.view(room,ids[index],now)
  return {room, db, send, see, social}
}

function service(t) {
  const db = new DatabaseSync(':memory:')
  const open = () => createPoker({db, now:() => 10000})
  let poker = open()
  t.after(() => {poker.close(); db.close()})
  let n = 0
  const request = (i,body) => poker.request(people[i],body)
  const write = async (i,body) => (await request(i,{key:'key-'+ ++n,...body})).room
  const state = async i => (await request(i,{op:'state'})).room
  const reopen = () => {poker.close(); poker = open()}
  return {db,request,write,state,reopen}
}

test('好友桌第 3 版提供当手互动，未送达与回包丢失分开核对，旧键不跨手重发', async t => {
  const {request,write,state,reopen} = service(t)
  let room = await write(0,{op:'create', edition:3, mode:'friends'})
  assert.equal(room.social,undefined)
  room = await write(1,{op:'join', edition:3, code:room.code})
  room = await write(0,{op:'start', id:room.id, version:room.version})
  assert.deepEqual(room.social.likes,[0,0])
  await assert.rejects(write(0,action(room)),bad)
  const original = room
  room = await write(1,action(room,{op:'mute',seat:0,enabled:true}))
  assert.equal(room.deadline,original.deadline)
  room = await write(0,{op:'act', action:'fold', id:room.id, version:original.version})
  assert.equal(room.phase,'settled')
  const vote = {op:'next',id:room.id,version:room.version}
  const missed = {...action(room),key:'missed'}
  assert.equal((await request(0,{op:'state',key:missed.key,resolve:true})).accepted,false)
  await assert.rejects(write(0,missed),bad)
  const sent = {...action(room),key:'sent'}
  room = await write(0,sent)
  assert.equal(room.social.events.length,1)
  reopen()
  assert.equal((await request(0,{op:'state',key:sent.key})).accepted,true)
  assert.equal((await request(1,{op:'state',key:sent.key})).accepted,false)
  assert.deepEqual((await write(0,sent)).social,room.social)
  assert.deepEqual((await state(1)).social.events,[])
  await assert.rejects(write(0,{...sent,kind:'heart'}),bad)
  await assert.rejects(write(0,action(room)),bad)
  await write(0,vote)
  room = await write(1,vote)
  assert.equal(room.number,2)
  assert.deepEqual(room.social.muted,[0])
  assert.deepEqual((await write(0,sent)).social.likes,[0,0])
  await assert.rejects(write(0,{...action(room),number:1}),bad)
})

test('白名单签名只绑定原桌、版本、手数、目标及预设参数，拒绝文本、空值与越界', () => {
  const base = action({id:'room',number:1,version:2})
  assert.equal(sign({op:'straddle'}),undefined)
  assert.equal(sign(null),undefined)
  assert.equal(sign({...base,key:'a'}),sign({...base,key:'b'}))
  const variants = [base, ...[{kind:'heart'},{number:2},{version:3},{id:'other'},{seat:0}].map(p => ({...base,...p})),
    action(base,{op:'report'}), ...[true,false].map(enabled => action(base,{op:'mute',enabled}))]
  assert.equal(new Set(variants.map(sign)).size,variants.length)
  for (const patch of [{number:0},{number:'1'},{number:null},{seat:null},{seat:'1'},{seat:-1},{seat:8},
    {seat:.01},{kind:''},{kind:null},{kind:['gg']},{kind:'hello'},{kind:'constructor'},{text:'私聊'},
    {kind:'nice',message:'多发'},{op:'mute',enabled:'1'},{op:'mute',enabled:null}]) {
    assert.throws(() => sign(action(base,patch)),bad)
  }
})

test('单人、旧版、空房、围观、暂离、空席、无牌与过时请求不产生任何互动',t => {
  const {room, send, see, social} = setup(t)
  assert.equal(social.view(null,ids[0],10000),undefined)
  assert.equal(social.view(room,null,10000),undefined)
  assert.equal(see(3),undefined)
  assert.deepEqual(see(0),cleared)
  for (const patch of [{mode:'solo'},{edition:2},{hand:null},{players:[]},{phase:'waiting'}]) {
    const copy = {...room,...patch}
    assert.equal(social.view(copy,ids[0],10000),undefined)
    assert.throws(() => social.apply(copy,ids[0],action(room),10000),bad)
  }
  for (const patch of [{id:'other'},{number:7},{version:89},{version:91},{seat:0},{seat:3}]) {
    assert.throws(() => send(0,patch),bad)
  }
  assert.throws(() => send(3),bad)
  for (const patch of [{departed:true},{awayUntil:12000},{bot:true},{person:null}]) {
    const old = room.players[1]
    room.players[1] = {...old,...patch}
    assert.equal(see(1),undefined)
    for (const data of [{},{op:'report'},{op:'mute',enabled:true}]) assert.throws(() => send(0,data),bad)
    room.players[1] = old
  }
  for (const invalid of [[],null,'As']) {
    room.hand.holes[1] = invalid
    assert.equal(see(1),undefined)
    assert.throws(() => send(0),bad)
  }
  assert.deepEqual(see(0),cleared)
})

test('只在结算发预设回应，按人限频和去重，赞计数保留到换手，短时事件不含身份和暗牌',t => {
  const {room, send, see} = setup(t)
  room.phase = 'playing'
  assert.throws(() => send(0),bad)
  room.phase = 'settled'
  room.hand.result = null
  assert.throws(() => send(0),bad)
  room.hand.result = {showdown:false}
  room.phase = 'finished'
  send(0)
  send(2)
  const snapshot = see(0)
  assert.deepEqual(snapshot.likes,[0,2,0])
  assert.deepEqual(snapshot.liked,[1])
  assert.equal(snapshot.events.length,2)
  assert.equal(new Set(snapshot.events.map(e=>e.id)).size,2)
  assert.deepEqual(snapshot.events[0],{id:snapshot.events[0].id,seat:0,target:1,kind:'like',at:10000})
  assert.doesNotMatch(JSON.stringify(snapshot),/private-|person|holes|As|Ks|result|deck/)
  assert.throws(() => send(0,{kind:'heart',seat:2},10999),bad)
  assert.throws(() => send(0,{},11000),bad)
  assert.equal(see(1,13999).events.length,2)
  assert.deepEqual(see(1,14000).events,[])
  assert.deepEqual(see(1,14000).likes,[0,2,0])
  for(let i=1;i<kinds.length;i++) send(0,{kind:kinds[i]},10000+1000*i)
  assert.throws(() => send(0,{seat:2},16000),bad)
  room.number++
  room.hand = {holes:room.hand.holes,result:{showdown:true}}
  assert.deepEqual(see(1,16000),cleared)
})

test('按账号双向过滤可见事件，举报只写私服，同名替座和换桌不继承他人状态',t => {
  const {room, db, send, see} = setup(t)
  room.phase='playing'
  room.hand.result=null
  send(0,{op:'mute',enabled:true})
  send(0,{op:'report'})
  assert.throws(() => send(0,{op:'report'}),bad)
  const report = db.prepare('SELECT * FROM poker_reports').all()
  assert.deepEqual(report.map(row=>({...row})),[
    {room:room.id,number:8,reporter:ids[0],target:ids[1],stamp:10000}
  ])
  assert.deepEqual(createSocial(db).view(room,ids[0],10000),{...cleared,muted:[1],reported:[1]})
  assert.deepEqual(see(1),cleared)
  room.phase='settled'
  room.hand.result={showdown:false}
  send(1,{seat:0})
  send(2,{seat:1})
  send(2,{seat:0},11000)
  assert.deepEqual(see(0,11000).likes,[1,0,0])
  const visible = see(0,11000).events
  assert.deepEqual(visible.map(e => [e.seat,e.target]),[[2,0]])
  assert.equal(see(2,11000).events.length,3)
  room.players[1].person=ids[3]
  assert.deepEqual(see(0,11000),{...cleared,likes:[1,0,0],events:visible})
  assert.deepEqual(see(3,11000).liked,[])
  assert.equal(see(3,11000).events.length,1)
  room.players[2].person=ids[1]
  room.id='another-room'
  room.hand={holes:room.hand.holes,result:{showdown:false}}
  assert.deepEqual(see(0),{...cleared,muted:[2]})
  send(0,{op:'mute',seat:2,enabled:false})
  assert.deepEqual(see(0),cleared)
})

test('八人发送额度独立，满额时仅返回最近四秒的回应，整手存储受限',t => {
  const {room,social} = setup(t)
  const members = Array.from({length:8},(_,i) => String(i).repeat(128))
  room.players = members.map(person => ({person}))
  room.hand.holes = members.map(() => ['As','Ks'])
  for (const [index,kind] of kinds.entries()) {
    for (const [i,person] of members.entries()) {
      const seat = (i+1)%8
      social.apply(room,person,action(room,{seat,kind}),10000+1000*index)
    }
  }
  const result = social.view(room,members[0],15000)
  assert.equal(result.events.length,32)
  assert.equal(new Set(result.events.map(e => e.id)).size,32)
  assert.equal(result.events.every(e => e.target === (e.seat+1)%8),true)
  assert.deepEqual(result.likes,Array(8).fill(1))
  assert.deepEqual(result.liked,[1])
  assert.ok(Buffer.byteLength(JSON.stringify(result)) < 4096)
  const frozen = JSON.stringify(room)
  for (const [i,person] of members.entries()) {
    assert.throws(() => social.apply(room,person,action(room,{seat:(i+2)%8}),16000),{status:429})
  }
  assert.equal(JSON.stringify(room),frozen)
  assert.deepEqual(social.view(room,members[0],19000).events,[])
})

test('举报与回执共同提交，写回失败整笔回滚，再试一次只落一条，候补与观众不继承在座账号',async t => {
  const {db,write,state} = service(t)
  const table = await write(0,{op:'create',edition:3,mode:'friends'})
  const join = {op:'join',edition:3,code:table.code}
  const pair = await write(1,join)
  const start = await write(0,{op:'start',id:table.id,version:pair.version})
  const count = () => db.prepare('SELECT count(*) AS n FROM poker_reports').get().n
  const report = {...action(start,{op:'report'}),key:'private-report'}
  db.exec(`CREATE TEMP TRIGGER reject_receipt BEFORE INSERT ON poker_receipts
    WHEN NEW.key='private-report' BEGIN SELECT RAISE(ABORT, 'rollback test'); END`)
  await assert.rejects(write(0,report),{status:503})
  assert.equal(count(),0)
  assert.deepEqual(await state(0),start)
  db.exec('DROP TRIGGER reject_receipt')
  const recorded = await write(0,report)
  assert.deepEqual(recorded.social.reported,[1])
  assert.deepEqual((await state(1)).social.reported,[])
  assert.deepEqual(await write(0,report),recorded)
  assert.equal(count(),1)
  assert.deepEqual(recorded.hand,start.hand)
  const queued = await write(2,join)
  assert.equal(queued.social,undefined)
  await assert.rejects(write(2,action(queued,{op:'report'})),bad)
  const ended = await write(0,{op:'act',action:'fold',id:table.id,version:start.version})
  const sent = {...action(ended),key:'like-b'}
  const liked = await write(0,sent)
  assert.deepEqual(liked.social.liked,[1])
  assert.doesNotMatch(JSON.stringify(liked),/private-|reactions|sender|statPerson|runout/)
  const watching = await write(1,{op:'watch',id:table.id,version:liked.version})
  assert.equal(watching.watching,true)
  assert.equal(watching.social,undefined)
  assert.ok(watching.hand.holes.every(cards => !cards.length))
  assert.doesNotMatch(JSON.stringify(watching),/private-|reactions|sender|statPerson|runout/)
  await assert.rejects(write(1,action(watching,{op:'report',seat:0})),bad)
  const active = await state(0)
  assert.deepEqual(active.social.events,[])
  assert.deepEqual(active.social.reported,[])
  await assert.rejects(write(0,{...report,key:'delayed'}),bad)
  const next = await write(0,{op:'next',id:table.id,version:active.version})
  assert.equal(next.number,2)
  assert.deepEqual((await write(0,sent)).social.liked,[])
  assert.deepEqual((await state(2)).social.events,[])
  assert.deepEqual((await state(2)).social.reported,[])
  assert.equal(count(),1)
})

test('一秒内快速换手、换桌或服务重开，发送冷却仍只跟随本人',t => {
  const {room,db,send} = setup(t)
  send(0)
  room.number++
  room.hand={holes:room.hand.holes,result:{showdown:false}}
  assert.throws(() => send(0,{seat:2},10500),{status:429})
  room.id = 'next-table'
  const reopened = createSocial(db)
  assert.throws(() => reopened.apply(room,ids[0],action(room),10999),{status:429})
  reopened.apply(room,ids[2],action(room),10999)
  reopened.apply(room,ids[0],action(room),11000)
  assert.deepEqual(reopened.view(room,ids[1],11000).likes,[0,2,0])
})

test('扩展回应保留准确图案与旧版可读的回应，不增加赞数或发送额度', t => {
  const {room,send,see} = setup(t)
  assert.equal(see(0).reactionSet,2)
  assert.equal(new Set([...kinds,...props].map(kind => sign(action(room,{kind})))).size,18)
  for (const patch of [{kind:'fox',prop:'like'},{kind:'fox',text:'hello'},{kind:'__proto__'},{kind:'toString'}]) {
    assert.throws(() => send(0,patch),{status:400})
  }
  room.phase='playing'
  assert.throws(() => send(0,{kind:'fox'}),{status:409})
  room.phase='settled'
  for (const [i,kind] of props.entries()) {
    const sender = i < 6 ? 0 : 2
    const stamp = 10000+1000*i
    send(sender,{kind},stamp)
    const event = see(1,stamp).events.at(-1)
    assert.deepEqual([event.prop,event.seat,event.target],[kind,sender,1])
    assert.ok(kinds.includes(event.kind) && event.kind!=='like')
    assert.deepEqual(see(1,stamp).likes,[0,0,0])
    if (!i) {
      assert.throws(() => send(sender,{kind:'actor'},stamp+999),{status:429})
      assert.throws(() => send(sender,{kind},stamp+1000),{status:409})
    }
  }
  assert.throws(() => send(0,{kind:'popcorn'},22000),{status:429})
  send(1,{op:'mute',enabled:true,seat:2},22000)
  assert.deepEqual(see(1,22000).events,[])
  assert.deepEqual(see(0,25000).events,[])
})

test('八人连续发送扩展图案，四秒事件窗口和视图大小仍有界', t => {
  const {room,social} = setup(t)
  const members = Array.from({length:8},(_,i) => 'member-'+i)
  room.players = members.map(person => ({person}))
  room.hand.holes = members.map(() => ['As','Ks'])
  const now = 1798800000000
  for (let i=0; i<6; i++) {
    for (const [seat,person] of members.entries()) {
      social.apply(room,person,action(room,{seat:(seat+i+1)%8,kind:'popcorn'}),now+1000*i)
    }
  }
  const result = social.view(room,members[0],now+5000)
  assert.equal(result.events.length,32)
  assert.ok(result.events.every(e => e.prop==='popcorn'))
  assert.ok(Buffer.byteLength(JSON.stringify(result)) < 4096)
})

test('新版微信回应区兼容旧服，扩展回应在连接恢复后只生效一次', {skip:!existsSync(compiler)}, async t => {
  const {request,write,state,reopen} = service(t)
  let room = await write(0,{op:'create', edition:3, mode:'friends'})
  room = await write(1,{op:'join', edition:3, code:room.code})
  room = await write(0,{op:'start', id:room.id, version:room.version})
  room = await write(0,{op:'act',action:'fold',id:room.id,version:room.version})
  const file = new URL('poker/index.js',mini)
  const context = {window:{},console}
  vm.runInNewContext(execFileSync(compiler,['poker/index.wxml'],{cwd:mini,encoding:'utf8'}),context)
  const draw = context.$gwx('poker/index.wxml')
  let page,toast,legacy=true,fault,offline=false
  const sent = [], storage = new Map()
  const account = {profile:people[0], async call(_,body) {
    if (offline) throw Error('offline')
    if (body.op==='react') {
      sent.push(body)
      if (fault==='before') {offline=true;throw Error('offline')}
    }
    const reply = await request(0,body)
    if (body.op==='react' && fault==='after') {offline=true;throw Error('offline')}
    if (legacy && reply.room?.social) delete reply.room.social.reactionSet
    return reply
  }}
  const wx = {getStorageSync:k=>storage.get(k),setStorageSync:(k,v)=>storage.set(k,v),
    removeStorageSync:k=>storage.delete(k),showToast:o=>{toast=o.title}}
  vm.runInNewContext(readFileSync(file,'utf8'),{wx,Page:p=>{page=p},getApp:()=>({account}),require:createRequire(file),
    setTimeout,clearTimeout,setInterval,clearInterval,console})
  page.setData=(patch,cb)=>{Object.assign(page.data,patch);cb?.()}
  t.after(()=>page.onUnload())
  const flat=n=>n?.attr?[n,...(n.children||[]).flatMap(flat)]:(n?.children||[]).flatMap(flat)
  const nodes=()=>Array.from(flat(draw(page.data)))
  const select=cls=>nodes().filter(n=>n.attr.class?.split(/\s+/).includes(cls))
  const tap=cls=>{
    const attr=select(cls)[0]?.attr
    assert.ok(attr&&!attr.disabled,cls)
    const dataset=Object.fromEntries(Object.entries(attr).filter(([k])=>k.startsWith('data-')).map(([k,v])=>[k.slice(5),v]))
    return page[attr.bindtap||attr.catchtap]({currentTarget:{dataset}})
  }
  const options=()=>nodes().filter(n=>n.attr['data-op']==='react').map(n=>n.attr['data-kind'])
  page.onLoad()
  await page.onShow()
  await tap('seat-stats')
  assert.deepEqual(options(),kinds)
  await page.interact({currentTarget:{dataset:{id:room.id,version:room.version,seat:1,hand:room.number,op:'react',kind:'fox'}}})
  assert.equal(sent.length,0)
  legacy=false
  await page.refresh()
  assert.deepEqual(options(),[...kinds,...props])
  assert.equal(select('stats-row').length,7)
  assert.equal(select('scope-history').length,0)
  const stats = () => request(0,{op:'stats',id:room.id,number:room.number,seat:1})
  const before = await stats()
  assert.equal(before.profile.table.hands,1)
  assert.ok(!before.profile.history)
  legacy=true
  await page.refresh()
  assert.deepEqual(options(),kinds)
  legacy=false
  await page.refresh()
  for (const kind of [...kinds,...props]) assert.ok(select('react-'+kind)[0].attr.ariaLabel,kind)
  for (fault of ['before','after']) {
    if (fault==='after') await tap('seat-stats')
    await tap('react-popcorn')
    assert.equal(page.data.uncertain,true)
    assert.equal(options().length,0)
    offline=false
    reopen()
    await tap('verify')
    const accepted=fault==='after'
    assert.equal(toast,accepted?'桌内回应已生效':'这次桌内回应未生效，请按当前牌桌操作')
    assert.equal((await state(1)).social.events.length,Number(accepted))
    if (!accepted) await assert.rejects(request(0,sent.at(-1)),{status:409})
  }
  const event=(await state(1)).social.events[0]
  assert.equal(event.prop,'popcorn')
  assert.equal(page.data.response.label,'🍿 看戏')
  assert.equal(page.data.response.to,page.data.v.seats[1].name)
  assert.equal((await request(0,sent.at(-1))).room.social.events.length,1)
  await assert.rejects(request(0,{...sent.at(-1),kind:'fox'}),{status:409})
  assert.equal(sent.length,2)
  assert.deepEqual(await stats(),before)
  assert.deepEqual((await state(0)).hand,room.hand)
})
