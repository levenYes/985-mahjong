import assert from 'node:assert/strict'
import test from 'node:test'
import {localTable} from './local-room.mjs'
import {mounted} from './wechat-page.mjs'
import {tableHarness} from '../tools/table-perf/render.mjs'
import {parseCompactTiles} from '../miniprogram/mahjong/engine/tiles.js'
import sichuan from '../miniprogram/mahjong/sichuan.js'

const tap=(index,extra={})=>({currentTarget:{dataset:{index,...extra}}})
const touch=(index,dx=0,dy=0,end=false)=>{
  const finger={identifier:5,clientX:70+40*index+dx,clientY:315+dy}
  return {...tap(index),touches:end?[]:[finger],changedTouches:[finger]}
}
async function hand(t,blood=false) {
  const local=await localTable(t),me=local.device()
  if(blood)await sichuan.load()
  await me.boot()
  const {room}=await me.page.call('mjsolo',blood?{variant:'sichuan',bloodVersion:2}:{})
  const g=room.game
  // A constructed hand has no matching wall commitment.
  delete g.wallProof
  delete g.wallWitness
  g.players[0].hand=parseCompactTiles(blood?'12349m 22569p 3459s':'12349m 22569p 3s EW')
  return room
}
async function screen(t,blood=false) {
  const room=await hand(t,blood)
  const ui=mounted('table',{},{}),p=ui.page,sent=[]
  p.onLoad({id:room.id})
  p.setData({sound:false})
  p.accept(room)
  p.active=true
  p.send=(a,b)=>sent.push([a,b])
  const show=patch=>{
    const game={...room.game,turn:3,actor:0,phase:'response',eventNumber:10,
      options:[{kind:'pon'},{kind:'pass'}],pending:{tile:'2p',source:3,sinceVersion:10},...patch}
    p.accept({...room,version:(p.version||0)+1,game})
  }
  const button=kind=>ui.find(ui.draw(),'bindtap','action',{'data-index':p.data.actions.findIndex(a=>a.kind===kind)})
  t.after(()=>p.onHide())
  return {...ui,p,room,show,sent,button}
}

test('换三张选择与单张撤回只改手牌和换牌框，点重选恢复本手，确认后不能改',async t=>{
  for(const blood of [false,true]) {
    const {p,use,draw,find,sent}=await screen(t,blood)
    const update=p.setData,changes=[]
    p.setData=(patch,done)=>{changes.push(patch);update(patch,done)}
    for(const i of [0,1,2])await use('pick',{match:{'data-index':i}})
    assert.equal(p.data.canExchange,true)
    await use('removeExchangeTile',{match:{'data-index':1}})
    assert.equal(p.data.picked,2)
    assert.ok(changes.every(c=>!c.players && !c.wallRows),'换牌时不重发整桌')
    assert.ok(find(draw(),'bindtap','resetExchange'))
    await use('resetExchange')
    assert.equal(p.data.picked,0)
    assert.ok(!p.data.canExchange && !p.data.hand.some(c=>c.picked))
    assert.ok(!find(draw(),'bindtap','resetExchange'))
    for(const i of [5,6,7])p.pick(tap(i))
    await use('confirmExchange')
    assert.deepEqual(Array.from(sent[0][1].indices),[5,6,7])
    assert.equal(sent[0][1].quickExchange,true)
    assert.equal(sent[0][1].quickBotTurns,true)
    p.g.submitted=true
    p.resetExchange()
    assert.equal(p.data.picked,3)
  }
})

