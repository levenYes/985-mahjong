import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {readFileSync,writeFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {compiler,mounted} from './wechat-page.mjs'
import {exercise} from '../tools/wechat_smoke.mjs'
import {backgroundRequest,localPort} from '../tools/wechat_background.mjs'

const appid=JSON.parse(readFileSync(new URL('../project.config.json',import.meta.url))).appid
const lobby='hall/pages/lobby/lobby'
function simulator({sound,platform='devtools',ignoreMute=false,other=false,cold=false}={}){
  const store=new Map(sound===undefined?[]:[['practice-sound',sound]])
  const app={account:{local:{profile:'p',room:'r',create:'c',transfer:'t'}}}
  const wx={
    getSystemInfoSync:()=>({platform}),getAccountInfoSync:()=>({miniProgram:{appId:other?'other':appid}}),
    getStorageSync:k=>store.get(k)??'',removeStorageSync:k=>store.delete(k),
    setStorageSync(k,v){if(k!=='practice-sound'||!ignoreMute)store.set(k,v)},
    getLaunchOptionsSync:()=>({path:lobby})
  }
  const seen=[]
  const m={
    async evaluate(fn,...args){return vm.runInNewContext('('+fn+')',{wx,getApp:()=>{if(cold){cold=false;return undefined}return app},getCurrentPages:()=>[]})(...args)},
    async currentPage(){return {path:lobby}},
    async exposeFunction(){},async screenshot(){},
    async reLaunch(){
      seen.push(['practice-sound','practice-music-volume','practice-effects-volume'].map(k=>wx.getStorageSync(k)))
      if(seen.length===2)throw Error('模拟练习入口失败')
    },
    async disconnect(){this.closed=true}
  }
  return {run:()=>exercise({automator:{connect:async()=>m},port:18985,shots:tmpdir(),appid}),m,app,seen,store}
}

test('第一次导航前静音，练习失败也还原模拟器原来的声音设置并断开',async()=>{
  for(const sound of [undefined,true,false]){
    const {run,m,app,seen,store}=simulator({sound})
    await assert.rejects(run,/模拟练习入口失败/)
    assert.deepEqual(seen,[[false,0,0],[false,0,0]])
    assert.equal(store.size,sound===undefined?0:1)
    assert.equal(store.get('practice-sound'),sound)
    assert.equal(app.trialFixture,undefined)
    assert.equal(m.closed,true)
  }
})

test('真机、错误项目、静音写入未生效时都不进入练习',async()=>{
  for(const options of [{platform:'ios'},{other:true},{ignoreMute:true}]){
    const {run,m,seen,store}=simulator({...options,sound:true})
    await assert.rejects(run,/模拟器|静音|AppID/)
    assert.deepEqual(seen,[])
    assert.equal(store.get('practice-sound'),true)
    assert.equal(m.closed,true)
  }
})

test('后台预览和上传只访问本机已有服务，拒绝跳转、缺失回执和断线',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'985 trial-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const requests=[]
  let mode='ok'
  const server=createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost')
    requests.push(url)
    if(mode==='redirect')return res.writeHead(302,{Location:'/open'}).end()
    if(mode==='error')return res.writeHead(403).end()
    if(mode==='ok'){
      writeFileSync(url.searchParams.get('info-output'),JSON.stringify({size:{total:42}}))
      if(url.pathname==='/v2/preview')writeFileSync(url.searchParams.get('qr-output'),Buffer.from('89504e470d0a1a0a','hex'))
    }
    res.end()
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{if(server.listening)server.close()})
  const port=server.address().port
  const request=action=>backgroundRequest({action,port,directory:dir,version:'1.2',desc:'换三张 & +'})
  await request('preview')
  await request('upload')
  assert.deepEqual(requests.map(r=>r.pathname),['/v2/preview','/v2/upload'])
  assert.equal(requests[0].searchParams.get('project'),join(dir,'project'))
  assert.equal(requests[0].searchParams.get('qr-format'),'image')
  assert.equal(requests[1].searchParams.get('desc'),'换三张 & +')
  assert.ok(existsSync(join(dir,'qr.png')))
  await assert.rejects(()=>request('auto'))
  for(mode of ['redirect','error','missing'])await assert.rejects(()=>request('preview'))
  assert.equal(requests.length,5)
  await new Promise(resolve=>server.close(resolve))
  await assert.rejects(()=>request('preview'),/后台/)
})

test('后台连接仅接受本机有效端口，连接失败不启动开发工具',async()=>{
  for(const value of ['0','70000','18985/other','1234@example.org','1.2'])assert.throws(()=>localPort(value))
  assert.equal(localPort('18985'),18985)
  const calls=[]
  const automator={
    async connect({wsEndpoint}){calls.push(wsEndpoint);throw Error('未运行')},
    async launch(){calls.push('launch')}
  }
  await assert.rejects(exercise({automator,port:'18985',appid}),/不会自动打开窗口/)
  assert.deepEqual(calls,['ws://127.0.0.1:18985'])
})

