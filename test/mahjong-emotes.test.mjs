import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {localTable} from './local-room.mjs'
import motion from '../miniprogram/mahjong/pages/table/emote-motion.js'

test('刘海屏四个座位的表情在头像内侧，配字不压本人昵称',()=>{
  // Avatar rectangles from a landscape 844 × 390 viewport.
  const seats=[[33,215,32],[771,131,39],[634,8,39],[33,131,39]]
  seats.forEach(([left,top,width],seat)=>{
    const rect={left,top,width,height:width}
    const farSeat={left:600} // A wide dealer nameplate starts before the centered avatar.
    const style=motion.effectStyle(rect,rect,true,seat,farSeat)
    const [,x,y]=style.match(/left:clamp\(34px,([\d.]+)px,.*top:([\d.]+)px/) || []
    assert.ok(+x-34>=33 && +x+34<=844-33,style)
    assert.ok(seat===0||seat===3 ? +x-34>left+width : +x+34<left,style)
    if(seat===2)assert.ok(+x+34<farSeat.left,style)
    assert.ok(+y>=34 && (seat===2 || +y+34<=top+width),style)
  })
})

test('牌桌表情按各自座位投递，兼容旧客户端，和牌局操作独立', async t => {
  let file
  const table = await localTable(t, path => { file=path })
  const [host, guest, outsider] = Array.from({length:3}, () => table.device())
  await Promise.all([host, guest, outsider].map(device => device.boot()))
  const {room:{id, number}} = await host.page.call('mjcreate')
  await guest.page.call('mjjoin', {number})
  await host.page.call('mjready', {id})
  const {room:ready} = await guest.page.call('mjready', {id})
  const {room:{version}} = await host.page.call('mjstart', {id, version:ready.version})
  const send = (device, kind, target) => device.page.call('mjemote', {id, round:1, kind, target})
  await assert.rejects(send(outsider, 'flower', 1), e => e.status === 403)
  await assert.rejects(send(guest, 'flower', 0), /表情/)
  await assert.rejects(send(guest, 'clap', 1), /表情/)
  await assert.rejects(send(guest, 'unknown', 0), /表情/)
  await send(guest, 'flower', 3)
  await assert.rejects(send(guest, 'toast', 1), e => e.status === 429)
  assert.equal((await send(host, 'clap', 0)).cooldownMs,4000)
  const read = (device, after=0) => device.page.call('mjstate', {id, version, emoteAfter:after})
  const a = await read(host), b = await read(guest)
  assert.equal(a.unchanged, true)
  assert.deepEqual(a.emotes.map(e => [e.kind,e.from,e.to]), [['flower',1,0],['clap',0,0]])
  assert.deepEqual(b.emotes.map(e => [e.kind,e.from,e.to]), [['flower',0,3],['clap',3,3]])
  assert.deepEqual((await read(guest, b.emotes.at(-1).id)).emotes, [])
  assert.equal((await guest.page.call('mjstate', {id, version})).emotes, undefined)
  table.advance(3999)
  await assert.rejects(send(guest,'pass-hu',0),e=>e.status===429)
  assert.equal((await read(guest)).emoteCooldownMs,1)
  table.advance(1)
  await assert.rejects(send(guest, 'bomb', 0), /表情/)
  await send(guest, 'bomb', 3)
  const [impact] = (await read(host, a.emotes.at(-1).id)).emotes
  assert.deepEqual([impact.kind,impact.from,impact.to], ['bomb',1,0])
  table.advance(4000)
  await assert.rejects(send(guest,'lucky-draw',0), /表情/)
  await assert.rejects(send(guest,'heartburn',1), /表情/)
  await send(guest,'heartburn',0)
  const [voice] = (await read(host,impact.id)).emotes
  assert.deepEqual([voice.kind,voice.from,voice.to], ['heartburn',1,1])
  await assert.rejects(send(guest,'clap',0),e=>e.status===429)
  table.advance(5000)
  assert.equal((await read(guest)).emoteCooldownMs,0)
  assert.deepEqual((await read(host)).emotes, [])
  await send(guest,'heartburn',0)
  await assert.rejects(guest.page.call('mjemote',{id,round:2,kind:'clap',target:0}),e=>e.status===409)
  const {room:vote}=await host.page.call('mjdrawrequest',{id,round:1,revision:0})
  await guest.page.call('mjdrawvote',{id,round:1,agree:true,proposal:vote.drawConsent.proposal})
  await assert.rejects(send(guest,'clap',0),e=>e.status===409)
  for (const device of [host,guest]) await device.page.call('mjnext',{id,round:1})
  await host.page.call('mjemote',{id,round:2,kind:'clap',target:0})
  await table.restart()
  const solo=(await outsider.page.call('mjsolo')).room
  await outsider.page.call('mjemote',{id:solo.id,round:1,kind:'clap',target:0})
  const db=new DatabaseSync(file,{readOnly:true})
  try {
    const rows=db.prepare('SELECT day,round,humans,seat,kind,sends FROM mahjong_emote_usage ORDER BY humans,round,seat,kind').all()
    assert.deepEqual(rows.map(r=>[r.humans,r.round,r.seat,r.kind,r.sends]),[
      [1,1,0,'clap',1],[2,1,0,'clap',1],[2,1,1,'bomb',1],[2,1,1,'flower',1],
      [2,1,1,'heartburn',2],[2,2,0,'clap',1]
    ])
    assert.ok(rows.every(r=>r.day==='2026-01-01'))
    assert.equal(db.prepare('SELECT COUNT(DISTINCT person) AS n FROM mahjong_emote_usage').get().n,3)
  } finally {db.close()}
})

test('新增表情和互动分别按目标发送并计数', async t=>{
  let file
  const table=await localTable(t,path=>{file=path})
  const host=table.device()
  await host.boot()
  const {room:{id}}=await host.page.call('mjsolo')
  const items=[
    ...['ponder','startled','wish','confident','peek','incense','rose'].map(kind=>({kind,target:0})),
    ...['tea','high-five','clover','trophy'].map(kind=>({kind,target:1}))
  ]
  for(const {kind,target} of items) {
    const send=to=>host.page.call('mjemote',{id,round:1,kind,target:to})
    await assert.rejects(send(1-target),/表情/)
    assert.equal((await send(target)).sent,true)
    table.advance(4000)
  }
  const db=new DatabaseSync(file,{readOnly:true})
  try {
    assert.deepEqual(db.prepare('SELECT kind FROM mahjong_emote_usage WHERE room=? AND sends=1 ORDER BY kind')
      .all(id).map(r=>r.kind),items.map(r=>r.kind).sort())
  } finally {db.close()}
})

for (const variant of ['985','sichuan']) {
  test(variant+' 只能在本人没有胡牌选项时发送牌桌互动', async t=>{
    let path
    const table=await localTable(t,file=>{path=file})
    const [host,guest]=[table.device(),table.device()]
    await Promise.all([host.boot(),guest.boot()])
    const {room:{id,number}}=await host.page.call('mjcreate',variant==='sichuan'?{variant,cap:5}:{})
    await guest.page.call('mjjoin',{number,supportsSichuan:true})
    await host.page.call('mjready',{id})
    const {room:ready}=await guest.page.call('mjready',{id})
    await host.page.call('mjstart',{id,version:ready.version})
    const db=new DatabaseSync(path)
    t.after(()=>db.close())
    const read=()=>JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(id).data)
    const room=read(), g=room.game
    const save=()=>db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify(room),id)
    const send=(who,kind,target)=>who.page.call('mjemote',{id,round:1,kind,target})
    const blocked=async who=>{
      const {room:view}=await who.page.call('mjstate',{id})
      assert.ok(view.game.options.some(o=>o.kind==='win'))
      for (const [kind,target] of [['clap',0],['pass-hu',0],['flower',1]]) {
        await assert.rejects(send(who,kind,target),e=>e.status===409 && /胡牌/.test(e.message))
      }
    }
    Object.assign(g,{phase:'turn',turn:0,drawn:'7m',indicators:['9m']})
    g.players[0].missing='s'
    g.players[0].hand=['1m','2m','3m','4m','5m','6m','7m'].flatMap(tile=>[tile,tile])
    save()
    await blocked(host)
    assert.equal((await send(guest,'clap',0)).sent,true)
    Object.assign(room,read())
    room.game.players[0].hand.pop()
    Object.assign(room.game,{phase:'response',turn:2,drawn:null,pending:{source:2,tile:'7m',kind:'discard',answers:[],
      seats:[{seat:1,options:['win'],fan:6},{seat:0,options:['win'],fan:6}]}})
    save()
    await blocked(host)
    await blocked(guest)
    const {room:view}=await host.page.call('mjstate',{id})
    await host.page.call('mjrespond',{id,round:1,version:view.version,kind:'pass'})
    assert.equal((await send(host,'pass-hu',0)).sent,true)
    await blocked(guest)
    const usage=db.prepare('SELECT SUM(sends) AS n FROM mahjong_emote_usage WHERE room=?').get(id)
    assert.equal(usage.n,2)
  })
}