test('换牌轻微偏移只选一次，跨过邻牌、长按、触摸取消都不换牌，重选不改变幺九合法性',async t=>{
  const {p,sent}=await screen(t)
  p.startSwipe(touch(0))
  p.endSwipe(touch(0,12,-4,true))
  assert.equal(p.data.picked,1)
  p.pick(tap(0))
  assert.equal(p.data.picked,1)
  for(const mode of ['cancel','long','far']){
    p.startSwipe(touch(4))
    if(mode==='cancel')p.cancelSwipe()
    if(mode==='long')p.toggleUnseenCopies()
    p.endSwipe(touch(4,mode==='far'?34:0,0,true))
    p.pick(tap(4))
    assert.equal(p.data.picked,1)
  }
  p.startSwipe(touch(4))
  p.endSwipe(touch(4,0,0,true))
  p.pick(tap(4))
  p.pick(tap(11))
  assert.deepEqual(Array.from(p.picks),[0,4,11])
  assert.ok(p.data.canExchange)
  p.pick(tap(3))
  assert.equal(p.data.picked,3)
  assert.equal(sent.length,0)
})

test('轮外预选和自己回合都能点空白清除，再点一次不会误打。上滑明确给出目标，拉回不打',async t=>{
  const {p,use,draw,find,show,sent}=await screen(t)
  show({phase:'turn',actor:2,pending:null,options:[]})
  p.pick(tap(3))
  await use('clearSelection')
  assert.equal(p.inspectedIndex,-1)
  assert.ok(!p.data.hand.some(c=>c.picked))
  show({phase:'turn',turn:0,pending:null,drawn:'west',options:[]})
  p.pick(tap(0))
  await use('clearSelection')
  assert.equal(p.highlight,-1)
  assert.equal(p.data.selectedRiverTile,'')
  p.pick(tap(0))
  p.startSwipe(touch(1))
  p.moveSwipe(touch(1,0,-55))
  assert.ok(find(draw(),'class','swipe-intent'))
  p.endSwipe(touch(1,0,0,true))
  assert.equal(p.highlight,0)
  assert.equal(sent.length,0)
  assert.ok(!find(draw(),'class','swipe-intent'))
  p.pick(tap(0))
  assert.equal(sent.length,1)
})

test('旧按钮同一位置变成过、胡或不同暗杠时，迟到的触摸不能替人选择',async t=>{
  const {p,show,button,sent}=await screen(t)
  show({})
  const old=button('pon')
  p.actionStart?.(tap(0,{command:old.attr['data-command']}))
  show({options:[{kind:'win'},{kind:'pass'}],pending:{tile:'south',source:1,sinceVersion:13}})
  p.action(tap(0,{command:old.attr['data-command']}))
  assert.equal(sent.length,0)
  const self=tile=>show({phase:'turn',turn:0,pending:null,drawn:tile,options:[{kind:'concealedKan',tile}]})
  self('1m')
  const kan=button('concealedKan')
  self('2p')
  p.action(tap(0,{command:kan.attr['data-command']}))
  assert.equal(sent.length,0)
})

test('碰杠胡保留牌源，过胡确认展示正确实牌，取消不出手，抢杠胡或自摸不混淆',async t=>{
  const {p,show,draw,find,use,button,sent}=await screen(t)
  show({options:[{kind:'win'},{kind:'pass'}],meldsAfterWin:['pon','openKan']})
  const claim=()=>find(draw(),'class','claim-source')
  assert.ok(claim())
  assert.match(claim().attr.ariaLabel,/上家.*2筒/)
  await use('action',{match:{'data-index':2}})
  assert.equal(p.data.passWinDialog.tile,'2p')
  await use('closePassWin')
  assert.deepEqual(sent,[])
  show({phase:'rob',pending:{source:2,tile:'east',sinceVersion:12},options:[{kind:'win'},{kind:'pass'}]})
  assert.match(claim().attr.ariaLabel,/对家.*东/)
  assert.match(button('win').attr.ariaLabel,/抢杠胡/)
  show({phase:'turn',turn:0,drawn:'white',pending:null,options:[{kind:'win'}]})
  assert.match(button('win').attr.ariaLabel,/自摸.*白/)
  await use('action',{match:{'data-index':0}})
  assert.equal(sent[0][0],'mjturn')
  assert.equal(sent[0][1].kind,'win')
})

