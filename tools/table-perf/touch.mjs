import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {loadavg} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
import vm from 'node:vm'
import {localRun,fixture} from './local.mjs'
import {now} from './loopback.mjs'
import {pageSource} from './render.mjs'
import {distribution} from './run.mjs'

const root=new URL('../../miniprogram/mahjong/',import.meta.url)
const pageRequire=createRequire(new URL('pages/table/table.js',root))
const receiptFile=new URL('fair/receipts.js',root)
const receiptRequire=createRequire(receiptFile)
const receiptScript=new vm.Script(readFileSync(receiptFile,'utf8'))
const tableScript=new vm.Script(pageSource)
// Only swap the returning player's refresh method. Both arms use the same
// board rendering and the real timers. No delay override in the harness.
const prior=readFileSync(new URL('./refresh.3e5d169.txt',import.meta.url),'utf8')
assert.equal(createHash('sha256').update(prior).digest('hex'),'fdfd196e3e228fe4519bc6f5c205210f544c062cb2475c2aa24d5f6b198f06dd')
const refresh=/^  async refresh\([^\n]*?\) \{\n[\s\S]*?^  \},\n/gm
assert.equal(pageSource.match(refresh)?.length,1)
const baseline=new vm.Script(pageSource.replace(refresh,()=>prior))
const seats=[0,1,2,3]

// Private proof state for each synthetic phone. Run the real observe() and
// witness checks, replacing only the persistent device store with a Map.
function receipts() {
  const records=new Map()
  const memory={storage:'receipts',pendingKey:'offers',
    read:key=>structuredClone(records.get(key)||[]),
    put:(key,value)=>records.set(key,structuredClone(value))}
  const module={exports:{}}
  receiptScript.runInNewContext({module,require:path=>
    path==='../../wall-receipt-storage'?memory:receiptRequire(path)})
  return module.exports
}

function phone(mid,seat,initial,mode,run) {
  const proof=receipts()
  const trace={parked:Promise.withResolvers(),snapshot:Promise.withResolvers(),flights:0,updates:0}
  const timers=new Set()
  let closed=false
  function later(fn,ms) {
    if(closed) return
    const id=setTimeout(()=>{
      timers.delete(id)
      try { Promise.resolve(fn()).catch(run.fail) } catch(error) { run.fail(error) }
    },ms)
    timers.add(id)
    return id
  }
  const wx={
    getStorageSync:()=>undefined,
    showToast:()=>run.fail(Error('page rejected the operation')),
    createSelectorQuery:()=>({
      selectors:[],in(){return this},select(key){this.selectors.push(key);return this},
      boundingClientRect(){return this},
      exec(cb){cb(this.selectors.map(key=>key.includes('river')?
        {left:100,top:100,width:24,height:36}:{left:40,top:300,width:764,height:90}))},
    }),
  }
  const api={call(action,body) {
    assert.equal(body.id,mid.id)
    assert.ok(['mjturn','mjstate'].includes(action))
    if(action==='mjturn') {
      assert.ok(seat===mid.seat && body.kind==='discard' && body.index===13)
      run.sends++
      trace.sent=now()
    }
    const epoch=page.visibilityEpoch
    if(body.wait) {
      trace.requested??=now()
      if(trace.fullRead) trace.renewals=(trace.renewals || 0)+1
    }
    if(body.version===0) trace.fullRead=true
    const reply=Promise.withResolvers()
    const parked=body.wait ? parked=>{if(parked) trace.parked.resolve()} : undefined
    const task=mid.request(seat,action,body,parked,data=>{
      if(epoch===page.visibilityEpoch && data.room?.version===mid.version+1) trace.decoded??=now()
      if(action==='mjturn') trace.ack=now()
      reply.resolve(data)
    })
    task.catch(error=>{reply.reject(error);run.fail(error)})
    run.requests.push({action,task})
    return reply.promise
  }}
  let page
  const script=seat===0 && mode.startsWith('prior') ? baseline : tableScript
  script.runInNewContext({wx,Page:p=>{page=p},setTimeout:later,clearTimeout,
    require:path=>path==='../../room'?api:path==='../../fair/receipts'?proof:pageRequire(path)})
  page.setData=(patch,done)=>{
    const t=now()
    if(run.start && seat===mid.seat && trace.updates && patch.players) {
      trace.repeat={patch,previous:{...page.data}}
    }
    Object.assign(page.data,patch)
    if(run.start) {
      const pending=patch.pendingDiscard
      if(pending && !pending.confirmed) trace.preview??=t
      if(pending?.target) {trace.target=t;run.target.resolve()}
      if(patch.players && page.version===mid.version+1) {
        const relative=(mid.seat-seat+4)%4
        const last=patch.players[relative].river.at(-1)
        assert.ok(last?.latest && last.tile===run.tile)
        trace.updates++
        trace.river??=t
      }
      if(patch.discardFlight?.length) {
        assert.equal(patch.discardFlight[0].tile,run.tile)
        trace.flights++
        trace.flight=t
        if(++run.flights===3) run.peers.resolve()
      }
    }
    done?.()
  }
  page.onLoad({id:mid.id})
  page.data.sound=false
  page.active=true
  page.accept(structuredClone(initial))
  assert.equal(page.wallReceipt?.status,'pending')
  const schedule=page.schedule
  page.schedule=function(ms) {
    // Stop only after receiving the new version.
    if(this.version!==mid.version) return
    if(trace.fullRead && trace.scheduled===undefined) {
      trace.scheduled=now()
      trace.snapshot.resolve()
    }
    schedule.call(this,ms)
  }
  page.problem=run.fail
  return {page,trace,close(){closed=true;for(const id of timers) clearTimeout(id)}}
}

