// Run the real WeChat controls against a temporary local room server.
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import game from '../miniprogram/mahjong/engine/table.js'
import {localTable} from '../test/local-room.mjs'

async function until(fn,msg,ms=20000) {
  const end=Date.now()+ms
  while(Date.now()<end){
    try {const result=await fn();if(result)return result}
    catch(e){if(!/context|rawPath|page not found/i.test(e.message))throw e}
    await wait(95)
  }
  throw Error(msg)
}

async function isolate(m,device,local) {
  let last=Date.now(), active=true
  await m.exposeFunction('trialApi',async(n,action,body)=>{
    if(!active)return
    const now=Date.now()
    local.advance(now-last)
    last=now
    let result,error
    try {result=await device.page.call(action,body)}
    catch(e){error={message:e.message,status:e.status,code:e.code,connection:e.connection}}
    if(!active)return // A long poll can finish after the simulator has disconnected.
    await m.evaluate((n,r,e)=>{
      const pending=getApp().trialFixture?.pending
      const cb=pending?.[n]
      if(cb){delete pending[n];e?cb.reject(Object.assign(new Error(e.message),e)):cb.resolve(JSON.parse(r))}
    },n,JSON.stringify(result??null),error||'')
  })
  await m.evaluate(person=>{
    const app=getApp(),account=app.account
    if(app.trialFixture)throw Error('已有验收在运行')
    if(account.signingIn)throw Error('模拟器已有登录尚未结束')
    const keys=['profile','room','create','transfer'].map(k=>account.local[k])
    keys.push('practice-music-choice:'+person.id,'985-confirmed-updates-v1','985-poker-view-v1')
    const state=app.trialFixture={keys,storage:keys.map(k=>wx.getStorageSync(k)),
      profile:account.profile,call:account.call,ensure:account.ensureProfile,pending:{},
      confirmed:app.confirmedUpdates,deferred:app.updatesDeferred}
    for(const key of keys)wx.removeStorageSync(key)
    app.confirmedUpdates=new Set()
    app.updatesDeferred=false
    account.profile=person
    account.ensureProfile=async()=>{}
    let serial=0
    account.call=(a,b)=>new Promise((resolve,reject)=>{
      state.pending[++serial]={resolve,reject}
      trialApi(serial,a,b||{})
    })
  },{id:device.page.profile.id,name:'测试牌友'})
  return ()=>{active=false}
}

async function restore(m){
  await m.evaluate(()=>{
    const app=getApp(),account=app.account,state=app.trialFixture
    if(!state)return
    try {getCurrentPages().slice(-1)[0]?.onHide?.()}
    finally {
      if(state.pokerAudio && state.pokerAudio===app.pokerAudio)delete app.pokerAudio
      app.confirmedUpdates=state.confirmed
      app.updatesDeferred=state.deferred
      account.profile=state.profile
      account.call=state.call
      account.ensureProfile=state.ensure
      state.keys.forEach((key,i)=>state.storage[i]!==''?wx.setStorageSync(key,state.storage[i]):wx.removeStorageSync(key))
      delete app.trialFixture
    }
  })
}

// Attach only. Never let the automator open a project or switch to a phone.
const quietSettings={'practice-sound':false,'practice-music-volume':0,'practice-effects-volume':0}

async function muteSimulator(m,appid){
  const previous=await m.evaluate((expected,keys)=>{
    if(wx.getSystemInfoSync().platform!=='devtools')throw Error('仅允许开发者工具模拟器')
    if(!expected || wx.getAccountInfoSync().miniProgram.appId!==expected)throw Error('模拟器 AppID 不匹配')
    if(getApp().trialFixture)throw Error('已有验收在运行')
    return keys.map(k=>[k,wx.getStorageSync(k)])
  },appid,Object.keys(quietSettings))
  try {
    await m.evaluate(settings=>{for(const k of Object.keys(settings))wx.setStorageSync(k,settings[k])},quietSettings)
    await checkMute(m)
    return previous
  } catch(error){
    await restoreSound(m,previous)
    throw error
  }
}

async function checkMute(m){
  const muted=await m.evaluate(settings=>Object.keys(settings).every(k=>wx.getStorageSync(k)===settings[k]),quietSettings)
  assert.equal(muted,true,'模拟器静音未生效')
}

async function restoreSound(m,value){
  await m.evaluate(old=>{
    for(const [k,v] of old){
      if(v==='')wx.removeStorageSync(k)
      else wx.setStorageSync(k,v)
    }
  },value)
}

