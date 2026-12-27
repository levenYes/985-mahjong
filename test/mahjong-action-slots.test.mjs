import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {existsSync,readFileSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import {tableHarness} from '../tools/table-perf/render.mjs'
import {parseCompactTiles} from '../miniprogram/mahjong/engine/tiles.js'

let chromium
try { ({chromium}=createRequire(import.meta.url)('playwright-core')) }
catch(error) { if(error.code!=='MODULE_NOT_FOUND') throw error }

function markup(node) {
  if(typeof node!=='object')return String(node)
  const tag=node.tag?.replace(/^wx-/,'')
  const attrs=['class','style','data-index'].map(key=>key+'="'+(node.attr?.[key]??'')+'"').join(' ')
  return '<'+tag+' '+attrs+'>'+(node.children||[]).map(markup).join('')+'</'+tag+'>'
}

function frame(source,n,kinds,phase='response') {
  const names=['本人','下家','对家','上家']
  const players=names.map(()=>({handCount:13,river:[],melds:[],score:0}))
  players[0].hand=parseCompactTiles('12345677m 23334s')
  const g={players,names,phase,actor:0,turn:source,round:1,roundLimit:4,openingScores:[0,0,0,0],dealer:1,
    eventNumber:23,event:{seat:source,text:'打出',tile:'3s',voice:'3s'},wallCount:5,marks:[],received:[],
    results:[],indicators:['south'],dice:[1,2],options:kinds.map(kind=>({kind}))}
  if(phase==='turn'){
    g.drawn='east'
    players[0].hand=parseCompactTiles('1111m 2222p 3333s EE')
    players[0].handCount=14
    g.event={seat:0,text:'摸牌'}
    g.options=kinds.map(kind=>kind==='win'?{kind}:kind==='riichi'?{kind,tile:'east'}:{kind:'concealedKan',tile:kind})
  }else{
    g.pending={source,tile:'3s',sinceVersion:23}
    if(phase==='response')players[source].river=Array(n).fill('3s')
    if(kinds.includes('win')){
      g.options=[{kind:'win'},{kind:'pass'}]
      g.meldsAfterWin=kinds.slice(1,-1)
    }
  }
  return g
}

test('放大操作和牌字，右手侧固定整组右缘，过、胡、碰、杠及自摸按可选项紧排且不误触',
  {skip:!chromium||!existsSync(compiler)},async t=>{
  let browser
  try { browser=await chromium.launch({headless:true,args:['--mute-audio']}) }
  catch(error) {
    if(error.message.includes("Executable doesn't exist")){t.skip('browser missing');return}
    throw error
  }
  t.after(()=>browser.close())
  const tab=await browser.newPage({offline:true,reducedMotion:'reduce'})
  const css=readFileSync(new URL('../miniprogram/mahjong/pages/table/table.wxss',import.meta.url),'utf8').replace(/^@import .*$/gm,'')
  const ui=mounted('table',{},{}),{page:p,measure}=tableHarness()
  measure(()=>p.onLoad({id:'slots'}))
  p.setData({sound:false,vibration:false})
  const all=['win','pon','openKan','pass']
  for(const [width,height,edge,bottom,minimum] of [[844,390,47,21,64],[568,320,0,0,50],[640,300,0,0,48],[667,375,0,0,56],[932,430,59,21,68],[1024,768,0,20,76]]){
    await tab.setViewportSize({width,height})
    const safe={left:edge,right:edge,bottom,top:0}
    await tab.setContent('<style>body{margin:0}view,page{display:block}'+
      css.replace(/env\(safe-area-inset-(\w+)(?:,[^)]+)?\)/g,(_,key)=>safe[key]+'px')+'</style>')
    let edgeBox,spacing
    for(const [g,state] of [
      [frame(1,2,all)],[frame(1,1,all)],[frame(1,15,['pon','pass']),'sending'],[frame(2,22,['pon','openKan','pass'])],
      [frame(3,7,all)],[frame(1,15,['win','pass'])],[frame(1,8,['win','pon','pass'])],[frame(3,0,['win','pass'],'rob')],[frame(0,0,['win'],'turn')],
      [frame(0,0,['win','1m','2p','3s','riichi'],'turn')],
      [frame(0,0,['win','1m','2p','3s','riichi'],'turn'),'three'],
      [frame(0,0,['riichi'],'turn')],
      [frame(0,0,['riichi'],'turn'),'cancel']
    ]){
      p.accept({id:p.id,version:p.version+1,seats:g.names.map((name,i)=>({name,self:i===0})),game:g})
      if(state==='three')p.toggleNoPon()
      if(state==='cancel'){p.choosingRiichi=true;p.render()}
      ui.page.data={...p.data,pendingMove:state==='sending'?p.data.actions[0].key:''}
      const buttons=await tab.evaluate(html=>{
        document.body.innerHTML=html
        const rects=[]
        for(const el of document.querySelectorAll('button.move')){
          const {x,y,width:w,height:h}=el.getBoundingClientRect()
          const hit=document.elementFromPoint(x+w/2,y+h/2)?.closest('button')
          const label=el.querySelector('.move-label')
          const font=parseFloat(getComputedStyle(label).fontSize)
          const gap=rects.length && document.elementFromPoint((rects.at(-1).x+w+x)/2,y+h/2)?.closest('button')
          rects.push({i:+el.dataset.index,x,y,w,h,hit:el===hit,font,gapHit:!!gap})
        }
        return rects
      },markup(ui.draw()))
      assert.equal(buttons.length,p.data.actions.length)
      if(state==='three'){
        const switches=await tab.evaluate(()=>Array.from(document.querySelectorAll('.auto-discard'),el=>{
          const {x,y,width:w,height:h}=el.getBoundingClientRect()
          return {x,y,w,h,hit:el.contains(document.elementFromPoint(x+w/2,y+h/2))}
        }))
        assert.equal(switches.length,3)
        assert.equal(buttons.length,6)
        for(const s of switches){
          assert.ok(s.hit)
          for(const b of buttons){
            const nearest=(p,origin,extent)=>p-Math.max(origin,Math.min(p,origin+extent))
            const dx=nearest(b.x+b.w/2,s.x,s.w),dy=nearest(b.y+b.h/2,s.y,s.h)
            assert.ok(Math.hypot(dx,dy)>=b.w/2,'开关挡住操作 '+JSON.stringify({width,b,s}))
          }
        }
        p.toggleNoPon()
      }
      // Keep the edge nearest the right thumb, not an empty slot for each possible move.
      if(!edgeBox){
        assert.equal(buttons.length,4)
        edgeBox=buttons.at(-1)
        spacing=edgeBox.x-buttons.at(-2).x-edgeBox.w
      }
      const last=buttons.at(-1),context=JSON.stringify({width,buttons})
      assert.ok(last.w>=minimum && last.w===last.h,'操作直径过小 '+context)
      assert.ok(last.x+last.w>=width*.84 && last.x+last.w<=width-edge+.5,'整排靠右且留出安全区 '+context)
      assert.ok(last.y+last.h/2>height*.5 && last.y+last.h<height,'手牌上方 '+context)
      assert.deepEqual([last.x,last.y],[edgeBox.x,edgeBox.y])
      assert.ok((buttons[0].x+last.x+last.w)/2>width/2 && buttons[0].x>=edge-.5,context)
      if(g.phase!=='turn')assert.equal(p.data.actions[last.i].kind,'pass')
      for(const [i,b] of buttons.entries()){
        assert.ok(b.hit && i===b.i && !b.gapHit && b.w===edgeBox.w && b.h===b.w && b.y===last.y,context)
        if(i){
          const gap=b.x-buttons[i-1].x-b.w
          assert.ok(gap>=3 && gap<=b.w*.28 && Math.abs(gap-spacing)<.1,'连续紧排 '+context)
        }
        const {kind}=p.data.actions[i]
        if(all.includes(kind))assert.ok(b.font>=minimum*(kind==='openKan' ? .36 : .47),'操作字过小 '+context)
      }
      if(g.phase==='response'){
        const latest=await tab.locator('.river .last-discard').boundingBox()
        assert.ok(latest)
        assert.ok(await tab.evaluate(({x,y,width:w,height:h})=>!!document.elementFromPoint(x+w/2,y+h/2)?.closest('.last-discard'),latest))
      }
    }
  }
})
