import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import vm from 'node:vm'
import {compiler,mini,mounted} from './wechat-page.mjs'

const file=new URL('hall/pages/lobby/lobby.js',mini)
const board={startsAt:Date.UTC(2026,11,25,10),endsAt:Date.UTC(2026,11,27,10),open:true,total:72,target:24,played:16}
function lobby(t,{restoreCups=false}={}) {
  const account={profile:{id:'p',token:'local'}},requests=[],calls=[],timers=new Map()
  const api={call:async action=>{calls.push(action);return {tables:{3:{key:'a',state:'open'}}}}}
  let page,now=board.startsAt+3600000
  vm.runInNewContext(readFileSync(file,'utf8'),{
    Page:p=>{page=p},getApp:()=>({account}),Date:{now:()=>now,parse:Date.parse},
    require:path=>path==='../../room'?api:createRequire(file)(path),
    wx:{request:o=>requests.push(o)},
    setTimeout(fn,delay){timers.set(fn,now+delay);return fn},clearTimeout:fn=>timers.delete(fn)
  })
  page.setData=patch=>Object.assign(page.data,patch)
  if(restoreCups)page.setData({contestEntries:{weekend:true,king:true}})
  t.after(()=>page.onUnload())
  async function show() {page.onShow();await new Promise(setImmediate)}
  function advance(time) {
    now=time
    for(const [fn,at] of [...timers])if(at<=now){timers.delete(fn);fn()}
  }
  return {page,account,calls,requests,show,advance}
}

test('大厅不等周末进度，沿用已有会话，只展示本场未完的局数',async t=>{
  const {page,calls,requests,show}=lobby(t,{restoreCups:true})
  await show()
  assert.ok(page.data.loaded && page.data.tables[3])
  assert.ok(!page.data.weekendLeft)
  assert.equal(requests.length,1)
  const read=requests[0]
  assert.equal(read.url,createRequire(file)('../../../config').api+'mjweekend')
  assert.equal(read.header['X-Demo-Session'],'local')
  await page.refresh()
  assert.equal(requests.length,1)
  assert.deepEqual(calls,['mjcurrent','mjcurrent'])
  read.success({statusCode:200,data:board})
  assert.equal(page.data.weekendLeft,8)
  page.onHide()
  await show()
  assert.ok(!page.data.weekendLeft)
  requests[1].success({statusCode:401,data:board})
  assert.ok(!page.data.weekendLeft && !page.data.error)
  assert.equal(requests.length,2)
})

test('周末续局不跨页面、账号或截止时间，不用空值、过期或错误进度',async t=>{
  const {page,account,requests,show,advance}=lobby(t,{restoreCups:true})
  await show()
  page.onHide()
  await show()
  requests[1].success({statusCode:200,data:{...board,played:20}})
  requests[0].success({statusCode:200,data:board})
  assert.equal(page.data.weekendLeft,4)
  for(const patch of [{open:false},{played:null},{target:undefined},{total:16},{played:24},{played:1},{played:1.5},
    {endsAt:board.startsAt},{startsAt:board.endsAt},null]) {
    page.onHide()
    await show()
    requests.at(-1).success({statusCode:200,data:patch && {...board,...patch}})
    assert.ok(!page.data.weekendLeft)
  }
  page.onHide()
  await show()
  account.profile={id:'other',token:'other'}
  requests.at(-1).success({statusCode:200,data:board})
  assert.ok(!page.data.weekendLeft)
  page.onHide()
  advance(board.endsAt-500)
  await show()
  requests.at(-1).success({statusCode:200,data:board})
  assert.equal(page.data.weekendLeft,8)
  advance(board.endsAt)
  assert.ok(!page.data.weekendLeft)
  page.onHide()
  advance(board.startsAt-1000)
  await show()
  assert.equal(page.data.announceWeekend,true)
  assert.ok(!page.data.weekendLeft)
})

test('手机时钟偏慢时按回包中的服务器时间提早收起已过期的续局提示',async t=>{
  const {page,requests,show,advance}=lobby(t,{restoreCups:true})
  advance(board.endsAt-11000)
  await show()
  advance(board.endsAt-9000)
  requests.at(-1).success({statusCode:200,data:board,header:{Date:new Date(board.endsAt-1000).toUTCString()}})
  assert.equal(page.data.weekendLeft,0)
  page.onHide()
  advance(board.endsAt-8000)
  await show()
  requests.at(-1).success({statusCode:200,data:board,header:{date:new Date(board.endsAt-3000).toUTCString()}})
  assert.equal(page.data.weekendLeft,8)
  advance(board.endsAt-5000)
  assert.equal(page.data.weekendLeft,0)
})

