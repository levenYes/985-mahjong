import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import {localTable} from './local-room.mjs'

const skip=!existsSync(compiler)
const targets=[{id:'a',name:'甲',seat:0},{id:'b',name:'乙',seat:1}]
const initial={id:'desk',number:'3',targets,status:'none'}
const timeout=()=>Object.assign(Error('超时'),{connection:'timeout'})
const pending={status:'pending',request:'ticket'}
const tick=()=>new Promise(setImmediate)

function watch(t,call) {
  const calls=[],routes=[]
  const ui=mounted('watch',{call:(action,body)=>{calls.push([action,{...body}]);return call(action,body)}},
    {navigateBack:()=>routes.push('back'),redirectTo:o=>routes.push(o.url)})
  const {page,draw,find,use}=ui
  page.onLoad({number:'3',tableKey:'original'})
  page.active=true
  t.after(()=>page.onHide())
  const choose=id=>use('choose',{match:{'data-id':id}})
  const button=(name,id)=>find(draw(),'bindtap',name,id?{'data-id':id}:{})
  return {...ui,calls,routes,choose,button}
}

test('提交、查找及待批时冻结申请对象，离开前的迟到读取不能恢复旧授权',{skip},async t=>{
  const reply=Promise.withResolvers(),old=Promise.withResolvers(),current=Promise.withResolvers()
  const reads=[initial,old.promise,current.promise]
  const {page,use,button,choose,calls,routes}=watch(t,a=>a==='mjwatchfind'?reads.shift():reply.promise)
  await page.refresh()
  await choose('a')
  const sending=use('request')
  assert.ok(button('choose','b').attr.disabled)
  await choose('b')
  await page.request()
  reply.resolve(pending)
  await sending
  await choose('b')
  await page.request()
  assert.equal(page.data.target,'a')
  assert.equal(page.data.status,'pending')
  assert.deepEqual(calls.filter(([a])=>a==='mjwatchask'),[['mjwatchask',{id:'desk',target:'a'}]])
  const reading=page.refresh()
  page.onHide();page.onShow()
  current.resolve({...initial,status:'denied',target:'a',request:'ticket'})
  await tick()
  old.resolve({...initial,status:'active',target:'a',request:'ticket'})
  await reading
  assert.equal(page.data.status,'denied')
  assert.deepEqual(routes,[])
})

for(const phase of ['before','after'])test('观战申请'+(phase==='before'?'未送达':'已送达但回包丢失')+'只查原桌，不自动重发',{skip},async t=>{
  const h=await localTable(t),host=h.device(),viewer=h.device()
  await Promise.all([host.boot(),viewer.boot()])
  const {room:{id,number}}=await host.page.call('mjcreate',{})
  const {tables}=await viewer.page.call('mjcurrent',{includeTables:true})
  const {page,use,button,choose,calls,routes}=watch(t,(a,b)=>viewer.page.call(a,b))
  page.onLoad({number,tableKey:tables[number].key})
  await page.refresh()
  const target=page.data.targets[0].id
  await choose(target)
  viewer.fail('mjwatchask',phase)
  await use('request')
  assert.deepEqual(calls.slice(1),[['mjwatchask',{id,target}],['mjwatchfind',{id}]])
  const requests=async()=>(await host.page.call('mjwatchlist',{id})).pending
  const actual=await requests()
  if(phase==='before'){
    assert.equal(actual.length,0)
    assert.equal(page.data.status,'none')
    assert.ok(button('request').attr.disabled)
    assert.match(page.data.message,/未查到/)
    await page.request()
  }else{
    assert.equal(actual.length,1)
    assert.equal(page.data.status,'pending')
    assert.equal(page.pendingRequest,actual[0].request)
    assert.equal(page.data.target,target)
    assert.ok(!button('request'))
    await page.request()
  }
  await page.back()
  page.onUnload()
  assert.deepEqual(routes,['back'])
  assert.deepEqual(calls.filter(([a])=>a==='mjwatchstop'),phase==='after'?[['mjwatchstop',{id,request:actual[0].request}]]:[])
  assert.equal((await requests()).length,0)
  assert.equal(viewer.requests.filter(a=>a==='mjwatchask').length,1)
})

test('申请回包丢失后查找也失败，只保留手动查询，拒绝后不重发',{skip},async t=>{
  let reads=0
  const {page,choose,button,calls,use}=watch(t,async a=>{
    if(a==='mjwatchask')throw timeout()
    if(++reads===1)return initial
    if(reads===2)throw timeout()
    return {...initial,status:'denied',target:'a',request:'ticket'}
  })
  await page.refresh()
  await choose('a')
  await use('request')
  assert.ok(button('refresh')&&!button('request'))
  assert.match(page.data.message,/申请/)
  await page.request()
  await use('refresh')
  assert.match(page.data.message,/婉拒/)
  assert.equal(page.data.target,'')
  await page.request()
  assert.deepEqual(calls.map(([a])=>a),['mjwatchfind','mjwatchask','mjwatchfind','mjwatchfind'])
})

