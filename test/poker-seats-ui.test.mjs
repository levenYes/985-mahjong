import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {existsSync,readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import vm from 'node:vm'
import {act,deal,options,perspective,spectator} from '../server/poker/engine.mjs'
import {compiler,mini} from './wechat-page.mjs'

const require=createRequire(import.meta.url)
const {describe}=require('../miniprogram/poker/view.js')
const {avatarUrl,sparrows}=require('../miniprogram/profile-avatar.js')
const compiled=existsSync(compiler)
let draw,browsers
try {browsers=require('playwright-core')} catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e}

function roomOf(hand,me=0) {
  return {id:'table',edition:3,mode:'friends',number:3,me,watching:me<0,deadline:hand.result?null:12000,
    phase:hand.result?'settled':'playing',hand:me<0?spectator(hand):perspective(hand,me),options:me===hand.actor?options(hand):null,
    players:hand.stacks.map((_,i)=>({name:'牌友'+i,place:i,total:0}))}
}
function render(room,bb=false,elapsed=90) {
  if(!draw) {
    const context={window:{},console}
    vm.runInNewContext(execFileSync(compiler,['poker/index.wxml'],{cwd:mini,encoding:'utf8'}),context)
    draw=context.$gwx('poker/index.wxml')
  }
  return draw({room,v:describe(room,bb),bb:bb===true,compact:bb==='desk',elapsed,seconds:12-elapsed/30,green:true,safeTop:20,safeBottom:0})
}
function all(node,cls) {
  const own=node?.attr?.class?.split(' ').includes(cls)?[node]:[]
  return own.concat((node?.children||[]).flatMap(child=>all(child,cls)))
}
const words=n=>typeof n==='object'?(n.children||[]).map(words).join(''):String(n)

test('候补沿用同座头像，系统麻雀和无效头像用扑克动物，新人的资料不能带入前一人的账',()=>{
  const room=roomOf(deal([10000,10000],0))
  const chosen='c'.repeat(64)
  room.queue=[chosen,sparrows[0].key,'/private'].map((avatar,i)=>({name:'新朋友'+i,place:i+2,balance:10000,avatar,private:'隐藏'}))
  const queued=describe(room,true).extra.filter(p=>p.name)
  assert.equal(queued[0].photo,avatarUrl(chosen))
  assert.equal(queued[0].fallback,'/poker/animals/shark.jpg')
  for(const p of queued)assert.ok(!('private' in p))
  const next=describe({...roomOf(deal(Array(5).fill(10000),0)),players:room.players.concat(room.queue)}).others.slice(1)
  assert.deepEqual(queued.map(p=>p.photo),next.map(p=>p.photo))
  assert.deepEqual(queued.slice(1).map(p=>p.animal),['bear','lion'])
})

