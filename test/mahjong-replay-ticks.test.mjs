import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'

const ui={skip:!existsSync(compiler)}
function frames(n=101) {
  const names=['小满','梅花','一位昵称特别长的牌友','青竹']
  const hand='1m 1m 2m 2m 3m 3m 4m 4m 5m 5m 6m 6m 7m 7m'.split(' ')
  const g={round:1,viewSeat:0,dealer:1,phase:'turn',actor:0,turn:0,drawn:'7m',
    dice:[1,2],wallCount:22,received:[],marks:[],indicators:['6p'],options:[],openingScores:[0,0,0,0],names,results:[],
    players:names.map((_,i)=>({score:0,melds:[],river:[],handCount:i?13:14,...(i?{}:{hand})}))}
  const events={11:{seat:1,text:'碰'},12:{seat:2,text:'明杠'},51:{seat:3,text:'立直'}}
  return Array.from({length:n},(_,i)=>({...g,eventNumber:i,event:events[i]||{seat:0,text:'摸牌'}}))
}

test('回放刻度合并相邻的动作，预览、跳转仍逐个可达，拖动不改帧也不重复发送相同提示',ui,async t=>{
  const requests=[],clip=frames()
  const {page:p,use,draw,find}=mounted('table',{call:async a=>{requests.push(a);return {frames:clip}}},{})
  p.onLoad({id:'test',replay:'1'})
  t.after(()=>p.onUnload())
  await p.loadReplay()
  assert.deepEqual(Array.from(p.landmarks,m=>m.index),[10,11,50])
  const ticks=find(draw(),'class','replay-ticks')
  assert.equal(ticks?.children.length,2)
  assert.deepEqual(Array.from(ticks.children,m=>m.children.join('')),['◆','立'])
  assert.deepEqual(Array.from(p.data.replayTicks),[10,50])
  const drag=value=>use('previewReplay',{event:'bindchanging',value})
  const caption=()=>find(draw(),'class','replay-caption').children.join('')
  const original=caption()
  const patches=[],set=p.setData
  p.setData=(patch,done)=>{patches.push(patch);set(patch,done)}
  await drag(9)
  assert.equal(caption(),'第12步 · 梅花碰')
  await drag(10)
  assert.equal(patches.length,1)
  await drag(11)
  assert.equal(caption(),'第13步 · 对家明杠')
  assert.equal(p.data.replayIndex,0)
  assert.equal(p.g,clip[0])
  await drag(30)
  assert.equal(caption(),original)
  await drag(50)
  await use('seekReplay',{event:'bindchange',value:10})
  assert.equal(p.g,clip[10])
  assert.equal(caption(),p.data.replayCaption)
  await use('jumpReplay',{match:{'data-delta':'1'}})
  assert.equal(p.data.replayIndex,11)
  await use('jumpReplay',{match:{'data-delta':'-1'}})
  assert.equal(p.data.replayIndex,10)
  await use('togglePlayback')
  await drag(50)
  assert.equal(p.data.playing,false)
  assert.equal(caption(),'第52步 · 青竹立直')
  await use('pauseReplay',{event:'bindtouchcancel'})
  assert.equal(caption(),p.data.replayCaption)
  assert.equal(p.data.replayIndex,10)
  await drag(50)
  await use('seekReplay',{event:'bindchange',value:'bad'})
  assert.equal(p.data.replayIndex,10)
  assert.equal(caption(),p.data.replayCaption)
  await drag(50)
  p.onHide()
  assert.equal(caption(),p.data.replayCaption)
  assert.deepEqual(requests,['mjreplay'])
})

test('持码回放长名用座风，重新载入无标记的单帧时清空刻度与预览',ui,async()=>{
  let clip=frames()
  const {page:p,use,draw,find}=mounted('table',{call:async()=>({frames:clip})},{})
  p.onLoad({code:'test'})
  await p.loadReplay()
  await use('previewReplay',{event:'bindchanging',value:11})
  assert.equal(p.data.replayHint,'第13步 · 南家明杠')
  clip=frames(1)
  await p.loadReplay()
  assert.ok(!find(draw(),'class','replay-ticks')?.children.length)
  assert.ok(!p.data.replayHint)
  assert.ok(find(draw(),'bindchange','seekReplay').attr.disabled)
  assert.equal(p.data.replayIndex,0)
  p.onUnload()
})

test('进度条点按和拖动精确落到关键步时与跳转一样提示下一步，普通落点不吸附',ui,async t=>{
  const clip=frames()
  const {page:p,use,draw,find}=mounted('table',{call:async()=>({frames:clip})},{})
  p.onLoad({id:'test',replay:'1'})
  t.after(()=>p.onUnload())
  await p.loadReplay()
  const seek=value=>use('seekReplay',{event:'bindchange',value})
  const caption=()=>find(draw(),'class','replay-caption').children.join('')
  await use('previewReplay',{event:'bindchanging',value:10})
  assert.equal(caption(),'第12步 · 梅花碰')
  await seek(10)
  assert.equal(p.g,clip[10])
  assert.equal(caption(),'下一步 · 梅花碰')
  await seek(11)
  assert.equal(p.g,clip[11])
  assert.equal(caption(),'下一步 · 对家明杠')
  await use('jumpReplay',{match:{'data-delta':'-1'}})
  assert.equal(caption(),'下一步 · 梅花碰')
  await seek(9)
  assert.equal(p.g,clip[9])
  assert.equal(caption(),'小满摸牌')
})

test('相隔六个百分点的动作各有刻度，更靠近的动作合并后提示范围连续',ui,async t=>{
  const clip=frames(201)
  for(const frame of clip) frame.event={seat:0,text:'摸牌'}
  clip[101].event={seat:1,text:'碰'}
  clip[113].event={seat:2,text:'明杠'}
  const {page:p,use}=mounted('table',{call:async()=>({frames:clip})},{})
  p.onLoad({id:'test',replay:'1'})
  t.after(()=>p.onUnload())
  await p.loadReplay()
  assert.deepEqual(Array.from(p.data.replayTicks),[50,56])
  const sweep=async last=>{
    for(let i=100;i<=last;i++){
      await use('previewReplay',{event:'bindchanging',value:i})
      const first=i-100<last-i
      assert.equal(p.data.replayHint,first?'第102步 · 梅花碰':'第'+(last+2)+'步 · 对家明杠')
      assert.equal(p.data.replayIndex,0)
    }
  }
  await sweep(112)
  clip[112].event=clip[113].event
  clip[113].event={seat:0,text:'摸牌'}
  await p.loadReplay()
  assert.deepEqual(Array.from(p.data.replayTicks),[50])
  await sweep(111)
})
