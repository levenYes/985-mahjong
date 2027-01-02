import assert from 'node:assert/strict'
import test from 'node:test'
import {existsSync,readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import vm from 'node:vm'
import {act,deal,options,perspective} from '../server/poker/engine.mjs'
import {compiler,mini,mounted} from './wechat-page.mjs'
import {createTableTimeline} from '../miniprogram/poker/motion.js'

let engines
try {engines=createRequire(import.meta.url)('playwright-core')} catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e}

const styles=file=>readFileSync(new URL(file,mini),'utf8').replace(/@import "[^"]+";/g,'')
function pokerStyles(){
  const url=new URL('poker/index.wxss',mini)
  return readFileSync(url,'utf8').replace(/@import "([^"]+)";/g,(_,path)=>readFileSync(new URL(path,url),'utf8'))
}
function find(node) {
  if(node?.attr?.class==='contest-links')return node
  for(const child of node?.children||[]){const found=find(child);if(found)return found}
}
function html(node){
  if(typeof node!=='object')return String(node)
  const tag=node.tag?.slice(3)||'view',attr=node.attr||{}
  return '<'+tag+' class="'+(attr.class||'')+'" style="'+(attr.style||'')+'">'+(node.children||[]).map(html).join('')+'</'+tag+'>'
}
for(const engine of ['chromium','webkit']){
  test(engine+' 麻将馆的扑克和巅峰入口平分宽度，旧提示不挤占位置',{skip:!engines || !existsSync(compiler)},async t=>{
    const browser=await engines[engine].launch({headless:true})
    t.after(()=>browser.close())
    const page=await browser.newPage()
    const lobby=mounted('lobby',{}, {})
    const css=styles('hall/pages/pregame/base.wxss')+styles('hall/pages/lobby/lobby.wxss')
    const current=lobby.page.data.contestEntries
    for(const contestEntries of [current,{weekend:true,king:true}]){
      for(const state of [{weekendLeft:0},{weekendLeft:48},{announceWeekend:true}]){
        lobby.page.setData({contestEntries,announceWeekend:false,...state})
        const links=html(find(lobby.draw()))
        await page.setContent('<style>body{margin:0;font-family:-apple-system,"PingFang SC",sans-serif}view{display:block}'+css+'</style><div class="pg lobby"><div class="pg-inner"><div class="pg-grid"><div class="pg-hero">'+links+'</div><div class="pg-surface pg-card"></div></div></div></div>')
        for(const [width,height] of [[844,390],[667,375],[568,320],[812,375],[1024,768],[1366,1024],[390,844]]){
          await page.setViewportSize({width,height})
          const result=await page.evaluate(()=>[...document.querySelectorAll('navigator')].map(el=>{
            const box=el.getBoundingClientRect()
            return {label:el.innerText,width:box.width,valid:[...el.querySelectorAll('text')].every(title=>{
              const b=title.getBoundingClientRect()
              return b.left>=box.left+1 && b.right<=box.right-1 && b.height>0
            }) && document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest('navigator')===el}
          }))
          assert.equal(result.length,contestEntries===current?2:4)
          assert.match(result[0].label,/985Poker/)
          assert.match(result[1].label,/巅峰单排/)
          if(contestEntries===current)assert.ok(Math.abs(result[0].width-result[1].width)<1)
          assert.deepEqual(result.filter(r=>!r.valid),[],width+'×'+height+' 入口文字须在按钮内')
        }
      }
    }
  })
}