test('旧名单在权限变化或微信账号切换后失效，重新查人后须重新选人',{skip},async t=>{
  for(const kind of ['403','switch']){
    const failure=kind==='403'?Object.assign(Error('本场牌手不能观战本桌'),{status:403}):Error('微信账号已切换，请重新打开小程序。')
    let fail=false
    const {page,button,choose,calls,use}=watch(t,async()=>{if(fail)throw failure;return initial})
    await page.refresh()
    await choose('a')
    fail=true
    if(kind==='403')await page.refresh()
    else await use('request')
    assert.equal(page.data.target,'')
    assert.equal(page.data.targets.length,0)
    assert.ok(!button('request')&&button('refresh'))
    assert.equal(page.data.message,failure.message)
    await page.request()
    fail=false
    await use('refresh')
    assert.ok(button('request').attr.disabled)
    assert.deepEqual(calls.map(([a])=>a),['mjwatchfind',kind==='403'?'mjwatchfind':'mjwatchask','mjwatchfind'])
  }
})

test('丢包后仅从同桌同对象的明确授权进入，回包身份不符不能进入或撤回',{skip},async t=>{
  for(const patch of [{},{target:'b'},{id:'other'},{status:'pending',request:''},{status:'pending',request:' '}]){
    let reads=0
    const {page,choose,use,calls,routes}=watch(t,async a=>{
      if(a==='mjwatchask')throw timeout()
      return ++reads===1?initial:{...initial,status:'active',target:'a',request:'ticket',...patch}
    })
    await page.refresh()
    await choose('a')
    await use('request')
    page.onUnload()
    assert.deepEqual(routes,Object.keys(patch).length?[]:['/mahjong/pages/table/table?id=desk&watch=1&request=ticket'])
    assert.deepEqual(calls.map(([a])=>a),['mjwatchfind','mjwatchask','mjwatchfind'])
  }
})

test('回包不明的查询尚在途中，等确认申请编号再返回和撤回',{skip},async t=>{
  const result=Promise.withResolvers()
  let reads=0
  const {page,choose,use,button,calls,routes}=watch(t,async a=>{
    if(a==='mjwatchask')throw timeout()
    if(a==='mjwatchstop')return {status:'left'}
    return ++reads===1?initial:result.promise
  })
  await page.refresh()
  await choose('a')
  const applying=use('request')
  await tick()
  assert.ok(button('back').attr.disabled)
  assert.ok(!button('request'))
  await page.back()
  assert.deepEqual(routes,[])
  result.resolve({...initial,...pending,target:'a'})
  await applying
  await page.back()
  page.onUnload()
  assert.deepEqual(routes,['back'])
  assert.deepEqual(calls.filter(([a])=>a==='mjwatchstop'),[['mjwatchstop',{id:'desk',request:'ticket'}]])
})

test('申请写回包跨越前后台后先查现状，已退出时仅清理确认待批的原申请',{skip},async t=>{
  for(const leaving of [false,true]){
    const result=Promise.withResolvers()
    let reads=0
    const {page,choose,use,calls,routes}=watch(t,async a=>{
      if(a==='mjwatchask')return result.promise
      if(a==='mjwatchstop')return {status:'left'}
      return ++reads===1?initial:{...initial,status:'revoked',target:'a',request:'ticket'}
    })
    await page.refresh()
    await choose('a')
    const applying=use('request')
    page.onHide()
    if(leaving)page.onUnload()
    else page.onShow()
    result.resolve(leaving?pending:{...pending,status:'active'})
    await applying
    assert.deepEqual(routes,[])
    assert.deepEqual(calls.slice(2),leaving?[['mjwatchstop',{id:'desk',request:'ticket'}]]:[['mjwatchfind',{id:'desk'}]])
    if(!leaving)assert.equal(page.data.status,'revoked')
  }
})

