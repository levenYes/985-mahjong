import assert from 'node:assert/strict'
import test from 'node:test'
import {act,deal,perspective} from '../server/poker/engine.mjs'
import {createTableSound} from '../miniprogram/poker/sound.js'

// Exercise the actual public hand format. Nothing in these tests plays audio.
function table(me=0,stacks=[10000,10000]) {
  const hand=deal(stacks,0)
  const room=(extra={})=>({id:'table',me,number:1,version:hand.history.length,
    phase:hand.result?'settled':'playing',hand:perspective(hand,me),...extra})
  const move=(action,raiseTo)=>{
    act(hand,hand.actor,{action,raiseTo})
    return room()
  }
  return {room,move}
}

function speaker(t) {
  const played=[], timers=new Map()
  let current,serial=0
  t.mock.method(globalThis,'setTimeout',fn=>{timers.set(++serial,fn); return serial})
  t.mock.method(globalThis,'clearTimeout',id=>{timers.delete(id)})
  const wx={
    createInnerAudioContext() {
      const clip={
        onEnded(fn){this.end=fn},onError(fn){this.fail=fn},onStop(fn){this.stopped=fn},
        play(){played.push(this.src)},
        stop(){this.stopped?.()},
        destroy(){this.destroyed=true; if(current===this)current=null}
      }
      if(current)played.push('overlapping audio')
      current=clip
      return clip
    }
  }
  const sound=createTableSound(wx)
  const names=()=>played.map(src=>{
    assert.match(src,/^\/poker\/sfx\/[a-z]+\.mp3$/)
    return src.slice(11,-4)
  })
  function drain() {
    for(let n=0;current;n++) {
      assert.ok(n<12,'音效队列应有上限')
      assert.ok(timers.size<=1)
      current.end()
    }
    assert.equal(timers.size,0)
    const sequence=names()
    played.length=0
    return sequence
  }
  t.after(()=>{
    sound.destroy()
    assert.ok(!current)
    assert.equal(timers.size,0)
  })
  return {sound,wx,drain,names,timers,get current(){return current}}
}

test('新开单人桌发牌并提示轮次，轮询、无关版本变化、迟到回包不重播',t=>{
  const {sound,drain}=speaker(t)
  const {room,move}=table()
  sound.update(null)
  const first=room()
  sound.update(first)
  sound.update(room())
  assert.deepEqual(drain(),['deal','turn'])
  sound.update(move('call'))
  sound.update(first)
  sound.update(room({version:4}))
  assert.deepEqual(drain(),['call'])
  sound.update(room({version:5}))
  assert.deepEqual(drain(),[])
})

test('好友桌盲注不播，过牌后仍轮到同一人也能听到翻牌、轮次和首次下注',t=>{
  const {sound,drain}=speaker(t)
  const {room,move}=table(1)
  sound.update(room({version:1,phase:'waiting',number:0,hand:null}))
  sound.update(room())
  assert.deepEqual(drain(),['deal'])
  sound.update(move('call'))
  assert.deepEqual(drain(),['call','turn'])
  sound.update(move('check'))
  assert.deepEqual(drain(),['check','deal','turn'])
  sound.update(move('raise',200))
  assert.deepEqual(drain(),['raise'])
  sound.update(move('fold'))
  assert.deepEqual(drain(),['fold','win'])
  sound.update(room({version:20,phase:'finished'}))
  assert.deepEqual(drain(),[])
  const next=table(1,[50,100]).room({version:21,number:2})
  sound.update(next)
  assert.deepEqual(drain(),['deal','win'],'盲注直接结算，不补播两次全下')
})

test('加注全下和跟注全下都只响一次，自动跑完公共牌只发一次牌、收一次池',t=>{
  const {sound,drain}=speaker(t)
  const {room,move}=table(1)
  sound.update(room())
  sound.update(move('raise',10000))
  assert.deepEqual(drain(),['allin','turn'])
  sound.update(move('call'))
  sound.update(room())
  assert.deepEqual(drain(),['allin','deal','win'])
})

test('快速多步只保留近期动作，跨街的牌声在新街首个动作之前',t=>{
  const {sound,drain}=speaker(t)
  const {room,move}=table(2,Array(8).fill(10000))
  sound.update(room())
  for(let i=0;i<5;i++)move('fold')
  move('call')
  sound.update(move('call'))
  assert.deepEqual(drain(),['fold','call','call','turn'])
  move('check')
  sound.update(move('raise',200))
  assert.deepEqual(drain(),['check','deal','raise','turn'])
})