const {describe,raiseMenu}=createRequire(import.meta.url)('../miniprogram/poker/view.js')
function tableScreens(){
  const ctx={window:{},console}
  vm.runInNewContext(execFileSync(compiler,['poker/index.wxml'],{cwd:mini,encoding:'utf8'}),ctx)
  const draw=ctx.$gwx('poker/index.wxml')
  const players=Array.from({length:8},(_,i)=>({name:'牌友长昵称'+i,avatar:'',total:0}))
  const hand=deal(players.map(()=>10000),5,{freeFold:true})
  function screen(sheet='',state=hand,me=0,extra={}){
    const room={id:'layout',version:1,edition:3,number:99,code:'123456',mode:'friends',me,players:players.slice(0,state.stacks.length),deadline:state.result?null:1,
      phase:state.result?'settled':'playing',hand:perspective(state,me),options:state.actor===me?options(state):null,
      canShow:!!state.result&&!state.result.showdown&&!state.folded[me],canPeek:!!state.result&&!state.result.showdown&&state.board.length<5}
    const bb=extra.bb??true
    const menu=sheet?raiseMenu(room,bb):null
    return html(draw({room,v:describe(room,bb),bb,green:false,seconds:45,sheet,menu,amount:menu?.value,nextSeconds:state.result?4:0,...extra}))
  }
  const points={bb:false,seconds:12,elapsed:0}
  const greenPoints={...points,green:true}
  const pre=screen(), first=screen('',hand,0,points),desk=screen('',hand,0,greenPoints)
  act(hand,0,{action:'raise',raiseTo:301})
  while(hand.street===0)act(hand,hand.actor,{action:'call'})
  while(hand.actor!==0)act(hand,hand.actor,{action:'check'})
  const flop=screen(), bet=screen('raise')
  const live=screen('raise',hand,0,{...points,seconds:2,urgent:true,elapsed:300})
  while(!hand.result)act(hand,hand.actor,{action:'check'})
  // Force a single long winner label and a dealer at the edge of the table.
  hand.result.ranks[5]='皇家同花顺'
  hand.result.pots=[{winners:[5],amount:2408}]
  const wide=deal([17791,5000,17539,5000,5000,6900,17770,5000],3)
  act(wide,6,{action:'raise',raiseTo:16337})
  act(wide,7,{action:'fold'})
  const crowded=deal(Array(8).fill(10000),4)
  act(crowded,crowded.actor,{action:'raise',raiseTo:501})
  while(crowded.actor!==6)act(crowded,crowded.actor,{action:'call'})
  const short=deal([150,19850],0)
  const third=deal(Array(8).fill(10000),4,{straddle:true,freeFold:true})
  const folded=deal([10000,10000],0,{freeFold:true})
  act(folded,0,{action:'fold'})
  const tight=deal([8500,13000,8500],0,{freeFold:true})
  for(const move of [{action:'raise',raiseTo:2600},...['call','fold','check','check','check'].map(action=>({action}))])act(tight,tight.actor,move)
  const cash=deal([50000,...Array(7).fill(500000)],4,{cash:true,freeFold:true})
  const room={edition:3,cash:true,mode:'solo',me:0,phase:'playing',players:players.map((p,i)=>
    i?{...p,bot:true,model:'z4t',name:'Z4-T·'+i}:p),hand:perspective(cash,0),options:options(cash)}
  const cashOpen=html(draw({room,v:describe(room),...greenPoints}))
  while(!cash.result)act(cash,cash.actor,{action:'fold'})
  Object.assign(room,{phase:'settled',topUpMax:450000,options:null,canPeek:true,hand:perspective(cash,0)})
  const cashResult=html(draw({room,v:describe(room),...greenPoints,nextSeconds:8}))
  const buyin={menu:{choices:Array.from({length:10},(_,i)=>({hands:i+1,n:50000*(i+1)}))},amount:500000,summary:'10000 积分'}
  const cashBuyin=html(draw({...buyin,sheet:'buyin'}))
  const cashTopup=html(draw({...buyin,room,v:describe(room),sheet:'topup',topupTotal:'10000 积分'}))
  return {cashOpen,cashResult,cashBuyin,cashTopup,first,desk,live,deskSettle:screen('',hand,0,greenPoints),deskHold:screen('',crowded,6,greenPoints),widePoints:screen('',wide,0,points),settledPoints:screen('',hand,0,points),
    full:screen('',crowded,6,points),pre,flop,bet,crowded:screen('',crowded,6),waiting:screen('',crowded),third:screen('',third),tight:screen('',tight),
    peek:screen('',folded,1,{peek:folded.runout.slice(0,3).map(createRequire(import.meta.url)('../miniprogram/poker/view.js').card)}),
    settled:screen(),large:screen('',wide),heads:screen('',short),
    allIn:screen('raise',short),call:screen('',deal([75,19925],0))}
}
function inspectTable({bottom,sheet}) {
  const all=s=>Array.from(document.querySelectorAll(s)),issues=[]
  const box=el=>el.getBoundingClientRect()
  const name=el=>el.className+' '+el.innerText.trim().slice(0,16)
  function separate(a,b) {
    if(a.contains(b)||b.contains(a))return
    const x=box(a),y=box(b)
    if(Math.min(x.right,y.right)-Math.max(x.left,y.left)>1 &&
      Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top)>1)
      issues.push(name(a)+' overlaps '+name(b))
  }
  if(document.querySelector('.buyin-grid')){
    const controls=all('.sheet button')
    const confirm=document.querySelector('.confirm-buyin,.confirm-topup')
    if(!confirm||controls.length!==12)issues.push('incomplete buy-in choices')
    for(const [i,el] of controls.entries()){
      const r=box(el)
      if(r.top<0||r.bottom>innerHeight-bottom+1||r.left<0||r.right>innerWidth+1||r.height<40||r.width<40||
        el.scrollWidth>el.clientWidth+2||document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('button')!==el)
        issues.push('unreachable '+name(el))
      for(const other of controls.slice(i+1))separate(el,other)
    }
    return issues
  }
  const selectors='.raise-dock,.badge,.seat .name,.stack,.last,.wager,.board-card,.pot,.banked,.imprint,.peek-note,.aside-btn,.empty-seat,.waiting-seat,.turn-clock text,.my-cards,.hand-value>text:first-child,.quick-size,.moves button,.me-portrait,.activity,.result button,.settle-note,.decision,.my-position,.my-button,.desk-title,.topbar button,.corner-tools button,.wait-price,.center .stakes,.felt-mark'
  if(sheet) {
    const visibleCards=all('.face').filter(el=>getComputedStyle(el).visibility!=='hidden'&&box(el).width)
    if(visibleCards.length!==2+all('.board-card').length || !all('.raise-dock').length ||
       all('.shade,.bet-context').length || !all('.pot,.seat .badge').every(el=>getComputedStyle(el).visibility!=='hidden'&&box(el).width))
      issues.push('amount slider must leave the original hand, players and pot visible')
    if(all('.raise-dock input').some(input=>box(input).width<54))issues.push('unusable amount input')
  } else {
    const viewport=Math.min(innerWidth,innerHeight*.64,630)
    const board=all('.community .face')
    if(all('.table-head,.ghost-suit,.backs').length)issues.push('remove repeated controls and placeholders')
    const cards=all('.hero-seat .my-cards')[0]
    if(cards && box(cards).width>viewport*.245)issues.push('large hole cards')
    if(board.some(card=>box(card).width>viewport*.118))issues.push('oversize board')
    if(all('.seat .badge').some(el=>box(el).width>viewport*.173))issues.push('oversize badges')
    if(board.length && Math.abs(box(board[0]).top+box(board[0]).height/2-innerHeight*.50)>innerHeight*.06)issues.push('board far from center')
    if(all('.quick-disc').some(el=>box(el).width>viewport*.11))issues.push('oversize presets')
    if(all('.quick-size,.moves button').some(el=>box(el).width<43||box(el).height<43))issues.push('small touch target')
    const upper=all('.slot-3 .badge,.slot-5 .badge'),middle=all('.slot-4 .badge')[0]
    if(middle && upper.some(side=>box(side).top-box(middle).top<innerHeight*.047))issues.push('seats form a dense row')
  }
  // Card indices must remain legible even on the other seven seats. Check
  // the ink boxes as well as the table layout, including the two-digit 10.
  for(const face of all('.face')) {
    if(getComputedStyle(face).visibility==='hidden')continue
    const index=face.querySelector('.pip-rank'),suit=face.querySelector('.pip')
    const f=box(face),rank=box(index),pip=box(suit)
    for(const part of [index,suit]){
      const style=getComputedStyle(part)
      const mask=style.maskImage||style.webkitMaskImage||''
      if(!mask.includes('data:image/svg+xml'))issues.push('missing glyph '+name(face))
    }
    const pad=f.width*.045
    if(rank.left<f.left+pad || rank.top<f.top+pad || rank.right>f.right-pad ||
       pip.bottom>f.bottom-pad || pip.right>f.right-pad || rank.bottom>pip.top ||
       pip.width<f.width*.56 || rank.height<f.width*.44 || pip.left<rank.left+pad){
      issues.push('card ink '+name(face))
      break
    }
  }
  const visible=all(selectors)
  for(const [i,el] of visible.entries()){
    const r=box(el)
    if(r.width && (r.top<0 || r.bottom>innerHeight-bottom+1 || r.left<0 || r.right>innerWidth+1))issues.push('offscreen '+name(el))
    for(const other of visible.slice(i+1))separate(el,other)
  }
  for(const el of all('.desk-unit,.rival-stack,.my-stack,.seat-action .wager,.personal-bet .wager,.center .pot,.center .banked,.made-hand')){
    const r=box(el)
    if(r.width && r.height && !el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))
      issues.push('covered '+name(el))
  }
  for(const el of all('.poker button')){
    const r=box(el)
    if(r.width<30 || r.height<30 || document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('button')!==el)
      issues.push('unreachable '+name(el))
    if(el.closest('.topbar') && r.right>innerWidth-100)issues.push('under capsule '+name(el))
  }
  return issues
}
for(const engine of ['chromium','webkit']){
  test(engine+' 竖屏扑克在短屏、安全区和满桌亮牌时牌面、金额、操作互不遮挡',{skip:!engines||!existsSync(compiler)},async t=>{
    const browser=await engines[engine].launch({headless:true})
    t.after(()=>browser.close())
    const page=await browser.newPage()
    const screens=tableScreens(),tableCss=pokerStyles()
    const failures=[]
    for(const [width,height,top,bottom] of [[320,568,20,0],[375,667,20,0],[360,720,32,20],[360,800,30,20],[375,812,44,34],[390,844,47,34],[402,874,59,34],[430,932,59,34],[768,1024,24,20]]){
      await page.setViewportSize({width,height})
      let anchor
      for(const [key,screen] of Object.entries(screens)){
        const css='body{margin:0;font-family:-apple-system,"PingFang SC",sans-serif}view,image,slider{display:block}*{animation:none!important}button{border:none} .poker{--status:'+top+'px!important;--capsule:100px!important;--bottom:'+bottom+'px!important}'
        await page.setContent('<!doctype html><style>'+css+tableCss+'</style>'+screen)
        const issues=await page.evaluate(inspectTable,{bottom,sheet:key==='bet'||key==='allIn'||key==='live'})
        if(['flop','bet','settled'].includes(key)){
          const cards=await page.locator('.hero-seat .my-cards').boundingBox()
          if(!cards || anchor&&Math.abs(anchor.y-cards.y)>0.5)issues.push('hole cards shifted during decision or settlement')
          if(key==='flop')anchor=cards
        }
        if(issues.length)failures.push([width,key,issues])
      }
    }
    assert.deepEqual(failures,[])
  })
}

