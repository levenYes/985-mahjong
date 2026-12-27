import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import {tableHarness} from '../tools/table-perf/render.mjs'
import {parseCompactTiles} from '../miniprogram/mahjong/engine/tiles.js'

function frame(round=1,actor=3) {
  const names=['本人','下家','对家','上家']
  const players=[['1m'],['2p','3s','2p'],['north','9p'],['green']].map(river=>({river,melds:[],handCount:13,score:0}))
  players[0].hand=parseCompactTiles('12349m 22569p 3s EW')
  if(actor===0) players[0].hand.push('8s')
  Object.assign(players[1],{riichi:true,riichiRiverIndex:1})
  return {round,players,names,openingScores:[0,0,0,0],dealer:0,phase:'turn',actor,turn:actor,
    eventNumber:actor===0?9:8,event:{seat:2,text:'摸牌'},drawn:actor===0?'8s':null,
    wallCount:70,dice:[6,3],received:[],marks:[],indicators:['2s'],results:[],options:[]}
}
function table(query={},api={call:action=>assert.fail(action)}) {
  const sends=[]
  const {page:p,advance,measure}=tableHarness({api})
  p.play=p.playCountVoice=()=>assert.fail('查看牌河时触发了声音')
  p.send=(...args)=>sends.push(args)
  measure(()=>p.onLoad({id:'peek',...query}))
  p.setData({sound:false,vibration:false})
  const show=game=>p.accept({id:p.id,version:p.version+1,turnRemainingMs:10000,
    seats:game.names.map((name,seat)=>({name,self:seat===0})),game})
  if(!query.replay) show(frame())
  return {p,show,advance,sends}
}

function touch(seat=1,dx=0,type='touchstart') {
  const point={identifier:4,clientX:170+dx,clientY:125}
  return {type,currentTarget:{dataset:{seat}},changedTouches:[point],touches:type==='touchend'||type==='touchcancel'?[]:[point]}
}

test('按满 320 毫秒只放大所按一家的公开弃牌，保留重牌顺序、立直和宝牌，松手收起',()=>{
  const {p,advance,sends}=table()
  assert.equal(p.data.riverPeek,null)
  const hidden=()=>assert.fail('牌河查看越过桌面公开范围')
  for(const player of p.g.players.slice(1)) Object.defineProperty(player,'hand',{get:hidden})
  // The page may hold more than the current public projection.
  p.g.players[1].river=p.g.players[1].river.concat('red')
  p.data.players[1].reveal=[{tile:'west'}]
  Object.defineProperty(p.g,'wall',{get:hidden})
  for(const seat of [0,1,2,3]){
    const {name,wind,river}=p.data.players[seat]
    p.startRiverPeek(touch(seat))
    p.moveRiverPeek(touch(seat,4,'touchmove'))
    advance(400*seat+319)
    assert.equal(p.data.riverPeek,null)
    advance(400*seat+320)
    const grid='--peek-cols:'+river.length+';--peek-rows:1;'
    assert.deepEqual(structuredClone(p.data.riverPeek),{seat,name,wind,count:river.length,grid,compact:grid,
      river:Array.from(river,({key,tile,declaration})=>({key,tile,declaration}))})
    assert.equal(p.data.publicDora['3s'],true)
    p.endRiverPeek(touch(seat,4,'touchend'))
    assert.equal(p.data.riverPeek,null)
    advance(400*(seat+1))
  }
  assert.equal(p.data.sound,false)
  assert.deepEqual(sends,[])
})

test('同局有人弃牌时，按住的那一河跟随公开结果更新，松手后不再弹出',()=>{
  const {p,advance,show,sends}=table()
  p.startRiverPeek(touch(3))
  advance(350)
  assert.deepEqual(Array.from(p.data.riverPeek.river,c=>c.tile),['green'])
  const next=frame(1,0)
  next.event={seat:3,tile:'4p',voice:'4p',text:'出牌'}
  next.players[3].river.push('4p')
  show(next)
  assert.equal(p.data.riverPeek.seat,3)
  assert.deepEqual(Array.from(p.data.riverPeek.river,c=>c.tile),['green','4p'])
  p.endRiverPeek(touch(3,0,'touchend'))
  show(structuredClone(next))
  advance(1050)
  assert.equal(p.data.riverPeek,null)
  assert.deepEqual(sends,[])
})