test('候座、叠在已离桌座位的候补和围观者不获得底牌或统计入口',{skip:!compiled},()=>{
  const hand=deal(Array(7).fill(10000),3,{straddle:true})
  act(hand,0,{action:'raise',raiseTo:1200})
  for(let i=1;i<=4;i++)act(hand,i,{action:'fold'})
  const room=roomOf(hand,-1)
  room.players[4].departed=true
  room.queue=[4,7].map(place=>({name:'候补'+place,place,avatar:'a'.repeat(64),balance:10000}))
  const page=render(room)
  assert.equal(all(page,'seat-stats').length,0)
  assert.equal(all(page,'shown').length,0)
  const [old]=all(page,'slot-4')
  assert.equal(words(all(old,'name')[0]),'牌友4')
  assert.equal(words(all(old,'wager')[0]),'50')
  const [incoming]=all(old,'pending-seat')
  const [waiting]=all(page,'waiting-seat')
  assert.match(words(waiting),/等待中/)
  for(const node of [incoming,waiting]){
    assert.equal(all(node,'portrait-photo')[0].attr.src,avatarUrl(room.queue[0].avatar))
    assert.match(all(node,'portrait-fallback')[0].attr.src,/^\/poker\/animals\//)
    assert.equal(all(node,'held-pair').length,0)
  }
})

test('主动行动后只留已投金额，计时人和无期限陪练用不同的等待标记',{skip:!compiled},()=>{
  const h=deal(Array(8).fill(10000),4,{straddle:true,posts:[3]})
  const before=render(roomOf(h))
  assert.deepEqual(['sb','bb','straddle','post'].map(k=>words(all(before,k)[0])),['小盲','大盲','第三盲','补盲'])
  const heads=render(roomOf(deal([10000,10000],0),1))
  assert.equal(words(all(heads,'sb')[0]),'小盲')
  assert.equal(all(heads,'turn-marker').length,1)
  act(h,0,{action:'raise',raiseTo:1100})
  const room=roomOf(h),after=render(room,true)
  const forced=[3,5,6,7].map(i=>all(after,'slot-'+i)[0])
  assert.deepEqual(forced.map(n=>words(all(n,'wager')[0])),['1','0.5','1','2'])
  assert.ok(forced.every(n=>!all(n,'last').length&&!all(n,'blind-remains').length))
  assert.equal(all(after,'turn-marker').length,1)
  assert.equal(words(all(after,'timer')[0]),'9s')
  const solo=render({...room,mode:'solo',deadline:null})
  assert.equal(all(solo,'turn-marker').length,0)
  assert.equal(words(all(solo,'acting')[0]),'思考中')
})

test('两家全下时亮点仍只跟行动者，弃牌不再持牌，暂离不盖已公开的摊牌',{skip:!compiled},()=>{
  const h=deal(Array(8).fill(10000),5)
  act(h,0,{action:'raise',raiseTo:10000})
  act(h,1,{action:'call'})
  act(h,2,{action:'fold'})
  const page=render(roomOf(h,7))
  assert.equal(all(page,'committed').length,2)
  assert.equal(all(page,'turn-marker').length,1)
  assert.equal(all(all(page,'slot-4')[0],'turn-marker').length,1)
  assert.equal(all(all(page,'slot-3')[0],'held-pair').length,0)
  while(!h.result)act(h,h.actor,{action:'fold'})
  const room=roomOf(h,7)
  room.players[1].awayUntil=90000
  const end=render(room)
  assert.equal(all(end,'show-card').length,4)
  assert.equal(all(end,'turn-marker').length,0)
  const [away]=all(end,'slot-2')
  assert.equal(all(away,'shown-away').length,1)
  assert.equal(all(away,'mask').length,0)
  assert.equal(all(away,'seat-stats').length,0)
})

// Use the compiled seat tree without loading any player image, even in these
// synthetic examples. Keep the imported WXSS order used by the mini program.
function html(node) {
  if(typeof node!=='object')return String(node)
  const tag=node.tag?.slice(3)||'view',attr=node.attr||{}
  return '<'+tag+' class="'+(attr.class||'')+'" style="'+(attr.style||'')+'">'+
    (node.children||[]).map(html).join('')+'</'+tag+'>'
}
function layout() {
  const box=node=>node.getBoundingClientRect(),issues=[]
  const center=r=>r.left+r.width/2
  const pot=box(document.querySelector('.pot'))
  for(const button of document.querySelectorAll('.quick-size')) {
    const r=box(button)
    if(!button.contains(document.elementFromPoint(center(r),r.top+r.height/2)))issues.push('快捷档被遮挡')
  }
  for(const seat of document.querySelectorAll('.seat:not(.vacant)')) {
    const get=s=>seat.querySelector(s),badge=box(get('.badge')),stack=box(get('.stack'))
    const left=center(badge)<innerWidth/2-1,right=center(badge)>innerWidth/2+1
    if(!get('.stack').contains(document.elementFromPoint(center(stack),stack.top+stack.height/2)))
      issues.push(seat.className+' 余额被遮挡')
    if(get('.dealer')){
      const d=box(get('.dealer'))
      if(right?d.right>stack.left:d.left<stack.right)issues.push('庄标方向')
      if(Math.abs(d.top-stack.top)>3)issues.push('庄标高度')
    }
    if(get('.held-pair')){
      const pair=box(get('.held-pair'))
      if(pair.top<badge.top+badge.height/2||pair.bottom>stack.top||left&&pair.left>=badge.left||right&&pair.right<=badge.right)
        issues.push(seat.className+' 牌背')
    }
    if(get('.wager')){
      const wager=box(get('.wager'))
      if(seat.classList.contains('slot-4')&&(Math.abs(center(wager)-center(stack))>1||wager.top<stack.bottom||wager.bottom>pot.top))
        issues.push('顶座下注')
      if(!get('.wager').contains(document.elementFromPoint(center(wager),wager.top+wager.height/2)))
        issues.push(seat.className+' 金额切换')
    }
    if(get('.last.call')&&getComputedStyle(get('.last.call'),'::before').content==='none')issues.push('动作连接点')
    if(get('.turn-marker')&&Math.abs(new DOMMatrix(getComputedStyle(get('.turn-marker')).transform).b-1)>.01)issues.push('计时角度')
  }
  return issues
}
for(const engine of ['chromium','webkit'])test(engine+' 八席计时、庄标、牌背和顶座下注在三种单位下不挡住操作',
  {skip:!browsers||!compiled},async t=>{
    const browser=await browsers[engine].launch({headless:true})
    t.after(()=>browser.close())
    const page=await browser.newPage({reducedMotion:'reduce'})
    const url=new URL('poker/index.wxss',mini)
    const css=readFileSync(url,'utf8').replace(/@import "([^"]+)";/g,(_,file)=>readFileSync(new URL(file,url),'utf8'))
    const show=tree=>page.setContent('<style>body{margin:0}view,image{display:block}'+css+'</style>'+html(tree))
    await page.setViewportSize({width:360,height:720})
    await show(render(roomOf(deal(Array(8).fill(10000),5))))
    assert.equal(await page.locator('.quick-size').count(),5)
    assert.deepEqual(await page.evaluate(layout),[])
    for(const button of [1,6]) {
      const hand=deal(Array(8).fill(300000),button)
      act(hand,hand.actor,{action:'raise',raiseTo:123457})
      for(let i=0;i<6;i++)act(hand,hand.actor,{action:'call'})
      const room=roomOf(hand,-1)
      for(const bb of ['desk',true,false]){
        await show(render(room,bb))
        assert.equal(await page.locator('.seat').count(),8)
        assert.equal(await page.locator('.slot-4 .wager').count(),1)
        for(const [width,height] of [[320,568],[390,844],[768,1024]]){
          await page.setViewportSize({width,height})
          assert.deepEqual(await page.evaluate(layout),[],[button,bb,width].join('/'))
        }
      }
    }
  })