function movingTable(locked=false){
  const ctx={window:{},console}
  vm.runInNewContext(execFileSync(compiler,['poker/index.wxml'],{cwd:mini,encoding:'utf8'}),ctx)
  const draw=ctx.$gwx('poker/index.wxml')
  const players=Array.from({length:8},(_,i)=>({name:'牌友'+i,total:0}))
  const timeline=createTableTimeline(),hand=deal(players.map(()=>10000),5)
  timeline.advance(null)
  function render() {
    const room={id:'motion',mode:'friends',me:0,number:1,code:'100001',players,version:hand.history.length,
      phase:hand.result?'settled':'playing',hand:perspective(hand,0),options:hand.actor===0?options(hand):null}
    const {motion}=timeline.advance(room)
    const data={v:describe(room,true),bb:true,green:true,sound:true,room,motion,seconds:45}
    const runout=motion?.runout?{count:motion.board.findIndex(Boolean)}:null
    return {motion,screen:html(draw({...data,runout,controlsPending:!!motion?.controlsAt})),ready:html(draw(data))}
  }
  const opening=render()
  if(locked) {
    act(hand,0,{action:'fold'})
    const discard=render()
    act(hand,1,{action:'raise',raiseTo:10000})
    const shove=render()
    let runout
    while(!hand.result) {
      act(hand,hand.actor,{action:hand.actor===4?'call':'fold'})
      runout=render()
    }
    return {discard,shove,runout}
  }
  act(hand,0,{action:'raise',raiseTo:250})
  const bet=render()
  while(hand.actor!==7) {
    act(hand,hand.actor,{action:'call'})
    render()
  }
  act(hand,7,{action:'call'})
  const flop=render()
  act(hand,hand.actor,{action:'check'})
  const checked=render()
  act(hand,hand.actor,{action:'check'})
  render()
  act(hand,0,{action:'raise',raiseTo:9750})
  while(!hand.result) {
    render()
    act(hand,hand.actor,{action:'fold'})
  }
  return {opening,bet,flop,checked,settled:render()}
}

