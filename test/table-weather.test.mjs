import test from 'node:test'
import assert from 'node:assert/strict'
import fx from '../miniprogram/mahjong/pages/table/weather.js'
const win=(seat=1,fan=10,source=0)=>({seat,source,result:{totalFan:fan}})
const end=(round,results=[win()],net=[-60,60,0,0],extra={})=>({
  round,phase:'ended',players:net.map(score=>({score})),openingScores:[0,0,0,0],event:{},wallCount:0,results,...extra
})
const draw=n=>end(n,[],[0,0,0,0])
const play=(s,g)=>fx.advance(s,g)
test('热桌按局统计，不要求同一赢家，一炮多响只算一局，断局不串',()=>{
  const a=play(null,end(1,[win(1,6),win(2,11)]))
  assert.equal(a.sky,'')
  assert.equal(play(a,end(1)),a)
  const b=play(a,end(2,[win(2,10)]))
  assert.equal(b.sky,'warm')
  assert.equal(b.faces[2],'tilt')
  const c=play(b,end(3))
  assert.equal(c.sky,'fire')
  assert.equal(play(c,end(5)).sky,'')
  assert.equal(play(c,end(4,[win(1,4)])).sky,'warm')
  assert.equal(play(play(a,end(2,[win(1,2)])),end(3)).sky,'warm')
})
test('起火、冒烟、秋风、乌鸦停留、胡牌惊飞，协商流局清场',()=>{
  let s=null
  for(const n of [1,2,3])s=play(s,end(n))
  assert.equal(s.faces[1],'shades')
  s=play(s,draw(4))
  assert.equal(s.cue,'smoke')
  assert.equal(s.faces[1],'slip')
  s=play(s,draw(5));assert.equal(s.sky,'wind')
  s=play(s,draw(6));assert.equal(s.sky,'crow');assert.equal(s.cue,'arrive')
  s=play(s,draw(7));assert.equal(s.cue,'');assert.equal(s.sky,'crow')
  assert.equal(play(s,end(8,[win(0,2,1)])).cue,'fly')
  for(const patch of [{event:{drawReason:'consent'}},{wallCount:15}]){
    const stop=play(s,{...draw(8),...patch})
    assert.equal(stop.sky,'');assert.equal(stop.cue,'');assert.equal(play(stop,draw(9)).sky,'leaf')
  }
})
test('大输赢、连负、雨中送茶与转晴，雀神只在当局放炮时摔杯',()=>{
  const a=play(null,end(1))
  assert.equal(a.faces[0],'stone');assert.equal(a.faces[1],'bloom')
  const b=play(a,end(2))
  assert.equal(b.faces[0],'cloud')
  const c=play(b,end(3))
  assert.equal(c.faces[0],'rain')
  const g={round:4,phase:'turn'}
  assert.equal(fx.gift(c,g,{kind:'tea',round:4,target:0}),'tea')
  assert.equal(fx.gift(c,g,{kind:'tea',round:3,target:0}),'')
  assert.equal(fx.gift(c,g,{kind:'tea',round:4,target:1}),'')
  assert.equal(fx.gift(c,g,{kind:'trophy',round:4,target:1}),'crown')
  const big=end(4,[win(0,12,1)],[60,-60,0,0])
  assert.equal(play(c,big).faces[1],'crack')
  assert.equal(play(c,big).faces[0],'sun')
  assert.equal(fx.advance(c,big,new Set([1])).faces[1],'drop')
  assert.equal(fx.advance(c,end(4,[win(0,12,null)]),new Set([1])).faces[1],'slip')
  assert.equal(fx.advance(c,end(5),new Set([0])).faces[0],'stone')
})
test('只在普通好友桌生效，异常与无结果信息不能猜为自然流局',()=>{
  const room={id:'one',game:end(1)}
  assert.ok(fx.eligible(room,{}))
  for(const patch of [{variant:'sichuan'},{practice:true},{weekend:{}},{peak:{}},{game:null}])
    assert.ok(!fx.eligible({...room,...patch},{}))
  for(const page of [{watchMode:true},{replayRound:1}])assert.ok(!fx.eligible(room,page))
  assert.equal(play(null,{...end(1),results:null}),null)
  assert.equal(play(null,{...draw(1),wallCount:undefined}).sky,'')
})

import {existsSync} from 'node:fs'
import {mounted,compiler} from './wechat-page.mjs'

