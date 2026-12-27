import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'

const skip=!existsSync(compiler)
const text=node=>typeof node==='string'?node:(node?.children||[]).map(text).join('')

test('九格全可观战时先辨认局中和满员，选中同一桌后动作与桌况一起刷新',{skip},async t=>{
  const urls=[],calls=[]
  const {page,draw,find,use}=mounted('lobby',{call:async a=>calls.push(a)},{navigateTo:o=>urls.push(o.url)})
  t.after(()=>page.onHide())
  const tables=Object.fromEntries(Array.from('123456789',n=>[n,{key:'t'+n,state:n%2?'playing':'full'}]))
  page.updateTables(tables)
  const room=n=>find(draw(),'bindtap','selectRoom',{'data-number':n})
  const button=name=>find(draw(),'bindtap',name)
  for(const n of '123456789'){
    const cell=room(n),label=n%2?'局中':'满员'
    assert.equal(text(cell),n+label)
    assert.ok(cell.attr.ariaLabel.includes(label+'，可申请观战'))
    assert.ok(cell.attr.class.split(' ').includes('room-'+tables[n].state))
    assert.ok(find(cell,'class','room-mark').attr.ariaHidden)
  }
  await use('selectRoom',{match:{'data-number':'6'}})
  for (const [state,label,action] of [['full','满员','已满员'],['playing','局中','已开局'],['open','可加入','加入房间']]){
    page.updateTables({...tables,6:{key:'t6',state}})
    assert.equal(page.data.number,'6')
    assert.equal(text(room('6')),'6'+label)
    assert.match(room('6').attr.ariaLabel,/已选中/)
    assert.ok(text(draw()).includes('已选 6 号房 · '+label))
    assert.equal(text(button('join')).trim(),action)
    assert.equal(!!button('join').attr.disabled,state!=='open')
    assert.equal(text(button('watch')),'申请观战')
    assert.ok(!button('watch').attr.disabled)
    if(state!=='open')await use('join')
    await use('watch')
    assert.equal(urls.at(-1),'/mahjong/pages/watch/watch?number=6&tableKey=t6')
  }
  assert.equal(urls.length,3)
  assert.deepEqual(calls,[])
})

test('单桌摘要不完整时显示未知，撤销原选择并阻止加入和申请，其余房间仍能选择',{skip},async t=>{
  const calls=[],urls=[]
  const {page,draw,find,use}=mounted('lobby',{call:async a=>calls.push(a)},{navigateTo:o=>urls.push(o.url)})
  t.after(()=>page.onHide())
  const choose=n=>use('selectRoom',{match:{'data-number':n}})
  const other={state:'playing',key:'valid'}
  for (const invalid of [null,{state:'open'},{state:'full',key:''},{state:'playing',key:' '},{state:'new',key:'old'}]){
    page.updateTables({3:{state:'open',key:'old'}})
    await choose('3')
    page.updateTables({3:invalid,6:other})
    assert.equal(page.data.number,'')
    const cell=find(draw(),'bindtap','selectRoom',{'data-number':'3'})
    assert.equal(text(cell),'3未知')
    assert.ok(cell.attr.disabled)
    assert.ok(!find(cell,'class','room-mark'))
    await choose('3')
    await use('join')
    await use('watch')
    assert.equal(page.data.number,'')
    await choose('6')
    assert.equal(page.data.number,'6')
  }
  assert.deepEqual(calls,[])
  assert.deepEqual(urls,[])
})

test('带着已选房号返回大厅时等新列表，不能沿用离开前的入桌或观战入口',{skip},async t=>{
  const pending=Promise.withResolvers(),calls=[],urls=[]
  const {page,draw,find,use}=mounted('lobby',{call:a=>{calls.push(a);return pending.promise}},{navigateTo:o=>urls.push(o.url)})
  t.after(()=>page.onHide())
  page.updateTables({3:{state:'open',key:'old'}})
  await use('selectRoom',{match:{'data-number':'3'}})
  page.onHide()
  page.onShow()
  assert.ok(!find(draw(),'bindtap','watch') && !find(draw(),'bindtap','join'))
  page.watch()
  page.join()
  assert.deepEqual(calls,['mjcurrent'])
  assert.deepEqual(urls,[])
  pending.resolve({tables:{3:{state:'playing',key:'next'}}})
  await new Promise(setImmediate)
  assert.equal(page.data.number,'')
  assert.ok(find(draw(),'bindtap','watch').attr.disabled)
})

test('离开大厅前未选房号，返回时也不能从旧格子加入或申请，正常轮询期间仍可选择',{skip},async t=>{
  const pending=Promise.withResolvers(),calls=[],urls=[]
  const {page,draw,find}=mounted('lobby',{call:a=>{calls.push(a);return pending.promise}},{navigateTo:o=>urls.push(o.url)})
  t.after(()=>page.onHide())
  const pick=()=>page.selectRoom({currentTarget:{dataset:{number:'3'}}})
  page.updateTables({3:{state:'open',key:'old'}})
  page.onHide()
  page.onShow()
  assert.ok(!find(draw(),'bindtap','selectRoom'))
  pick();page.watch();page.join()
  assert.equal(page.data.number,'')
  assert.deepEqual(calls,['mjcurrent'])
  assert.deepEqual(urls,[])
  pending.resolve({tables:{3:{state:'playing',key:'fresh'}}})
  await new Promise(setImmediate)
  const reading=page.refresh()
  pick();page.watch()
  assert.deepEqual(urls,['/mahjong/pages/watch/watch?number=3&tableKey=fresh'])
  await reading
})
