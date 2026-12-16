import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mounted,compiler} from './wechat-page.mjs'

const options={skip:!existsSync(compiler)}
const historyNow=Date.parse('2026-12-16T08:00:00+08:00')
function hand(round,scores,names=['小南','同名','同名','小北']){
  return {id:'table',round,finished:Date.parse('2026-12-16T00:00:00+08:00')+(round===1?-10:20)*60000,
    names,total:scores[0],outcome:'流局',humansOnly:true,
    participants:names.map((name,i)=>({key:'person-'+i,name,score:scores[i]}))}
}
const items=[hand(2,[-20,35,-15,0]),hand(1,[30,-10,-20,0],['小南','曾用名','同名','小北'])]

test('场次首屏直接给出四人整场成绩，跨日、同名、改名、平分和牌友筛选不串分',options,async()=>{
  const calls=[],copies=[]
  const ui=mounted('history',{call:async action=>{calls.push(action);return {historyNow,byRound:true,items}}},
    {setClipboardData:o=>copies.push(o.data),navigateTo:()=>assert.fail('看分无需跳转')})
  await ui.page.onLoad({})
  const read=()=>Array.from(ui.page.data.items[0].scores,p=>[p.name,p.amount,p.mine])
  const expected=[['小南','+10',true],['同名','+25',false],['同名','-35',false],['小北','0',false]]
  assert.deepEqual(read(),expected)
  assert.ok(ui.find(ui.draw(),'class','match-scores'))
  assert.ok(!ui.find(ui.draw(),'bindtap','replay'))
  await ui.use('selectRange',{match:{'data-range':'today'}})
  await ui.use('toggleStandings')
  await ui.use('selectPlayer',{match:{'data-key':'person-2'}})
  assert.equal(ui.page.data.net,'-35 分')
  assert.deepEqual(read(),expected)
  await ui.use('copyScores',{match:{'data-id':'table'}})
  assert.equal(copies.length,1)
  assert.match(copies[0],/2026\/12\/16 00:20.*2 局/)
  assert.match(copies[0],/同名.*\+25 分\n小南.*\+10 分\n小北.*0 分\n同名.*-35 分/)
  assert.doesNotMatch(copies[0],/person-|曾用名/)
  await ui.use('selectMatch',{match:{'data-id':'table'}})
  assert.deepEqual(Array.from(ui.page.data.expandedRounds,r=>r.amount),['-15 分','-20 分'])
  assert.deepEqual(calls,['mjmatches'])
})

test('缺局或缺同桌分数时仍可看回放，不拼出虚假的四人总分',options,async()=>{
  const missing=structuredClone(items)
  missing[0].participants[1].score=null
  for(const rows of [[items[0]],[items[0],{...items[1],participants:undefined}],missing]){
    let url
    const ui=mounted('history',{call:async()=>({historyNow,byRound:true,items:rows})},{navigateTo:o=>{url=o.url}})
    await ui.page.onLoad({})
    assert.ok(!ui.find(ui.draw(),'class','match-scores'))
    assert.ok(!ui.find(ui.draw(),'bindtap','copyScores'))
    await ui.use('selectMatch')
    assert.ok(url.endsWith('?id=table'))
  }
})

test('详情复用列表整场成绩，新结算一局时不用过时的分数',options,async()=>{
  const ui=mounted('history',{call:async()=>({historyNow,byRound:true,items})},{navigateTo:()=>{}})
  await ui.page.onLoad({})
  await ui.use('selectMatch')
  const rounds=[{...items[1],delta:30},{...items[0],delta:-20,total:10}]
  for(const changed of [false,true]){
    const calls=[],copied=[]
    const last={...hand(3,[5,0,0,-5]),finished:historyNow,total:15,delta:5}
    const detail=mounted('history',{call:async a=>{
      calls.push(a)
      if(a==='mjmatches')return {historyNow,items:[{...hand(3,[15,25,-35,-5]),finished:historyNow}]}
      return {historyNow,items:changed?[...rounds,last]:rounds}
    }},{setClipboardData:o=>copied.push(o.data)},ui.page)
    await detail.page.onLoad({id:'table'})
    assert.equal(detail.page.data.matchScores.find(p=>p.mine).amount,changed?'+15':'+10')
    assert.deepEqual(calls,changed?['mjmatchrounds','mjmatches']:['mjmatchrounds'])
    await detail.use('copyScores')
    assert.ok(copied[0].includes(changed?'小南  +15 分':'小南  +10 分'))
    assert.ok(detail.find(detail.draw(),'bindtap','replay'))
  }
})

test('连续看多场时我固定在第一列，复制仍按名次，收起筛选后仍能看到生效条件',options,async()=>{
  const other={...hand(1,[-90,35,30,25]),id:'second'}
  const ui=mounted('history',{call:async()=>({historyNow,byRound:true,items:[...items,other]})},{})
  await ui.page.onLoad({})
  const read=()=>ui.page.data.items.map(r=>r.scores[0])
  assert.ok(read().every(p=>p.mine))
  assert.equal(read()[1].amount,'-90')
  await ui.use('toggleTotals')
  assert.equal(ui.page.data.showTotals,true)
  await ui.use('selectRange',{match:{'data-range':'week'}})
  await ui.use('selectMatch',{match:{'data-id':'second'}})
  assert.equal(ui.page.data.scrollTarget,'match-1')
  assert.equal(ui.page.data.showTotals,false)
  assert.equal(ui.page.data.items[0].dayLabel,'今天')
  assert.equal(ui.page.data.items[1].dayLabel,'昨天')
  assert.ok(!ui.find(ui.draw(),'bindtap','selectTableType'))
  await ui.use('toggleFilters')
  await ui.use('selectTableType',{match:{'data-type':'human'}})
  await ui.use('filterVariant',{match:{'data-variant':'985'}})
  await ui.use('toggleFilters')
  assert.equal(ui.page.data.filterLabel,'985 · 全真人桌')
  await ui.use('toggleFilters')
  await ui.use('clearFilters')
  assert.equal(ui.page.data.tableType,'all')
  assert.equal(ui.page.data.variant,'')
  assert.equal(ui.page.data.filterLabel,'')
  assert.equal(ui.page.data.scrollTarget,'')
})