test('短按、取消、滑走和多指都不留下放大层，取消后定时器不能重新打开',()=>{
  for(const mode of ['touchend','touchcancel','move','multi']){
    for(const ms of [120,330]){
      const {p,advance}=table()
      p.startRiverPeek(touch())
      advance(ms)
      assert.equal(!!p.data.riverPeek,ms>=320)
      if(mode==='multi') {
        const e=touch(1,0,'touchmove')
        e.touches.push({...e.touches[0],identifier:5})
        p.moveRiverPeek(e)
      } else if(mode==='move') p.moveRiverPeek(touch(1,13,'touchmove'))
      else p.endRiverPeek(touch(1,0,mode))
      assert.equal(p.data.riverPeek,null,mode)
      advance(900)
      assert.equal(p.data.riverPeek,null,mode)
    }
  }
})

test('空牌河、弹层和不可见的观战桌不展示牌河，丧失查看资格立即清理',async()=>{
  const {p,advance}=table({watch:'1'},{call:async action=>{
    assert.equal(action,'mjwatchlive')
    return {status:'closed'}
  }})
  p.startRiverPeek(touch())
  advance(340)
  assert.equal(p.data.riverPeek,null)
  p.setData({watchVisible:true})
  p.startRiverPeek(touch())
  advance(680)
  assert.equal(p.data.riverPeek.seat,1)
  await p.readWatch()
  assert.equal(p.data.riverPeek,null)
  p.startRiverPeek(touch())
  advance(1020)
  assert.equal(p.data.riverPeek,null)
  for(const mode of ['empty','menu']){
    const {p,advance,show}=table()
    if(mode==='empty'){
      const g=frame()
      g.players[1].river=[]
      show(g)
    } else p.setData({sheet:'menu'})
    p.startRiverPeek(touch())
    advance(500)
    assert.equal(p.data.riverPeek,null,mode)
  }
})

test('切局、改变窗口、退后台或卸载，按住中和已展开的旧牌河都清空',()=>{
  for(const mode of ['round','onResize','onHide','onUnload']){
    for(const ms of [80,350]){
      const {p,advance,show}=table()
      p.startRiverPeek(touch())
      advance(ms)
      assert.equal(!!p.data.riverPeek,ms>=320)
      if(mode==='round') show(frame(2))
      else p[mode]()
      assert.equal(p.data.riverPeek,null,mode)
      advance(800)
      assert.equal(p.data.riverPeek,null,mode)
    }
  }
})

test('回放只取当前帧，快进、回退、播放、暂停都清理，不能读未来弃牌或全视角手牌',()=>{
  const {p,advance,sends}=table({replay:'1'})
  p.frames=[frame(),frame(1,0)]
  p.frames[1].players[1].river.push('red')
  const original=structuredClone(p.frames)
  p.setData({replayReady:true,replayLast:1})
  p.showReplayFrame(0)
  Object.defineProperty(p,'replayHands',{configurable:true,get(){assert.fail('查看弃牌不需要全视角手牌')}})
  p.startRiverPeek(touch())
  advance(350)
  assert.deepEqual(Array.from(p.data.riverPeek.river,c=>c.tile),['2p','3s','2p'])
  p.seekReplay({detail:{value:1}})
  assert.equal(p.data.riverPeek,null)
  p.startRiverPeek(touch())
  advance(480)
  p.seekReplay({detail:{value:0}})
  advance(950)
  assert.equal(p.data.riverPeek,null)
  assert.equal(p.data.godMode,false)
  Object.defineProperty(p,'replayHands',{value:p.frames.map(()=>[[],['west'],['white'],['9s']])})
  p.startRiverPeek(touch())
  advance(1300)
  assert.equal(p.data.riverPeek.seat,1)
  p.toggleReplayHands()
  assert.equal(p.data.godMode,true)
  assert.equal(p.data.riverPeek,null)
  assert.equal(p.data.players[1].reveal[0].tile,'west')
  p.startRiverPeek(touch())
  advance(1650)
  assert.deepEqual(Array.from(p.data.riverPeek.river,c=>c.tile),['2p','3s','2p'])
  assert.ok(!('reveal' in p.data.riverPeek))
  p.toggleReplayHands()
  assert.equal(p.data.riverPeek,null)
  // Stay on this frame so advancing playback cannot mask a stale hold.
  let now=1650
  for(const ms of [240,330]){
    for(const playing of [true,false]){
      p.startRiverPeek(touch())
      advance(now+ms)
      assert.equal(!!p.data.riverPeek,ms>=320)
      p.togglePlayback()
      assert.equal(p.data.playing,playing)
      assert.equal(p.data.riverPeek,null)
      now+=450
      advance(now)
      assert.equal(p.data.replayIndex,0)
      assert.equal(p.data.riverPeek,null)
    }
  }
  assert.deepEqual(p.frames,original)
  assert.deepEqual(sends,[])
})

