import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import clock from '../../miniprogram/mahjong/exchange-clock.js'
import {fixture,localRun} from './local.mjs'
import {pageSource,tableHarness} from './render.mjs'

// A carries the verbatim pre-change method, including its original timers.
// B uses the checkout's complete page with no render or coach suppression.
const prior=readFileSync(new URL('./exchange-feedback.b1a70e0.txt',import.meta.url),'utf8')
const sha256=text=>createHash('sha256').update(text).digest('hex')
assert.equal(sha256(prior),'b802d2a98b0e52e893dae4b151b6b12fa9327990cb6f313836dd4ebdf2818c8d')
const method=/^  exchangeFeedback\([^\n]*?\) \{\n[\s\S]*?^  \},\n/gm
assert.equal(pageSource.match(method)?.length,1,'expected exactly one exchangeFeedback method')
const baseline=pageSource.replace(method,()=>prior)

function pair(options) {
  const a=tableHarness(options,baseline), b=tableHarness(options)
  for(const {page} of [a,b]) {
    const submit=page.setData
    page.pickedHistory=[]
    page.setData=(patch,done)=>{
      if(patch.hand && patch.players) page.pickedHistory.push(patch.picked)
      submit(patch,done)
    }
  }
  function state({page:p,timeline}) {
    return JSON.parse(JSON.stringify({data:p.data,timeline,picks:p.picks,version:p.version,
      shownTips:[...(p.shownTips || [])],lastEvent:p.lastEvent,lastPhase:p.lastPhase,
      deadline:p.turnDeadline,motion:p.motion}))
  }
  function step(label,action) {
    const [left,right]=[a,b].map(h=>h.measure(()=>action(h)))
    assert.ok(isDeepStrictEqual(state(a),state(b)),label+' changed page state')
    return {a:left,b:right,savedBytes:left.bytes-right.bytes}
  }
  const accept=(label,room)=>step(label,({page})=>page.accept(structuredClone(room)))
  const advance=ms=>step('timer '+ms,h=>h.advance(ms))
  return {a,b,step,accept,advance}
}

function discard({before,after,changed},replyMs,callbackMs) {
  const {a,b,accept,step,advance}=pair({callbackMs,geometry:true})
  a.page.resumePending=b.page.resumePending=true
  const join=accept('mid-game join',before)
  // Allow the prior discard's layout callback to fire before the next tap.
  const flushed=advance(callbackMs)
  const flights=join.b.animations+flushed.b.animations
  assert.equal(flights,join.a.animations+flushed.a.animations)
  const returnNotice=!!b.page.data.returnNotice
  step('preview',({page})=>assert.ok(page.startPendingDiscard(13)))
  advance(callbackMs+replyMs)
  accept('confirmation',after)
  assert.ok(b.page.data.pendingDiscard?.confirmed && !b.page.data.returnNotice)
  const targetAt=callbackMs+replyMs+callbackMs
  if(callbackMs) {
    advance(targetAt-1)
    assert.ok(!b.page.data.pendingDiscard.target)
  }
  advance(targetAt)
  assert.ok(b.page.data.pendingDiscard.target)
  advance(targetAt+279)
  assert.ok(b.page.data.pendingDiscard.target)
  advance(targetAt+280)
  assert.equal(b.page.data.pendingDiscard,null)
  const repeat=accept('identical snapshot',after)
  assert.equal(repeat.b.animations,0)
  assert.equal(b.page.data.drawConsent.privateDraw.enabled,false)
  accept('same version preference',changed)
  const preferenceChanged=b.page.data.drawConsent.privateDraw.enabled
  assert.equal(accept('stale version',before).b.bytes,0)
  advance(1100)
  assert.equal(b.page.version,after.version)
  const timeline=Object.fromEntries(Object.entries(b.timeline).map(([key,t])=>[key,t-callbackMs]))
  return {replyMs,callbackMs,join,flights,returnNotice,preferenceChanged,timeline}
}

