import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'

const options={skip:!existsSync(compiler)}
const historyNow=Date.parse('2026-12-24T12:00:00+08:00')
function hand(id,round,patch={}){
  const names=['本人','小东','小南','小北']
  return {id,round,names,finished:historyNow-60000*(5-round),total:10,outcome:'自摸',humansOnly:true,
    participants:names.map((name,i)=>({key:'person-'+i,name,score:[10,-5,-5,0][i]})),...patch}
}
async function list(items,flags={}){
  const routes=[],calls=[],notices=[]
  const api={call:async(action,args)=>{
    calls.push([action,args.byRound])
    return {historyNow,byRound:true,items,...flags}
  }}
  const ui=mounted('history',api,{navigateTo:o=>{routes.push(o.url);o.complete?.()},showToast:o=>notices.push(o.title)})
  await ui.page.onLoad({})
  const seen=(handler,id)=>ui.find(ui.draw(),'bindtap',handler,id?{'data-id':id}:{})
  const act=(handler,id)=>ui.use(handler,{match:{'data-id':id}})
  return {...ui,api,routes,calls,notices,seen,act}
}

test('战绩单局直接回放所点场次，明细、输入码和收藏独立',options,async()=>{
  const h=await list([hand('first',1),hand('other',1)])
  assert.match(h.seen('quickReplay','other')?.children.join('')||'',/回放本局/)
  await h.act('quickReplay','other')
  assert.deepEqual(h.routes,['/mahjong/pages/table/table?id=other&replay=1'])
  assert.deepEqual(h.calls,[['mjmatches',true]])
  await h.act('selectMatch','other')
  assert.equal(h.routes[1],'/mahjong/pages/history/history?id=other')
  assert.equal(h.seen('enterCode').children.join(''),'输入回放码')
  await h.use('enterCode')
  assert.equal(h.page.data.codeDialog,'enter')
  await h.use('closeCode')
  assert.ok(h.seen('favorite','other'))
  assert.ok(!h.seen('copyScores'))
})

test('筛选只剩一局时按全场选局，仍可单看筛选明细，能选对真实局号',options,async()=>{
  const h=await list([hand('match',2),hand('match',1,{humansOnly:false})])
  await h.use('toggleFilters')
  await h.use('selectTableType',{match:{'data-type':'human'}})
  assert.equal(h.page.data.items[0].round,1)
  assert.match(h.seen('quickReplay')?.children.join('')||'',/选局回放/)
  await h.use('quickReplay')
  assert.deepEqual(h.routes,[])
  assert.deepEqual(Array.from(h.page.data.expandedRounds,x=>x.round),[2,1])
  assert.ok(h.seen('fullMatch','match'))
  await h.use('replay',{match:{'data-round':1}})
  assert.equal(h.routes[0],'/mahjong/pages/table/table?id=match&replay=1')
  await h.use('quickReplay')
  assert.equal(h.page.data.expandedId,'')
  await h.use('selectMatch')
  assert.deepEqual(Array.from(h.page.data.expandedRounds,x=>x.round),[2])
  await h.use('quickReplay')
  await h.use('replay',{match:{'data-round':2}})
  assert.equal(h.routes[1],'/mahjong/pages/table/table?id=match&replay=2')
})

test('缺局、重复、身份不明、无权限及只有摘要时保留明细，不显示快捷回放',options,async()=>{
  const one=hand('a',1),unknown=hand('a',1)
  unknown.participants[3].key='seat:a:3'
  for(const [rows,flags] of [
    [[hand('a',2)]],[[one,one]],[[unknown]],[[hand('a',1,{participants:undefined})]],
    [[one],{byRound:false}],[[one],{partial:true}],[[one],{canReplay:false}],
    [[hand('a',2),hand('a',1,{replayable:false})]]
  ]){
    const h=await list(rows,flags)
    assert.ok(!h.seen('quickReplay'))
    assert.match(JSON.stringify(h.seen('selectMatch').children),/明细/)
    await h.use('selectMatch')
    assert.equal(h.routes[0],'/mahjong/pages/history/history?id=a')
  }
})

test('合并入口跟随可选完整场次数，在勾选、刷新、空及失败时不留旧回放动作',options,async()=>{
  const h=await list([hand('a',1),hand('b',1,{finished:historyNow-86400000}),hand('partial',2)])
  await h.use('startCombine')
  assert.ok(!h.seen('quickReplay'))
  await h.use('cancelCombine')
  await h.use('selectRange',{match:{'data-range':'today'}})
  assert.equal(h.page.data.items.length,2)
  assert.ok(!h.seen('startCombine'))
  h.page.startCombine()
  assert.equal(h.page.data.picking,false)
  await h.use('selectRange',{match:{'data-range':'month'}})
  assert.ok(h.seen('startCombine'))
  let reject
  h.api.call=()=>new Promise((_,fail)=>{reject=fail})
  const pending=h.page.load()
  assert.ok(!h.seen('quickReplay') && !h.seen('startCombine'))
  reject(new Error('尚未取得战绩'))
  await pending
  assert.ok(!h.seen('quickReplay') && !h.seen('startCombine') && h.seen('load'))
  h.api.call=async()=>({historyNow,byRound:true,items:[]})
  await h.use('load')
  assert.ok(!h.seen('quickReplay') && !h.seen('startCombine'))
  assert.ok(h.seen('enterCode'))
  assert.deepEqual(h.routes,[])
})

