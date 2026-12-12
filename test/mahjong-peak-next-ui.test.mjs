import test from 'node:test'
import assert from 'node:assert/strict'
import {mounted} from './wechat-page.mjs'

test('单排结算直接换到新桌，重试及连点只续同一局',async()=>{
  const calls=[],urls=[]
  let reply
  const api={call(action,body){
    calls.push([action,body.season,body.played])
    return new Promise(resolve=>{reply=resolve})
  }}
  const ui=mounted('table',api,{
    redirectTo:async({url})=>{
      urls.push(url)
      if(urls.length===1)throw Error('页面跳转失败')
    },showToast(){}
  })
  const p=ui.page
  p.active=true
  p.g={phase:'ended',matchFinished:true}
  p.setData({phase:'ended',matchFinished:true,sheet:'result'})
  assert.ok(!ui.find(ui.draw(),'bindtap','nextPeak'))
  p.setData({peak:{season:100,number:12,result:{number:12}}})
  for(let attempt=0;attempt<2;attempt++){
    const opening=ui.use('nextPeak')
    await p.nextPeak()
    assert.equal(calls.length,attempt+1)
    reply({room:{id:'room-13'}})
    await opening
  }
  assert.deepEqual(calls,[['mjpeakstart',100,12],['mjpeakstart',100,12]])
  assert.deepEqual(urls,Array(2).fill('/mahjong/pages/table/table?id=room-13'))
})