test('轮外预选后按住牌河，摸牌照常保留预选、走倒计时，不代打也不发声',()=>{
  const {p,advance,sends,show}=table()
  p.pick({currentTarget:{dataset:{index:3}}})
  assert.equal(p.inspectedIndex,3)
  p.startRiverPeek(touch())
  advance(350)
  assert.equal(p.data.riverPeek.seat,1)
  assert.equal(p.inspectedIndex,3)
  show(frame(1,0))
  assert.equal(p.data.riverPeek.seat,1)
  assert.equal(p.highlight,3)
  assert.equal(p.data.selectedRiverTile,'4m')
  assert.equal(p.data.hand.at(-1).drawn,true)
  assert.equal(p.data.turnSeconds,10)
  const deadline=p.turnDeadline
  p.endRiverPeek(touch(1,0,'touchend'))
  p.startRiverPeek(touch(2))
  advance(1400)
  assert.equal(p.data.riverPeek.seat,2)
  assert.equal(p.data.turnSeconds,9)
  p.endRiverPeek(touch(2,0,'touchcancel'))
  assert.equal(p.turnDeadline,deadline)
  assert.equal(p.highlight,3)
  assert.equal(p.data.pendingDiscard,null)
  assert.equal(p.data.sound,false)
  assert.deepEqual(sends,[])
})

test('四家牌河都有按住和取消入口，面板区分立直和宝牌',{skip:!existsSync(compiler)},t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {page:p,draw,find}=mounted('table',{},{getStorageSync:key=>key==='practice-sound'?false:''})
  p.onLoad({id:'peek'})
  p.active=true
  t.after(()=>p.onHide())
  p.g=frame()
  assert.equal(p.data.sound,false)
  p.render()
  const tree=draw()
  for(const seat of [0,1,2,3]){
    const target=find(tree,'bindtouchstart','startRiverPeek',{'data-seat':seat})
    assert.ok(target,'座位 '+seat)
    assert.equal(target.attr.bindtouchmove,'moveRiverPeek')
    assert.equal(target.attr.bindtouchend,'endRiverPeek')
    assert.equal(target.attr.bindtouchcancel,'endRiverPeek')
  }
  p.startRiverPeek(touch())
  t.mock.timers.tick(320)
  const panel=find(draw(),'class','river-peek')
  assert.ok(panel)
  assert.match(panel.attr.style,/--peek-cols:3;--peek-rows:1;/)
  for(const overlay of ['drawConsent','dissolveConsent']){
    p.setData({[overlay]:{proposal:{name:'牌友'}}})
    assert.ok(!find(draw(),'class','river-peek'))
    p.setData({[overlay]:{}})
  }
  const cells=find(panel,'class','river-peek-grid').children
  assert.equal(cells.length,3)
  for(const [i,cell] of cells.entries()){
    const label=kind=>find(cell,'class','river-peek-'+kind)?.children.join('')
    assert.equal(label('riichi'),i===1?'立直':undefined)
    assert.equal(label('dora'),i===1?'宝':undefined)
  }
  p.endRiverPeek(touch(1,0,'touchcancel'))
  assert.ok(!find(draw(),'class','river-peek'))
  for (const [count,cols,rows] of [[9,7,2],[22,8,3],[31,8,4]]){
    p.g.players[3].river=Array(count).fill('8p')
    p.render()
    p.startRiverPeek(touch(3))
    t.mock.timers.tick(320)
    const peek=find(draw(),'class','river-peek')
    assert.ok(peek.attr.style.includes('--peek-cols:'+cols+';--peek-rows:'+rows+';'))
    assert.equal(find(peek,'class','river-peek-grid').children.length,count)
    p.endRiverPeek()
  }
})