test('明确禁止回放的记录在筛选后仍只引导到明细，残缺记录不参与合并',options,async()=>{
  const h=await list([hand('a',1,{replayAvailable:false}),hand('b',1,{partial:true})])
  await h.use('selectRange',{match:{'data-range':'today'}})
  assert.ok(!h.seen('quickReplay') && !h.seen('startCombine'))
  await h.act('selectMatch','a')
  assert.equal(h.routes[0],'/mahjong/pages/history/history?id=a')
  assert.ok(!h.seen('replay'))
})

test('连续点回放只打开一次，跳转失败有提示且可以重试',options,async()=>{
  const routes=[],notices=[]
  const h=mounted('history',{call:async()=>({historyNow,byRound:true,items:[hand('m',1)]})},
    {navigateTo:o=>routes.push(o),showToast:o=>notices.push(o.title)})
  await h.page.onLoad({})
  await h.use('quickReplay')
  await h.use('quickReplay')
  assert.equal(routes.length,1)
  routes[0].fail()
  routes[0].complete()
  assert.match(notices[0],/未能打开回放/)
  await h.use('quickReplay')
  assert.equal(routes.length,2)
  assert.equal(routes[1].url,routes[0].url)
})

test('缺场次号、缺时间、空座位只影响所属一场，残余局不获得单局入口或合并资格',options,async()=>{
  const noSeat=hand('noseat',1)
  noSeat.participants[2]=null
  const h=await list([hand('good',1),hand(undefined,1),null,noSeat,hand('undated',1,{finished:undefined}),
    hand('broken',2,{finished:null}),hand('broken',1)])
  assert.equal(h.page.data.error,'')
  assert.equal(h.page.data.items.length,4)
  assert.equal(h.page.data.available,1)
  assert.ok(!h.seen('startCombine'))
  h.page.selectMatch({currentTarget:{dataset:{}}})
  assert.deepEqual(h.routes,[])
  for(const id of ['noseat','undated','broken']){
    assert.ok(!h.seen('quickReplay',id))
    await h.act('selectMatch',id)
    assert.equal(h.routes.at(-1),'/mahjong/pages/history/history?id='+id)
  }
  assert.match(JSON.stringify(h.seen('selectMatch','undated').children),/时间不详/)
  await h.act('quickReplay','good')
  assert.equal(h.routes.at(-1),'/mahjong/pages/table/table?id=good&replay=1')
  await h.use('selectRange',{match:{'data-range':'today'}})
  assert.ok(!h.seen('selectMatch','undated') && !h.seen('selectMatch','broken'))
  assert.equal(h.page.data.available,1)
})

test('逐局按钮绑定原场次，切换场次、无效局号、收起或刷新后的旧事件均被忽略',options,async()=>{
  const h=await list(['a','b'].flatMap(id=>[hand(id,2),hand(id,1)]))
  await h.act('quickReplay','a')
  const action=h.seen('replay')
  const stale={currentTarget:{dataset:{id:action.attr['data-id'],round:action.attr['data-round']}}}
  assert.equal(stale.currentTarget.dataset.id,'a')
  await h.act('quickReplay','b')
  h.page.replay(stale)
  h.page.replay({currentTarget:{dataset:{round:2}}})
  h.page.replay({currentTarget:{dataset:{id:'b',round:3}}})
  assert.deepEqual(h.routes,[])
  await h.use('replay',{match:{'data-id':'b','data-round':2}})
  assert.deepEqual(h.routes,['/mahjong/pages/table/table?id=b&replay=2'])
  await h.act('quickReplay','b')
  h.page.replay({currentTarget:{dataset:{id:'b',round:2}}})
  await h.act('quickReplay','a')
  let reject
  h.api.call=()=>new Promise((_,fail)=>{reject=fail})
  const pending=h.page.load()
  h.page.replay(stale)
  reject(Error('战绩读取失败'))
  await pending
  h.page.replay(stale)
  assert.equal(h.routes.length,1)
})

test('跨北京时间午夜后的逐局点击先刷新，在过期场次上不跳转',options,async()=>{
  const day=86400000
  const h=await list([hand('old',2,{finished:historyNow-29*day}),hand('old',1,{finished:historyNow-29*day-1})])
  await h.use('quickReplay')
  h.page.now=()=>historyNow+day
  await h.use('replay',{match:{'data-round':1}})
  assert.deepEqual(h.routes,[])
  assert.deepEqual(h.calls,[['mjmatches',true],['mjmatches',true]])
  assert.equal(h.page.data.items.length,0)
})

