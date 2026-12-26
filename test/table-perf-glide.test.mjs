import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import {fixture,localRun} from '../tools/table-perf/local.mjs'
import {tableHarness} from '../tools/table-perf/render.mjs'

async function deal(run) {
  await localRun(async env=>{
    const mid=await fixture(env,'mid')
    const read=()=>Promise.all([0,1,2,3].map(async i=>(await mid.state(i,0)).data.room))
    const before=await read()
    await mid.turn(13)
    await run(before,await read())
  })
}

test('四个视角提前定位，确认与起飞在同一次提交，重复快照不会重播',async()=>{
  await deal((before,after)=>{
    for(let i=0;i<4;i++) {
      const {page,measure,advance,timeline}=tableHarness({callbackMs:88,geometry:true,premeasure:true})
      const accept=room=>measure(()=>page.accept(structuredClone(room)))
      accept(before[i])
      advance(88)
      const seat=before[i].game.actor
      const cell=page.data.players[seat].landing
      assert.ok(cell)
      if(!seat) page.startPendingDiscard(13)
      advance(125)
      const flight=accept(after[i])
      assert.equal(flight.unchangedCalls,0,'四席均不应在落牌前重复提交未变化的牌桌信息')
      assert.equal(flight.calls,1,'普通弃牌、下家摸牌和飞行动画一起提交')
      assert.equal(flight.animations,1)
      const last=page.data.players[seat].river.at(-1)
      assert.deepEqual([cell.row,cell.column],[last.row,last.column])
      if(!seat){
        assert.equal(timeline.target,125)
        assert.equal(timeline.confirmed,125)
        assert.match(page.data.pendingDiscard.target,/--from-x:700px;/)
      } else {
        assert.equal(page.data.discardFlight.length,1)
        assert.equal(page.data.discardFlight[0].tile,last.tile)
      }
      assert.equal(accept(after[i]).animations,0)
      const later=measure(()=>advance(215))
      assert.equal(later.animations,0)
      advance(560)
      assert.equal(page.data.pendingDiscard,null)
      assert.equal(page.data.discardFlight.length,0)
    }
  })
})

test('同版本的观战申请、本人设置、重连状态仍会更新，空闲订阅不反复刷新界面',async()=>{
  await deal(async (before,after)=>{
    const seat=1,room=structuredClone(after[seat])
    const info=room.watchInfo
    const reply={liveWait:true,unchanged:true,watchInfo:info,emotes:[],emoteCooldownMs:0}
    const {page,measure}=tableHarness({api:{call:async()=>structuredClone(reply)}})
    measure(()=>page.accept(before[seat]))
    measure(()=>page.accept(room))
    async function refresh(){
      let done
      const stats=measure(()=>{done=page.refresh(true)})
      await done
      return stats
    }
    await refresh()
    assert.equal((await refresh()).calls,0)
    info.pending=[{request:'first',name:'牌友'}]
    info.counts[3]=1
    page.data.syncError='稍后重试'
    reply.emoteCooldownMs=2500
    await refresh()
    assert.equal(page.data.syncError,'')
    assert.equal(page.data.emoteCooldownSeconds,3)
    assert.equal(page.data.watchPending[0].request,'first')
    assert.equal(page.data.watchCounts[2],1)
    info.pending[0].request='second'
    await refresh()
    assert.equal(page.data.watchPending[0].request,'second')
    assert.equal((await refresh()).calls,0)

    const changed=structuredClone(room)
    changed.watchInfo.pending=[]
    changed.seats[seat].speaker='serena'
    changed.seats[seat].name='新昵称'
    changed.drawConsent.privateDraw={enabled:true,revision:1}
    changed.dissolveConsent={revision:1}
    page.data.wallStatus='未完成验证'
    page.data.syncError='稍后重试'
    const update=measure(()=>page.accept(changed))
    assert.equal(update.animations,0)
    assert.equal(page.data.syncError,'')
    assert.equal(page.data.watchPending.length,0)
    assert.equal(page.data.watchOwner,'新昵称')
    assert.equal(page.data.mySpeaker,'serena')
    assert.ok(page.data.drawConsent.privateDraw.enabled)
    assert.equal(page.data.dissolveConsent.revision,1)
    assert.notEqual(page.data.wallStatus,'未完成验证')
  })
})

