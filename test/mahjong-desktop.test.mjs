import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildMotion} from '../miniprogram/mahjong/pages/table/exchange-motion.js'
import {tableHarness} from '../tools/table-perf/render.mjs'

test('电脑微信由小程序适配窗口，避免微信将巅峰榜与牌桌自动分栏',()=>{
  const app=JSON.parse(readFileSync(new URL('../miniprogram/app.json',import.meta.url)))
  assert.equal(app.resizable,true)
})

test('换牌落点跟随窄窗手牌中心，大屏牌宽有上限，横屏手机保持原位',()=>{
  const hand='123456789'.split('').map(n=>n+'m').concat(['east','south','west','north'])
  const game={players:[{hand}],marks:[0,1,2],dice:[1,2],received:hand.slice(0,3)}
  for(const [windowWidth,windowHeight,height,width] of [
    [414,746,39.744,24.219],[829,746,79.584,48.4965],[1920,1080,119,88],[844,390,74.49,49.374],
  ]){
    const {arrivals}=buildMotion(game,hand,[0,1,2],{windowWidth,windowHeight})
    const value=(i,key)=>Number(arrivals[i].style.split('--'+key+':')[1].split('%')[0])
    assert.ok(Math.abs(value(0,'hy')*windowHeight/100-(windowHeight-height/2))<.02,windowWidth+' y')
    assert.ok(Math.abs((value(1,'hx')-value(0,'hx'))*windowWidth/100-width)<.02,windowWidth+' x')
  }
})

test('拖动窗口时撤销尚未松手的上滑，松手不发送弃牌',()=>{
  const {page,measure}=tableHarness({})
  page.handSwipe={index:0,x:20,y:200,finger:1}
  page.data.swipeArmed=true
  page.nextLanding={left:300}
  let sent=false
  page.pick=()=>{sent=true}
  measure(()=>{
    page.onResize()
    page.endSwipe({changedTouches:[{identifier:1,clientX:20,clientY:140}],touches:[]})
  })
  assert.equal(sent,false)
  assert.equal(page.handSwipe,null)
  assert.equal(page.data.swipeArmed,false)
  assert.equal(page.nextLanding,null)
  assert.equal(page.swipeTap.index,0)
})