export async function exercise({automator,port,shots,test,appid}){
  const cleanup=[]
  let m
  try {m=await automator.connect({wsEndpoint:'ws://127.0.0.1:'+port})}
  catch(error){throw Error('未连上已运行的验收模拟器，不会自动打开窗口。',{cause:error})}
  const shot=name=>m.screenshot({path:join(shots,name+'.png')})
  const current=path=>until(async()=>{const p=await m.currentPage();return p?.path===path && p},path)
  let previous
  try {
    // A fresh IDE session can accept connections before App() is registered.
    await until(()=>m.evaluate(()=>typeof getApp==='function' && !!getApp()),'模拟器应用未就绪')
    // App() may be registered before the IDE attaches its first webview.
    // Wait for the route as well so a cold launch cannot race reLaunch.
    await until(async()=>!!(await m.currentPage())?.path,'模拟器首页尚未就绪')
    previous=await muteSimulator(m,appid)
    const local=await localTable({after:fn=>cleanup.push(fn)})
    local.advance(Date.now()-Date.UTC(2026,0,1,10))
    const device=local.device()
    await device.boot()
    await device.page.call('saveprofile',{name:'测试牌友',gender:'private',avatar:''})
    // Stop the startup poll before it can replace the local fixture with a
    // late login. Both lobby navigations must already use the isolated API.
    await m.evaluate(()=>{getCurrentPages().slice(-1)[0]?.onHide?.()})
    await until(()=>m.evaluate(()=>!getApp().account.signingIn),'初始登录尚未完成',45000)
    const stopReplies=await isolate(m,device,local)
    try {
      await m.reLaunch('/hall/pages/lobby/lobby')
      assert.equal(await m.evaluate(()=>wx.getLaunchOptionsSync().path),'hall/pages/lobby/lobby')
      await checkMute(m)
      assert.equal(await m.evaluate(id=>{
        const {account,trialFixture:f}=getApp()
        return !!f?.pending && !account.signingIn && account.profile?.id===id &&
          !account.profile.token && account.call!==f.call && account.ensureProfile!==f.ensure
      },device.page.profile.id),true,'验收账号未隔离')
      console.log('[验收] 静音和隔离账号已确认')
      const table=await practice(m,shot,current)
      if(test) await test({m,table,local,device,until,wait,shot,current})
    } catch(e) {
      await shot('error').catch(()=>{})
      throw e
    } finally {stopReplies(); await restore(m)}
  } finally {
    try {
      if(previous!==undefined)await restoreSound(m,previous)
    } finally {
      try {await m.disconnect()}
      finally {for(const done of cleanup)await done()}
    }
  }
}

async function practice(m,shot,current){
  const lobby=await m.reLaunch('/hall/pages/lobby/lobby')
  await until(()=>lobby.$('.friends-cta'),'首屏组桌')
  const updates=await until(()=>lobby.$('#recentUpdates'),'最近更新组件',5000)
  const dismiss=await updates.$('.updates-close')
  if(dismiss){
    await shot('updates')
    await dismiss.tap()
    await until(async()=>!(await updates.$('.updates-close')),'关闭最近更新')
  }
  const entry=await until(()=>lobby.$('.practice-entry'),'教学与练习')
  await entry.tap()
  const choices=await until(async()=>{const buttons=await lobby.$$('.choice-option');return buttons.length===3 && buttons},'练习选项')
  await choices[1].tap()
  const countButtons=async page=>until(async()=>{
    const buttons=await page.$$('.choice-grid button')
    return buttons.length===4 && buttons
  },'四档练习局数')
  const options=await countButtons(lobby)
  assert.deepEqual(await Promise.all(options.map(b=>b.text())),['4 局','8 局','16 局','32 局'])

  await checkMute(m)
  await options[0].tap()
  const p=await current('mahjong/pages/table/table')
  await until(async()=> (await p.data()).phase==='exchange','练习桌换牌')
  const {sound,musicVolume,effectsVolume,roundLimit}=await p.data()
  assert.deepEqual([sound,musicVolume,effectsVolume],[false,0,0],'牌桌未静音')
  assert.equal(roundLimit,4)
  await wait(360)
  const hand=(await p.data()).hand.map(c=>c.tile)
  assert.equal((await p.$$('.stone')).length,hand.length)
  const clearOverlay=async()=>{
    const scrim=await p.$('.menu-scrim')
    if(scrim){await scrim.tap();await wait(300)}
  }
  await clearOverlay()
  await shot('hand')
  const indices=[]
  for(const tile of game.suggestExchange(hand))indices.push(hand.findIndex((v,i)=>v===tile && !indices.includes(i)))
  for(const i of indices){await (await p.$$('.stone'))[i].tap();await wait(110)}
  await shot('choices')
  assert.equal((await p.data()).canExchange,true)
  assert.equal((await p.$$('.stone.picked')).length,3)
  await clearOverlay()
  await (await p.$('.swap-confirm')).tap()
  const faces=await until(async()=>{const x=await p.data();return x.exchangeFaces?.length===3 && x.exchangeFaces},'换入展示')
  console.log('换入',faces.map(t=>t.tile))
  await shot('received')
  await until(async()=>{
    const z=await m.evaluate(()=>{const p=getCurrentPages().slice(-1)[0];return {actor:p.g?.actor,phase:p.g?.phase,busy:p.data.motionStage||p.data.exchangeFaces,dialog:!!p.data.passWinDialog}})
    if(z.dialog){const b=await p.$('.choice-confirm');if(b)await b.tap()}
    else if(!z.busy && z.actor===0 && z.phase==='response'){const b=await p.$('.move-pass');if(b)await b.tap()}
    return z.actor===0 && z.phase==='turn' && !z.busy
  },'本人出牌',35000)
  await clearOverlay()
  const x=await p.data()
  const i=x.hand.findLastIndex(c=>!c.dim)
  const stone=await until(async()=> (await p.$$('.stone'))[i],'首张可打牌')
  await stone.tap();await wait(160);await stone.tap()
  await until(async()=>{const st=await p.data();return st.players[0].river?.some(c=>c.tile===x.hand[i].tile)},'第一张弃牌落入牌河')
  await wait(480)
  await shot('discard')
  console.log('首打',x.hand[i].tile,'PASS')
  return p
}
