import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mounted,compiler} from './wechat-page.mjs'

const ui={skip:!existsSync(compiler)}
const weekend=Date.UTC(2026,11,25,10)
const rounds=Array.from({length:72},(_,i)=>i+1).filter(n=>n!==4)
const visible=node=>typeof node==='object'?(node.children||[]).map(visible).join(''):String(node)
async function open(items,options={mode:'weekend'}){
  const calls=[],routes=[]
  const api={profile:{id:'owner'},async call(action){calls.push(action);return {items}}}
  const view=mounted('cup',api,{navigateTo:o=>routes.push(o),showToast(){}})
  view.page.onLoad(options)
  await view.page.onShow()
  return {...view,api,routes,calls,round:n=>view.find(view.draw(),'data-round',n)}
}

test('72 局按局号定位，不因缺局挪动分组，回看多局保留各自对局分和最近选择',ui,async()=>{
  const v=await open([{event:weekend,score:47,rounds}])
  assert.equal(v.page.data.selected.bands[1].first,17)
  assert.ok(!v.round(4))
  await v.use('jump',{match:{'data-index':4}})
  assert.equal(v.find(v.draw(),'class','games').attr.current,4)
  for (const [round,delta] of [[72,8],[65,-7],[70,0]]) {
    await v.use('play',{match:{'data-round':round}})
    const nav=v.routes.at(-1)
    assert.equal(nav.url,'/mahjong/pages/table/table?weekend='+weekend+'&replay='+round)
    nav.success()
    v.page.onHide()
    nav.events.cupRoundScore({delta})
    await v.page.onShow()
    assert.equal(v.find(v.draw(),'class','games').attr.current,4)
    assert.match(v.round(round).attr.class,/recent/)
  }
  assert.doesNotMatch(v.round(65).attr.class,/recent/)
  assert.match(visible(v.round(72)),/\+8/)
  assert.match(visible(v.round(65)),/-7/)
  assert.match(v.round(70).attr.ariaLabel,/对局分 0/)
  assert.equal(visible(v.round(66)).trim(),'66')
  assert.match(visible(v.draw()),/整期净分 \+47/)
  assert.deepEqual(v.calls,Array(4).fill('mjcupreplays'))
})

test('指定届数暂无回放时不代选旧届，可手动切换，取消导航不会高亮',ui,async()=>{
  const v=await open([{event:2,slot:1,score:-9,rounds:[1]}],{mode:'king',event:'3'})
  assert.equal(v.page.data.selected,null)
  assert.ok(!v.round(1))
  assert.match(visible(v.draw()),/第 3 届/)
  await v.use('select',{match:{'data-event':2}})
  await v.use('play',{match:{'data-round':1}})
  v.routes[0].fail()
  await v.page.onShow()
  assert.ok(!v.round(1).attr.class.includes('recent'))
  assert.equal(v.page.data.selected.event,2)
})

test('回放分只属于当前页面的本人、届次和席位，旧回调、无效值与账号切换不会串分',ui,async()=>{
  const items=[{event:3,slot:2,score:27,rounds:[1,2]},{event:2,slot:1,score:0,rounds:[1]}]
  const v=await open(items,{mode:'king'})
  const play=async(n,delta)=>{
    await v.use('play',{match:{'data-round':n}})
    const nav=v.routes.at(-1)
    nav.success()
    v.page.onHide()
    nav.events.cupRoundScore({delta})
    await v.page.onShow()
  }
  await play(1,12)
  await play(2,Infinity)
  v.routes[0].events.cupRoundScore({delta:99})
  assert.equal(visible(v.round(2)).trim(),'2')
  await v.use('select',{match:{'data-event':2}})
  assert.equal(visible(v.round(1)).trim(),'1')
  await v.use('select',{match:{'data-event':3}})
  assert.match(visible(v.round(1)),/\+12/)
  items[0].slot=3
  await v.page.onShow()
  assert.equal(visible(v.round(1)).trim(),'1')
  await play(1,-6)
  assert.match(visible(v.round(1)),/-6/)
  v.api.profile={id:'other'}
  v.api.call=async()=>{throw new Error('unavailable')}
  const load=v.page.onShow()
  assert.equal(v.page.data.items.length,0)
  await load
  assert.equal(v.page.data.selected,null)
})

test('本届空数组与缺席一致，换号前发出的旧响应不能重新填入列表',ui,async()=>{
  const v=await open([{event:3,slot:3,score:0,rounds:[]},{event:2,slot:5,score:4,rounds:[1]}],{mode:'king',event:'3'})
  assert.equal(v.page.data.selected,null)
  assert.equal(v.page.data.items.length,1)
  let resolve
  v.api.call=()=>new Promise(done=>{resolve=done})
  const load=v.page.load()
  v.api.profile={id:'next'}
  resolve({items:[{event:3,slot:3,score:4,rounds:[1]}]})
  await load
  assert.equal(v.page.data.items.length,0)
  assert.equal(v.page.data.selected,null)
  assert.match(v.page.data.error,/账号/)
})

test('手势切组与快捷按钮同步，缺少身份或没有有效分数时不标对局分',ui,async()=>{
  const v=await open([{event:weekend,score:47,rounds}])
  v.page.swipe({detail:{source:'touch',current:3}})
  assert.match(v.find(v.draw(),'data-index',3).attr.class,/active/)
  await v.use('play',{match:{'data-round':49}})
  v.routes[0].success()
  v.routes[0].events.cupRoundScore(null)
  await v.page.onShow()
  assert.equal(v.page.data.hasScores,false)
  assert.equal(v.page.data.lastRound,49)
  v.api.profile=null
  await v.page.onShow()
  await v.use('play',{match:{'data-round':49}})
  v.routes[1].success()
  v.routes[1].events.cupRoundScore({delta:4})
  await v.page.onShow()
  assert.equal(v.page.data.hasScores,false)
  assert.equal(v.page.data.lastRound,0)
})