test('两项赛事恢复展示时仍先到详情，预告、续局和未确认时文案分开',{skip:!existsSync(compiler)},()=>{
  const {page,draw,find}=mounted('lobby',{}, {})
  page.setData({contestEntries:{weekend:true,king:true}})
  const card=key=>find(draw(),'class',key+'-link')
  const label=node=>typeof node==='string'?node:node.children.map(label).join('')
  assert.equal(card('peak').attr.url,'/mahjong/pages/peak/peak')
  assert.equal(card('king').attr.url,'/pages/king/king')
  assert.equal(card('weekend').attr.url,'/mahjong/pages/weekend/weekend')
  assert.equal(label(card('weekend')),'周末挑战赛赛程与排行')
  page.setData({weekendLeft:8})
  assert.equal(label(card('weekend')),'周末挑战赛继续 · 还剩 8 局')
  page.setData({announceWeekend:true,weekendLeft:0})
  assert.equal(label(card('weekend')),'周末挑战赛周五 18:00')
})

test('无会话不请求赛事，断线后迟到的成功响应和同一对象上的换号不覆盖大厅',async t=>{
  const {page,account,requests,show}=lobby(t,{restoreCups:true})
  account.profile=null
  await show()
  assert.equal(requests.length,0)
  assert.ok(page.data.loaded && !page.data.error && !page.data.weekendLeft)
  account.profile={id:'p',token:'local'}
  await page.refresh()
  assert.equal(requests.length,1)
  requests[0].fail({errMsg:'request:fail timeout'})
  requests[0].success({statusCode:200,data:board})
  assert.ok(!page.data.weekendLeft && !page.data.error)
  page.onHide()
  await show()
  Object.assign(account.profile,{id:'p2',token:'local2'})
  requests[1].success({statusCode:200,data:board})
  assert.ok(!page.data.weekendLeft)
  await page.refresh()
  assert.equal(requests[2].header['X-Demo-Session'],'local2')
  requests[2].success({statusCode:200,data:{...board,target:16,played:0}})
  assert.equal(page.data.weekendLeft,16)
  account.profile=null
  await page.refresh()
  assert.ok(!page.data.weekendLeft && !page.data.error)
  assert.equal(requests.length,3)
})

test('隐藏赛事后，大厅只读房间，跨预告、开赛和换号都不请求周末进度',async t=>{
  const {page,account,calls,requests,show,advance}=lobby(t)
  advance(board.startsAt-1000)
  await show()
  assert.ok(page.data.loaded && page.data.tables[3] && !page.data.announceWeekend)
  page.onHide()
  advance(board.startsAt+60000)
  await show()
  await page.refresh()
  account.profile={id:'other',token:'other'}
  await page.refresh()
  assert.deepEqual(calls,['mjcurrent','mjcurrent','mjcurrent','mjcurrent'])
  assert.deepEqual(requests,[])
  assert.ok(page.data.loaded && !page.data.weekendLeft && !page.data.error)
})

test('大厅的麻将赛事只留巅峰单排，旧预告和续局数据不能带回入口',{skip:!existsSync(compiler)},()=>{
  const {page,draw,find}=mounted('lobby',{}, {})
  for (const state of [{},{loaded:true,vacant:true,announceWeekend:true},{weekendLeft:8,room:{number:2}},{loaded:true,error:'连接不稳'}]){
    page.setData({announceWeekend:false,weekendLeft:0,room:null,...state})
    const tree=draw()
    assert.equal(find(tree,'class','peak-link').attr.url,'/mahjong/pages/peak/peak')
    assert.equal(find(tree,'class','poker-link').attr.url,'/poker/index')
    assert.ok(find(tree,'url','/pages/profile/profile'))
    assert.doesNotMatch(JSON.stringify(tree),/周末挑战赛|王者锦标赛|weekend-link|king-link|weekend\/weekend|king\/king/)
  }
})

test('个人资料有以往王者战绩也不露出报名入口，编辑和分享统计正常',{skip:!existsSync(compiler)},async()=>{
  for(const king of [null,{games:5,crowns:2,silver:1,bronze:0,best:1}]){
    const api={call:async op=>{
      assert.equal(op,'myprofile')
      return {name:'牌友',avatar:'',gender:'private',king}
    }}
    const {page,draw,find}=mounted('profile',api,{})
    await page.onLoad()
    assert.ok(page.data.loaded && !page.data.error)
    assert.equal(page.data.name,'牌友')
    const tree=draw()
    assert.doesNotMatch(JSON.stringify(tree),/王者锦标赛|king\/king|获奖率/)
    assert.ok(find(tree,'bindtap','save'))
    assert.ok(find(tree,'bindchange','toggleUsage'))
  }
})
