import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mounted,compiler} from './wechat-page.mjs'
import fx from '../miniprogram/mahjong/pages/table/weather.js'
import peak from '../miniprogram/mahjong/peak-display.js'
import avatars from '../miniprogram/profile-avatar.js'

test('连胡反应与大牌桌景独立预览',()=>{
  assert.ok(fx.scenes(1).length>0)
  assert.ok(fx.scenes(1).every(v=>v.sky && !v.face))
  assert.ok(fx.samples.some(v=>v.sky==='fire'))
  assert.ok(fx.samples.some(v=>v.face==='shades'))
  assert.ok(fx.samples.every(v=>!v.face || !v.sky && !v.cue))
})
test('无预设的同名玩家换座后保持头像，已选头像及机器人保留原样',()=>{
  const photo=i=>avatars.avatarUrl('',i,'小林')
  assert.ok(photo(0))
  assert.equal(photo(0),photo(3))
  assert.equal(avatars.avatarUrl('p2',0,'小林'),avatars.avatarUrl('p2'))
  assert.notEqual(avatars.avatarUrl('',0),avatars.avatarUrl('',1))
})
test('巅峰动画和结算说明实际涨跌而不改整数总分',()=>{
  for(const d of [.15,-.15,0,1]){
    const result={previous:1400,rating:1400+d,delta:d}
    const {display}=peak.settlement({result,summary:result})
    assert.equal(display.rating,Math.round(1400+d))
    assert.equal(peak.changeLabel(display.delta,d),d===.15?'涨幅不足 1 分':d===-.15?'降幅不足 1 分':d===1?'+1':'0')
  }
})
const ui={skip:!existsSync(compiler)}
test('赛事回放分段呈现，保留缺局及最后一局实际入口',ui,async()=>{
  const rounds=[...Array.from({length:70},(_,i)=>i+1),72]
  let route
  const v=mounted('cup',{call:async()=>({items:[{event:5,slot:2,rounds}]})},{navigateTo:o=>route=o.url})
  v.page.onLoad({mode:'king'})
  await v.page.onShow()
  assert.ok(v.find(v.draw(),'class','round-band'))
  assert.ok(!v.find(v.draw(),'data-round',71))
  await v.use('play',{match:{'data-round':72}})
  assert.match(route,/king=5&slot=2&replay=72/)
})
test('实时榜不发奖牌，结榜后才显示奖牌',ui,()=>{
  const v=mounted('weekend',{},{}),rows=[{rank:1,played:0}]
  v.page.setData({board:{open:true,total:72,rows},rules:false,hasEntries:true})
  assert.ok(!v.find(v.draw(),'class','medal'))
  v.page.setData({board:{open:false,total:72,rows:[{rank:1,played:72}]}})
  assert.ok(v.find(v.draw(),'class','medal'))
})
