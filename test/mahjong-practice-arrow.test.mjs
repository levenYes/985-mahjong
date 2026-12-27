import test from 'node:test'
import assert from 'node:assert/strict'
import {mounted} from './wechat-page.mjs'
import {localTable,event} from './local-room.mjs'
import {parseCompactTiles} from '../miniprogram/mahjong/engine/tiles.js'

async function fixture(t){
  const h=await localTable(t),me=h.device()
  await me.boot()
  const {room}=await me.page.call('mjsolo',{roundLimit:4})
  const settings=new Map(),sent=[]
  const mount=(overrides={},query={})=>{
    const ui=mounted('table',{},{
      getStorageSync:k=>settings.get(k)??'',
      setStorageSync:(k,v)=>settings.set(k,v),
    })
    const p=ui.page
    p.onLoad({id:room.id,...query})
    p.send=(action,body)=>sent.push([action,{...body}])
    p.schedule=()=>{}
    p.setData({sound:false})
    t.after(()=>p.onHide())
    const show=(patch={},hand='356678889m 7p 5677s')=>{
      const g=structuredClone(room.game)
      Object.assign(g,{phase:'turn',eventNumber:p.version+1,turn:0,actor:0,drawn:'7s',
        event:{},indicators:['2s'],botDiscard:'3m',...patch})
      g.players[0].hand=parseCompactTiles(hand)
      p.accept({...room,game:g,version:p.version+1,...overrides})
    }
    show()
    p.active=true
    const mode=async mode=>{
      await ui.use('toggleMenu')
      await ui.use('setBotMode',{match:{'data-mode':mode}})
      assert.equal(p.data.sheet,'')
    }
    const arrows=()=>{
      const tree=ui.draw(),indices=[]
      for (const [i] of p.data.hand.entries()) {
        const tile=ui.find(tree,'bindtap','pick',{'data-index':i})
        if(tile?.children.some(n=>n.attr?.class?.split(' ').includes('bot-arrow'))) indices.push(i)
      }
      return indices
    }
    const picked=index=>ui.find(ui.draw(),'bindtap','pick',{'data-index':index})?.attr.class.split(' ').includes('picked')
    return {...ui,show,mode,arrows,picked,pick:index=>p.pick(event({index}))}
  }
  return {mount,sent}
}

test('对照先选再看，跟打直接看，切换保留选牌，自选出牌且本机记住关闭',async t=>{
  const {mount,sent}=await fixture(t)
  const {page:p,arrows,pick,picked,mode,show}=mount()
  assert.equal(p.data.botMode,'compare')
  assert.deepEqual(arrows(),[])
  pick(9)
  assert.deepEqual(arrows(),[0])
  assert.ok(picked(9))
  await mode('off')
  assert.deepEqual(arrows(),[])
  assert.equal(mount().page.data.botMode,'off')
  await mode('follow')
  assert.deepEqual(arrows(),[0])
  assert.ok(picked(9))
  assert.deepEqual(sent,[])
  pick(9)
  assert.deepEqual(sent,[['mjturn',{kind:'discard',index:9,discardSource:'manual'}]])
  show({actor:1,turn:1,drawn:null})
  assert.deepEqual(arrows(),[])
  show()
  assert.deepEqual(arrows(),[0])
  await mode('compare')
  assert.deepEqual(arrows(),[])
  pick(1)
  assert.deepEqual(arrows(),[0])
  show()
  assert.deepEqual(arrows(),[])
})

test('上滑到出牌位置才显示，滑回撤销，松手仍打玩家选的牌',async t=>{
  const {mount,sent}=await fixture(t)
  const {page:p,arrows}=mount()
  const touch=y=>[{identifier:2,clientX:125,clientY:y}]
  p.startSwipe({...event({index:9}),touches:touch(200)})
  p.moveSwipe({touches:touch(194)})
  assert.deepEqual(arrows(),[])
  p.moveSwipe({touches:touch(142)})
  assert.deepEqual(arrows(),[0])
  p.moveSwipe({touches:touch(200)})
  assert.deepEqual(arrows(),[])
  p.endSwipe({...event({index:9}),touches:[],changedTouches:touch(200)})
  assert.deepEqual(arrows(),[])
  assert.deepEqual(sent,[])
  p.startSwipe({...event({index:9}),touches:touch(200)})
  p.moveSwipe({touches:touch(135)})
  p.endSwipe({...event({index:9}),touches:[],changedTouches:touch(135)})
  assert.equal(sent[0][1].index,9)
})

