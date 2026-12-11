import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import {localTable} from './local-room.mjs'

test('牌桌颁奖后恢复换三张，未落星不提前显示，重连只续播余下时段',{skip:!existsSync(compiler)},async t=>{
  const h=await localTable(t),d=h.device()
  await d.boot()
  const api={call:(a,b)=>d.page.call(a,b)}
  const {room}=await api.call('mjsolo')
  room.game.players[1].stars=1
  room.game.players[2].stars=3
  room.game.players[3].stars=12
  room.ceremony={age:0,duration:3600,awards:[{seat:1,score:386,played:48,added:1,stars:1}]}
  const wx={getStorageSync:()=>'',setStorageSync:()=>{},getWindowInfo:()=>({windowWidth:844,windowHeight:390})}
  const targets=[]
  wx.createSelectorQuery=()=>({
    in(){return this},select(){return this},boundingClientRect(){return this},exec(cb){targets.push(cb)}
  })
  globalThis.wx=wx
  t.after(()=>{delete globalThis.wx})
  const {page,draw,find}=mounted('table',api,wx)
  page.onLoad({id:room.id})
  t.after(()=>page.onUnload())
  page.accept(room)
  const tree=draw()
  assert.match(page.data.medal.result,/48 局 · 净分 \+386/)
  assert.equal(find(tree,'bindtap','confirmExchange'),undefined)
  assert.ok(!find(tree,'class','champion-flight'),'星星必须等头像定位后再开始飞行')
  targets[0]([{width:844,height:390,left:0,top:0},{width:40,left:772,bottom:150}])
  assert.match(find(draw(),'class','champion-opening').attr.style,/--landing-x:370px/)
  assert.ok(find(draw(),'class','champion-flight'))
  assert.ok(!find(tree,'class','champion-stars stars-1'))
  assert.ok(find(tree,'class','champion-stars stars-3'))
  assert.ok(find(tree,'class','champion-stars stars-many'))
  page.onHide()
  room.ceremony.age=3100
  page.accept(room)
  assert.equal(page.data.medal.landed,true)
  assert.ok(find(draw(),'class','champion-stars stars-1'))
  delete room.ceremony
  page.accept(room)
  assert.ok(!page.data.medal)
  assert.ok(find(draw(),'bindtap','confirmExchange'))
})