for(const engine of ['chromium','webkit']){
  test(engine+' 发牌到实际座位，收筹和翻牌可见，减少动态时保留分街停顿，动作层不拦点击',{skip:!engines||!existsSync(compiler)},async t=>{
    const browser=await engines[engine].launch({headless:true})
    t.after(()=>browser.close())
    const page=await browser.newPage({reducedMotion:'no-preference'})
    const {opening,bet,flop,checked,settled}=movingTable()
    const {discard,shove,runout}=movingTable(true)
    const css=pokerStyles()
    async function draw({screen},top,bottom){
      await page.setContent('<!doctype html><style>body{margin:0}view,image{display:block}'+css+
        '.poker{--status:'+top+'px!important;--bottom:'+bottom+'px!important}</style>'+screen)
    }
    async function at(t,selector) {
      return page.evaluate(([t,selector])=>{
        for(const a of document.getAnimations()){a.pause();a.currentTime=t}
        return [...document.querySelectorAll(selector)].map(el=>{
          const r=el.getBoundingClientRect(),s=getComputedStyle(el)
          return {x:r.left+r.width/2,y:r.top+r.height/2,alpha:Number(s.opacity),width:r.width,
            hit:document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('button')===el}
        })
      },[t,selector])
    }
    for(const [width,height,top,bottom] of [[320,568,20,0],[390,844,47,34],[768,1024,24,20]]){
      await page.setViewportSize({width,height})
      await draw(opening,top,bottom)
      const own=opening.motion.selfAt
      const [pair,hand]=await at(own-12,'.deal-pair.slot-0,.hero-seat .my-cards')
      assert.ok(pair.alpha>.85 && Math.abs(pair.x-hand.x)<3 && Math.abs(pair.y-hand.y)<3,'自己的手牌落点')
      const left=opening.motion.holes.find(d=>d.seat===1)
      const [pitch,badge]=await at(left.at+186,'.deal-pair.slot-1,.seat.slot-1 .badge')
      assert.ok(pitch.alpha>.8 && Math.abs(pitch.x-badge.x)<3 && Math.abs(pitch.y-badge.y)<5,'对手收到牌背')
      assert.equal((await at(175,'.quick-size,.moves .orb')).length,0,'发牌时不要提前出现下注入口')
      assert.ok((await at(175,'.poker button')).every(b=>b.hit),'飞牌过程中工具栏可操作')
      await draw({screen:opening.ready},top,bottom)
      assert.ok((await at(own+30,'.moves .orb')).filter(b=>b.hit).length>=2)
      await draw(bet,top,bottom)
      const [chip]=await at(75,'.route-bet')
      assert.ok(chip.alpha>.95 && chip.x>width/2 && chip.y>height*.65)
      await draw(flop,top,bottom)
      const {sweepAt,board}=flop.motion
      assert.equal((await at(sweepAt+80,'.route-sweep')).filter(x=>x.alpha>.9).length,24)
      assert.ok((await at(board[0].at+145,'.board-card .face')).every(c=>c.alpha<.01))
      const faces=await at(board[1].flip+44,'.board-card .face')
      assert.ok(faces[0].width>faces[1].width && faces[1].width>faces[2].width)
      assert.ok((await at(board[2].flip+150,'.board-card .face')).every(c=>c.alpha===1))
      await draw(checked,top,bottom)
      const [tap,echo,who]=await at(26,'.knock,.seat.slot-6 .badge')
      assert.ok(tap.alpha>.8 && echo.alpha===0 && Math.abs(tap.x-who.x)<3 && Math.abs(tap.y-who.y)<5)
      const knocks=await at(216,'.knock')
      assert.ok(knocks[0].alpha===0 && knocks[1].alpha>.8)
      await draw(discard,top,bottom)
      const [start,mine]=await at(31,'.cue-fold,.hero-seat .my-cards.folded')
      assert.ok(Math.abs(start.x-mine.x)<3 && Math.abs(start.y-mine.y)<3)
      const [muck]=await at(155,'.cue-fold')
      assert.ok(muck.y<start.y-80 && muck.width<start.width && muck.alpha>.9)
      assert.equal((await at(305,'.cue-fold'))[0].alpha,0)
      assert.equal((await at(305,'.folded .face')).length,2)
      await draw(shove,top,bottom)
      const [ring,seat]=await at(96,'.flare,.seat.slot-1 .badge')
      assert.ok(ring.alpha>.9 && Math.abs(ring.x-seat.x)<3 && Math.abs(ring.y-seat.y)<5)
      assert.equal((await at(96,'.moving-chip.route-bet')).filter(c=>c.alpha>.95).length,4)
      await draw(runout,top,bottom)
      const reveal=runout.motion.reveals[1]
      assert.equal((await at(0,'.presenting,.seat.muted .shown')).length,0)
      const backs=await at(reveal+54,'.show-card .card-back')
      assert.equal(backs.length,4)
      assert.ok(backs.every(c=>c.alpha>.9 && c.width>15))
      assert.ok((await at(reveal+100,'.show-card .front')).every(c=>c.alpha===0))
      assert.ok((await at(reveal+224,'.show-card .front')).every(c=>c.alpha>.9 && c.width>10))
      assert.ok((await at(reveal+324,'.show-card .card-back,.board-card .face')).every(c=>c.alpha===0))
      const cards=runout.motion.board
      for(const [time,count] of [[cards[0].at-1,0],[cards[3].at-1,3],[cards[4].at-1,4],[cards[4].at+246,5]]) {
        const faces=await at(time,'.board-card .face')
        assert.deepEqual(faces.map(c=>c.alpha>.9),Array.from({length:5},(_,i)=>i<count))
        assert.ok((await at(time,'.you-win text,.last.win,.before-award+text')).every(c=>c.alpha===0))
      }
      assert.ok((await at(runout.motion.awardAt-10,'.settle-note,.decision,.last.win')).every(c=>c.alpha===0))
      assert.equal((await at(runout.motion.awardAt-10,'.settle-note,.decision,.result button')).length,0)
      await draw({screen:runout.ready},top,bottom)
      const notices=await at(runout.motion.awardAt+200,'.settle-note,.decision,.last.win')
      assert.ok(notices.length>=2 && notices.every(c=>c.alpha===1))
      await draw(settled,top,bottom)
      assert.equal((await at(settled.motion.awardAt-165,'.route-payout')).filter(c=>c.alpha>.9).length,4)
      assert.equal((await at(settled.motion.awardAt-10,'.result button')).length,0)
      await draw({screen:settled.ready},top,bottom)
      assert.equal(await page.locator('.banked').count(),0)
      assert.equal(await page.locator('.me-portrait').count(),1)
      const buttons=await at(settled.motion.awardAt+15,'.result button')
      assert.ok(buttons.length>=2 && buttons.every(b=>b.hit))
    }
    await page.emulateMedia({reducedMotion:'reduce'})
    await draw(flop,47,34)
    assert.equal(await page.locator('.motion-layer').isVisible(),false)
    assert.ok((await at(0,'.board-card .face')).every(c=>c.alpha===1 && c.width>15))
    await draw(runout,47,34)
    assert.equal(await page.locator('.revealing .portrait,.show-card .card-back').first().isVisible(),false)
    const cards=runout.motion.board
    assert.ok((await at(0,'.show-card .front')).every(c=>c.alpha===0))
    assert.ok((await at(cards[0].at-1,'.show-card .front')).every(c=>c.alpha===1))
    for(const [time,count] of [[cards[0].at-1,0],[cards[3].at-1,3],[cards[4].at-1,4],[cards[4].at+246,5]]) {
      const faces=await at(time,'.board-card .face')
      assert.equal(faces.filter(c=>c.alpha===1 && c.width>15).length,count)
    }
    assert.equal(await page.locator('.before-award+text').first().isVisible(),false)
    await draw({screen:runout.ready},47,34)
    assert.equal(await page.locator('.settle-note').isVisible(),true)
  })
}

