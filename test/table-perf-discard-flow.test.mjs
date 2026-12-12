import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {setImmediate} from 'node:timers/promises'
import {fixture,localRun} from '../tools/table-perf/local.mjs'
import {tableHarness} from '../tools/table-perf/render.mjs'

test('整桌更新和出牌确认任意先后，下一次请求都直接等新牌，且只开一条',async()=>{
  await localRun(async env=>{
    const mid=await fixture(env,'mid')
    const before=(await mid.state(mid.seat,0)).data.room
    const after=(await mid.turn(13)).data.room
    for(const order of ['waitFirst','replyFirst','noWait','hide']) {
      const calls=[]
      const api={call(action,body){
        const task=Promise.withResolvers()
        calls.push({action,body,...task})
        return task.promise
      }}
      const {page,measure,advance,timeline}=tableHarness({geometry:true,api})
      measure(()=>page.accept(structuredClone(before)))
      if(order!=='noWait')page.refresh(true)
      const sent=page.send('mjturn',{kind:'discard',index:13})
      const turn=calls.find(c=>c.action==='mjturn')
      const poll=calls.find(c=>c.action==='mjstate')
      assert.ok(turn)
      const reply={room:after}
      if(order==='waitFirst'){
        poll.resolve({...reply,liveWait:true})
        await setImmediate()
        advance(20)
        assert.equal(calls.length,3,'already confirmed, do not wait for the action reply')
        assert.equal(calls[2].body.wait,true)
        assert.equal(calls[2].body.version,after.version)
        assert.ok(page.sending)
        await page.send('mjturn',{kind:'discard',index:13})
        assert.equal(calls.length,3)
      }
      if(order==='hide')page.onHide()
      turn.resolve(reply)
      await sent
      advance(20)
      if (poll && order!=='waitFirst') {
        assert.equal(calls.length,2)
        poll.resolve({...reply,liveWait:true})
        await setImmediate()
      }
      advance(20)
      const next=calls.filter(c=>c!==turn && c!==poll)
      if(order==='hide') {
        assert.equal(next.length,0)
        assert.equal(page.data.pendingDiscard,null)
        continue
      }
      assert.equal(next.length,1,order)
      assert.equal(next[0].action,'mjstate')
      assert.equal(next[0].body.wait,true,order)
      assert.equal(next[0].body.version,after.version)
      assert.equal(timeline.target,0)
      advance(720)
      assert.equal(calls.at(-1),next[0])
      assert.equal(page.data.pendingDiscard,null)
      page.onHide()
      next[0].resolve({unchanged:true,liveWait:true})
      await setImmediate()
    }
  })
})

test('出牌回包晚于下家动作也不中断同步，旧确认不能重播或倒退',async()=>{
  await localRun(async env=>{
    const mid=await fixture(env,'mid')
    const before=(await mid.state(mid.seat,0)).data.room
    const after=(await mid.turn(13)).data.room
    await mid.request(0,'mjturn',{id:mid.id,version:after.version,round:after.game.round,kind:'discard',index:13})
    const next=(await mid.state(mid.seat,0)).data.room
    const reply=Promise.withResolvers(),reads=[]
    const api={call(action,body){
      if(action==='mjturn')return reply.promise
      assert.ok(body.wait)
      const task=Promise.withResolvers()
      reads.push(task)
      return task.promise
    }}
    const {page,measure,advance}=tableHarness({geometry:true,api})
    measure(()=>page.accept(before))
    const first=page.refresh(true)
    const sent=page.send('mjturn',{kind:'discard',index:13})
    reads[0].resolve({room:after,liveWait:true})
    await first
    advance(400)
    assert.equal(page.data.pendingDiscard,null)
    reads[1].resolve({room:next,liveWait:true})
    await setImmediate()
    advance(401)
    assert.equal(page.version,next.version)
    assert.equal(reads.length,3)
    const flight=page.data.discardFlight[0]
    assert.ok(flight)
    reply.resolve({room:after})
    await sent
    advance(450)
    assert.equal(page.version,next.version)
    assert.equal(page.data.discardFlight[0],flight)
    assert.equal(reads.length,3)
    page.onHide()
    reads[2].resolve({unchanged:true,liveWait:true})
    await setImmediate()
  })
})

test('慢回包时不悬牌，取得真实落点马上落牌，缺失和过期的坐标不能补飞',async()=>{
  await localRun(async env=>{
    const mid=await fixture(env,'mid')
    const before=(await mid.state(mid.seat,0)).data.room
    const after=(await mid.turn(13)).data.room
    for(const end of ['land','missing','hide','newEvent']){
      let locate
      const {page,measure,advance,timeline}=tableHarness({locate:cb=>{locate=cb}})
      measure(()=>page.accept(structuredClone(before)))
      page.discardTouch={round:page.g.round,number:page.g.eventNumber,tile:page.g.players[0].hand[13],x:213,y:302}
      page.startPendingDiscard(13)
      advance(550)
      assert.ok(!page.data.pendingDiscard.target)
      assert.equal(page.data.pendingDiscard.confirmed,false)
      page.accept(structuredClone(after))
      assert.ok(locate)
      advance(600)
      if(end==='hide') page.onHide()
      if(end==='newEvent') {
        const newer=structuredClone(after)
        newer.version++
        newer.game.eventNumber++
        newer.game.event={seat:1,text:'碰'}
        page.accept(newer)
      }
      locate([end==='missing'?null:{left:120,top:90,width:24,height:32}])
      if(end==='land'){
        assert.equal(timeline.target,600)
        assert.match(page.data.pendingDiscard.target,/--from-x:213px;--from-y:302px;left:132px;top:106px/)
        assert.equal(!!page.data.pendingDiscard.confirmed,true)
      } else assert.equal(timeline.target,undefined)
      advance(900)
      assert.equal(page.data.pendingDiscard,null)
    }
  })
})

test('飞牌在下一次常规机器人动作前落地，中段没有定格关键帧',()=>{
  const read=ext=>readFileSync(new URL('../miniprogram/mahjong/pages/table/table.'+ext,import.meta.url),'utf8')
  const styles=read('wxss'),template=read('wxml')
  assert.match(styles,/animation:to-river \.32s cubic-bezier/)
  assert.doesNotMatch(styles,/lift-discard|23%,62%/)
  assert.match(template,/wx:if="{{pendingDiscard && pendingDiscard.target}}"/)
  assert.match(styles,/\.stone\.pending-stone \.tile-body/)
})
