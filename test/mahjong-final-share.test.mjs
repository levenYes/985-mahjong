import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import {tableDetail} from '../miniprogram/mahjong/pages/settlement.js'
import {settle} from '../miniprogram/settlement/score.js'

const players=['-10','+2','+8','0'].map((score,i)=>({name:'牌友'+i,wind:'东南西北'[i],score,roundChange:'+99',seat:i}))
const result={phase:'ended',sheet:'result',matchFinished:true,round:4,number:'0386',players}
const skip=!existsSync(compiler)
test('原始总成绩按四家累计分排位，平分并列，不带最后一局明细或改变座次',()=>{
  const card=settle(players.map(p=>({...p,score:Number(p.score),bot:p.seat>1})))
  assert.deepEqual(card.rawRows.map(p=>[p.name,p.final,p.rank]),[['牌友2','+8',1],['牌友1','+2',2],['牌友3','0',3],['牌友0','-10',4]])
  assert.match(tableDetail(result),/0386.*4 局/)
  assert.doesNotMatch(JSON.stringify(card),/99/)
  const tied=settle(players.map((p,i)=>({...p,score:i<2?10:-10,bot:i>0})))
  assert.deepEqual(tied.rawRows.map(p=>p.rank),[1,1,3,3])
  assert.match(tableDetail({...result,practiceRoom:true}),/练习/)
  assert.equal(players[0].score,'-10')
})
test('战绩结算仅本人整场结束后可用，连点不重复打开，传递累计分且不暴露身份和手牌',{skip},async()=>{
  const events=[]
  const ui=mounted('table',{}, {navigateTo(o){o.success({eventChannel:{emit:(k,v)=>events.push(v)}})}})
  const p=ui.page
  for(const patch of [{matchFinished:false},{watchMode:true},{replayMode:true},{phase:'turn'}]){
    p.setData({...result,watchMode:false,replayMode:false,...patch})
    assert.ok(!ui.find(ui.draw(),'bindtap','shareFinal'))
  }
  p.setData(result)
  p.scoreBots=[false,true,false,true]
  await Promise.all([ui.use('shareFinal'),ui.use('shareFinal')])
  assert.equal(events.length,1)
  assert.deepEqual(JSON.parse(JSON.stringify(events[0].seats)),players.map((v,i)=>({name:v.name,score:Number(v.score),bot:!!(i%2)})))
})
test('重进已退座的终局，从同场记录复核身份，重试、退出及不一致均不导出错误结果',{skip},async()=>{
  const log=[]
  const card={id:'r',round:4,participants:players.map((p,i)=>({name:p.name,key:i===1?'bot:机器人2':'person'+i,score:Number(p.score)}))}
  let response
  const ui=mounted('table',{call:async()=>response},{showToast:()=>log.push('error'),navigateTo:o=>{
    o.success({eventChannel:{emit:(k,v)=>log.push(v.seats.map(p=>+p.bot).join(''))}});o.complete()
  }})
  const p=ui.page
  p.id='r'
  p.setData(result)
  await ui.use('shareFinal')
  response={items:[{...card,round:3}]}
  await ui.use('shareFinal')
  response={items:[card]}
  await ui.use('shareFinal')
  const pending=ui.use('shareFinal')
  p.setData({sheet:''})
  await pending
  assert.deepEqual(log,['error','error','0100'])
  assert.equal(p.data.sharingFinal,false)
})

test('三人一机实际房间：从非房主视角结算，真人先退桌和重新进入时均保留三人的身份',{skip},async t=>{
  const {localTable}=await import('./local-room.mjs')
  const local=await localTable(t)
  const clients=[local.device(),local.device(),local.device()]
  const call=(i,a,b)=>clients[i].page.call(a,b)
  for (const [i,device] of clients.entries()) {
    await device.boot()
    await call(i,'saveprofile',{name:['阿乐','小乔','机器人2'][i],gender:'private',avatar:''})
  }
  const {room:{id,number}}=await call(0,'mjcreate',{roundLimit:4})
  for (const i of [1,2]) await call(i,'mjjoin',{number})
  for (const i of [0,1,2]) await call(i,'mjready',{id})
  const current=async i=>(await call(i,'mjcurrent')).room
  await call(0,'mjstart',{id,version:(await current(0)).version,confirmedBots:1})
  const results=[]
  function open(){
    const ui=mounted('table',{call:(a,b)=>call(1,a,b)},{getStorageSync:()=>false,navigateTo:o=>{
      o.success({eventChannel:{emit:(k,v)=>results.push(v.seats.map(p=>p.bot?'机':p.name).join('/'))}})
      o.complete()
    }})
    ui.page.onLoad({id})
    return ui
  }
  const first=open()
  first.page.accept(await current(1))
  for(let round=1;round<=4;round++){
    const {room:{drawConsent:{proposal}}}=await call(0,'mjdrawrequest',{id,round,revision:0})
    for(const i of [1,2]) await call(i,'mjdrawvote',{id,round,proposal,agree:true})
    if(round<4) for(const i of [0,1,2]) await call(i,'mjnext',{id,round})
  }
  await call(2,'mjleave',{id})
  for(const ui of [first,open()]){
    ui.page.accept(await current(1))
    ui.page.setData({sheet:'result'})
    await ui.use('shareFinal')
    ui.page.onHide()
  }
  assert.deepEqual(results,['小乔/机器人2/机/阿乐','小乔/机器人2/机/阿乐'])
})