test('设置试看全部场景，三档切换即时生效，存储失败保留原值',{skip:!existsSync(compiler)},async()=>{
  const store=new Map(),notes=[]
  const wx={getStorageSync:k=>store.get(k)??'',setStorageSync:(k,v)=>store.set(k,v),showToast:o=>notes.push(o.title)}
  const {page,draw,use,find}=mounted('table',{},wx)
  page.onLoad({id:'fx-a'})
  page.setData({phase:'turn',players:[0,1,2,3].map(seat=>({seat})),sheet:'settings'})
  await use('tryWeather')
  for(const item of fx.samples){
    assert.equal(page.data.weatherPreview.id,item.id)
    const html=JSON.stringify(draw())
    if(item.face)assert.ok(html.includes('reaction-'+item.face),item.title)
    if(item.sky)assert.ok(html.includes('climate-'+item.sky),item.title)
    await use('stepWeather',{match:{'data-step':'1'}})
  }
  await use('tryWeather')
  assert.equal(page.data.weatherPreview,null)
  for(let round=1;round<=3;round++){
    page.g={phase:'turn',round}
    const game=end(round)
    fx.sync(page,{id:'fx-a',game})
    page.setData({phase:'ended'})
    const same=page.data.weather
    fx.sync(page,{id:'fx-a',game})
    assert.equal(page.data.weather,same)
  }
  page.setData({sheet:'winReveal',winStage:'claim',players:[0,1,2,3].map(seat=>({seat,winner:seat===1,resultRole:['点炮','胡','',''][seat]}))})
  assert.match(JSON.stringify(draw()),/seat-call-win/)
  assert.doesNotMatch(JSON.stringify(draw()),/reaction-shades/)
  page.setData({winStage:''})
  const settled=JSON.stringify(draw())
  assert.match(settled,/reaction-shades/)
  assert.doesNotMatch(settled,/seat-call-win|seat-call-source/)
  assert.match(settled,/seat-outcome/)
  page.setData({sheet:'settings'})
  await use('setWeather',{match:{'data-mode':1}})
  assert.match(JSON.stringify(draw()),/climate-fire/)
  assert.doesNotMatch(JSON.stringify(draw()),/reaction-shades/)
  await use('setWeather',{match:{'data-mode':2}})
  assert.equal(page.data.weather,null)
  const other=mounted('table',{},wx).page
  other.onLoad({id:'fx-a'})
  assert.equal(other.data.weatherMode,2)
  wx.setStorageSync=()=>{throw Error('full')}
  await use('setWeather',{match:{'data-mode':0}})
  assert.equal(page.data.weatherMode,2)
  assert.equal(notes.length,1)
  page.setData({practice:true,weekend:{}})
  assert.equal(find(draw(),'bindtap','tryWeather'),undefined)
})

test('上局余韵在重连时静态恢复，赠茶、奖杯只使用这一局未屏蔽的互动',()=>{
  const p={data:{weatherMode:0},setData(d){Object.assign(this.data,d)},isMuted:()=>false}
  const apply=game=>{fx.sync(p,{id:'fx-b',game});p.g=game}
  for(let round=1;round<=3;round++){apply({round,phase:'turn'});apply(end(round))}
  assert.equal(p.data.weather.play,true)
  const resumed={...p,weatherKey:'',data:{weatherMode:0}}
  fx.sync(resumed,{id:'fx-b',game:end(3)})
  assert.equal(resumed.data.weather.play,false)
  apply({round:4,phase:'turn'})
  assert.equal(p.data.weather.faces[0],'rain')
  const tea={round:4,kind:'tea',travel:true,target:0}
  p.isMuted=()=>true
  fx.interact(p,[tea])
  assert.equal(tea.warmTea,undefined)
  p.isMuted=()=>false
  fx.interact(p,[tea,{...tea,kind:'trophy',target:1}])
  assert.equal(tea.warmTea,true)
  assert.equal(p.data.weather.faces[0],'')
  apply(end(4,[win(2,10,1)]))
  assert.equal(p.data.weather.faces[1],'drop')
  fx.sync(p,{id:'new-room',game:{round:5,phase:'turn'}})
  assert.equal(p.data.weather,null)
})

test('墨镜试看跟随本人在桌上和等候区的头像，缺图时保留麻雀和特效',{skip:!existsSync(compiler)},async()=>{
  const {page,draw,find,use}=mounted('table',{}, {getStorageSync:()=>false})
  const model=()=>find(draw(),'class','sky-model')
  const photo=()=>model()?.children.find(child=>child.tag==='wx-image')?.attr.src
  const mine='/assets/portraits/sparro2.jpg', waiting='/assets/portraits/sparro7.jpg'
  const fallback='/assets/portraits/sparrow.jpg'
  const players=[mine,'/assets/portraits/1.jpg','/assets/portraits/2.jpg','/assets/portraits/3.jpg'].map((photo,seat)=>({photo,seat}))
  const waitSeats=[{position:0,photo:waiting},{position:1,photo:mine}]
  page.setData({sheet:'settings',phase:'turn',players,waitSeats})
  await use('tryWeather')
  assert.equal(model(),undefined)
  for(const sample of fx.samples.filter(s=>['tilt','shades','slip','crack','halo'].includes(s.face))){
    page.setData({weatherPreview:sample})
    assert.equal(photo(),mine,sample.title)
    assert.ok(find(model(),'class','dark-glass'))
    assert.equal(!!find(model(),'class','mood-stars'),sample.face==='halo')
    assert.doesNotMatch(JSON.stringify(model()),/•‿•|openEmotes/)
  }
  // Gift animations measure exactly four .avatar elements, even with the drawer open.
  assert.equal(JSON.stringify(draw()).match(/"class":"avatar"/g)?.length,4)
  const custom='https://example.invalid/avatar/'+'a'.repeat(64)
  page.setData({players:[{seat:0,photo:custom},...players.slice(1)]})
  assert.equal(photo(),custom)
  page.setData({waiting:true,players:[]})
  assert.equal(photo(),waiting)
  page.setData({waiting:false,nextSeatWait:true,players})
  assert.equal(photo(),waiting)
  page.setData({nextSeatWait:false,players:[{seat:0},...players.slice(1)]})
  assert.equal(photo(),fallback)
  page.setData({players})
  await use('weatherPhotoError',{event:'binderror'})
  assert.equal(photo(),fallback)
  assert.ok(find(model(),'class','dark-glass'))
  assert.equal(find(draw(),'bindtap','openEmotes',{'data-seat':0}).children[0].attr.src,mine)
  await use('tryWeather')
  await use('tryWeather')
  await use('stepWeather',{match:{'data-step':'-1'}})
  assert.equal(photo(),mine)
})
