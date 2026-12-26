import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'

test('赛事回放只向来源页面回传本人已结束局的对局分，整期局号独立于分场内编号', {skip:!existsSync(compiler)}, async()=>{
  const events=[]
  let frame
  const api={call:async()=>({frames:[frame]})}
  const {page}=mounted('table',api,{getStorageSync:()=>''})
  page.showReplayFrame=()=>{}
  page.active=true
  page.getOpenerEventChannel=()=>({emit:(event,{delta})=>events.push([event,delta])})
  const open=async(query,params={})=>{
    page.onLoad(query)
    frame={round:4,phase:'ended',players:[{score:80},{score:999}],openingScores:[100,0],...params}
    await page.loadReplay()
    assert.equal(page.data.syncError,'')
  }
  const weekend={weekend:'123',replay:'72'}
  await open(weekend)
  assert.equal(page.data.replayNumber,72)
  await open({king:'3',slot:'1',replay:'5'},{openingScores:[80]})
  await open(weekend,{openingScores:[0]})
  await open(weekend,{phase:'turn'})
  await open(weekend,{openingScores:[]})
  await open(weekend,{players:[{score:null}]})
  await open({id:'regular',replay:'4'})
  await open({code:'public',replay:'4'})
  page.active=false
  await open(weekend)
  assert.deepEqual(events,[['cupRoundScore',-20],['cupRoundScore',0],['cupRoundScore',80]])
  page.active=true
  page.getOpenerEventChannel=()=>{throw Error('来源页已关闭')}
  await open(weekend)
  assert.equal(page.data.replayReady,true)
})
