import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'

const skip=!existsSync(compiler)
test('大厅教学与练习面板可取消，三个选项各自打开正确入口',{skip},async t=>{
  const calls=[],urls=[]
  const api={call:async(a,b)=>{calls.push([a,b]);return {room:{id:'test'}}}}
  const wx={navigateTo:o=>{urls.push(o.url);o.complete?.()}}
  for(const value of ['cancel','learn','cancelCount','985','sichuan']){
    const lobby=mounted('lobby',api,wx)
    t.after(()=>lobby.page.onHide())
    lobby.page.active=true
    lobby.page.setData({loaded:true})
    assert.ok(!lobby.find(lobby.draw(),'bindtap','submitChoice'))
    await lobby.use('openPractice')
    if(value==='cancel')await lobby.use('closeChoice')
    else {
      await lobby.use('submitChoice',{match:{'data-value':value==='cancelCount'?'985':value}})
      if (value!=='learn') {
        assert.deepEqual(Array.from(lobby.page.data.choiceCard.options,x=>x.value),[4,8,16,32])
        if (value==='cancelCount') await lobby.use('closeChoice')
        else await lobby.use('submitChoice',{match:{'data-value':value==='985'?8:32}})
      }
    }
    assert.ok(!lobby.page.data.choiceCard)
  }
  assert.deepEqual(urls,['/mahjong/pages/learn/learn','/mahjong/pages/table/table?id=test','/mahjong/pages/table/table?id=test'])
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[['mjsolo',{roundLimit:8}],['mjsolo',{variant:'sichuan',cap:5,roundLimit:32}]])
})

test('好友桌按玩法复用上次成功建房的选项，保留零码，取消和失败不覆盖',{skip},async()=>{
  const storage=new Map()
  const wx={getStorageSync:k=>storage.get(k),setStorageSync:(k,v)=>storage.set(k,structuredClone(v)),navigateBack(){}}
  let fail=false
  const open=()=>{
    const s=mounted('setup',{call:async(a,b)=>{
      assert.equal(a,'mjcreate')
      if(fail)throw Error('稍后重试')
      return {room:{id:'room',...b}}
    }},wx)
    s.page.getOpenerEventChannel=()=>({emit(){}})
    s.page.onLoad()
    return s
  }
  const variant=(s,v)=>s.use('chooseVariant',{match:{'data-variant':v}})
  const limit=(s,n)=>s.use('chooseRoundLimit',{match:{'data-limit':n}})
  let s=open()
  assert.equal(s.page.data.roundLimit,8)
  await limit(s,12); await s.use('openMaWheel')
  await s.use('changeMa',{event:'bindchange',value:[0]});await s.use('confirmMa')
  await s.use('confirmCreate')
  s=open()
  assert.deepEqual([s.page.data.blood,s.page.data.roundLimit,s.page.data.minDealerMa],[false,12,0])
  await variant(s,'sichuan');await limit(s,16);await s.use('chooseCap',{match:{'data-cap':7}})
  await s.use('confirmCreate')
  s=open()
  assert.deepEqual([s.page.data.blood,s.page.data.roundLimit,s.page.data.cap],[true,16,7])
  await variant(s,'985')
  assert.deepEqual([s.page.data.roundLimit,s.page.data.minDealerMa],[12,0])
  await limit(s,4);await s.use('cancel')
  s=open();await limit(s,32);fail=true;await s.use('confirmCreate')
  s=open();assert.equal(s.page.data.roundLimit,16);await variant(s,'985');assert.equal(s.page.data.roundLimit,12)
  const key=[...storage.keys()][0]
  storage.set(key,{variant:'sichuan',sichuan:{roundLimit:99,cap:4},'985':{minDealerMa:'0'}})
  s=open(); assert.deepEqual([s.page.data.roundLimit,s.page.data.cap,s.page.data.minDealerMa],[8,5,20])
})

test('启动发现未结束的麻将局时保留大厅，只有点回桌才进入', {skip}, async t=>{
  const urls=[]
  const room={id:'unfinished',number:'37'}
  const lobby=mounted('lobby',{call:async()=>({room})},{navigateTo:o=>{urls.push(o.url);o.complete?.()}})
  t.after(()=>lobby.page.onHide())
  lobby.page.active=true
  await lobby.page.refresh()
  assert.equal(lobby.page.data.room.number,'37')
  assert.deepEqual(urls,[])
  await lobby.use('enter')
  assert.deepEqual(urls,['/mahjong/pages/table/table?id=unfinished'])
})

