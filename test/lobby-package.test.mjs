import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync,readdirSync,statSync} from 'node:fs'
import {relative} from 'node:path'
import {fileURLToPath} from 'node:url'
import vm from 'node:vm'
import {mini} from './wechat-page.mjs'

const read=f=>readFileSync(new URL(f,mini),'utf8')
const app=JSON.parse(read('app.json'))
const files=readdirSync(mini,{recursive:true,withFileTypes:true}).filter(f=>f.isFile())
  .map(f=>relative(fileURLToPath(mini),f.parentPath+'/'+f.name))
const owner=f=>app.subPackages.find(p=>f.startsWith(p.root+'/'))?.root||'main'

test('启动包只包含大厅和公共资源，保留分享入口，闲置时不预下载牌桌',()=>{
  assert.equal(owner(app.entryPagePath),'main')
  assert.ok(app.pages.includes(app.entryPagePath))
  assert.ok(!app.preloadRule?.[app.entryPagePath]?.packages.length)
  const paths=[...app.pages,...app.subPackages.flatMap(p=>p.pages.map(page=>p.root+'/'+page))]
  for(const route of ['mahjong/pages/lobby/lobby','mahjong/pages/table/table','pages/table/table']){
    assert.ok(paths.includes(route),route)
  }
  for(const route of paths)assert.ok(files.includes(route+'.js') && files.includes(route+'.wxml'),route)
  const startup=files.filter(f=>owner(f)==='main')
  assert.deepEqual(startup.filter(f=>/\.(mp3|wav|m4a|gif)$|\/engine\//.test(f)),[])
  const bytes=startup.reduce((n,f)=>n+statSync(new URL(f,mini)).size,0)
  assert.ok(bytes>0 && bytes<360*1024,'主包源文件 '+bytes+' 字节')
})

test('分包之间不静态引用对方的脚本、模板、样式及图片',()=>{
  const errors=[]
  for(const f of files.filter(f=>/\.(js|wxss|wxml)$/.test(f))){
    for(const [,ref] of read(f).matchAll(/(?:require\(\s*|@import\s*|<(?:include|import|image)\b[^>]*?\bsrc=)["']([^"']+)["']/g)){
      if(ref.startsWith('{{'))continue
      const target=new URL(ref,'https://local/'+f).pathname.slice(1)
      if(owner(target)!=='main' && owner(target)!==owner(f))errors.push([f,ref])
      if(!ref.includes('{{') && !files.includes(target) && !files.includes(target+'.js'))errors.push(['missing',f,ref])
    }
  }
  assert.deepEqual(errors,[])
})

function lobbyApi(load) {
  const requests=[],downloads=[]
  const account={call:async(...args)=>{requests.push(args);return {room:null,tables:{}}}}
  const context={module:{exports:{}},getApp:()=>({account}),wx:{getStorageSync:()=>false},
    require:{async:path=>{downloads.push(path);return load(path)}}}
  vm.runInNewContext(read('hall/room.js'),context)
  return {requests,downloads,api:context.module.exports}
}

test('大厅轮询不触发分包，练习前复用准备中的引擎，原请求交给带验牌的房间接口',async()=>{
  let ready
  const {api,requests,downloads}=lobbyApi(()=>new Promise(resolve=>{ready=resolve}))
  await api.call('mjcurrent',{includeTables:true})
  await api.call('mjstate',{id:'r',version:13})
  assert.deepEqual(downloads,[])
  assert.deepEqual(JSON.parse(JSON.stringify(requests)),[
    ['mjcurrent',{includeTables:true,deferKongs:true}],['mjstate',{id:'r',version:13,deferKongs:true}]])
  api.prepare()
  const opening=api.call('mjsolo',{variant:'sichuan',roundLimit:4})
  assert.deepEqual(downloads,['../mahjong/room.js'])
  assert.equal(requests.length,2)
  ready({call:(...args)=>args})
  assert.deepEqual(await opening,['mjsolo',{variant:'sichuan',roundLimit:4}])
})

test('加载失败不发入桌请求，下次手动操作可重试',async()=>{
  let attempts=0,joins=0
  const {api,requests}=lobbyApi(async()=>{
    if(!attempts++)throw Error('offline')
    return {call:()=>++joins}
  })
  await assert.rejects(api.call('mjjoin',{}),/牌桌/)
  assert.equal(joins,0)
  await api.call('mjjoin',{})
  assert.equal(joins,1)
  assert.deepEqual(requests,[])
})

test('分包下载期间离开大厅，下载完成也不再创建牌局',async()=>{
  let resolve
  const {api}=lobbyApi(()=>new Promise(done=>{resolve=done}))
  let active=true,started=0
  const opening=api.call('mjsolo',{roundLimit:4},()=>active)
  active=false
  resolve({call:()=>++started})
  await opening
  assert.equal(started,0)
})

test('牌桌特效与巅峰徽章由各自分包的组件加载，组件、占位与素材都齐全',()=>{
  for(const [page,tag,folder,asset] of [
    ['table','effect-image','effects','win-grip.png'],
    ['peak','rank-badge','assets/peak','2.png']
  ]) {
    const name='mahjong/pages/'+page+'/'+page
    const config=JSON.parse(read(name+'.json'))
    const path=config.usingComponents[tag].slice(1)
    assert.equal(owner(path),folder)
    assert.equal(config.componentPlaceholder[tag],'view')
    assert.ok(JSON.parse(read(path+'.json')).component)
    assert.ok(files.includes(path+'.js') && files.includes(path+'.wxml'))
    assert.ok(files.includes(folder+'/'+asset))
    assert.ok(read(name+'.wxml').includes('<'+tag+' '))
  }
})

test('国士背景由已预载的特效分包显示，未就绪时牌桌保留摇骰与点数',()=>{
  const path='mahjong/pages/table/table'
  assert.ok(files.includes('effects/kokushi-dragon.jpg'))
  assert.ok(!files.includes('mahjong/assets/table/kokushi-dragon.jpg'))
  assert.match(read(path+'.wxml'),/<effect-image[^>]+class="kokushi-dragon"[^>]+src="\/effects\/kokushi-dragon\.jpg"[^>]*\/>/)
  assert.match(read(path+'.js'),/require\.async\('\.\.\/\.\.\/\.\.\/effects\/ready\.js'\)/)
  assert.ok(files.includes('effects/ready.js'))
})