for(const engine of ['chromium','webkit']){
  test(engine+' 元旦入口、比赛进度、暂停和揭榜在短屏和安全区内均可操作',{skip:!engines||!existsSync(compiler)},async t=>{
    const {start,snapshot}=await import('../server/poker/challenge.mjs')
    const {yearView}=createRequire(import.meta.url)('../miniprogram/poker/newyear.js')
    const {describe}=createRequire(import.meta.url)('../miniprogram/poker/view.js')
    const opening={...start(),id:'trial',version:126,completed:199,score:4409950}
    const live=snapshot(opening)
    const results=snapshot({...opening,phase:'revealed',completed:200})
    const legacy=snapshot({...opening,hands:64,phase:'revealed',completed:64})
    const hand=structuredClone(opening.hand)
    while(!hand.result)act(hand,hand.actor,{action:options(hand).toCall?'fold':'check'})
    const rest=(completed)=>{
      const done=snapshot({...opening,completed,phase:completed===200?'complete':'settled',hand,setScore:-79950})
      return {isYear:true,year:yearView(done),room:done.room,v:describe(done.room,false),nextSeconds:completed===7?2:0}
    }
    const ctx={window:{},console}
    vm.runInNewContext(execFileSync(compiler,['poker/index.wxml'],{cwd:mini,encoding:'utf8'}),ctx)
    const draw=ctx.$gwx('poker/index.wxml')
    const screens={
      home:{yearAllowed:true},
      other:{yearAllowed:false},
      waiting:{yearAllowed:true,room:{phase:'waiting',players:[],code:'123456'},v:{self:{},seats:[]}},
      ready:{isYear:true,year:yearView(snapshot(null))},
      paused:{isYear:true,year:yearView({...live,paused:true})},
      playing:{isYear:true,seconds:12,year:yearView(live),room:live.room,v:describe(live.room,false)},
      automatic:rest(7),break:rest(8),finished:rest(200),
      results:{isYear:true,year:yearView(results)},legacy:{isYear:true,year:yearView(legacy)}
    }
    const css=pokerStyles()
    const browser=await engines[engine].launch({headless:true})
    t.after(()=>browser.close())
    const page=await browser.newPage()
    const problems=[]
    for(const [width,height,safeTop,safeBottom] of [[320,568,20,0],[360,640,24,0],[375,667,20,0],[390,844,47,34],[430,932,59,34],[768,1024,24,20]]){
      await page.setViewportSize({width,height})
      for(const [name,scene] of Object.entries(screens)){
        const screen=html(draw({green:true,safeTop,safeBottom,safeRight:100,...scene}))
        await page.setContent('<!doctype html><style>body{margin:0;font-family:-apple-system,"PingFang SC",sans-serif}view,image,slider,scroll-view{display:block}*{animation:none!important}'+css+'</style>'+screen)
        const issues=await page.evaluate(bottom=>{
          const bad=[]
          const all=s=>Array.from(document.querySelectorAll(s))
          for(const el of all('.home button,.topbar button,.year-play,.year-go,.year-counter,.desk-unit,.year-foot,.year-rewards,.caption,.year-extend,.year-break,.year-break button,.result button')){
            const r=el.getBoundingClientRect()
            const underCap=el.closest('.topbar')&&r.right>innerWidth-99
            const underToe=r.bottom>innerHeight-bottom+1
            if(underCap||underToe||r.top<0||r.left<0||r.right>innerWidth+1||r.height<1)
              bad.push(el.className+' outside safe area')
            if(el.tagName==='BUTTON' && !el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))
              bad.push(el.className+' covered')
          }
          const items=all('.topbar button,.topbar .desk-unit,.year-counter,.year-description,.year-progress,.year-go,.year-rewards,.year-intro,.hero,.home-actions,.year-totals,.year-finished,.year-decide,.year-extend,.year-foot,.result button,.settle-note')
          for(let i=0;i<items.length;i++)for(const b of items.slice(i+1)){
            const a=items[i],r=a.getBoundingClientRect(),s=b.getBoundingClientRect()
            if(Math.min(r.right,s.right)-Math.max(r.left,s.left)>1&&Math.min(r.bottom,s.bottom)-Math.max(r.top,s.top)>1)
              bad.push(a.className+' overlaps '+b.className)
          }
          const list=document.querySelector('.year-list')
          if(list) {
            list.scrollTop=list.scrollHeight
            const last=list.lastElementChild.getBoundingClientRect()
            if(list.clientHeight<100||last.bottom>list.getBoundingClientRect().bottom+1)bad.push('last place hidden')
          }
          return bad
        },safeBottom)
        if(issues.length)problems.push({width,name,issues})
      }
    }
    assert.deepEqual(problems,[])
  })
}