test('操作已生效时撤下旧轮次提示，快速结算时不再补播旧动作',t=>{
  const s=speaker(t)
  const {room,move}=table()
  s.sound.update(null)
  s.sound.update(room())
  s.sound.update(move('call'))
  assert.deepEqual(s.drain(),['deal','call'])
  s.sound.update(move('check'))
  s.sound.update(move('raise',100))
  const old=s.current
  s.sound.update(move('fold'))
  assert.ok(old.destroyed)
  old.end()
  assert.deepEqual(s.drain(),['check','fold','win'])
})

test('冷回桌或切后台恢复只提示当下轮次，已收池不重播，换座和离桌中止旧声音',t=>{
  const s=speaker(t)
  const {room,move}=table(1)
  s.sound.update(move('call'))
  assert.deepEqual(s.drain(),['turn'])
  s.sound.pause()
  s.sound.update(room())
  s.sound.update(room())
  assert.deepEqual(s.drain(),['turn'])
  s.sound.pause()
  move('check')
  move('raise',100)
  s.sound.update(room())
  assert.deepEqual(s.drain(),[])
  s.sound.pause()
  s.sound.update(move('fold'))
  assert.deepEqual(s.drain(),[])
  s.sound.update(table().room({id:'other'}))
  const turn=s.current
  s.sound.update(table(1).room({id:'other'}))
  assert.ok(turn.destroyed)
  s.sound.preview()
  s.sound.update(null)
  assert.ok(!s.current)
  assert.deepEqual(s.drain(),['turn','turn'])
})

test('关闭、隐藏和销毁立即清空，静音期间的动作及失效回调不能唤醒旧音效',t=>{
  const s=speaker(t)
  const {room,move}=table(1)
  s.sound.update(room())
  s.sound.update(move('call'))
  const call=s.current
  s.sound.setEnabled(false)
  assert.ok(call.destroyed)
  assert.equal(s.timers.size,0)
  s.sound.preview()
  s.sound.update(move('check'))
  s.sound.setEnabled(true)
  s.sound.preview()
  const turn=s.current
  call.end()
  call.fail()
  assert.equal(s.current,turn)
  s.sound.pause()
  assert.ok(turn.destroyed)
  s.sound.update(room())
  assert.deepEqual(s.drain(),['call','turn','turn'])
  s.sound.update(move('raise',100))
  s.sound.destroy()
  s.sound.setEnabled(true)
  s.sound.preview()
  s.sound.update(move('fold'))
  assert.deepEqual(s.drain(),['raise'])
})

test('播放失败、没有回调或平台不支持音频不阻断后续行动',t=>{
  const s=speaker(t)
  const {room,move}=table()
  s.sound.update(null)
  s.sound.update(room())
  s.current.fail()
  assert.deepEqual(s.names(),['deal','turn'])
  assert.equal(s.timers.size,1)
  const hung=s.current
  const [expire]=s.timers.values()
  expire()
  assert.ok(hung.destroyed)
  const create=s.wx.createInnerAudioContext
  s.wx.createInnerAudioContext=()=>{throw Error('no device')}
  s.sound.update(move('call'))
  s.wx.createInnerAudioContext=()=>{
    const clip=create()
    clip.play=()=>{throw Error('no decoder')}
    return clip
  }
  s.sound.preview()
  assert.ok(!s.current)
  s.wx.createInnerAudioContext=create
  s.sound.update(move('check'))
  assert.deepEqual(s.drain(),['deal','turn','check','deal'])
  const silent=createTableSound({})
  silent.update(room())
  silent.preview()
  silent.destroy()
})

test('解码超时优先提醒当前行动，旧定时器不能跳过新的声音',t=>{
  const s=speaker(t)
  const {room,move}=table(2,Array(8).fill(10000))
  s.sound.update(room())
  for(let i=0;i<5;i++)s.sound.update(move('fold'))
  s.sound.update(move('call'))
  s.sound.update(move('call'))
  assert.equal(s.timers.size,1)
  const [expire]=s.timers.values()
  expire()
  const turn=s.current
  assert.deepEqual(s.names(),['fold','turn'])
  expire()
  assert.equal(s.current,turn)
  assert.deepEqual(s.drain(),['fold','turn'])
})

test('大厅同步到另一台设备已开打或收池的牌局，不把历史当成新开局',t=>{
  const {sound,drain}=speaker(t)
  const {move}=table(1)
  sound.update(null)
  sound.update(move('call'))
  assert.deepEqual(drain(),['turn'])
  sound.update(null)
  move('raise',200)
  sound.update(move('fold'))
  assert.deepEqual(drain(),[])
})
