import assert from 'node:assert/strict'
import {arch, platform, loadavg} from 'node:os'
import {localRun, fixture} from './local.mjs'

export function distribution(samples) {
  assert.ok(samples.length && samples.every(Number.isFinite))
  const sorted=samples.toSorted((a,b)=>a-b)
  const at=p=>Number(sorted[Math.ceil(p*sorted.length)-1].toFixed(4))
  return {n:sorted.length,p50:at(.5),p95:at(.95),p99:at(.99),max:at(1)}
}

const summarize=group=>Object.fromEntries(Object.entries(group).map(([key,values])=>[key,distribution(values)]))
function add(group,key,value) {
  (group[key]??=[]).push(value)
}
function checkView(reply,seat,version) {
  const {room}=reply.data
  assert.equal(room.version,version)
  assert.equal(room.game.viewSeat,seat)
  assert.ok(room.game.players[0].hand.length)
  assert.ok(room.game.players.slice(1).every(p=>!p.hand))
  return room.game
}

// Preserve covariance. Summarize the stages of the same slowest requests,
// never subtract independent percentiles.
function slowest(http) {
  const order=http.httpMs.map((_,i)=>i).sort((a,b)=>http.httpMs[b]-http.httpMs[a])
    .slice(0,Math.ceil(http.httpMs.length/100))
  const result={n:order.length}
  for(const [key,list] of Object.entries(http)) {
    if(key.endsWith('Ms')) result[key]=Number((order.reduce((sum,i)=>sum+list[i],0)/order.length).toFixed(4))
  }
  return result
}

export async function benchmark({samples=200,warmup=20,mode='shared'}={}) {
  if(!['shared','split'].includes(mode)) throw new RangeError('expected shared or split')
  if(!Number.isInteger(samples) || samples<1 || samples>1000 ||
     !Number.isInteger(warmup) || warmup<0 || warmup>200) throw new RangeError('invalid samples or warmup')
  const start=performance.now()
  const runtime={mode,node:process.version,platform:platform(),arch:arch(),load1Start:loadavg()[0]}
  return localRun(async env=>{
    runtime.separateProcess=env.separateProcess
    const claim=await fixture(env,'meld'), win=await fixture(env,'win'), mid=await fixture(env,'mid')
    const setupMs=performance.now()-start
    const http={},delivery={},simulation={}
    const others=[0,1,2,3].filter(i=>i!==mid.seat)
    const v=mid.version
    assert.equal(mid.seat,3)
    for(let i=-warmup;i<samples;i++) {
      assert.ok(performance.now()-start<45000,'reduce samples to avoid replay archiving')
      function collect(name,reply) {
        if(i>=0) for(const [k,value] of Object.entries(reply.metrics)) add(http[name]??={},k,value)
        return reply
      }
      let restoreMs=0
      function restore(position) {
        const t=performance.now()
        position.reset()
        restoreMs+=performance.now()-t
      }
      for(const kind of ['pon','openKan','win']) {
        const position=kind==='win'?win:claim
        const reply=collect(kind,await position.respond(kind))
        const g=checkView(reply,position.seat,position.version+1)
        if(kind==='win') {
          assert.equal(g.phase,'ended')
          assert.equal(g.results[0].seat,0)
          assert.notEqual(g.results[0].source,null)
        } else assert.equal(g.players[0].melds[0].kind,kind)
        restore(position)
      }
      const poll=collect('poll',await mid.state(0,v))
      assert.equal(poll.data.unchanged,true)
      assert.ok(!poll.data.room)
      checkView(collect('reconnect',await mid.state(0,0)),0,v)
      checkView(collect('discard',await mid.turn(13)),mid.seat,v+1)
      const next=checkView(collect('update',await mid.state(0,v)),0,v+1)
      assert.equal(next.actor,0)
      assert.ok(next.drawn)
      restore(mid)

      // All three listeners must already be parked. Never charge time waiting
      // for a discard to the action that ultimately wakes them.
      const gates=others.map(()=>Promise.withResolvers())
      const waiting=others.map((seat,j)=>mid.state(seat,v,gates[j].resolve))
      const replies=Promise.all(waiting)
      const parked=await Promise.race([Promise.all(gates.map(g=>g.promise)),replies.then(()=>[])])
      assert.deepEqual(parked,[true,true,true])
      const trigger=collect('discardWithWaiters',await mid.turn(13))
      checkView(trigger,mid.seat,v+1)
      const peers=await replies
      for(const [j,peer] of peers.entries()) {
        checkView(collect('waiter',peer),others[j],v+1)
        assert.equal(peer.data.liveWait,true)
        assert.ok(peer.entered<=trigger.start && peer.finished>=trigger.entered)
        if(i>=0) {
          add(delivery,'oneSeatMs',peer.end-trigger.start)
          add(delivery,'beforeTriggerMs',trigger.start-peer.start)
        }
      }
      if(i>=0) {
        add(delivery,'allThreeMs',Math.max(...peers.map(p=>p.end))-trigger.start)
        add(delivery,'serverFanoutMs',Math.max(...peers.map(p=>p.finished))-trigger.entered)
        add(delivery,'threeResponseBytes',peers.reduce((n,p)=>n+p.metrics.responseBytes,0))
      }
      restore(mid)

      // Three foreground snapshot reads compete with a discard on warm sockets.
      const batch=others.map(seat=>mid.state(seat,0))
      const [action,...snapshots]=await Promise.all([mid.turn(13),...batch])
      checkView(collect('discardWithReconnect',action),mid.seat,v+1)
      assert.ok(snapshots.every(s=>s.start<=action.start && s.end>=action.start))
      for(const [j,snapshot] of snapshots.entries()) {
        const seen=snapshot.data.room.version
        assert.ok(seen===v || seen===v+1)
        checkView(collect('parallelReconnect',snapshot),others[j],seen)
      }
      restore(mid)
      if(i>=0) add(simulation,'restoreMs',restoreMs)
    }
    runtime.load1End=loadavg()[0]
    return {runtime,samples,warmup,setupMs,simulation:summarize(simulation),delivery:summarize(delivery),
      slowestPercent:Object.fromEntries(['discard','discardWithWaiters','discardWithReconnect'].map(k=>[k,slowest(http[k])])),
      http:Object.fromEntries(Object.entries(http).map(([name,values])=>[name,summarize(values)]))}
  },mode)
}

if(import.meta.main) {
  if(process.argv.length>5) throw new Error('usage: node tools/table-perf/run.mjs [samples] [warmup] [shared|split]')
  const [samples,warmup]=process.argv.slice(2,4).map(Number)
  console.log(JSON.stringify(await benchmark({samples,warmup,mode:process.argv[4]}),null,2))
}
