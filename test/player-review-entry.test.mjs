import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import {build,rounds,project} from '../tools/player-review/entry/build.mjs'
import examples from '../tools/player-review/examples.cjs'

function mount(){
  const html=build()
  assert.match(html,/default-src 'none'/)
  assert.doesNotMatch(html,/<(?:script|img|link) [^>]*(?:src|href)="https?:/)
  const node={},timers=new Map(),document={getElementById:()=>node}
  let id=0
  vm.runInNewContext(html.match(/<script>([\s\S]+)<\/script>/)[1],{
    document,setTimeout:fn=>{timers.set(++id,fn);return id},clearTimeout:i=>timers.delete(i)
  })
  function click(action,n){
    node.onclick({target:{closest:()=>({dataset:{action,n}})}})
  }
  return {node,document,timers,click,read:()=>node.innerHTML,seek:value=>node.onchange({target:{value}})}
}

test('本人投影不访问牌山、他人暗牌、结算和身份；只保留展示与对照需要的数据',()=>{
  const replay=examples()[0]
  const expected=project(replay)
  const guard={get(){throw Error('不应读取')}}
  for(const f of replay.frames){
    for(const key of ['wall','wallProof','results','names']) Object.defineProperty(f,key,guard)
    for(const other of f.players.slice(1)){
      for(const key of ['hand','revealedHand','avatar']) Object.defineProperty(other,key,guard)
    }
  }
  assert.deepEqual(project(replay),expected)
  assert.doesNotMatch(JSON.stringify(expected),/"(wall|wallProof|names|results|players|revealedHand|avatar|receivedBySeat)"/)
  const [first,,empty]=rounds()
  assert.deepEqual(first.points.map(p=>p.frame),[5,9,13])
  assert.deepEqual(first.points.map(p=>p.type),['进张','听口','听口'])
  assert.equal(empty.checked,3)
  assert.equal(empty.points.length,0)
})

test('播放途中进入，浏览其他决策与改打不改变返回局号、进度或复活定时器',()=>{
  const {click,timers,read,seek}=mount()
  seek(4)
  click('play')
  const [id,advance]=[...timers][0]
  timers.delete(id)
  advance()
  assert.match(read(),/6 \/ 15/)
  click('review')
  assert.equal(timers.size,0)
  assert.match(read(),/第 5 步/)
  assert.match(read(),/有效进张/)
  click('alt',1)
  click('point',1)
  assert.match(read(),/第 9 步/)
  click('return')
  assert.match(read(),/第 1 局/)
  assert.match(read(),/6 \/ 15/)
  assert.match(read(),/>播放</)
  assert.equal(timers.size,0)
})

test('定位到这步可主动跳转，关键动作仍按回放事件跳转，第三局空态可返回',()=>{
  const {read,click,seek}=mount()
  click('review')
  click('point',1)
  click('locate')
  assert.match(read(),/9 \/ 15/)
  click('key',1)
  assert.match(read(),/14 \/ 15/)
  click('history')
  assert.match(read(),/逐局回放/)
  click('round',2)
  seek(6)
  click('review')
  assert.match(read(),/没有可对比的出牌/)
  assert.doesNotMatch(read(),/data-action="locate"/)
  click('return')
  assert.match(read(),/第 3 局/)
  assert.match(read(),/7 \/ 15/)
  click('history')
  click('round',0)
  assert.match(read(),/14 \/ 15/)
})