test('重牌只标一张，选中同一牌种跟随选中位置，听牌和自动舍牌互不干扰',async t=>{
  const {mount}=await fixture(t)
  const {page:p,arrows,pick,mode,show}=mount()
  await mode('follow')
  show({botDiscard:'7s'})
  assert.deepEqual(arrows(),[13])
  pick(12)
  assert.deepEqual(arrows(),[12])
  show({drawn:'west',botDiscard:'west'},'111555999m NNN EW')
  assert.ok(p.data.hand[13].waitBadge)
  assert.deepEqual(arrows(),[13])
  for (const key of ['pendingDiscard','motionStage','exchangeFaces','autoDiscardOn','foldDiscardOn']) {
    p.setData({[key]:true})
    assert.deepEqual(arrows(),[],key)
    p.setData({[key]:false})
  }
  p.choosingRiichi='open'
  p.render()
  assert.deepEqual(arrows(),[])
  p.choosingRiichi=false
  for(const state of [{botDiscard:null},{botDiscard:'north'},{actor:1},{phase:'exchange'},{phase:'response',pending:{source:2,tile:'4s'}}]){
    show(state)
    assert.deepEqual(arrows(),[])
  }
})

test('好友桌、比赛、回放、观战不渲染出牌提示及切换入口',async t=>{
  const {mount}=await fixture(t)
  await mount().mode('follow')
  for(const [room,query] of [[{practice:false}],[{weekend:{}}],[{peak:{}}],[{},{replay:'1'}],[{},{watch:'1'}]]){
    const ui=mount(room,query)
    assert.deepEqual(ui.arrows(),[])
    ui.page.setData({sheet:'menu',watchVisible:true,replayReady:true})
    assert.ok(!ui.find(ui.draw(),'bindtap','setBotMode'))
    assert.ok(!ui.find(ui.draw(),'bindtap','toggleCoach'))
    ui.page.setBotMode(event({mode:'off'}))
    ui.page.toggleCoach()
    assert.equal(ui.page.data.botMode,'follow')
    assert.equal(ui.page.data.coachEnabled,false)
  }
})

test('菜单、桌面和牌边都叫出牌提示，文字讲解可单独开关',async t=>{
  const {mount,sent}=await fixture(t)
  const {page:p,draw,use,find,pick,arrows,show}=mount()
  const text=node=>typeof node==='string'?node.trim():(node?.children||[]).map(text).join('')
  const byClass=(node,name)=>{
    if (node?.attr?.class?.split(' ').includes(name)) return node
    for (const child of node?.children||[]) {
      const found=byClass(child,name)
      if (found) return found
    }
  }
  const read=name=>text(byClass(draw(),name))
  assert.equal(read('bot-shortcut'),'出牌提示对照')
  pick(9)
  assert.equal(read('bot-note'),'出牌提示')
  const menu=async(mode,coach)=>{
    await use('toggleMenu',{match:{class:byClass(draw(),'bot-shortcut').attr.class}})
    assert.equal(read('bot-heading'),'出牌提示')
    assert.equal(read('bot-current'),mode)
    assert.equal(text(find(draw(),'bindtap','toggleCoach')),'文字讲解'+coach)
  }
  await menu('对照','关闭')
  await use('toggleCoach')
  assert.deepEqual(arrows(),[0])
  await menu('对照','开启')
  await use('setBotMode',{match:{'data-mode':'off'}})
  assert.equal(read('bot-shortcut'),'出牌提示关闭')
  assert.deepEqual(arrows(),[])
  await menu('关闭','开启')
  await use('setBotMode',{match:{'data-mode':'follow'}})
  assert.equal(read('bot-shortcut'),'出牌提示跟打')
  assert.deepEqual(arrows(),[0])
  show({phase:'exchange',submitted:false,botDiscard:null})
  assert.equal(read('coach-switch'),'文字讲解开启')
  await use('toggleCoach')
  assert.equal(read('coach-switch'),'文字讲解关闭')
  assert.equal(p.data.coachTip,null)
  assert.equal(p.data.botMode,'follow')
  const next=mount()
  assert.equal(next.page.data.coachEnabled,false)
  assert.deepEqual(next.arrows(),[0])
  assert.deepEqual(sent,[])
})

function comparison(ui) {
  const nodes=(root,key)=>root?.attr?.class?.split(' ').includes(key)?[root]:
    Array.from(root?.children||[]).flatMap(child=>nodes(child,key))
  const text=node=>typeof node==='string'?node:Array.from(node.children||[],text).join('')
  const [panel]=nodes(ui.draw(),'bot-compare')
  if (!panel) return null
  const values=(row,key)=>nodes(row,key).map(card=>card.attr['data-tile'])
  assert.match(text(panel),/仅供参考/)
  return nodes(panel,'bc-row').map((row,i)=>{
    const cards=values(row,'bc-card')
    assert.equal(ui.page.data.botCompare.rows[i].empty,cards.length===0)
    assert.equal(text(row).includes('本门无余牌'),cards.length===0)
    return [row.attr['data-discard'],cards,values(row,'bc-diff')]
  })
}

