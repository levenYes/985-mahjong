import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {compiler,mini,mounted} from './wechat-page.mjs'
import {localTable} from './local-room.mjs'
import portraits from '../miniprogram/profile-avatar.js'

const {sparrows,avatarUrl}=portraits
const ui={skip:!existsSync(compiler)}

async function finishedTable(t) {
  const h=await localTable(t)
  const devices=Array.from({length:4},()=>h.device())
  await Promise.all(devices.map(d=>d.boot()))
  const call=(i,action,body)=>devices[i].page.call(action,body)
  const profile=(i,avatar,photo)=>call(i,'saveprofile',{name:'同名',gender:'private',avatar,photo})
  const image=readFileSync(new URL(sparrows[4].url.slice(1),mini),'base64')
  await profile(0,'',image)
  await profile(1,'p3')
  await profile(2,'')
  await profile(3,'')
  const {room:{id,number}}=await call(0,'mjcreate',{roundLimit:4})
  const current=async i=>(await call(i,'mjstate',{id})).room
  for(const i of [1,2,3]) await call(i,'mjjoin',{number})
  for(const i of [0,1,2,3]) await call(i,'mjready',{id})
  await call(0,'mjstart',{id,version:(await current(0)).version})
  for(let round=1;round<=4;round++){
    const {room:{drawConsent:{proposal}}}=await call(0,'mjdrawrequest',{id,round,revision:0})
    for(const i of [1,2,3]) await call(i,'mjdrawvote',{id,round,proposal,agree:true})
    if(round<4) for(const i of [0,1,2,3]) await call(i,'mjnext',{id,round})
  }
  // Look from seat 3. The host who will leave is at relative index 2.
  const {page}=mounted('table',{}, {getStorageSync:()=>false,setStorageSync(){}})
  page.onLoad({id})
  t.after(()=>page.onHide())
  const render=async()=>{
    const room=await current(2)
    assert.equal(room.game.matchFinished,true)
    assert.equal(room.game.viewSeat,2)
    page.accept(room)
    return {room,photos:Array.from(page.data.players,p=>p.photo)}
  }
  return {render,leave:()=>call(0,'mjleave',{id}),reset:()=>profile(1,'')}
}

test('整场结束后同名牌友先离席，已选麻雀和其他人的自动头像都不换位',ui,async t=>{
  const {render,leave}=await finishedTable(t)
  const before=await render()
  assert.equal(before.photos[2],sparrows[4].url)
  assert.equal(new Set(before.photos).size,4)
  await leave()
  const after=await render()
  assert.equal(after.room.seats[0].name,'')
  assert.equal(after.room.game.names[2],'同名')
  assert.equal(after.room.game.players[2].avatar,'')
  assert.deepEqual(after.photos,before.photos)
})

test('整场结束后仍在席的牌友可以从人物预设切回自动头像',ui,async t=>{
  const {render,reset}=await finishedTable(t)
  const before=await render()
  assert.equal(before.photos[3],avatarUrl('p3'))
  await reset()
  const after=await render()
  assert.equal(after.room.seats[1].name,'同名')
  assert.equal(after.room.game.players[3].avatar,'')
  assert.ok(sparrows.some(bird=>bird.url===after.photos[3]))
  assert.equal(after.photos[2],sparrows[4].url)
  assert.equal(new Set(after.photos).size,4)
})
