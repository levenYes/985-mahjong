import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {existsSync,readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import test from 'node:test'
import vm from 'node:vm'
import {compiler,mini} from './wechat-page.mjs'

const read=f=>readFileSync(new URL(f,mini),'utf8')
function launch(storage=new Map(),news){
  const wx={
    getStorageSync:key=>storage.get(key),
    setStorageSync:(key,value)=>storage.set(key,structuredClone(value))
  }
  let app,component
  vm.runInNewContext(read('app.js'),{wx,App:a=>{app=a},require:()=>({usage:{flush(){}},prune(){}})})
  const file='recent-updates/index.js'
  vm.runInNewContext(read(file),{wx,Component:c=>{component=c},getApp:()=>app,require:id=>news && id==='./content'?news:createRequire(new URL(file,mini))(id)})
  function mount(){
    const instance={data:{...component.data},...component.methods,setData(change){Object.assign(this.data,change)}}
    component.lifetimes.attached.call(instance)
    instance.show=()=>component.pageLifetimes.show.call(instance)
    return instance
  }
  app.onShow()
  return {app,mount}
}

test('点知道了后，其他入口、切后台、重新启动都不再提示已确认的公告',()=>{
  const storage=new Map()
  const {app,mount}=launch(storage)
  const lobby=mount(),score=mount()
  assert.equal(lobby.data.visible,true)
  assert.doesNotMatch(JSON.stringify(lobby.data.news),/river-lookup|桌面记录|左上角「记录」/)
  lobby.acknowledge()
  assert.equal(lobby.data.visible,false)
  score.show()
  assert.equal(score.data.visible,false)
  app.onHide()
  app.onShow()
  lobby.show()
  assert.equal(lobby.data.visible,false)
  assert.equal(mount().data.visible,false)
  assert.equal(launch(storage).mount().data.visible,false)
  assert.equal(launch(new Map()).mount().data.visible,true)
})

test('同日追加只弹新条目，调序、改字、换日期和旧条目重新上线均不重复',()=>{
  const storage=new Map()
  const first=launch(storage).mount()
  const {date,items}=first.data.news
  const ids=items.map(item=>item.id)
  assert.ok(ids.every(id=>typeof id==='string' && id.length))
  assert.equal(new Set(ids).size,items.length)
  first.acknowledge()
  const fresh={id:'fresh',title:'新功能',detail:'说明'}
  const next=launch(storage,{date,items:[fresh,{...items[0],detail:'文案修订'}]}).mount()
  assert.equal(next.data.visible,true)
  assert.deepEqual(Array.from(next.data.news.items,item=>item.id),['fresh'])
  next.acknowledge()
  assert.equal(launch(storage,{date:'明天',items:[...items].reverse().concat(fresh)}).mount().data.visible,false)
})

test('未点知道了时只临时关闭，切回前台还可以确认',()=>{
  const storage=new Map()
  const {app,mount}=launch(storage)
  const card=mount()
  card.dismiss()
  assert.equal(mount().data.visible,false)
  assert.equal(storage.size,0)
  app.onHide()
  app.onShow()
  card.show()
  assert.equal(card.data.visible,true)
  card.acknowledge()
  assert.equal(launch(storage).mount().data.visible,false)
})

test('无法写入本机存储时，本次运行仍记住已确认的更新',()=>{
  const fail=()=>{throw Error('unavailable')}
  const {app,mount}=launch({get:fail,set:fail})
  const card=mount()
  assert.equal(card.data.visible,true)
  card.acknowledge()
  app.onHide()
  app.onShow()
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
  for(const pattern of [/最近更新/,/知道了/,/acknowledge/,/dismiss/])assert.match(shown,pattern)
  card.acknowledge()
  assert.doesNotMatch(render(),/updates-shade|知道了/)
})