test('按住牌河也能点过，换出牌人后旧按压不能替新牌过，过胡仍需确认',{skip:!existsSync(compiler)},t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {page:p,draw,find}=mounted('table',{},{getStorageSync:key=>key==='practice-sound'?false:''})
  p.onLoad({id:'pass'})
  p.active=true
  t.after(()=>p.onHide())
  const sent=[]
  p.send=(action,body)=>sent.push([action,body.kind,body.passWin])
  const offer=(source,kinds,extra={})=>{
    const game=frame()
    game.players[source].river.push('west')
    p.g={...game,phase:'response',actor:0,turn:source,event:{seat:source,tile:'west',voice:'west'},
      pending:{source,tile:'west',sinceVersion:++p.version},options:kinds.map(kind=>({kind})),...extra}
    p.render()
    const button=find(draw(),'bindtap','action',{ 'data-index':p.data.actions.findIndex(a=>a.kind==='pass') })
    assert.equal(button.attr.ariaLabel.trim(),'过')
    return {currentTarget:{dataset:{command:button.attr['data-command'],index:button.attr['data-index']}}}
  }
  const first=offer(1,['pon','pass'])
  p.startRiverPeek(touch(1))
  t.mock.timers.tick(320)
  assert.ok(find(draw(),'class','river-peek'))
  p.actionStart(first)
  assert.ok(!find(draw(),'class','river-peek'))
  const next=offer(3,['pon','openKan','pass'])
  p.action(next)
  assert.deepEqual(sent,[])
  p.actionStart(next)
  p.action(next)
  assert.deepEqual(sent,[['mjrespond','pass',undefined]])
  const win=offer(2,['win','pass'],{meldsAfterWin:['pon','openKan']})
  p.actionStart(win)
  p.action(win)
  assert.equal(sent.length,1)
  assert.match(p.data.passWinDialog.context,/对家.*西/)
  p.submitPassWin({currentTarget:{dataset:{id:p.data.passWinDialog.id}}})
  assert.deepEqual(sent[1],['mjrespond','pass',true])
})

test('应答牌源跟随换人、抢杠和换行，动作槽位不再依赖哪一列留空',()=>{
  const {p,sends}=table()
  for(const [source,n,phase='response'] of [
    [1,1],[1,5],[1,6],[1,7],[1,8],[2,8],[1,15],[3,15],
    [1,22],[1,22,'rob'],[1,27],[1,28]
  ]){
    const g=frame()
    g.players[source].river=Array(n-1).fill('2p').concat('west')
    p.g={...g,phase,actor:0,turn:source,event:{seat:source,text:'动画已结束'},
      pending:{source,tile:'west',sinceVersion:n},options:[{kind:'win'},{kind:'pass'}]}
    p.render()
    assert.deepEqual(structuredClone(p.data.claim),{tile:'west',label:'西',seat:source,
      source:['我','下家','对家','上家'][source]+(phase==='rob'?'杠牌':'打出')})
    if(source===1)assert.equal(p.data.players[1].river.at(-1).column,Math.ceil(n/7))
    assert.deepEqual(Array.from(p.data.actions,a=>a.kind),['win','pass'])
  }
  assert.deepEqual(sends,[])
})

test('开局三动作、任一家到第四张和抢杠均不交换应答顺序',()=>{
  const {p,sends}=table()
  for(const source of [2,3])for(const n of [0,1,2,3])for(const longer of [-1,0,1,2,3]){
    const g=frame()
    g.players[1].river=Array(n).fill('2p')
    if(longer>=0)g.players[longer].river=Array(4).fill('3p')
    p.g={...g,phase:'response',actor:0,turn:source,pending:{source,tile:'west',sinceVersion:12},
      options:[{kind:'win'},{kind:'pass'}],meldsAfterWin:['pon']}
    p.render()
    assert.deepEqual(Array.from(p.data.actions,a=>a.kind),['win','pon','pass'])
    assert.match(p.data.claim.source,/打出$/)
    p.g.phase='rob'
    p.render()
    assert.deepEqual(Array.from(p.data.actions,a=>a.kind),['win','pon','pass'])
    assert.match(p.data.claim.source,/杠牌$/)
  }
  assert.deepEqual(sends,[])
})