test('应答区按待响应牌源避让，不靠出牌动画定位，胡碰杠过顺序和自摸操作不变',async t=>{
  const {p,show,draw,find,button}=await screen(t)
  const row=()=>{
    const visit=node=>/\btactical\b/.test(node?.attr?.class) ? node : node?.children?.map(visit).find(Boolean)
    return visit(draw())
  }
  for(const source of [1,2,3]){
    for(const kinds of [['pon','pass'],['pon','openKan','pass'],['win','pon','openKan','pass']]){
      const win=kinds[0]==='win'
      show({turn:source,pending:{tile:'west',source,sinceVersion:12},event:{seat:source,text:'打出西'},
        options:(win?['win','pass']:kinds).map(kind=>({kind})),meldsAfterWin:win?['pon','openKan']:null})
      assert.match(row().attr.class,new RegExp('\\breply-'+source+'\\b'))
      assert.match(find(draw(),'class','claim-source').attr.ariaLabel,/打出.*西/)
      assert.deepEqual(Array.from(p.data.actions,a=>a.kind),kinds)
      kinds.forEach((kind,i)=>assert.equal(button(kind).attr['data-command'],p.data.actions[i].key))
    }
  }
  show({phase:'rob',turn:2,pending:{tile:'west',source:2,sinceVersion:13},options:[{kind:'win'},{kind:'pass'}]})
  assert.match(row().attr.class,/\breply-2\b/)
  assert.match(button('win').attr.ariaLabel,/抢杠胡/)
  show({phase:'turn',turn:0,pending:null,drawn:'west',options:[{kind:'win'}]})
  assert.doesNotMatch(row().attr.class,/\breply-/)
  assert.match(button('win').attr.ariaLabel,/自摸/)
})

test('换牌与轮外查牌不重画牌河，局部渲染与全量渲染结果一致',async t=>{
  const room=await hand(t)
  const {page:p,measure}=tableHarness()
  measure(()=>p.accept(room))
  for(const phase of ['exchange','turn']) {
    if(phase==='turn')measure(()=>p.accept({...room,game:{...room.game,phase,actor:2,turn:2}}))
    for(const i of [0,1,2,1,3]) {
      const m=measure(()=>p.pick(tap(i)))
      assert.equal(m.renders,0)
      assert.deepEqual(m.boardBytes,[])
      assert.ok(m.bytes<3000)
      const state=JSON.parse(JSON.stringify(p.data))
      measure(()=>p.render())
      assert.deepEqual(JSON.parse(JSON.stringify(p.data)),state)
    }
  }
})

test('响应慢只标记实际点击的动作，重复点不发第二次；丢回包后以实际牌面核实碰杠胡',async t=>{
  const room=await hand(t),notices=[],calls=[]
  let reject
  const ui=mounted('table',{call:a=>{calls.push(a);return new Promise((_,r)=>{reject=r})}},{showToast:({title})=>notices.push(title)})
  const p=ui.page
  p.onLoad({id:room.id})
  p.setData({sound:false})
  t.after(()=>p.onHide())
  for (const kind of ['pon','openKan','concealedKan','addedKan','win','wrongSource','wrongMeld']) {
    const own=['concealedKan','addedKan'].includes(kind),win=['win','wrongSource'].includes(kind)
    const option=own?{kind,tile:'2p'}:{kind:win?'win':kind==='wrongMeld'?'pon':kind}
    const game={...room.game,phase:own?'turn':'response',turn:own?0:3,actor:0,eventNumber:10,
      options:[option],drawn:own?'2p':null,pending:own?null:{tile:'2p',source:3,sinceVersion:10}}
    p.accept({...room,version:(p.version||0)+1,game})
    p.active=true
    const next=structuredClone(game)
    if(win)next.results.push({seat:0,tile:'2p',source:kind==='wrongSource'?1:3})
    else next.players[0].melds.push({kind:option.kind,tile:kind==='wrongMeld'?'9p':'2p'})
    p.resync=async()=>({...room,game:next})
    const start=calls.length
    const running=ui.use('action',{match:{'data-index':0}})
    await ui.use('action',{match:{'data-index':0}})
    assert.equal(calls.length,start+1)
    assert.ok(!p.data.pendingMove)
    if(kind==='pon'){
      await new Promise(resolve=>setTimeout(resolve,300))
      assert.ok(ui.find(ui.draw(),'class','move-pending'))
    }
    reject(Object.assign(Error('请求超时'),{connection:true}))
    await running
    assert.ok(!p.data.pendingMove)
    assert.equal(notices.length,kind.startsWith('wrong')?1:0,kind)
    notices.length=0
  }
})

