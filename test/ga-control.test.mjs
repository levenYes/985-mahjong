import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {createRequire} from 'node:module'

function open(name,allowed){
  const url=new URL('../miniprogram/pages/'+name+'/'+name+'.js',import.meta.url)
  let page,confirm=false,phase='trial'
  const calls=[]
  const account={call:async (a,b)=>{
    if(a==='myprofile')return {name:'业',gender:'private',avatar:'p0'}
    assert.equal(a,'gacontrol')
    calls.push(b)
    if(b.action==='access')return {allowed}
    if(!allowed)throw Error('没有操作权限')
    return {phase,revision:'session',elapsed:150,remaining:2000,players:1,estimated:0.15,canStart:phase==='off',canStop:phase==='on'}
  }}
  const wx={showModal:o=>o.success({confirm})}
  vm.runInNewContext(readFileSync(url,'utf8'),{Page:o=>{page=o},getApp:()=>({account}),wx,require:createRequire(url),setTimeout,clearTimeout})
  page.setData=d=>Object.assign(page.data,d)
  return {page,calls,set:v=>{phase=v},accept:()=>{confirm=true}}
}
test('个人资料只按服务端授权显示开关，昵称相同无效',async()=>{
  for (const allowed of [false,true]){
    const {page}=open('profile',allowed)
    await page.onLoad()
    assert.equal(page.data.manageGA,allowed)
    assert.equal(page.data.loaded,true)
  }
})
test('试用不提供启停，取消付费不提交，确认仅提交一次及状态版本',async t=>{
  const {page,calls,set,accept}=open('accelerator',true)
  t.after(()=>page.onHide())
  await page.onShow()
  await page.toggle()
  assert.equal(calls.length,1)
  set('off')
  await page.refresh()
  await page.toggle()
  assert.equal(calls.length,2)
  accept()
  await Promise.all([page.toggle(),page.toggle()])
  assert.equal(calls.filter(c=>c.action==='start').length,1)
  assert.equal(calls[2].revision,'session')
  set('on')
  await page.refresh()
  assert.match(page.data.hint,/8 小时|回收|在桌/)
  await page.toggle()
  assert.equal(calls.at(-1).action,'stop')
})