test('大厅九个房号先单选可改选，确认后才入桌，观战复用所选房号',{skip},async t=>{
  const calls=[],urls=[]
  const lobby=mounted('lobby',{call:async(a,b)=>{calls.push([a,b.number,b.tableKey]);return {room:{id:'friend'}}}},
    {navigateTo:o=>urls.push(o.url)})
  const {page,use,find,draw}=lobby
  t.after(()=>page.onHide())
  page.active=true
  const tables=Object.fromEntries(Array.from('123456789',n=>[n,{key:'k'+n,state:'open'}]))
  page.setData({loaded:true,tables})
  assert.ok(find(draw(),'bindtap','join').attr.disabled)
  assert.ok(!find(draw(),'bindinput','input'))
  await use('join')
  await use('watch')
  for (const number of '123456789') {
    await use('selectRoom',{match:{'data-number':number}})
    assert.equal(page.data.number,number)
    assert.match(find(draw(),'bindtap','selectRoom',{'data-number':number}).attr.class,/selected/)
  }
  assert.deepEqual(calls,[])
  assert.deepEqual(urls,[])
  await use('watch')
  assert.deepEqual(urls,['/mahjong/pages/watch/watch?number=9&tableKey=k9'])
  await use('selectRoom',{match:{'data-number':'2'}})
  assert.ok(!find(draw(),'bindtap','join').attr.disabled)
  await use('join')
  assert.deepEqual(calls,[['mjjoin','2','k2']])
  assert.equal(urls.at(-1),'/mahjong/pages/table/table?id=friend')
})

test('大厅只放九宫格，空房不可选，满员和开局只观战，房号复用后必须重选',{skip},async t=>{
  let tables={'7':{key:'old',state:'open'}}
  const l=mounted('lobby',{call:async(a,b)=>{
    assert.equal(a,'mjcurrent')
    assert.equal(b.includeTables,true)
    return {room:null,tables}
  }},{})
  l.page.active=true
  t.after(()=>l.page.onHide())
  const button=handler=>l.find(l.draw(),'bindtap',handler)
  const pick=n=>l.use('selectRoom',{match:{'data-number':n}})
  await l.page.refresh()
  assert.ok(!button('toggleNumberMode'))
  assert.ok(!l.find(l.draw(),'bindinput','input'))
  assert.ok(l.find(l.draw(),'bindtap','selectRoom',{'data-number':'1'}).attr.disabled)
  await pick('1')
  assert.equal(l.page.data.number,'')
  await pick('7')
  assert.ok(!button('join').attr.disabled)
  for(const state of ['full','playing','ended']){
    tables={'7':{key:'old',state}}
    await l.page.refresh()
    assert.ok(button('join').attr.disabled)
    assert.equal(!!button('watch').attr.disabled,state==='ended')
    await l.use('join')
  }
  tables={'7':{key:'new',state:'open'}}
  await l.page.refresh()
  assert.equal(l.page.data.number,'')
  await pick('7')
  tables={}
  await l.page.refresh()
  assert.equal(l.page.data.number,'')
  assert.ok(!button('join') && !button('watch') && !button('selectRoom'))
})

test('大厅按状态标房号，结束房不能选，空场引导组桌，自己的房间可重连',{skip},async t=>{
  const urls=[],calls=[]
  let prepared=0
  const l=mounted('lobby',{prepare:()=>prepared++,call:async action=>calls.push(action)},
    {navigateTo:o=>{urls.push(o.url);o.complete?.()}})
  const {page,draw,find,use}=l
  t.after(()=>page.onHide())
  const text=node=>typeof node==='string'?node:(node.children||[]).map(text).join('')
  const button=(name,number)=>find(draw(),'bindtap',name,number?{'data-number':number}:{})
  const pick=number=>use('selectRoom',{match:{'data-number':number}})
  const ended={key:'c',state:'ended'}
  for (const tables of [{},{3:ended}]) {
    page.updateTables(tables)
    assert.match(text(draw()),tables[3]?/暂无可进房间，可和朋友组桌/:/暂时没有可加入的房间/)
    assert.doesNotMatch(text(draw()),/选择房间号/)
    assert.ok(!button('create').attr.disabled)
    if (tables[3]) assert.ok(button('join').attr.disabled && button('watch').attr.disabled)
    else assert.ok(!button('join') && !button('watch') && !button('selectRoom'))
  }
  page.setData({error:'无法打开开房设置'})
  assert.doesNotMatch(text(draw()),/暂时无法读取房间/)
  assert.match(text(draw()),/无法打开开房设置/)
  await use('create')
  assert.deepEqual(urls,['/mahjong/pages/setup/setup'])
  const tables={1:{key:'a',state:'open'},2:{key:'b',state:'full'},3:ended,4:{key:'d',state:'playing'}}
  page.updateTables(tables)
  assert.match(text(draw()),/选择房间号/)
  for (const [number,label,kind,disabled] of [
    ['1','可加入','occupied',false],['2','满员','watch-only',false],
    ['3','已结束','ended',true],['4','局中','watch-only',false],['5','空房','empty',true]
  ]) {
    const control=button('selectRoom',number)
    assert.ok(text(control).includes(label))
    assert.ok(control.attr.class.split(' ').includes(kind))
    assert.equal(!!control.attr.disabled,disabled)
  }
  await pick('1')
  await pick('3')
  await pick('5')
  assert.equal(page.data.number,'1')
  assert.equal(prepared,1)
  for (const number of ['2','4']) {
    await pick(number)
    assert.ok(button('join').attr.disabled && !button('watch').attr.disabled)
    await use('watch')
    assert.equal(urls.at(-1),'/mahjong/pages/watch/watch?number='+number+'&tableKey='+tables[number].key)
  }
  page.updateTables({...tables,4:{key:'d',state:'ended'}})
  assert.equal(page.data.number,'')
  assert.ok(button('join').attr.disabled && button('watch').attr.disabled)
  page.setData({number:'4'})
  await use('join')
  await use('watch')
  assert.equal(urls.length,3)
  assert.deepEqual(calls,[])
  page.setData({room:{id:'mine',number:'1',started:true}})
  assert.match(text(draw()),/可重连/)
  assert.ok(!button('selectRoom','1'))
  await use('enter')
  assert.equal(urls.at(-1),'/mahjong/pages/table/table?id=mine')
  page.setData({room:{id:'mine',number:'1',game:{matchFinished:true}}})
  assert.doesNotMatch(text(draw()),/可重连/)
  assert.equal(text(button('enter')),'查看本场成绩')
})