test('横放立直、窗口变化和跨事件时都放弃旧落点，改测真实牌河',async()=>{
  await deal((before,after)=>{
    for(const kind of ['riichi','resize','skipped','deep','wall']) {
      const {page,measure,advance,timeline}=tableHarness({callbackMs:88,geometry:true,premeasure:true})
      const start=structuredClone(before[3]),next=structuredClone(after[3])
      if(kind==='deep' || kind==='wall') {
        start.game.players[0].river.push('east','west')
        next.game.players[0].river.unshift('east','west')
        if(kind==='wall'){
          start.game.players[0].river.unshift('east')
          next.game.players[0].river.unshift('east')
        }
      }
      measure(()=>page.accept(start))
      advance(88)
      if(kind==='resize') page.onResize()
      if(kind==='skipped') next.game.eventNumber++
      else page.startPendingDiscard(13)
      if(kind==='riichi') next.game.players[0].riichiRiverIndex=next.game.players[0].river.length-1
      const confirmation=measure(()=>page.accept(next))
      assert.equal(confirmation.animations,0,kind)
      advance(176)
      if(kind==='skipped') assert.ok(page.data.discardFlight.length)
      else assert.equal(timeline.target,176)
    }
  })
})

test('微信模板只在飞行期间遮住落点，不重复画一张中央牌',{skip:!existsSync(compiler)},()=>{
  const ui=mounted('table',{},{}), p=ui.page
  const board={players:[{seat:0,river:[{key:0,tile:'1m',row:1,column:1,latest:true}],landing:{row:1,column:2}}],phase:'turn',hand:[],indicators:[]}
  p.setData(board)
  function plane(node) {
    if (node?.attr?.class?.startsWith('table-plane'))return node
    for(const child of node?.children||[]){const found=plane(child);if(found)return found}
  }
  const tree=()=>plane(ui.draw())
  const slot=ui.find(tree(),'class','river-landing')
  assert.match(slot.attr.style,/grid-row:1;grid-column:2/)
  p.setData({pendingDiscard:{tile:'1m',confirmed:true,target:'left:10px;top:20px'}})
  assert.match(tree().attr.class,/landing-self/)
  p.setData({pendingDiscard:null,flashTile:'1m',discardFlight:[{key:'k',tile:'1m'}]})
  assert.match(tree().attr.class,/landing-peer/)
  p.setData({flashTile:null,discardFlight:[]})
  assert.doesNotMatch(tree().attr.class,/landing-/)
})

test('平移、旋转和缩放只改变合成属性，落牌交接与减少动态效果同步',()=>{
  const css=readFileSync(new URL('../miniprogram/mahjong/pages/table/table.wxss',import.meta.url),'utf8')
  for(const name of ['land-discard','to-river','turn-face']){
    const block=css.match(new RegExp('@keyframes '+name+' \\{[\\s\\S]*?\\n\\}'))?.[0]
    assert.ok(block,name)
    assert.match(block,/transform:/)
    assert.doesNotMatch(block,/(left|top|width|height|box-shadow):/)
  }
  assert.match(css,/landing-self .*last-discard/)
  assert.match(css,/landing-peer .*last-discard/)
  assert.match(css,/prefers-reduced-motion:reduce[^}]+last-discard[^}]+animation:none/)
})

test('翻行、第三行和宽牌河保留真实坐标，换布局时不沿用旧位置',async()=>{
  await deal((before,after)=>{
    for(const count of [6,7,13,14,15,20,21,22,27,28,29]) {
      const {page,measure,advance,timeline}=tableHarness({callbackMs:35,geometry:true,premeasure:true})
      const start=structuredClone(before[3]),next=structuredClone(after[3])
      // In the original deal this draw empties the near wall (covered above).
      // Here isolate only the river layout change.
      next.game.wallCount=start.game.wallCount
      const river=Array(count).fill('east')
      start.game.players[0].river=river
      next.game.players[0].river=river.concat(next.game.event.tile)
      measure(()=>page.accept(start))
      advance(35)
      const cell=page.data.players[0].landing
      const stable=![14,21,28].includes(count)
      assert.equal(!!cell,stable,'count '+count)
      page.startPendingDiscard(13)
      advance(410)
      page.accept(next)
      const last=page.data.players[0].river.at(-1)
      if(cell)assert.deepEqual([last.row,last.column],[cell.row,cell.column])
      assert.equal(timeline.target,stable?410:undefined,'count '+count)
      advance(445)
      assert.equal(timeline.target,stable?410:445)
    }
  })
})