for (const phase of ['before','after']) test('牌友同意时撤回'+(phase==='before'?'未送达，手动再撤回后能入座':'已送达但丢包，确认已撤回')+'，不进入观战',{skip},async t=>{
  const h=await localTable(t),host=h.device(),viewer=h.device()
  await Promise.all([host.boot(),viewer.boot()])
  const {room:{id,number}}=await host.page.call('mjcreate',{})
  const {page,choose,use,button,calls,routes}=watch(t,(a,b)=>viewer.page.call(a,b))
  page.onLoad({id})
  await page.refresh()
  const target=page.data.targets[0].id
  await choose(target)
  await use('request')
  const request=page.pendingRequest
  await host.page.call('mjwatchdecide',{id,request,decision:'allow'})
  viewer.fail('mjwatchstop',phase)
  await use('back')
  assert.deepEqual(calls.slice(2),[['mjwatchstop',{id,request}],['mjwatchfind',{id}]])
  assert.deepEqual(routes,[])
  assert.ok(!button('request'))
  await page.request()
  if(phase==='before'){
    assert.match(page.data.message,/已同意/)
    assert.match(page.data.message,/撤回/)
    assert.match(button('back').children.join(''),/再次撤回/)
    assert.equal((await host.page.call('mjwatchlist',{id})).viewers[0].request,request)
    await use('back')
  }else{
    assert.match(page.data.message,/已撤回/)
    assert.match(button('back').children.join(''),/返回大厅/)
    await use('back')
  }
  page.onUnload()
  assert.deepEqual(routes,['back'])
  assert.deepEqual(calls.slice(4),phase==='before'?[['mjwatchstop',{id,request}]]:[])
  assert.equal((await host.page.call('mjwatchlist',{id})).viewers.length,0)
  assert.equal((await viewer.page.call('mjjoin',{number})).room.id,id)
})

test('撤回跨前后台，旧轮询迟到、再次查询和卸载都不会自动进入或重发',{skip},async t=>{
  const stop=Promise.withResolvers(),old=Promise.withResolvers()
  const ticket={...initial,...pending,target:'a'}
  const reads=[ticket,old.promise,ticket,{...ticket,status:'active'}]
  const {page,use,calls,routes,button}=watch(t,a=>a==='mjwatchfind'?reads.shift():stop.promise)
  await page.refresh()
  const stale=page.refresh()
  const leaving=use('back')
  await page.back()
  page.onHide()
  stop.reject(timeout())
  await leaving
  assert.equal(calls.length,3)
  page.onShow()
  await tick()
  assert.match(page.data.message,/撤回/)
  assert.ok(!button('request'))
  old.resolve({...ticket,status:'active'})
  await stale
  assert.deepEqual(routes,[])
  page.onHide();page.onShow()
  await tick()
  assert.match(page.data.message,/已同意/)
  assert.ok(!button('request'))
  page.onUnload()
  assert.deepEqual(routes,[])
  assert.deepEqual(calls.map(([a])=>a),['mjwatchfind','mjwatchfind','mjwatchstop','mjwatchfind','mjwatchfind'])
})

test('撤回结果未知时只查原桌，另一桌、另一牌友、另一编号或缺编号都不能进入、撤回或报成功',{skip},async t=>{
  for(const patch of [{id:'next'},{number:'4'},{target:'b'},{request:'next'},{request:undefined},{status:'left',request:'next'}]){
    const ticket={...initial,...pending,target:'a'}
    let reads=0
    const {page,use,calls,routes,button}=watch(t,async a=>{
      if(a==='mjwatchstop'||++reads===2)throw timeout()
      return reads===1?ticket:{...ticket,status:'active',...patch}
    })
    await page.refresh()
    await use('back')
    assert.ok(button('refresh')&&!button('request'))
    assert.match(page.data.message,/撤回/)
    await use('refresh')
    assert.ok(button('refresh')&&!button('request'))
    assert.doesNotMatch(page.data.message,/已撤回|已退出/)
    await page.request()
    page.onUnload()
    assert.deepEqual(routes,[])
    assert.deepEqual(calls.slice(1),[['mjwatchstop',{id:'desk',request:'ticket'}],['mjwatchfind',{id:'desk'}],['mjwatchfind',{id:'desk'}]])
  }
})

test('主动观战立即获准时把原申请编号带入牌桌',{skip},async t=>{
  const {page,choose,use,routes}=watch(t,async a=>a==='mjwatchfind'?initial:{status:'active',request:'a/b&c'})
  await page.refresh()
  await choose('a')
  await use('request')
  assert.deepEqual(routes,['/mahjong/pages/table/table?id=desk&watch=1&request=a%2Fb%26c'])
})

test('获准回包跨前后台时，同桌同人另一张申请不能代替原申请进桌',{skip},async t=>{
  const reply=Promise.withResolvers()
  let reads=0
  const {page,choose,use,calls,routes}=watch(t,async a=>{
    if(a==='mjwatchask')return reply.promise
    return ++reads===1?initial:{...initial,target:'a',status:'active',request:'other'}
  })
  await page.refresh()
  await choose('a')
  const asking=use('request')
  page.onHide();page.onShow()
  reply.resolve({status:'active',request:'ticket'})
  await asking
  page.onUnload()
  assert.deepEqual(routes,[])
  assert.deepEqual(calls.map(([a])=>a),['mjwatchfind','mjwatchask','mjwatchfind'])
})
