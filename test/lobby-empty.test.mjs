import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'

test('大厅仅在确认空场后收起选房区，轮询变化不影响组桌和练习', {skip:!existsSync(compiler)}, async t=>{
  let response={tables:{}}
  const urls=[]
  const {page,draw,find,use}=mounted('lobby',{call:async action=>{
    assert.equal(action,'mjcurrent')
    if(response instanceof Error)throw response
    return response
  }},{navigateTo:o=>{urls.push(o.url);o.complete?.()}})
  t.after(()=>page.onHide())
  page.active=true
  const button=name=>find(draw(),'bindtap',name)
  const empty=()=>{
    for(const name of ['selectRoom','join','watch'])assert.ok(!button(name),name+' 应收起')
    for(const name of ['create','openPractice'])assert.ok(!button(name).attr.disabled)
    assert.match(JSON.stringify(draw()),/暂时没有可加入的房间/)
  }
  assert.match(JSON.stringify(draw()),/正在读取房间/)
  await page.refresh()
  empty()
  await use('create')
  assert.deepEqual(urls,['/mahjong/pages/setup/setup'])
  await use('openPractice')
  response={tables:{8:{state:'playing',key:'first'}}}
  await page.refresh()
  assert.ok(button('submitChoice'))
  await use('closeChoice')
  await use('selectRoom',{match:{'data-number':'8'}})
  assert.ok(!button('watch').attr.disabled)
  assert.ok(button('join').attr.disabled)
  response={tables:{}}
  await page.refresh()
  empty()
  assert.equal(page.data.number,'')
  for (response of [{},{tables:null},{tables:[]}]) {
    await page.refresh()
    assert.match(JSON.stringify(draw()),/暂时无法读取房间/)
    assert.ok(button('selectRoom').attr.disabled)
  }
  response={tables:{}}
  await page.refresh()
  empty()
  response=new Error('网络异常')
  await page.refresh()
  assert.match(JSON.stringify(draw()),/暂时无法读取房间/)
  assert.ok(button('selectRoom').attr.disabled)
  response={tables:{}}
  await page.refresh()
  empty()
  response={tables:{8:{state:'ended',key:'second'}}}
  await page.refresh()
  assert.match(JSON.stringify(draw()),/已结束/)
  assert.ok(button('join').attr.disabled && button('watch').attr.disabled)
})

test('大厅从旧桌返回时，列表到达前只显示读取中，不能沿用之前的空场', {skip:!existsSync(compiler)}, async t=>{
  let resolve
  const {page,draw,find,use}=mounted('lobby',{call:action=>{
    assert.equal(action,'mjcurrent')
    return new Promise(done=>{resolve=done})
  }},{})
  t.after(()=>page.onHide())
  page.updateTables({})
  assert.match(JSON.stringify(draw()),/暂时没有可加入的房间/)
  page.setData({room:{id:'old-table',number:'2',started:true}})
  assert.match(JSON.stringify(draw()),/可重连/)
  page.onHide()
  page.onShow()
  const loading=JSON.stringify(draw())
  assert.match(loading,/正在读取房间/)
  assert.doesNotMatch(loading,/可重连|暂时没有可加入的房间|选择房间号/)
  assert.ok(!find(draw(),'bindtap','selectRoom'))
  resolve({tables:{2:{state:'open',key:'new-table'}}})
  await new Promise(setImmediate)
  assert.match(JSON.stringify(draw()),/选择房间号/)
  assert.equal(page.data.number,'')
  await use('selectRoom',{match:{'data-number':'2'}})
  assert.ok(!find(draw(),'bindtap','join').attr.disabled)
})
