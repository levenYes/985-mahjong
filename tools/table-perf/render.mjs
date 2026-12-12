import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import vm from 'node:vm'
import {fixture,localRun} from './local.mjs'

const file=new URL('../../miniprogram/mahjong/pages/table/table.js',import.meta.url)
export const pageSource=readFileSync(file,'utf8')
const load=createRequire(file)

// Execute the real page methods without WeChat, audio, storage or a network API.
// Timers are virtual. The original probe uses immediate callbacks and one river slot.
export function tableHarness({callbackMs=0,geometry=false,api={},locate,premeasure=false}={},source=pageSource) {
  const timers=new Map(),timeline={}
  let page,time=0,seq=0,stage
  function advance(until) {
    for(let i=0;i<100;i++) {
      const next=[...timers.values()].sort((a,b)=>a.at-b.at)[0]
      if(!next || next.at>until) {time=until;return}
      time=next.at
      timers.delete(next.id)
      next.fn()
    }
    throw Error('unexpected timer loop')
  }
  function schedule(fn,ms) {
    const id=++seq
    timers.set(id,{id,fn,at:time+ms})
    return id
  }
  const wx={getStorageSync:()=>undefined,createSelectorQuery:()=>({
    selectors:[],in(){return this},select(key){this.selectors.push(key);return this},boundingClientRect(){return this},
    selectAll(key){return this.select(key)},
    exec(cb){
      if(this.selectors[0].includes('river-landing') && !premeasure) return cb([])
      if(locate && this.selectors.length===1) return locate(cb)
      const slot={left:100,top:100,width:24,height:36}
      if(!geometry) return cb([slot])
      cb(this.selectors.map(key=>key==='.felt'?{left:0,top:0,width:844,height:390}:
        key==='.hand .stone'?Array(14).fill({left:680,top:292,width:40,height:76}):
        key.includes('river')?slot:{left:40,top:300,right:804,bottom:390,width:764,height:90}))
    },
  })}
  vm.runInNewContext(source,{
    wx,Page:definition=>{page=definition},
    require:path=>{
      if(path==='../../room') return api
      if(path==='../../fair/receipts') return {observe:()=>({status:'pending'})}
      return load(path)
    },
    Date:class extends Date {static now(){return time}},
    setTimeout:schedule,
    clearTimeout:id=>timers.delete(id),
  })
  page.active=true
  page.data.sound=false
  const render=page.render
  page.render=function(){stage.renders++;return render.call(this)}
  page.setData=(patch,done)=>{
    const json=JSON.stringify(patch),bytes=Buffer.byteLength(json)
    stage.calls++
    stage.bytes+=bytes
    if(Object.keys(patch).every(k=>JSON.stringify(page.data[k])===JSON.stringify(patch[k]))) {
      stage.unchangedCalls++
      stage.unchangedBytes+=bytes
    }
    if(patch.hand && patch.players) stage.boardBytes.push(bytes)
    if(patch.discardFlight?.length) stage.animations++
    if('pendingDiscard' in patch) {
      const p=patch.pendingDiscard
      const event=!p?'cleared':p.target?'target':p.confirmed?'confirmed':'preview'
      if(p?.confirmed && !page.data.pendingDiscard?.confirmed)timeline.confirmed=time
      timeline[event]=time
      if(event==='target' || event==='preview') stage.animations++
    }
    Object.assign(page.data,patch)
    if(done && callbackMs) schedule(done,callbackMs)
    else done?.()
  }
  function measure(fn) {
    stage={renders:0,calls:0,bytes:0,unchangedCalls:0,unchangedBytes:0,boardBytes:[],animations:0}
    fn()
    return stage
  }
  return {page,advance,measure,timeline}
}

function replay(before,after,changed,replyMs) {
  const {page,advance,measure,timeline}=tableHarness()
  const join=measure(()=>page.accept(structuredClone(before)))
  assert.equal(page.g.actor,0)
  const preview=measure(()=>assert.ok(page.startPendingDiscard(13)))
  advance(replyMs)
  const confirm=measure(()=>page.accept(structuredClone(after)))
  assert.ok(page.data.pendingDiscard?.confirmed)
  const landing=measure(()=>advance(replyMs+650))
  assert.equal(page.data.pendingDiscard,null)
  const repeat=measure(()=>page.accept(structuredClone(after)))
  // Same gameplay version, but a private draw preference has changed.
  const preference=measure(()=>page.accept(structuredClone(changed)))
  assert.ok(page.data.drawConsent.privateDraw.enabled)
  const stale=measure(()=>page.accept(structuredClone(before)))
  assert.equal(page.version,after.version)
  return {replyMs,timeline,join,preview,confirm,landing,repeat,preference,stale}
}

export async function renderProbe() {
  return localRun(async env=>{
    const mid=await fixture(env,'mid')
    const before=(await mid.state(mid.seat,0)).data.room
    const after=(await mid.turn(13)).data.room
    const changed=(await mid.privateDraw(mid.seat)).data.room
    assert.equal(changed.version,after.version)
    assert.equal(after.drawConsent.privateDraw.enabled,false)
    return [60,270].map(delay=>replay(before,after,changed,delay))
  })
}

if(import.meta.main) console.log(JSON.stringify(await renderProbe(),null,2))