function swipe(y,end=false) {
  const touch={identifier:1,clientX:410,clientY:y}
  return {currentTarget:{dataset:{index:13}},touches:end?[]:[touch],changedTouches:[touch]}
}

async function sample(mid,initial,mode) {
  const failure=Promise.withResolvers()
  const run={sends:0,flights:0,requests:[],target:Promise.withResolvers(),peers:Promise.withResolvers(),
    fail:failure.reject,tile:initial[mid.seat].game.players[0].hand[13]}
  const devices=seats.map(i=>phone(mid,i,initial[i],mode,run))
  const timeout=setTimeout(()=>run.fail(Error('incomplete swipe or table update')),4000)
  async function play() {
    const owner=devices[mid.seat],others=devices.filter(d=>d!==owner)
    const returning=mode!=='subscribed'
    const outstanding=mode.endsWith('Outstanding')
    const armed=returning && !outstanding ? devices.slice(1) : devices
    const readers=armed.map(d=>d.page.refresh(true))
    await Promise.all(armed.map(d=>d.trace.parked.promise))
    if(returning) {
      const front=devices[0]
      front.trace.requested=undefined
      front.page.onHide()
      front.page.onShow()
      await front.trace.snapshot.promise
      assert.ok(front.trace.fullRead && !front.page.needsSnapshot)
      // Same starting point in both arms. Never wait for the candidate to park.
      await delay(30)
    }
    owner.page.startSwipe(swipe(310))
    owner.page.moveSwipe(swipe(230))
    assert.ok(owner.page.data.swipeArmed)
    const up=swipe(230,true)
    run.start=now()
    const send=owner.page.endSwipe(up)
    await Promise.all([send,...readers,run.target.promise,run.peers.promise])
    assert.equal(run.sends,1)
    const replies=await Promise.all(run.requests.map(r=>r.task))
    const action=replies[run.requests.findIndex(r=>r.action==='mjturn')]
    for(const {page,trace} of devices) {
      assert.equal(page.version,mid.version+1)
      assert.equal(page.wallReceipt?.status,'pending')
      assert.ok(!page.wallReceipt.conflict)
      assert.ok(page.g.players.slice(1).every(p=>!p.hand))
      assert.ok(trace.decoded<=trace.river)
    }
    const {trace:self}=owner
    const peers=others.map(d=>d.trace)
    assert.ok(self.preview<=self.sent && self.sent<=action.entered && action.entered<=self.ack)
    assert.ok(self.river<=self.target)
    const repeat=self.repeat
    const duplicate=repeat && Object.keys(repeat.patch).every(key=>
      JSON.stringify(repeat.previous[key])===JSON.stringify(repeat.patch[key]))
    assert.ok(peers.every(p=>p.flights===1 && p.flight>=p.river))
    assert.equal(self.flights,0)
    const t=run.start
    const front=devices[0].trace
    const arrival=peers.map(p=>p.river-t), flights=peers.map(p=>p.flight-t)
    return {
      previewMs:self.preview-t,sendMs:self.sent-t,serverEntryMs:action.entered-t,
      serverHandlerMs:action.metrics.handlerMs,ackMs:self.ack-t,selfRiverMs:self.river-t,
      landTargetMs:self.target-t,peerRiverMs:arrival,peerFlightMs:flights,
      allRiversMs:Math.max(...arrival),allFlightsMs:Math.max(...flights),
      peerLogicMs:peers.map(p=>p.river-p.decoded),
      otherTwoRiversMs:Math.max(...arrival.slice(1)),seatZeroRiverMs:front.river-t,
      peerUpdates:peers.reduce((n,p)=>n+p.updates,0),selfUpdates:self.updates,
      repeatedBoardBytes:duplicate?Buffer.byteLength(JSON.stringify(repeat.patch)):0,
      ...(returning?{snapshotToReleaseMs:t-front.scheduled,nextRequestMs:front.requested-t,renewals:front.renewals}:{}),
    }
  }
  try {return await Promise.race([play(),failure.promise])}
  finally {
    clearTimeout(timeout)
    devices.forEach(d=>d.close())
  }
}

export async function touchBenchmark({samples=20,warmup=2}={}) {
  if(!Number.isInteger(samples)||samples<1||samples>100||
     !Number.isInteger(warmup)||warmup<0||warmup>10) throw new RangeError('invalid samples or warmup')
  return localRun(async env=>{
    const mid=await fixture(env,'mid')
    assert.equal(mid.seat,3)
    const initial=await Promise.all(seats.map(async i=>(await mid.state(i,0)).data.room))
    const groups={subscribed:{},prior:{},current:{},priorOutstanding:{},currentOutstanding:{}}
    const load1Start=loadavg()[0]
    for(let i=-warmup;i<samples;i++) {
      const order=Object.keys(groups)
      if(i%2) order.reverse()
      for(const mode of order) {
        const row=await sample(mid,initial,mode)
        mid.reset()
        if(i>=0) for(const [key,value] of Object.entries(row))
          (groups[mode][key]??=[]).push(...[value].flat())
      }
    }
    const scenarios={}
    for(const [mode,metrics] of Object.entries(groups)) {
      scenarios[mode]=Object.fromEntries(Object.entries(metrics).map(([k,v])=>[k,distribution(v)]))
    }
    return {samples,warmup,node:process.version,separateProcess:env.separateProcess,load1Start,load1End:loadavg()[0],scenarios}
  },'split',6) // four reads, a resumed page and the active player's action
}

if(import.meta.main) {
  if(process.argv.length>4) throw Error('usage: node tools/table-perf/touch.mjs [samples] [warmup]')
  const [samples,warmup]=process.argv.slice(2).map(Number)
  console.log(JSON.stringify(await touchBenchmark({samples,warmup}),null,2))
}
