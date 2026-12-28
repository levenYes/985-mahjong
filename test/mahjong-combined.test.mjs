import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const options={skip:!existsSync(compiler)}
const historyNow=Date.parse('2026-12-16T21:00:00+08:00')
function hand(id,minutes,names,points,order=[0,1,2,3],round=1){
  return {id,round,finished:historyNow-minutes*60000,names,total:points[0],outcome:'流局',
    participants:names.map((name,i)=>({key:name.startsWith('机')?'bot:'+name:'private-'+order[i],name,score:points[i]})),
    humansOnly:!names.some(n=>n.startsWith('机'))}
}
const a=hand('room-A',45,['青松','小红','旧名','安安'],[120,-81,31,-70])
const b=hand('room-B',8,['青松','小周','安安','小红'],[80,54,-35,-99],[0,2,3,1])
const c=hand('room-C',80,['青松','小红','机3','机4'],[30,10,-8,-32])
async function list(items=[b,a,c]){
  const events=[],wx={navigateTo:o=>{o.success({eventChannel:{emit:(key,data)=>events.push(JSON.parse(JSON.stringify(data)))}});o.complete()}}
  const ui=mounted('history',{call:async()=>({historyNow,items,byRound:true})},wx)
  await ui.page.onLoad({})
  const choose=id=>ui.use('selectMatch',{match:{'data-id':id}})
  return {...ui,events,choose}
}
function editor(data){
  const ui=mounted('settlement',{},{}),p=ui.page
  p.getOpenerEventChannel=()=>({on:(k,fn)=>fn(data)})
  p.onLoad()
  assert.equal(p.data.error,undefined)
  return ui
}
const scores=p=>Object.fromEntries(p.data.card.rows.map(r=>[r.name,r.final]))
test('勾选多场按身份合计，保留换座和改名，四人一键平分某人原分，生成一张含逐场原分的图',options,async()=>{
  const h=await list()
  await h.use('startCombine')
  assert.ok(!h.find(h.draw(),'bindtap','favorite'))
  await h.choose(a.id)
  await h.use('openCombined')
  assert.equal(h.events.length,0)
  await h.choose(b.id)
  assert.equal(h.page.data.pickCount,2)
  assert.equal(h.page.data.pickRounds,2)
  await h.use('openCombined')
  assert.equal(h.events.length,1)
  assert.doesNotMatch(JSON.stringify(h.events),/private-|room-|旧名/)
  const ui=editor(h.events[0]),p=ui.page
  assert.deepEqual(scores(p),{青松:'+200',小红:'-180',小周:'+85',安安:'-105'})
  const id=p.data.card.sources.find(s=>s.name==='小红').id
  await ui.use('editSeat',{match:{'data-id':id}})
  await ui.use('quarters')
  await ui.use('apply')
  assert.deepEqual(scores(p),{青松:'+155',小红:'-45',小周:'+40',安安:'-150'})
  assert.match(p.data.detail,/2 场.*2 局/)
  const printed=[]
  const ctx=new Proxy({createLinearGradient:()=>({addColorStop(){}}),fillText:v=>printed.push(String(v))},{get:(o,k)=>o[k]||(()=>{})})
  require('../miniprogram/settlement/poster').draw({getContext:()=>ctx},p.data.card,p.data.detail)
  assert.ok(printed.includes('合计结算') && printed.includes('各场原分'))
  for(const label of ['+155','-45','+40','-150','-81','-99'])assert.ok(printed.includes(label),label)
  assert.ok(printed.filter(x=>x.includes('25%')).length===3)
  assert.ok(printed.some(x=>x.includes('20:15')) && printed.some(x=>x.includes('20:52')))
  await ui.use('reset')
  assert.equal(scores(p).小红,'-180')
  assert.equal(h.page.data.pickCount,2)
  await h.choose(a.id)
  assert.equal(h.page.data.pickCount,1)
  await h.use('cancelCombine')
  assert.ok(h.find(h.draw(),'bindtap','favorite'))
  assert.ok(!h.find(h.draw(),'bindtap','copyScores'))
})
test('筛选范围内全选只取完整可核对场次，取消、切范围和刷新不会带入旧勾选',options,async()=>{
  const incomplete={...a,id:'incomplete',round:2}
  const unknown=structuredClone({...a,id:'unknown'})
  unknown.participants[2].key='seat:old:2'
  const bad=hand('bad',5,['青松','小红','小周','安安'],[1,2,3,4])
  const outside={...a,id:'outside',finished:historyNow-86400000}
  const h=await list([b,a,c,incomplete,unknown,bad,outside])
  await h.use('selectRange',{match:{'data-range':'today'}})
  await h.use('startCombine')
  await h.choose(unknown.id)
  assert.equal(h.page.data.pickCount,0)
  await h.use('selectAllMatches')
  assert.equal(h.page.data.pickCount,3)
  await h.use('selectAllMatches')
  assert.equal(h.page.data.pickCount,0)
  await h.choose(a.id)
  await h.page.load()
  assert.equal(h.page.data.picking,false)
  await h.use('startCombine')
  assert.equal(h.page.data.pickCount,0)
})
test('混合桌换人时只给当场真人自动分机器人，五位真人和场外牌友占股互不串账',options,async()=>{
  const d=hand('room-D',2,['青松','小石','机3','机4'],[20,0,-16,-4],[0,4,2,3])
  const h=await list([d,b,c])
  await h.use('startCombine')
  await h.use('selectAllMatches')
  await h.use('openCombined')
  const ui=editor(h.events[0]),p=ui.page
  assert.deepEqual(scores(p),{青松:'+100',小红:'-109',小周:'+54',安安:'-35',小石:'-10'})
  const id=p.data.card.sources.find(s=>s.name==='小石').id
  await ui.use('editSeat',{match:{'data-id':id}})
  await ui.use('addGuest')
  await ui.use('nameGuest',{event:'bindinput',value:'阿木'})
  await ui.use('confirmGuest')
  await ui.use('quick',{match:{'data-value':50}})
  await ui.use('apply')
  assert.deepEqual(scores(p),{青松:'+100',小红:'-109',小周:'+54',安安:'-35',小石:'-5',阿木:'-5'})
})
test('同名异人、非连续日期、多局合计与场次去重',options,async()=>{
  const old=hand('room-X',1600,['青松','安安','安安','小红'],[20,0,-10,-10],[0,5,3,1])
  const h=await list([{...b,round:2,finished:b.finished+60000},b,old])
  await h.use('startCombine')
  await h.use('selectAllMatches')
  assert.equal(h.page.data.pickRounds,3)
  await h.use('openCombined')
  const p=editor(h.events[0]).page
  assert.equal(p.data.card.rows.length,5)
  assert.equal(new Set(p.data.card.rows.map(r=>r.name)).size,5)
  assert.deepEqual(p.data.card.rows.filter(r=>r.name.startsWith('安安')).map(r=>r.final),['0','-80'])
  assert.match(p.data.detail,/12\/15.*12\/16/)
})