const ends=[clock.diceEnd,clock.flightEnd,clock.flipEnd,clock.revealEnd,clock.landed,clock.glowEnd]
const labels=['dice','flight','flip','hold','land','glow','done']
function exchange({before,after,indices},age,fromSelection=false) {
  const {a,b,step,accept,advance}=pair({geometry:true})
  for(const {page} of [a,b]) {
    page.coachEnabled=true
    page.mutedTips=[]
  }
  // Enable the teaching surface on a synthetic four-seat snapshot, with no bots.
  if(fromSelection) {
    accept('choosing',{...before,practice:true})
    assert.equal(b.page.data.coachTip?.id,'exchange')
    for(const index of indices) step('pick',({page})=>page.pick({currentTarget:{dataset:{index}}}))
    assert.equal(b.page.data.picked,3)
    a.page.pickedHistory=[]
    b.page.pickedHistory=[]
  }
  const join=accept('received '+age,{...after,practice:true,exchangeAge:age})
  const pickedA=a.page.pickedHistory.slice(),pickedB=b.page.pickedHistory.slice()
  const stages=[]
  let coachAt
  // Check immediately before and at each transition, including resumed stages.
  const points=[age,...ends.flatMap(t=>[t-1,t]).filter(t=>t>age)]
  for(const elapsed of points) {
    advance(elapsed-age)
    const {data}=b.page
    const idx=ends.filter(t=>elapsed>=t).length
    const stage=data.motionStage || (data.exchangeGlow?'glow':'done')
    assert.equal(stage,labels[idx])
    if(stages.at(-1)!==stage) stages.push(stage)
    assert.equal(data.exchangeGlow,stage==='glow')
    if(elapsed<clock.landed) {
      assert.equal(data.coachTip?.id,fromSelection?'exchange':undefined)
      if(stage==='dice' || stage==='flight') {
        assert.deepEqual(Array.from(data.hand,p=>p.tile),before.game.players[0].hand)
      }
      if(stage==='hold') assert.deepEqual(Array.from(data.exchangeFaces,p=>p.tile),after.game.received)
      assert.equal(data.flightTiles.length,12)
      assert.equal(data.arrivals.length,3)
      assert.equal(data.openingRoll?.length||0,stage==='dice'?2:0)
      assert.equal(data.exchangeFaces?.length||0,stage==='hold'?3:0)
      if(elapsed===age) assert.equal(data.motionDelay,(ends[idx-1]||0)-age)
    } else {
      assert.ok(data.coachTip && data.coachTip.id!=='exchange')
      coachAt??=elapsed
      assert.deepEqual(Array.from(data.hand,p=>p.tile),after.game.players[0].hand)
    }
    assert.equal(data.picked,0)
  }
  advance(coachAt-age+8499)
  assert.ok(b.page.data.coachTip)
  advance(coachAt-age+8500)
  assert.equal(b.page.data.coachTip,null)
  return {age,fromSelection,join,pickedA,pickedB,stages,coachAt}
}

export async function compareRenders() {
  return localRun(async env=>{
    const mid=await fixture(env,'mid')
    const before=(await mid.state(mid.seat,0)).data.room
    const after=(await mid.turn(13)).data.room
    const changed=(await mid.privateDraw(mid.seat)).data.room
    assert.equal(after.version,changed.version)
    // Keep the prior benchmark's exact selector stub as a separate control.
    const original=pair().accept('original mid-game probe',before)
    const afterGlow=pair().accept('late mid-game probe',{...before,exchangeAge:clock.glowEnd+1000})
    const discards=[0,16].flatMap(callback=>[60,270].map(reply=>discard({before,after,changed},reply,callback)))
    const hand=await fixture(env,'exchange')
    const resumes=[0,...ends.flatMap(end=>[end-1,end]),clock.glowEnd+1000]
    return {baselineSha256:sha256(baseline),pageSha256:sha256(pageSource),
      original,afterGlow,discards,exchange:[exchange(hand,0,true),...resumes.map(age=>exchange(hand,age))]}
  })
}

if(import.meta.main) console.log(JSON.stringify(await compareRenders(),null,2))
