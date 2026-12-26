import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import test from 'node:test'
import {receivedIndices,moveMarks} from '../server/mahjong.mjs'
const require = createRequire(import.meta.url)
const {parseCompactTiles} = require('../miniprogram/mahjong/engine/tiles')
let definition
globalThis.Page = page=>{definition=page}
require('../miniprogram/mahjong/pages/table/table')
delete globalThis.Page
const hand=parseCompactTiles('222234456p 23456s'), received=['2p','2p','4p']
test('两秒换完三张，落手金圈三秒，返回牌桌从剩余时间继续', t=>{
  t.mock.timers.enable({apis:['setTimeout','Date']})
  const page={...definition,g:{received,dice:[1,2]},render(){},data:{},setData(patch){Object.assign(this.data,patch)}}
  const clock=require('../miniprogram/mahjong/exchange-clock')
  assert.deepEqual([clock.diceEnd,clock.flightEnd,clock.flipEnd,clock.revealEnd,clock.landed,clock.glowEnd],
    [500,980,1210,1740,2000,5000])
  page.exchangeFeedback(0)
  t.mock.timers.tick(clock.diceEnd)
  assert.equal(page.data.motionStage,'flight')
  t.mock.timers.tick(clock.flightEnd-clock.diceEnd)
  assert.equal(page.data.motionStage,'flip')
  t.mock.timers.tick(clock.flipEnd-clock.flightEnd)
  assert.equal(page.data.motionStage,'hold')
  assert.deepEqual(page.data.exchangeFaces.map(c=>c.tile),received)
  t.mock.timers.tick(529)
  assert.equal(page.data.exchangeFaces.length,3)
  t.mock.timers.tick(1)
  assert.equal(page.data.exchangeFaces,null)
  assert.equal(page.data.motionStage,'land')
  t.mock.timers.tick(clock.landed-clock.revealEnd)
  assert.equal(page.data.exchangeGlow,true)
  t.mock.timers.tick(2999)
  assert.equal(page.data.exchangeGlow,true)
  t.mock.timers.tick(1)
  assert.equal(page.data.exchangeGlow,false)
  // A delayed callback must catch up, including when the whole animation has elapsed.
  page.exchangeFeedback(0)
  t.mock.timers.setTime(Date.now()+clock.glowEnd+100)
  t.mock.timers.tick(1)
  assert.equal(page.data.exchangeGlow,false)
  assert.equal(page.data.motionStage,'')
  page.exchangeFeedback(clock.glowEnd+1000)
  assert.equal(page.data.exchangeGlow,false)
  page.exchangeFeedback(clock.glowEnd-50)
  assert.equal(page.data.exchangeGlow,true)
  t.mock.timers.tick(50)
  assert.equal(page.data.exchangeGlow,false)
})
for (const marked of [true,false]) test('打出'+(marked?'换入':'原有')+'重牌后，新摸同牌不补标',()=>{
  const marks=receivedIndices(hand,received)
  const flags=(tiles,indices,tile)=>tiles.flatMap((v,i)=>v===tile?[indices.includes(i)]:[])
  assert.deepEqual(flags(hand,marks,'2p'),[false,false,true,true])
  const tapped=hand.findIndex((t,i)=>t==='2p' && marks.includes(i)===marked)
  const after=hand.filter((_,i)=>i!==tapped)
  const kept=moveMarks(hand,marks,after,false,tapped)
  assert.deepEqual(flags(after,kept,'2p'),marked?[false,false,true]:[false,true,true])
  assert.deepEqual(flags(after.concat('4p'),moveMarks(after,kept,after.concat('4p'),true),'4p'),[false,true,false])
})

test('骰子六个点数对应四家真实流向，只有自己发出的牌有正面，换入重牌各占一个位置',()=>{
  const {buildMotion}=require('../miniprogram/mahjong/pages/table/exchange-motion')
  const screen={windowWidth:844,windowHeight:390}
  const before=['1m','2m','3m','4m','5m','6m','7m','8m','9m','2p','2p','3p','4p']
  const after=['4m','5m','6m','7m','8m','9m','2p','2p','2p','2p','3p','3p','4p']
  const selection={tiles:before.slice(0,3),indices:[0,1,2]}
  for(let red=1;red<=6;red++){
    const g={players:[{hand:after}],dice:[red,4],received:['2p','3p','2p'],marks:[11,9,8],exchangeSelection:selection}
    const motion=buildMotion(g,[],[],screen)
    assert.deepEqual(motion.before,before)
    assert.equal(motion.packets.length,12)
    assert.ok(motion.packets.every(t=>t.to===(t.from+4-Math.ceil(red/2))%4))
    assert.deepEqual(motion.packets.filter(t=>t.face).map(t=>t.face),selection.tiles)
    assert.deepEqual(motion.arrivals.map(t=>t.tile),g.received)
    const targetX=motion.arrivals.map(t=>Number(/--hx:([\d.]+)/.exec(t.style)[1]))
    const targetY=Number(/--hy:([\d.]+)/.exec(motion.arrivals[0].style)[1])
    assert.ok(Math.abs(targetY-(100-19.1/2))<.001)
    assert.equal(new Set(targetX).size,3)
    assert.ok(targetX[0]<targetX[2] && targetX[2]<targetX[1])
  }
})

test('红白骰子的六种落点各有完整的滚动帧', async ()=>{
  const {readFileSync}=await import('node:fs')
  for(const color of ['red','white']) {
    for(let value=1;value<=6;value++) {
      const file=new URL('../miniprogram/mahjong/assets/dice/'+color+'-'+value+'.png',import.meta.url)
      const png=readFileSync(file)
      assert.equal(png.readUInt32BE(16),31*84)
      assert.equal(png.readUInt32BE(20),84)
    }
  }
})