test('正在重连时不提交旧碰牌，下次更新后只接受新的主动点击',async t=>{
  const room=await hand(t),calls=[]
  const ui=mounted('table',{call:async a=>{calls.push(a);return {}}},{})
  const p=ui.page
  p.onLoad({id:room.id})
  p.setData({sound:false})
  p.accept({...room,game:{...room.game,phase:'response',turn:2,actor:0,eventNumber:11,
    options:[{kind:'pon'}],pending:{tile:'2p',source:2,sinceVersion:9}}})
  p.active=true
  t.after(()=>p.onHide())
  p.refresh=async()=>{}
  p.setData({syncError:'连接中断，正在重连…'})
  await ui.use('action')
  assert.deepEqual(calls,[])
  p.setData({syncError:''})
  p.needsSnapshot=false
  await ui.use('action')
  assert.deepEqual(calls,['mjrespond'])
})

test('四川定缺后点灰牌提示该打哪门，改选合法牌就清掉；立直后不能误打手里的牌',async t=>{
  const {p,show,sent}=await screen(t,true)
  p.g.players[0].missing='s'
  show({phase:'turn',turn:0,options:[],pending:null})
  p.pick(tap(0))
  assert.match(p.data.tileHint,/先打完索/)
  p.pick(tap(11))
  assert.ok(!p.data.tileHint)
  assert.equal(p.highlight,11)
  assert.equal(sent.length,0)
  const other=await screen(t)
  other.p.g.players[0].riichi=true
  other.show({phase:'turn',turn:0,drawn:'west',options:[],pending:null})
  other.p.pick(tap(0))
  assert.match(other.p.data.tileHint,/立直.*摸/)
  assert.equal(other.sent.length,0)
})

test('其他人先换不打断手指下的牌，撤回后旧确认与旧槽位不能改新的一组',async t=>{
  const {p,room,draw,find,sent,use}=await screen(t)
  p.startSwipe(touch(0))
  p.accept({...room,version:room.version+1})
  p.endSwipe(touch(0,3,1,true))
  assert.equal(p.data.picked,1)
  p.pick(tap(1))
  p.pick(tap(2))
  const choice=find(draw(),'bindtap','confirmExchange').attr['data-choice']
  p.removeExchangeTile(tap(0,{slot:0}))
  p.removeExchangeTile(tap(1,{slot:1}))
  p.pick(tap(3))
  assert.deepEqual(Array.from(p.picks),[1,2,3])
  p.confirmExchange(tap(0,{choice}))
  assert.equal(sent.length,0)
  await use('confirmExchange')
  assert.equal(sent.length,1)
})

test('七对、自动摸打和立直同时可见时，上滑只有一条拆对提示，退出七对清除提示',async t=>{
  const {p,room,show,draw,find,sent}=await screen(t)
  room.game.players[0].hand=parseCompactTiles('1122m 3344p 5566s E S')
  show({phase:'turn',turn:0,drawn:'south',pending:null,options:[{kind:'riichi',tile:'south'}]})
  p.toggleNoPon()
  p.toggleSevenPairs()
  assert.ok(p.data.sevenPairsMode && p.data.autoDiscardAvailable && p.data.hasChoices)
  p.startSwipe(touch(0))
  p.moveSwipe(touch(0,0,-60))
  assert.ok(p.data.swipePairHint.splits)
  assert.ok(!find(draw(),'class','swipe-intent'))
  p.cancelSwipe()
  p.pick(tap(1))
  assert.ok(p.data.pairHint)
  p.toggleNoPon()
  assert.ok(!p.data.sevenPairsMode && !p.data.pairHint)
  assert.equal(sent.length,0)
})