test('合并前核对最新战绩，分数变化须重新选择，重复点击、取消或离开不弹旧结算',options,async()=>{
  let resolve,calls=0
  const responses=[],notices=[]
  const current=()=>({historyNow,byRound:true,items:[b,a]})
  const ui=mounted('history',{call:async()=>{
    calls++
    if(calls===1 || calls===3)return current()
    return new Promise(done=>{resolve=done})
  }},{showToast:o=>notices.push(o.title),navigateTo:o=>responses.push(o)})
  await ui.page.onLoad({})
  await ui.use('startCombine')
  await ui.use('selectAllMatches')
  let task=ui.use('openCombined')
  await ui.use('openCombined')
  assert.equal(calls,2)
  const change=structuredClone(current())
  change.items[0].participants[1].score++
  change.items[0].participants[2].score--
  resolve(change)
  await task
  assert.deepEqual(notices,['战绩有更新，请重新勾选'])
  assert.equal(ui.page.data.picking,false)
  for (const mode of ['cancel','hide']){
    await ui.use('startCombine')
    await ui.use('selectAllMatches')
    task=ui.use('openCombined')
    if (mode==='cancel')await ui.use('cancelCombine')
    else ui.page.onHide()
    resolve(current())
    await task
  }
  assert.equal(responses.length,0)
})
test('按合计原分只分配一次，合并前筛掉每局分数不平或有重复局号的牌局',options,async()=>{
  const wrong=hand('wrong',55,a.names,[120,-80,31,-70])
  const other=hand('wrong',44,a.names,[120,-82,31,-70],[0,1,2,3],2)
  const dup=hand('dup',40,a.names,[120,-81,31,-70],[0,1,2,3],2)
  const x=hand('x',32,a.names,[1,0,0,-1])
  const y=hand('y',22,a.names,[1,0,0,-1])
  const h=await list([y,x,dup,dup,other,wrong])
  await h.use('startCombine')
  await h.use('selectAllMatches')
  assert.equal(h.page.data.pickCount,2)
  await h.use('openCombined')
  const ui=editor(h.events[0])
  await ui.use('editSeat',{match:{'data-id':0}})
  await ui.use('inputPercent',{event:'bindinput',value:'33.33'})
  await ui.use('apply')
  assert.deepEqual(scores(ui.page),{青松:'+1.33',小红:'+0.67',旧名:'0',安安:'-2'})
})
