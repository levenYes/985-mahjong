import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {localTable} from './local-room.mjs'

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
