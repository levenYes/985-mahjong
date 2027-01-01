import assert from 'node:assert/strict'
import test from 'node:test'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {act,deal,perspective} from '../server/poker/engine.mjs'
import {createTableSound} from '../miniprogram/poker/sound.js'

// Exercise the actual public hand format. Nothing in these tests plays audio.
function table(me=0,stacks=[10000,10000],rules) {
  const hand=deal(stacks,0,rules)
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
  let current,serial=0,now=0
  const moments=[]
  t.mock.method(Date,'now',()=>now)
  t.mock.method(globalThis,'setTimeout',(fn,delay)=>{timers.set(++serial,{fn,at:now+delay}); return serial})
  function advance(ms) {
    const end=now+ms
    for(;;) {
      const first=[...timers].sort((a,b)=>a[1].at-b[1].at)[0]
      if(!first || first[1].at>end)break
      now=first[1].at
      timers.delete(first[0])
      first[1].fn()
    }
    now=end
  }
  t.mock.method(globalThis,'clearTimeout',id=>{timers.delete(id)})
  const wx={
    createInnerAudioContext() {
      const clip={
        onEnded(fn){this.end=fn},onError(fn){this.fail=fn},onStop(fn){this.stopped=fn},
        play(){played.push(this.src);moments.push(now)},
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
    for(let n=0;current||timers.size;n++) {
      assert.ok(n<20,'音效队列应有上限')
      assert.ok(timers.size<=2,'最多一个音频看门狗和一个时序计时器')
      if(current)current.end()
      else advance([...timers.values()][0].at-now)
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
  return {sound,wx,drain,names,timers,advance,moments,get current(){return current}}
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
  assert.deepEqual(drain(),['check','sweep','board','turn'])
  sound.update(move('raise',200))
  assert.deepEqual(drain(),['raise'])
  sound.update(move('fold'))
  assert.deepEqual(drain(),['fold','sweep','win'])
  sound.update(room({version:20,phase:'finished'}))
  assert.deepEqual(drain(),[])
  const next=table(1,[50,100]).room({version:21,number:2})
  sound.update(next)
  assert.deepEqual(drain(),['deal','sweep','board','board','board','win'],'盲注直接结算，不补播两次全下或主动亮牌声')
})

test('开局第三盲和补盲不当作普通动作点播，只有真实发牌和玩家提示',t=>{
  const {sound,drain}=speaker(t)
  const {room,move}=table(4,Array(5).fill(10000),{straddle:true,posts:[1,4]})
  sound.update(room({number:0,version:1,hand:null}))
  const m=sound.update(room())
  assert.deepEqual(drain(),['deal','turn'])
  assert.deepEqual(m.transfers.map(a=>[a.seat,a.amount]),[[1,50],[2,100],[3,200],[1,50],[4,100]])
  sound.update(move('call'))
  assert.deepEqual(drain(),['call'])
  sound.pause()
  sound.update(room())
  assert.deepEqual(drain(),[])
})

test('加注全下和跟注全下都只响一次，自动补牌每街响一次、只收一次池',t=>{
  const {sound,drain}=speaker(t)
  const {room,move}=table(1)
  sound.update(room())
  sound.update(move('raise',10000))
  assert.deepEqual(drain(),['allin','turn'])
  sound.update(move('call'))
  sound.update(room())
  assert.deepEqual(drain(),['allin','sweep','board','board','board','win'])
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
  assert.deepEqual(drain(),['check','sweep','board','raise','turn'])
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
  assert.deepEqual(s.drain(),['check','raise','fold','sweep','win'])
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
  assert.deepEqual(s.names(),['deal'])
  s.advance(440)
  assert.deepEqual(s.names(),['deal','turn'])
  assert.equal(s.timers.size,1)
  const hung=s.current
  s.advance(1500)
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
  assert.deepEqual(s.drain(),['deal','turn','check','sweep','board'])
  const silent=createTableSound({})
  silent.update(room())
  silent.preview()
  silent.destroy()
})

test('上一段音效未解码完或结束过早都不改变收筹、发牌和轮次时刻',t=>{
  const s=speaker(t)
  const {room,move}=table(1)
  s.sound.update(room())
  s.sound.update(move('call'))
  const [stale]=s.timers.values()
  let start
  const motion=s.sound.update(move('check'),(_,ready)=>{start=ready})
  s.advance(62)
  assert.deepEqual(s.names(),['call'],'等待视图层提交')
  start()
  const check=s.current
  stale.fn()
  assert.ok(!check.destroyed)
  const sweep=motion.transfers[0].at
  s.advance(sweep-1)
  assert.deepEqual(s.names(),['call','check'])
  s.advance(1)
  assert.equal(check.destroyed,true)
  assert.deepEqual(s.names(),['call','check','sweep'])
  s.current.end()
  assert.equal(motion.board[0].at,sweep)
  const flip=motion.board[0].flip
  s.advance(flip-sweep-1)
  assert.deepEqual(s.names(),['call','check','sweep'])
  s.advance(1)
  assert.deepEqual(s.moments,[0,62,62+sweep,62+flip])
  assert.deepEqual(s.drain(),['call','check','sweep','board','turn'])
  assert.ok(s.moments.at(-1)>=motion.board[2].flip+62)
})

test('旧页面完成渲染、后台和切静音不会意外恢复旧音轨',t=>{
  const s=speaker(t)
  const {room,move}=table(1)
  let start
  s.sound.update(null)
  s.sound.update(room(),(_,ready)=>{start=ready})
  s.sound.update(move('call'))
  start()
  const stale=[...s.timers.values()].at(-1)
  s.sound.setEnabled(false)
  s.sound.setEnabled(true)
  stale.fn()
  s.sound.update(move('check'))
  s.sound.pause()
  s.advance(5000)
  assert.deepEqual(s.drain(),['call','check'])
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

test('自动摊牌仅翻牌不出声，重复版本不重播，切后台取消剩余补牌和派奖',t=>{
  const s=speaker(t)
  const {room,move}=table(1)
  s.sound.update(room())
  s.sound.update(move('raise',10000))
  s.drain()
  const last=move('call')
  const m=s.sound.update(last)
  const open=Math.min(...m.reveals.filter(Boolean))
  assert.ok(open>m.poolAt && open+286<m.board[0].at)
  s.advance(open-1)
  assert.deepEqual(s.names(),['allin','sweep'])
  s.advance(1)
  assert.deepEqual(s.names(),['allin','sweep'])
  s.sound.update(last)
  s.sound.update({...last,version:10})
  s.advance(m.board[0].at-open-1)
  assert.deepEqual(s.names(),['allin','sweep'])
  s.sound.pause()
  assert.equal(s.timers.size,0)
  assert.equal(s.sound.update(last),null)
  assert.deepEqual(s.drain(),['allin','sweep'])
})

test('河牌两家过牌，静默摊牌后，派奖声与第一枚派筹同刻且仅一次',t=>{
  const s=speaker(t)
  const {room,move}=table()
  move('call')
  for(let i=0;i<6;i++)move('check')
  s.sound.update(room())
  s.drain()
  const last=move('check')
  const m=s.sound.update(last)
  const pay=m.transfers.find(c=>c.kind==='payout')
  assert.ok(m.reveals.every(x=>x>0 && x+286<pay.at))
  s.advance(pay.at-1)
  assert.deepEqual(s.names(),['check'])
  s.advance(1)
  assert.deepEqual(s.names(),['check','win'])
  s.sound.update(last)
  s.sound.update({...last,version:last.version+1})
  assert.deepEqual(s.drain(),['check','win'])
})

test('对手结算后亮牌只响一次翻牌，静音只翻牌，冷回桌和轮询均不追播',t=>{
  const s=speaker(t)
  const {room,move}=table()
  const first=room()
  const closed=move('fold')
  const shown={...closed,version:10,hand:{...closed.hand,shown:1,holes:[closed.hand.holes[0],['As','Ks']]}}
  for(const enabled of [true,false]) {
    s.sound.pause()
    s.sound.setEnabled(enabled)
    s.sound.update(first)
    assert.deepEqual(s.drain(),enabled?['turn']:[])
    s.sound.update(closed)
    assert.deepEqual(s.drain(),enabled?['fold','sweep','win']:[])
    const m=s.sound.update(shown)
    assert.ok(m?.reveals[1]>0 && !m.reveals[0])
    s.sound.update(shown)
    s.sound.update({...shown,version:11})
    assert.deepEqual(s.drain(),enabled?['showdown']:[])
    s.sound.pause()
    s.sound.setEnabled(true)
    assert.equal(s.sound.update(shown),null)
    assert.deepEqual(s.drain(),[])
  }
})

test('轻提示和筹码不盖过敲桌，第二下敲击与座位动效同步',t=>{
  // Decode locally without playing through any device. The player tests above
  // still run in Node environments without an MP3 decoder.
  function decode(name) {
    const file=fileURLToPath(new URL('../miniprogram/poker/sfx/'+name+'.mp3',import.meta.url))
    const pcm=execFileSync('ffmpeg',['-nostdin','-v','error','-i',file,'-ar','48000','-ac','1','-f','f32le','-'])
    return new Float32Array(pcm.buffer,pcm.byteOffset,pcm.byteLength/4)
  }
  const peak=samples=>samples.reduce((max,x)=>Math.max(max,Math.abs(x)),0)
  let check
  try {check=decode('check')} catch(e) {
    if(e.code==='ENOENT')return t.skip('需要 ffmpeg 检查 MP3 音量和时间')
    throw e
  }
  const tap=peak(check.subarray(0,48*80))
  const echo=peak(check.subarray(48*180,48*260))
  assert.ok(tap>.1 && tap<.55 && echo>tap*.65 && echo<tap*1.5,'两下敲桌')
  assert.ok(peak(check.subarray(48*100,48*170))<tap*.2,'两下之间留空')
  const turn=peak(decode('turn'))
  assert.ok(turn>.015 && turn<tap*.5,'轮次提示应比敲桌轻')
  for(const name of ['call','raise','allin']){
    const chips=peak(decode(name))
    assert.ok(chips>.025 && chips<tap,name+' 筹码声不得盖过敲桌')
  }
})

test('转牌亮出后切到后台，未到的河牌和派彩音取消，同手恢复静默',t=>{
  const s=speaker(t)
  const {room,move}=table(1)
  s.sound.update(room())
  s.sound.update(move('raise',10000))
  s.drain()
  const last=move('call')
  const m=s.sound.update(last)
  s.advance(m.board[0].at)
  s.advance(m.board[3].flip+126-m.board[0].at)
  assert.deepEqual(s.names(),['allin','sweep','board','board'])
  s.sound.pause()
  assert.equal(s.timers.size,0)
  assert.equal(s.sound.update(last),null)
  assert.deepEqual(s.drain(),['allin','sweep','board','board'])
})

test('全下途中静音立即停，恢复后只听未来街，静音期间不补播',t=>{
  const s=speaker(t)
  const {room,move}=table(1)
  s.sound.update(room())
  s.sound.update(move('raise',10000))
  s.drain()
  const last=move('call')
  const m=s.sound.update(last)
  s.advance(m.board[0].at+100)
  s.sound.setEnabled(false)
  assert.ok(!s.current)
  s.advance(m.board[3].flip-m.board[0].at)
  assert.deepEqual(s.names(),['allin','sweep','board'])
  s.sound.setEnabled(true)
  s.sound.update(last)
  assert.deepEqual(s.names(),['allin','sweep','board'])
  s.advance(m.board[4].at-m.board[3].flip)
  assert.deepEqual(s.names(),['allin','sweep','board','board'])
  assert.deepEqual(s.drain(),['allin','sweep','board','board','win'])
})