test('列表或局记录明确未加载完整时只保留明细，下一局进行中不影响已结算局',options,async()=>{
  for(const flag of [{hasMore:true},{complete:false}]){
    for(const global of [true,false]){
      const h=await list([hand('a',1,global?{}:flag),hand('b',1)],global?flag:{})
      assert.ok(!h.seen('quickReplay','a'))
      assert.ok(!h.seen('startCombine'))
      h.page.quickReplay({currentTarget:{dataset:{id:'a'}}})
      await h.use('selectRange',{match:{'data-range':'today'}})
      await h.act('selectMatch','a')
      assert.deepEqual(h.routes,['/mahjong/pages/history/history?id=a'])
      if(!global) assert.ok(h.seen('quickReplay','b'))
    }
  }
  const h=await list([hand('a',1,{matchFinished:false,roundLimit:8})])
  await h.act('quickReplay','a')
  assert.deepEqual(h.routes,['/mahjong/pages/table/table?id=a&replay=1'])
})

const tap=round=>({currentTarget:{dataset:{id:'a',round}}})
async function detail(items,flags={}){
  const routes=[],codes=[]
  const api={call:async(action,args)=>{
    if(action==='mjmatches') return {items:[]}
    if(action==='mjreplaycode'){
      codes.push({...args})
      return {code:'1234567890ABCDEF',expires:historyNow+60000}
    }
    return {historyNow,items,...flags}
  }}
  const ui=mounted('history',api,{navigateTo:o=>{routes.push(o.url);o.complete?.()}})
  await ui.page.onLoad({id:'a'})
  const seen=(handler,round)=>ui.find(ui.draw(),'bindtap',handler,{'data-round':round})
  return {...ui,api,routes,codes,seen}
}

test('明细按整场及逐局标记保留战绩，拒绝回放、分享及迟到的生成回放码操作',options,async()=>{
  const first={...hand('a',1),delta:10}
  for(const flag of [{replayAvailable:false},{canReplay:false},{replayable:false},{partial:true},{hasMore:true},{complete:false}]){
    for(const global of [true,false]){
      const h=await detail([global?first:{...first,...flag}],global?flag:{})
      assert.equal(h.page.data.error,'')
      assert.equal(h.page.data.items[0].amount,'+10 分')
      assert.ok(!h.seen('replay',1) && !h.seen('shareRound',1))
      const row=JSON.stringify(h.find(h.draw(),'class','entry hand-entry'))
      assert.match(row,/自摸.*\+10 分.*暂无回放/)
      h.page.replay(tap(1))
      h.page.shareRound(tap(1))
      assert.equal(h.page.data.codeDialog,'')
      await h.page.createCode()
      assert.deepEqual(h.routes,[])
      assert.deepEqual(h.codes,[])
    }
  }
})

test('个别局拒绝时其他已结算局仍可回放和分享，刷新后失效的分享不得生成回放码',options,async()=>{
  const rows=[{...hand('a',1),delta:10,canReplay:false},{...hand('a',2),delta:10,total:20}]
  const h=await detail(rows)
  assert.ok(!h.seen('replay',1) && !h.seen('shareRound',1))
  await h.use('replay',{match:{'data-round':2}})
  assert.deepEqual(h.routes,['/mahjong/pages/table/table?id=a&replay=2'])
  await h.use('shareRound',{match:{'data-round':2}})
  h.page.shareRound(tap(1))
  assert.equal(h.page.data.shareRoundNo,2)
  assert.deepEqual(h.codes,[])
  await h.use('createCode')
  assert.deepEqual(h.codes,[{id:'a',round:2,revoke:false}])
  await h.use('closeCode')
  await h.use('shareRound',{match:{'data-round':2}})
  rows[1].replayAvailable=false
  const pending=h.page.load()
  await h.page.createCode()
  await pending
  assert.equal(h.page.data.codeDialog,'')
  await h.page.createCode()
  assert.equal(h.codes.length,1)
})

test('分享按原场次和日期复核，跨日生成前先重读，过期局不发码',options,async()=>{
  const day=86400000
  const h=await detail([{...hand('a',1),finished:historyNow-29*day,delta:10}])
  h.page.shareRound({currentTarget:{dataset:{id:'other',round:1}}})
  h.page.shareRound(tap(2))
  assert.equal(h.page.data.codeDialog,'')
  await h.use('shareRound')
  h.page.now=()=>historyNow+day
  await h.use('createCode')
  assert.equal(h.page.data.items.length,0)
  assert.equal(h.page.data.codeDialog,'')
  assert.deepEqual(h.codes,[])
})
