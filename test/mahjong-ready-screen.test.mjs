import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'

const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join('')
const opts={skip:!existsSync(compiler)}

function readyTable(api={}) {
  const {page:p,draw,find,use}=mounted('table',api,{}),calls=[]
  p.active=true
  p.send=(...args)=>calls.push(args)
  function update(n,{self=0,pending=-1}={}) {
    const seats=['小满','白露','清风','谷雨'].map((name,i)=>({
      name:i<n?name:'',self:i===self,host:i===0,ready:i<n&&i!==pending
    }))
    p.accept({version:(p.version||0)+1,number:'8',host:self===0,selfReady:seats[self].ready,
      allReady:pending===-1,seats,variant:'985',roundLimit:8,minDealerMa:20})
  }
  return {p,use,update,calls,draw,find,screen:()=>text(find(draw(),'class','ready-screen')),start:()=>find(draw(),'bindtap','startRoom')}
}

test('空座安静等牌友，房主只在已入座牌友都准备后选档，人数变化须重新确认',opts,async()=>{
  const {use,update,calls,screen,start}=readyTable()
  update(2)
  assert.equal(screen().match(/等牌友/g)?.length,2)
  assert.doesNotMatch(screen(),/＋|全员已准备/)
  assert.match(screen(),/2 位牌友已准备开局补 2 位机器人/)
  assert.equal(text(start()),'选补位机器人')
  await use('startRoom')
  await use('selectBot',{match:{'data-value':'terminator'}})
  update(3)
  assert.match(screen(),/3 位牌友已准备开局补 1 位机器人/)
  await use('submitChoice')
  assert.equal(calls.length,0)
  await use('selectBot',{match:{'data-value':'classic'}})
  await use('submitChoice')
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[['mjstart',{confirmedBots:1,botLevel:'classic'}]])
})

test('未准备、非房主、观战、重连和满桌都不把选档当成下一步',opts,async()=>{
  const {p,use,update,screen,start,calls}=readyTable()
  const noChoice=()=>assert.doesNotMatch(screen(),/机器人|位牌友已准备/)
  update(2,{pending:1})
  noChoice()
  assert.ok(start().attr.disabled)
  assert.match(screen(),/等待牌友准备/)
  update(2,{self:1,pending:1})
  noChoice()
  assert.ok(!start())
  await use('prepare')
  assert.equal(calls[0][0],'mjready')
  update(2,{self:1})
  noChoice()
  assert.match(screen(),/等待房主开局/)
  update(2)
  p.setData({watchMode:true})
  noChoice()
  assert.ok(!start())
  p.setData({watchMode:false,syncError:'连接中断，正在重连…'})
  noChoice()
  assert.match(screen(),/连接中断/)
  assert.ok(start().attr.disabled)
  update(4)
  noChoice()
  assert.doesNotMatch(screen(),/等牌友/)
  assert.equal(text(start()),'开始对局')
  await use('startRoom')
  assert.equal(calls[1][0],'mjstart')
  assert.deepEqual(Object.keys(calls[1][1]),[])
})

test('单人好友桌和川麻按实际空位确认人数，不出现档位选择',opts,async()=>{
  const {p,use,update,screen,start,calls}=readyTable()
  for(const n of [1,2]){
    update(n)
    p.setData({blood:n===2})
    assert.match(screen(),new RegExp('开局补 '+(4-n)+' 位机器人'))
    assert.doesNotMatch(text(start()),/选/)
    await use('startRoom')
    assert.equal(p.data.choiceCard.botLevels,undefined)
    assert.match(p.data.choiceCard.title,new RegExp((4-n)+' 位机器人'))
    await use('closeChoice')
  }
  assert.equal(calls.length,0)
})

test('练习、比赛和局间等待不显示组桌补位操作',opts,()=>{
  const {p,update,screen,start}=readyTable()
  update(2)
  for(const flag of ['practiceRoom','peak','weekend']){
    p.setData({[flag]:true})
    assert.ok(!start())
    assert.doesNotMatch(screen(),/机器人/)
    p.setData({[flag]:false})
  }
  const seats=['小满','白露','',''].map((name,i)=>({name,self:i===0,host:i===0}))
  const game={round:2,phase:'ended',players:seats.map(()=>({})),names:seats.map(s=>s.name)}
  p.accept({version:2,number:'8',seats,game,selfNextReady:true,nextReadySeats:[true,false,true,true],nextReadyCount:3})
  assert.equal(p.data.nextSeatWait,true)
  assert.equal(screen(),'')
  assert.ok(!start())
  assert.equal(p.data.nextReadyLabel,'等白露')
})

test('已选档时断线不能确认，重连保留所选档，断线时返回则不重开',opts,async()=>{
  let online=false
  const {p,use,draw,find,update,calls}=readyTable({call:async action=>{
    assert.equal(action,'mjstate')
    if(!online)throw Object.assign(Error('连接中断'),{connection:'timeout'})
    return {unchanged:true}
  }})
  p.schedule=()=>{}
  update(2)
  for(const cancel of [true,false]){
    await use('startRoom')
    await use('selectBot',{match:{'data-value':'terminator'}})
    online=false
    await p.refresh(true)
    assert.match(p.data.syncError,/连接中断/)
    const confirm=find(draw(),'bindtap','submitChoice')
    if(confirm&&!confirm.attr.disabled)await use('submitChoice')
    assert.deepEqual(calls,[],'断线时不得从已打开的选档弹框提交开局')
    const dialog=find(draw(),'class','choice-card')
    assert.match(text(dialog),/连接中断/)
    assert.ok(find(dialog,'class','choice-confirm').attr.disabled)
    assert.ok(!find(dialog,'bindtap','closeChoice').attr.disabled)
    if(cancel)await use('closeChoice')
    online=true
    await p.refresh(true)
    assert.equal(p.data.syncError,'')
    assert.deepEqual(calls,[])
    if(cancel)assert.ok(!find(draw(),'class','choice-card'))
    else{
      assert.equal(p.data.choiceCard.botLevel,'terminator')
      assert.ok(!find(draw(),'bindtap','submitChoice').attr.disabled)
      await use('submitChoice')
    }
  }
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[['mjstart',{confirmedBots:2,botLevel:'terminator'}]])
})

test('断线中只拦补位确认，离桌和续桌仍有各自的确认路径',opts,async()=>{
  const {p,use,find,draw,update}=readyTable()
  update(1)
  await use('startRoom')
  p.problem({connection:'timeout'})
  assert.ok(find(draw(),'class','choice-confirm').attr.disabled)
  await use('closeChoice')
  p.leaveWaitingRoom()
  assert.equal(text(find(draw(),'bindtap','submitChoice')),'退出房间')
  await use('closeChoice')
  p.chooseSpeaker()
  assert.match(text(find(draw(),'bindtap','submitChoice')), /女声/)
  await use('closeChoice')
  p.g={matchFinished:true}
  p.setData({waiting:false,rematch:{total:2}})
  p.rematch()
  assert.equal(text(find(draw(),'bindtap','submitChoice')),'确认续桌')
  await use('closeChoice')
})
