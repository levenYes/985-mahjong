import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {existsSync,readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import test from 'node:test'
import vm from 'node:vm'
import {compiler,mini} from './wechat-page.mjs'

const read=f=>readFileSync(new URL(f,mini),'utf8')
function launch(){
  let app,component
  vm.runInNewContext(read('app.js'),{App:a=>{app=a},require:()=>({usage:{flush(){}},prune(){}})})
  const file='recent-updates/index.js'
  vm.runInNewContext(read(file),{Component:c=>{component=c},getApp:()=>app,require:createRequire(new URL(file,mini))})
  function mount(){
    const instance={data:{...component.data},...component.methods,setData(change){Object.assign(this.data,change)}}
    component.lifetimes.attached.call(instance)
    instance.show=()=>component.pageLifetimes.show.call(instance)
    return instance
  }
  app.onShow()
  return {app,mount}
}

test('冷启动与每次重新进入都提示一次，内部跳转、重建页面不重复，牌桌返回时补显',()=>{
  const {app,mount}=launch()
  const lobby=mount()
  assert.equal(lobby.data.visible,true)
  lobby.dismiss()
  assert.equal(lobby.data.visible,false)
  const score=mount()
  score.show()
  assert.equal(score.data.visible,false)
  lobby.show()
  assert.equal(lobby.data.visible,false)
  app.onHide()
  app.onShow()
  score.show()
  assert.equal(score.data.visible,true)
  score.dismiss()
  lobby.show()
  assert.equal(lobby.data.visible,false)
  app.onHide()
  app.onShow()
  lobby.show()
  assert.equal(lobby.data.visible,true)
  lobby.dismiss()
  assert.equal(mount().data.visible,false)
})

test('大厅、记分邀请和观战邀请都能看到同一份更新，行牌时不遮挡',()=>{
  for(const path of ['hall/pages/lobby/lobby','pages/table/table','mahjong/pages/watch/watch']){
    assert.equal(JSON.parse(read(path+'.json')).usingComponents['recent-updates'],'/recent-updates/index')
    assert.match(read(path+'.wxml'),/<recent-updates id="recentUpdates"\s*\/>/)
  }
  assert.doesNotMatch(read('mahjong/pages/table/table.wxml'),/<recent-updates/)
})

test('最近更新显示日期、玩家可见的变化和关闭按钮，关闭后撤去遮罩',{skip:!existsSync(compiler)},()=>{
  const card=launch().mount()
  const file='recent-updates/index.wxml'
  const context={window:{},console}
  vm.runInNewContext(execFileSync(compiler,[file,'hall/pages/tiles/face.wxml'],{cwd:mini,encoding:'utf8'}),context)
  const draw=context.$gwx(file)
  const render=()=>JSON.stringify(draw(card.data))
  const shown=render()
  const {date,items}=card.data.news
  assert.ok(date && shown.includes(date))
  assert.ok(items.length>0 && items.length<=card.data.tiles.length)
  for(const {title,detail} of items){
    assert.ok(title && shown.includes(title))
    assert.ok(detail && shown.includes(detail))
  }
  for(const pattern of [/最近更新/,/知道了/,/dismiss/])assert.match(shown,pattern)
  card.dismiss()
  assert.doesNotMatch(render(),/updates-shade|知道了/)
})