test('练习对照仅展开两种出法涉及的花色，改选同牌时合并，撤销或切换模式时收起',async t=>{
  const {mount,sent}=await fixture(t),ui=mount(),{page:p,pick,show,mode}=ui
  show({botDiscard:'1m',drawn:'north'},'1357m 2567p 2359s WN')
  const hand=p.g.players[0].hand.slice()
  assert.equal(comparison(ui),null)
  pick(1)
  assert.deepEqual(comparison(ui),[
    ['3m',['1m','5m','7m'],['1m']],['1m',['3m','5m','7m'],['3m']],
  ])
  pick(0)
  assert.deepEqual(comparison(ui),[['1m',['3m','5m','7m'],[]]])
  pick(13)
  assert.deepEqual(comparison(ui),[
    ['north',['1m','3m','5m','7m','west'],['1m']],['1m',['3m','5m','7m','west','north'],['north']],
  ])
  assert.deepEqual(p.g.players[0].hand,hand)
  for (const key of ['pendingDiscard','autoDiscardOn','foldDiscardOn','motionStage','passWinDialog','syncError','sheet']) {
    p.setData({[key]:true})
    assert.equal(comparison(ui),null,key)
    if (key==='syncError') assert.deepEqual(ui.arrows(),[])
    p.setData({[key]:false})
  }
  await mode('follow')
  assert.equal(comparison(ui),null)
  await mode('off')
  assert.equal(comparison(ui),null)
  await mode('compare')
  assert.equal(comparison(ui).length,2)
  p.clearSelection()
  assert.equal(comparison(ui),null)
  for(const botDiscard of [null,'','east','?']) {
    show({botDiscard})
    pick(3)
    assert.equal(comparison(ui),null)
  }
  assert.deepEqual(sent,[])
})

test('对照逐张保留重牌，只标出多留的一张，按上滑目标暂时切换并在滑回时还原',async t=>{
  const {mount,sent}=await fixture(t),ui=mount(),{page:p,pick,show}=ui
  show({botDiscard:'7s'})
  pick(12)
  const same=[['7s',['5s','6s','7s'],[]]]
  assert.deepEqual(comparison(ui),same)
  const touch=y=>[{identifier:2,clientX:125,clientY:y}]
  p.startSwipe({...event({index:2}),touches:touch(200)})
  p.moveSwipe({touches:touch(140)})
  const rows=comparison(ui)
  assert.deepEqual(rows.map(([tile,cards,diffs])=>[tile,cards.length,...diffs]),[['6m',12,'7s'],['7s',12,'6m']])
  p.moveSwipe({touches:touch(195)})
  assert.deepEqual(comparison(ui),same)
  p.cancelSwipe()
  show({botDiscard:'7p'})
  pick(9)
  assert.deepEqual(comparison(ui),[['7p',[],[]]])
  assert.deepEqual(sent,[])
  pick(9)
  assert.deepEqual(sent,[['mjturn',{kind:'discard',index:9,discardSource:'manual'}]])
  show()
  assert.equal(comparison(ui),null)
})

test('练习切后台丢弃旧对照，回桌等快照后首次点选和上滑都能立即对照',async t=>{
  const {mount,sent}=await fixture(t),ui=mount(),{page:p,pick,show}=ui
  p.refresh=p.prepareTableAudio=p.syncMusic=()=>{}
  const resume=()=>{
    p.onHide()
    p.onShow()
    assert.equal(p.resumePending,true)
    assert.equal(p.data.discardIndex,-1)
    assert.equal(p.data.botArrow,-1)
    assert.equal(comparison(ui),null)
    pick(3)
    assert.equal(p.highlight,-1)
    show({eventNumber:p.g.eventNumber})
    assert.ok(p.data.returnNotice)
    assert.equal(comparison(ui),null)
  }
  pick(1)
  assert.ok(comparison(ui))
  resume()
  pick(2)
  assert.equal(comparison(ui)?.[0][0],'6m')
  assert.equal(p.data.returnNotice,'')
  resume()
  const touch=y=>[{identifier:2,clientX:125,clientY:y}]
  p.startSwipe({...event({index:9}),touches:touch(200)})
  assert.ok(p.data.returnNotice)
  p.moveSwipe({touches:touch(140)})
  assert.equal(comparison(ui)?.[0][0],'7p')
  assert.equal(p.data.returnNotice,'')
  p.cancelSwipe()
  assert.equal(comparison(ui),null)
  assert.deepEqual(sent,[])
})
