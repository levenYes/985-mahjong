import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'

const players=['-10','+2','+8','0'].map((score,i)=>({name:'牌友'+i,wind:'东南西北'[i],score,roundChange:'+99',seat:i}))
const result={phase:'ended',sheet:'result',matchFinished:true,round:4,number:'0386',players}

test('全场总成绩按四家累计分排位，平分并列，不带最后一局明细或改变座次',async()=>{
  const {finalCard}=(await import('../miniprogram/mahjong/pages/table/final-image.js')).default
  const card=finalCard(result)
  assert.deepEqual(card.rows.map(p=>[p.name,p.score,p.rank]),[['牌友2','+8',1],['牌友1','+2',2],['牌友3','0',3],['牌友0','-10',4]])
  assert.match(card.detail,/0386/)
  assert.match(card.detail,/4 局/)
  assert.doesNotMatch(JSON.stringify(card),/99/)
  const tied=finalCard({...result,practiceRoom:true,players:players.map((p,i)=>({...p,score:i<2?'+10':'-10'}))})
  assert.deepEqual(tied.rows.map(p=>p.rank),[1,1,3,3])
  assert.match(tied.detail,/练习/)
  assert.equal(players[0].score,'-10')
})

const skip=!existsSync(compiler)
test('分享成绩图只在本人全场结算出现，取消静默、连点只出一张', {skip},async()=>{
  const paths=[]
  const ui=mounted('table',{}, {showShareImageMenu(o){paths.push(o.path);o.fail({errMsg:'fail cancel'})}})
  const p=ui.page
  for(const patch of [{matchFinished:false},{watchMode:true},{replayMode:true},{phase:'turn'}]){
    p.setData({...result,watchMode:false,replayMode:false,...patch})
    assert.ok(!ui.find(ui.draw(),'bindtap','shareFinal'))
  }
  p.setData(result)
  let renders=0
  p.makeFinalImage=async()=>{renders++;return '/final.png'}
  await Promise.all([ui.use('shareFinal'),ui.use('shareFinal')])
  assert.equal(renders,1)
  assert.deepEqual(paths,['/final.png'])
  assert.equal(p.data.sharingFinal,false)
})

test('导出失败后可重试，旧版微信可预览，离开总成绩不弹旧图',{skip},async()=>{
  const logs=[]
  const ui=mounted('table',{}, {showToast(){logs.push('error')},previewImage(o){logs.push(o.current);o.success()}})
  const p=ui.page
  p.setData(result)
  p.makeFinalImage=async()=>{throw Error('canvas')}
  await ui.use('shareFinal')
  p.makeFinalImage=async()=>'/match.png'
  await ui.use('shareFinal')
  const task=ui.use('shareFinal')
  p.setData({sheet:''})
  await task
  assert.deepEqual(logs,['error','/match.png'])
  assert.equal(p.data.sharingFinal,false)
})