test('他家首次出牌给花色图片留出首帧，飞行结束仍与牌河同步',()=>{
  const css=readFileSync(new URL('../miniprogram/mahjong/pages/table/table.wxss',import.meta.url),'utf8')
  const frames=css.match(/@keyframes to-river \{([\s\S]*?)\n\}/)?.[1] || ''
  assert.match(frames,/0%,7%\s*\{[^}]*opacity:0;[^}]*transform:translate3d\(var\(--dx\)/)
  assert.match(frames,/14%,86%\s*\{\s*opacity:1;/)
  assert.match(frames,/100%\s*\{[^}]*opacity:0;[^}]*transform:translate3d\(0,0,0\)/)
  assert.match(css,/\.discard-flight\s*\{[^}]*animation:to-river \.32s [^;]* both;/)
  assert.match(css,/\.landing-peer \.last-discard\s*\{ animation:river-arrive \.32s linear both;/)
})

test('点选左边手牌时容许拇指轻移，按下的牌只选一次，确认仍需明确点击',async()=>{
  await deal(before=>{
    const room=before.find(r=>r.game.actor===0)
    const {page:p,measure}=tableHarness({geometry:true,premeasure:true})
    measure(()=>p.accept(room))
    const sent=[]
    p.send=(a,b)=>sent.push([a,b.index])
    const gesture=(i,dx,dy=0,end=false)=>{
      const finger={identifier:1,clientX:90+48*i+dx,clientY:330+dy}
      return {currentTarget:{dataset:{index:i}},touches:end?[]:[finger],changedTouches:[finger]}
    }
    const touch=(i,dx,dy=0)=>measure(()=>{
      p.startSwipe(gesture(i,0))
      p.moveSwipe(gesture(i,dx,dy))
      p.endSwipe(gesture(i,dx,dy,true))
    })
    const tap=i=>measure(()=>p.pick(gesture(i,0)))
    tap(1)
    const moved=touch(0,13,-6)
    assert.equal(p.highlight,0)
    assert.equal(moved.renders,0)
    assert.ok(moved.bytes<1500)
    assert.deepEqual(moved.boardBytes,[])
    tap(0)
    touch(0,13);tap(0)
    assert.equal(sent.length,0)
    touch(1,28);tap(1)
    assert.equal(p.highlight,0)
    touch(1,-12);tap(1)
    assert.equal(p.highlight,1)
    assert.equal(sent.length,0)
    touch(1,1);tap(1)
    assert.deepEqual(sent,[['mjturn',1]])
  })
})

test('换选手牌不重发整桌，选中反馈与整桌渲染一致',async()=>{
  await deal(before=>{
    const room=before.find(r=>r.game.actor===0)
    const {page:p,measure}=tableHarness()
    measure(()=>p.accept(room))
    for(const i of [0,1,2,13,0]){
      const update=measure(()=>p.pick({currentTarget:{dataset:{index:i}}}))
      assert.equal(p.highlight,i)
      assert.equal(update.renders,0)
      assert.equal(update.calls,1)
      assert.deepEqual(update.boardBytes,[])
      const selected=JSON.parse(JSON.stringify(p.data))
      measure(()=>p.render())
      assert.deepEqual(JSON.parse(JSON.stringify(p.data)),selected)
    }
  })
})

test('立直横牌之后的预量落点与真实弃牌用同一偏移，下一排恢复对齐',async()=>{
  await deal((before,after)=>{
    for(const seatView of [0,1,2,3])for(const count of [3,7,9,16,24]){
      const {page,measure,advance}=tableHarness({callbackMs:35,geometry:true,premeasure:true})
      const start=structuredClone(before[seatView]),next=structuredClone(after[seatView])
      const seat=start.game.actor, marker=count===7 ? 1 : count-2
      next.game.wallCount=start.game.wallCount
      for(const [i,{game:g}] of [start,next].entries()){
        Object.assign(g.players[seat],{river:Array(count+i).fill('west'),riichi:true,riichiRiverIndex:marker})
        if(i)g.event.tile='west'
      }
      measure(()=>page.accept(start))
      advance(35)
      const slot=page.data.players[seat].landing
      assert.equal(!!slot.afterDeclaration,count!==7)
      measure(()=>page.accept(next))
      const tile=page.data.players[seat].river.at(-1)
      assert.deepEqual([slot.row,slot.column,!!slot.afterDeclaration],[tile.row,tile.column,tile.afterDeclaration])
    }
  })
})