test('骰子音效跟随实际动画进度，静音和错过摇骰阶段时跳过',t=>{
  t.mock.timers.enable({apis:['setTimeout','Date']})
  const contexts=[]
  const previousWx=globalThis.wx
  globalThis.wx={createInnerAudioContext(){
    const audio={onEnded(fn){this.ended=fn},onError(){},play(){this.played=true},destroy(){this.destroyed=true}}
    contexts.push(audio)
    return audio
  },setStorageSync(){}}
  t.after(()=>{globalThis.wx=previousWx})
  const page={...definition,active:true,g:{received,dice:[2,6]},render(){},data:{sound:true},setData(v){Object.assign(this.data,v)}}
  page.exchangeFeedback(420)
  assert.equal(contexts.length,1)
  assert.equal(contexts[0].src,'/mahjong/assets/dice/roll.mp3')
  assert.equal(contexts[0].startTime,.42)
  assert.equal(contexts[0].played,true)
  page.toggleSound()
  assert.equal(contexts[0].destroyed,true)
  page.exchangeFeedback(0)
  assert.equal(contexts.length,1)
  page.data.sound=true
  page.exchangeFeedback(1600)
  assert.equal(contexts.length,1)
  page.exchangeFeedback(0)
  page.clearExchangeFeedback()
  assert.equal(contexts[1].destroyed,true)
})

test('无序点选和重牌按落点排开，旧手牌平移接续，翻到正面不换位置',()=>{
  const {buildMotion}=require('../miniprogram/mahjong/pages/table/exchange-motion')
  const before='1m 2m 3m 4m 5m 6m 7m 8m 9m 2p 2p 3p 4p'.split(' ')
  const hand='4m 5m 6m 7m 8m 9m 2p 2p 2p 2p 3p 3p 4p'.split(' ')
  const indices=[2,0,1], exchangeSelection={indices,tiles:indices.map(i=>before[i])}
  const screen={windowWidth:844,windowHeight:390,safeArea:{left:50.64,right:793.36,bottom:369}}
  const number=(style,k)=>Number(style.split('--'+k+':')[1].match(/^-?[\d.]+/)[0])
  const almost=(a,b)=>assert.ok(Math.abs(a-b)<.06,a+' vs '+b)
  for(let red=1;red<=6;red++){
    const g={players:[{hand}],dice:[red,4],received:['2p','3p','2p'],marks:[11,9,8],exchangeSelection}
    const {slides,packets,arrivals}=buildMotion(g,before,[],screen)
    // Four of characters occupied slot 3. Start its transition exactly there
    // even though the three exchanged tiles were selected in a different order.
    almost(parseFloat(slides[0]),3*844*.0585)
    for(const i of g.marks)assert.equal(slides[i],'')
    const incoming=packets.filter(p=>p.to===0)
    const sortedBy=k=>arrivals.map(a=>[a.key,number(a.style,k)]).sort((a,b)=>a[1]-b[1]).map(a=>a[0])
    for(const k of ['ex','cx','hx'])assert.deepEqual(sortedBy(k),[0,2,1])
    for(const [i,a] of arrivals.entries()){
      const [x,y]=incoming[i].style.match(/--f16:translate3d\(([\d.]+)px,([\d.]+)px/).slice(1).map(Number)
      const cx=number(a.style,'cx')*8.44,cy=number(a.style,'cy')*3.9
      almost(x,cx+number(a.style,'into-x'))
      almost(y,cy+number(a.style,'into-y'))
      almost(cx+number(a.style,'land-x'),number(a.style,'hx')*8.44)
      almost(cy+number(a.style,'land-y'),number(a.style,'hy')*3.9)
      assert.ok(y<cy && cy<number(a.style,'hy')*3.9)
    }
  }
})

test('换牌时骰子和来源提示在各自阶段内淡出，恢复进度时不重播',async t=>{
  let chromium
  try { ({chromium}=require('playwright-core')) } catch(error){
    if(error.code==='MODULE_NOT_FOUND')return t.skip('no browser driver')
    throw error
  }
  let browser
  try {browser=await chromium.launch({headless:true})} catch(error){
    if(error.message.includes("Executable doesn't exist"))return t.skip('browser missing')
    throw error
  }
  t.after(()=>browser.close())
  const {readFileSync}=await import('node:fs')
  const css=readFileSync(new URL('../miniprogram/mahjong/pages/table/table.wxss',import.meta.url),'utf8')
    .replace(/^@import .*$/gm,'')
  const page=await browser.newPage({offline:true,reducedMotion:'no-preference'})
  await page.setContent('<style>'+css+'</style><div class="motion-layer" style="'+definition.data.exchangeTiming+'--delay:0ms"></div>')
  const clock=require('../miniprogram/mahjong/exchange-clock')
  for(const [name,duration] of [['dice-court',clock.diceEnd],['arrival-caption',clock.revealEnd-clock.flipEnd]]){
    const sample=()=>page.evaluate(({name,duration})=>{
      const parent=document.querySelector('.motion-layer')
      function at(elapsed){
        const item=document.createElement('div')
        item.className=name
        item.style.setProperty('--delay',-elapsed+'ms')
        item.style.animationPlayState='paused'
        parent.replaceChildren(item)
        return Number(getComputedStyle(item).opacity)
      }
      return [at(duration/2),at(duration-32),at(duration)]
    },{name,duration})
    const [visible,fading,done]=await sample()
    assert.equal(visible,1,name)
    assert.ok(fading>0 && fading<1,name+' 应渐隐')
    assert.equal(done,0,name)
    await page.emulateMedia({reducedMotion:'reduce'})
    assert.deepEqual(await sample(),[1,1,1])
    await page.emulateMedia({reducedMotion:'no-preference'})
  }
})
