import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import {localTable} from './local-room.mjs'
import menu from '../miniprogram/mahjong/emotes.js'

test('两位真人的定向互动可以原路回送一次，第三位没有按钮，回送也受冷却限制',{skip:!existsSync(compiler)}, async t=>{
  const h=await localTable(t)
  const d=[h.device(),h.device(),h.device()]
  await Promise.all(d.map(p=>p.boot()))
  const [a,b,c]=d.map(p=>p.page)
  const {room:{id,number}}=await a.call('mjcreate')
  for (const p of [b,c])await p.call('mjjoin',{number})
  let ready
  for (const p of [a,b,c])ready=(await p.call('mjready',{id})).room
  await a.call('mjstart',{id,version:ready.version})
  const screens=d.map(device=>{
    const ui=mounted('table',{call:(a,b)=>device.page.call(a,b)},{
      getStorageSync:()=>'',setStorageSync(){},createSelectorQuery:()=>({
        in(){return this},select(){return this},selectAll(){return this},boundingClientRect(){return this},
        exec(cb){cb?.([Array.from({length:4},(_,i)=>({left:50+i*90,top:90,width:40,height:40}))])}
      })})
    ui.page.onLoad({id})
    ui.page.active=true
    ui.page.schedule=()=>{}
    ui.page.setData({sound:false})
    t.after(()=>ui.page.onHide())
    return ui
  })
  const [host,guest,other]=screens
  const refresh=()=>Promise.all(screens.map(s=>s.page.refresh()))
  await refresh()
  await host.use('openEmotes',{match:{'data-seat':1}})
  for (const item of menu.interactions) {
    assert.ok(host.find(host.draw(),'src','/effects/emotes/'+item.kind+'.png'))
    assert.ok(existsSync(new URL('../miniprogram/effects/emotes/'+item.kind+'.gif',import.meta.url)))
  }
  await host.use('sendEmote',{match:{'data-kind':'flower'}})
  await refresh()
  const reply=ui=>ui.find(ui.draw(),'catchtap','replyEmote')
  assert.ok(!reply(other)&&!reply(host))
  assert.ok(reply(guest))
  assert.equal(guest.page.data.emoteReplies[0].seat,3)
  const stale=reply(guest).attr['data-id']
  const send=()=>guest.page.replyEmote({currentTarget:{dataset:{id:stale}}})
  await Promise.all([send(),send()])
  await refresh()
  assert.equal(d[1].requests.filter(x=>x==='mjemote').length,1)
  assert.equal(host.page.data.emoteEffects.at(-1).target,0)
  assert.equal(host.page.data.emoteEffects.at(-1).kind,'flower')
  assert.equal(host.page.data.emoteEffects.at(-1).paired,true)
  assert.ok(!reply(guest))
  assert.ok(reply(host).attr.disabled)
  await host.use('replyEmote',{event:'catchtap'})
  assert.equal(d[0].requests.filter(x=>x==='mjemote').length,1)
  h.advance(4000)
  await refresh()
  await send()
  assert.equal(d[1].requests.filter(x=>x==='mjemote').length,1)
  await host.use('openEmotes',{match:{'data-seat':1}})
  await host.use('togglePlayerMute')
  await host.use('closeSheet')
  assert.ok(!reply(host))
  await b.call('mjemote',{id,round:1,kind:'egg',target:3})
  await refresh()
  assert.ok(!reply(host))
})

test('过期、换局、换人、屏蔽、观战、回放、弹层、可胡牌都不能借回礼发出请求',{skip:!existsSync(compiler)},async t=>{
  const calls=[]
  const {page:p}=mounted('table',{call:async a=>{calls.push(a);return {}}},{getStorageSync:()=>''})
  p.onLoad({id:'test'})
  p.active=true
  p.g={phase:'turn',round:1}
  p.socialSeats=['me','guest','peer','']
  const base={seat:1,id:4,kind:'egg',round:1,sender:'guest',expires:Date.now()+8000}
  p.setData({emotesAvailable:true})
  for(const [state,data,fields] of [
    [{expires:0}],[{round:2}],[{sender:'peer'}],[{id:3}],[{seat:0}],[{kind:'inspect'}],
    [{},{sheet:'menu'}],[{},{winOffered:true}],[{},{},{watchMode:true}],[{},{},{replayRound:1}],
    [{},{},{mutedPlayers:new Set(['guest'])}],[{},{},{active:false}]
  ]){
    Object.assign(p,{active:true,watchMode:false,replayRound:0,mutedPlayers:new Set()},fields)
    p.setData({emoteReplies:[{...base,...state}],sheet:'',winOffered:false,...data})
    await p.replyEmote({currentTarget:{dataset:{id:4}}})
    assert.deepEqual(calls,[])
  }
  p.onHide()
  assert.deepEqual(Array.from(p.data.emoteReplies),[])
})