test('大厅房间列表读取失败不报空场，重试后按新列表指引组桌',{skip},async t=>{
  let failed=true
  const l=mounted('lobby',{call:async()=>{
    if (failed) throw Error('请求失败')
    return {room:null,tables:{}}
  }},{})
  const {page,draw}=l
  t.after(()=>page.onHide())
  page.active=true
  await page.refresh()
  assert.match(JSON.stringify(draw()),/暂时无法读取房间/)
  assert.doesNotMatch(JSON.stringify(draw()),/暂无可进房间|暂时没有可加入的房间/)
  failed=false
  await page.refresh()
  assert.match(JSON.stringify(draw()),/暂时没有可加入的房间/)
})

test('大厅断网后房号均显示未知且不可操作，组桌入口保留，刷新从最新房号恢复',{skip},async t=>{
  const urls=[]
  let failed=false
  const l=mounted('lobby',{call:async action=>{
    assert.equal(action,'mjcurrent')
    if(failed)throw Object.assign(Error('连接失败'),{connection:'offline'})
    return {room:null,tables:{2:{key:'fresh',state:'open'}}}
  }},{navigateTo:o=>{urls.push(o.url);o.complete?.()}})
  const {page,draw,find,use}=l
  const room=n=>find(draw(),'bindtap','selectRoom',{'data-number':n})
  const pick=n=>use('selectRoom',{match:{'data-number':n}})
  t.after(()=>page.onHide())
  page.active=true
  await page.refresh()
  await pick('2')
  assert.equal(page.data.number,'2')
  failed=true
  await page.refresh()
  assert.equal(page.data.number,'')
  for(const n of '123456789'){
    assert.equal(room(n).attr.disabled,true)
    assert.match(room(n).attr.ariaLabel,/未知/)
    assert.equal(find(room(n),'class','room-state').children.join(''),'未知')
    assert.doesNotMatch(JSON.stringify(room(n)),/空房|可加入|可观战|满员|局中/)
  }
  await pick('2')
  await use('join')
  await use('watch')
  assert.deepEqual(urls,[])
  assert.ok(!find(draw(),'bindtap','create').attr.disabled)
  await use('create')
  assert.deepEqual(urls,['/mahjong/pages/setup/setup'])
  failed=false
  await page.refresh()
  assert.match(room('1').attr.ariaLabel,/空房/)
  assert.match(room('2').attr.ariaLabel,/可加入/)
  await pick('2')
  assert.ok(!find(draw(),'bindtap','join').attr.disabled)
  assert.equal(page.data.number,'2')
})

test('大厅房间操作随选择读出目标，房号被复用时清空旧指向',{skip},async t=>{
  const {page,draw,find,use}=mounted('lobby',{},{})
  t.after(()=>page.onHide())
  const control=name=>find(draw(),'bindtap',name).attr
  const choose=number=>use('selectRoom',{match:{'data-number':number}})
  const tables={1:{key:'a',state:'open'},2:{key:'b',state:'playing'}}
  page.updateTables(tables)
  await choose('1')
  assert.match(control('join').ariaLabel,/加入.*1 号房/)
  assert.match(control('watch').ariaLabel,/申请观战.*1 号房/)
  await choose('2')
  assert.ok(control('join').disabled)
  assert.match(control('join').ariaLabel,/2 号房.*已开局/)
  assert.match(control('watch').ariaLabel,/申请观战.*2 号房/)
  page.updateTables({...tables,2:{key:'next',state:'open'}})
  for (const name of ['join','watch']) {
    assert.ok(control(name).disabled)
    assert.doesNotMatch(control(name).ariaLabel,/号房/)
  }
})