test('验收期间直接触发牌桌语音也只有零音量，退出后恢复双通道', {skip:!existsSync(compiler)},async()=>{
  const {run,store,m}=simulator({sound:true})
  store.set('practice-music-volume',25)
  store.set('practice-effects-volume',82)
  const volumes=[]
  const wx={
    getStorageSync:k=>store.get(k)??'',
    createInnerAudioContext:()=>({
      onEnded(){},onError(){},onStop(){},destroy(){},stop(){},play(){volumes.push(this.volume)}
    })
  }
  m.reLaunch=async()=>{
    const {page}=mounted('table',{},wx)
    page.onLoad({id:'quiet-test'})
    page.active=true
    page.syncMusic()
    page.play('draw')
    page.stopVoice()
    throw Error('模拟验收结束')
  }
  await assert.rejects(run,/模拟验收结束/)
  assert.deepEqual(volumes,[0])
  assert.equal(store.get('practice-music-volume'),25)
  assert.equal(store.get('practice-effects-volume'),82)
  assert.equal(store.get('practice-sound'),true)
})

test('模拟器结束后，临时房间的迟到响应不再访问已关闭的连接',async()=>{
  const {m,run}=simulator()
  let respond,late=0
  m.exposeFunction=async(name,fn)=>{respond=fn}
  const evaluate=m.evaluate
  m.evaluate=(...args)=>{if(m.closed)late++; return evaluate(...args)}
  await assert.rejects(run,/模拟练习入口失败/)
  await respond(1,'mjcurrent',{})
  assert.equal(late,0)
})

test('开发工具即使退出码为零也须有本次包大小和预览二维码回执',async t=>{
  const {readReceipt}=await import('../tools/wechat_background.mjs')
  const dir=mkdtempSync(join(tmpdir(),'985-cli-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const info=join(dir,'preview.json'),qr=join(dir,'qr.png')
  assert.throws(()=>readReceipt(info,qr),/缺少包大小回执/)
  writeFileSync(info,JSON.stringify({size:{total:321}}))
  assert.throws(()=>readReceipt(info,qr),/缺少预览二维码/)
  assert.equal(readReceipt(info).size.total,321)
  writeFileSync(qr,Buffer.from('89504e470d0a1a0a','hex'))
  assert.equal(readReceipt(info,qr).size.total,321)
  // DevTools also writes JPEG data under the requested .png filename.
  writeFileSync(qr,Buffer.from('ffd8ffe000104a4649460001ffd9','hex'))
  assert.equal(readReceipt(info,qr).size.total,321)
  writeFileSync(qr,'preview error')
  assert.throws(()=>readReceipt(info,qr),/缺少预览二维码/)
})

test('重开大厅前等旧登录完成，首次导航就用无会话凭据的隔离账号',async()=>{
  const {run,m,app}=simulator()
  const account=app.account, original={id:'saved'}
  Object.defineProperty(account,'signingIn',{configurable:true,get(){
    return Promise.resolve().then(()=>{account.profile=original;delete account.signingIn})
  }})
  const navigation=m.reLaunch
  const seen=[]
  m.reLaunch=async path=>{
    const f=app.trialFixture
    seen.push(!!f?.pending && !account.signingIn && account.profile?.name==='测试牌友' &&
      !account.profile?.token && account.call!==f.call)
    return navigation(path)
  }
  await assert.rejects(run,/模拟练习入口失败/)
  assert.deepEqual(seen,[true,true])
  assert.equal(account.profile,original)
  assert.equal(app.trialFixture,undefined)
})

test('模拟器端口早于应用就绪时，仍先静音和隔离，应用就绪后再导航',async()=>{
  const {run,seen,store}=simulator({cold:true,sound:true})
  await assert.rejects(run,/模拟练习入口失败/)
  assert.deepEqual(seen,[[false,0,0],[false,0,0]])
  assert.equal(store.get('practice-sound'),true)
})

test('冷启动 App 已注册但首页未绑定时，等到有路径后再导航',async()=>{
  const {run,m,seen,store}=simulator({sound:true})
  let reads=0
  m.currentPage=async()=>{
    reads++
    if(reads===1)throw Error("Cannot destructure property 'rawPath' of null")
    if(reads===2)return null
    return {path:lobby}
  }
  const first=m.reLaunch
  m.reLaunch=async()=>{assert.ok(reads>=3);return first()}
  await assert.rejects(run,/模拟练习入口失败/)
  assert.deepEqual(seen,[[false,0,0],[false,0,0]])
  assert.equal(store.get('practice-sound'),true)
  assert.equal(m.closed,true)
})
