import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'

const require=createRequire(import.meta.url)
let browsers
try { browsers=require('playwright-core') } catch (error) {
  if (error.code!=='MODULE_NOT_FOUND') throw error
}

// Use the table's own perspective and computed stack dimensions. The projected
// near and far walls change size with depth, even for undistorted tile art.
const css=readFileSync(new URL('../miniprogram/mahjong/pages/table/table.wxss',import.meta.url),'utf8')
  .replace(/^@import .*$/gm,'')
const row=seat=>'<div class="wall-row wall-row-'+seat+'">'+'<div class="wall-stack"><image></image></div>'.repeat(17)+'</div>'
const html='<style>body{margin:0}'+css+'</style>'+
  '<div class="felt" style="--river-line:7;--river-groups:3;--far-wall:1;--near-wall:1;--far-rows:3;--near-rows:3">'+
  '<div class="table-plane">'+row(2)+row(0)+
  '<div class="river river-0 river-deep"></div><div class="river river-2 river-deep"></div>'+
  '<div class="rack rack-2"><div class="melds melds-2"><div class="meld-set">'+
  '<div class="table-piece"></div>'.repeat(3)+'<div class="table-piece stacked-piece"></div>'+
  '<div class="kong-source"></div></div></div><div class="rack-face"></div></div>'+
  '</div><div class="hand"></div></div>'

for (const name of ['chromium','webkit']) {
  const engine=browsers?.[name]
  test(name+' 摊牌与对家副露时整排牌墙等比缩放居中，避开手牌和明杠箭头',
    {skip:!engine},async t=>{
      let browser
      try { browser=await engine.launch({headless:true}) } catch (error) {
        if (error.message.includes("Executable doesn't exist")) return t.skip("browser missing")
        throw error
      }
      t.after(()=>browser.close())
      const page=await browser.newPage({offline:true})
      await page.setContent(html)
      for (const [width,height] of [[844,390],[568,320],[1024,768],[1366,1024],[768,768]]) {
        await page.setViewportSize({width,height})
        const measure=kind=>page.evaluate(kind=>{
          const one=selector=>document.querySelector(selector)
          const box=selector=>one(selector).getBoundingClientRect()
          const ended=kind.includes('table-ended')
          one('.felt').className='felt '+kind
          one('.rack').className='rack rack-2'+(ended?' revealed-rack':'')
          one('.rack > :last-child').className=ended?'rack-face':'back'
          one('.melds').style.display=kind.includes('far-melds')?'flex':'none'
          one('.kong-source').style.display=kind.includes('far-kong')?'block':'none'
          return [0,2].map(seat=>{
            const row='.wall-row-'+seat,wall=box(row)
            const river=box('.river-'+seat)
            const tile=getComputedStyle(one(row+' .wall-stack'))
            const farEdge=Math.max(box('.rack').bottom,box('.stacked-piece').bottom,box('.kong-source').bottom)
            return {w:parseFloat(tile.width),h:parseFloat(tile.height),span:parseFloat(getComputedStyle(one(row)).width),
              center:(wall.left+wall.right)/2,
              riverGap:seat===2?river.top-wall.bottom:wall.top-river.bottom,
              gap:seat===2?wall.top-farEdge:box('.hand').top-wall.bottom}
          })
        },kind)
        const base=await measure('live-rack')
        for(const kind of ['live-rack far-melds','live-rack far-melds far-kong','table-ended','table-ended far-melds far-kong']){
          const rows=await measure(kind)
          for(const [i,row] of rows.entries()){
            const label=[width,height,kind,'seat '+i*2,JSON.stringify(row)].join(' ')
            const scale=i===1 || kind.includes('table-ended')?3.2/5.6:1
            assert.ok(Math.abs(row.w-base[i].w*scale)<.05,label+' width')
            assert.ok(Math.abs(row.h-base[i].h*scale)<.05,label+' height')
            assert.ok(Math.abs(row.span-17*row.w)<.3,label+' stack pitch')
            assert.ok(Math.abs(row.center-width/2)<.8,label+' center')
            if(scale<1){
              assert.ok(row.gap>=2,label+' hand clearance')
              assert.ok(row.riverGap>=2,label+' river clearance')
            }
          }
        }
      }
    })
}

// Measure the same first discard before and after a wrap. The far and left
// rivers count grid cells backwards to keep their starting edge at the dial.
for (const name of ['chromium','webkit']) {
  const engine=browsers?.[name]
  test(name+' 四家在第 15、22 张换排时首张留在原位，回放牌河不被控制栏挤小',
    {skip:!engine},async t=>{
      let browser
      try { browser=await engine.launch({headless:true}) } catch(error) {
        if(error.message.includes("Executable doesn't exist"))return t.skip('browser missing')
        throw error
      }
      t.after(()=>browser.close())
      const page=await browser.newPage({offline:true})
      await page.setContent(html)
      for(const [width,height] of [[568,320],[844,390],[1024,768]]){
        await page.setViewportSize({width,height})
        const {samples,nearReveal}=await page.evaluate(()=>{
          const felt=document.querySelector('.felt'), plane=document.querySelector('.table-plane')
          plane.replaceChildren()
          const first=[0,1,2,3].map(seat=>{
            const river=document.createElement('div'),tile=document.createElement('div')
            river.className='river river-'+seat
            tile.className='face small'
            river.appendChild(tile)
            plane.appendChild(river)
            return tile
          })
          const measure=(mode,nearWall=1)=>[14,15,21,22].map(count=>{
            felt.style.setProperty('--near-wall',nearWall)
            const groups=Math.max(3,Math.ceil(count/7))
            felt.className='felt '+mode+(groups===4?' near-full far-full':'')
            felt.style.setProperty('--river-groups',groups)
            felt.style.setProperty('--near-rows',Math.min(3,Math.ceil(count/7)))
            felt.style.setProperty('--far-rows',Math.min(3,Math.ceil(count/7)))
            return first.map((el,i)=>{
              el.style.gridRow=[1,7,groups,1][i]
              el.style.gridColumn=[1,1,7,groups][i]
              const {x,y,width,height}=el.getBoundingClientRect()
              return [x,y,width,height]
            })
          })
          return {
            samples:[measure('live-rack'),measure('live-rack far-melds far-kong'),measure('replay-table')],
            nearReveal:[0,1].map(wall=>measure('replay-table table-ended',wall).map(frame=>frame[0]))
          }
        })
        // Revealing the other hands in a replay must not move the near river.
        const playing=samples[2]
        for (const ended of nearReveal)for (const [i,frame] of playing.entries()) {
          assert.ok(frame[0].every((value,k)=>Math.abs(value-ended[i][k])<.1),width+' replay reveal drift')
        }
        if(width===844){
          // Leave room for a fourth row without shrinking the first two to
          // the size of a late discard on an otherwise empty practice table.
          const [[regular],[kong],[replay]]=samples
          const large=(box,w,h)=>assert.ok(box[2]>=w && box[3]>=h,'early river '+box)
          large(regular[0],28,24)
          large(regular[2],25,20)
          large(kong[2],23,18)
          large(replay[0],24,20)
        }
        for (const [baseline,...later] of samples)for(const frame of later){
          for(const [seat,rect] of frame.entries()){
            assert.ok(rect.every((n,i)=>Math.abs(n-baseline[seat][i])<.1),width+' seat '+seat+' drift')
            if(width===844)assert.ok(Math.min(rect[2],rect[3])>16,'844×390 seat '+seat+' '+rect)
          }
        }
      }
    })
}

// Reproduce a lone declaration and the tighter layout when the right player also declares.
for(const name of ['chromium','webkit']){
  const engine=browsers?.[name]
  test(name+' 对家单独或和下家同时立直，头像保持方形，标牌避开庄码和牌架',
    {skip:!engine},async t=>{
      let browser
      try { browser=await engine.launch({headless:true}) } catch(error) {
        if(error.message.includes("Executable doesn't exist")) return t.skip('browser missing')
        throw error
      }
      t.after(()=>browser.close())
      const page=await browser.newPage({offline:true})
      const rack='<div class="back"></div>'.repeat(14)
      await page.setContent('<style>body{margin:0}'+css+'</style><div class="felt">'+
        '<div class="table-plane"><div class="rack rack-2">'+rack+'</div><div class="rack rack-1">'+rack+'</div></div>'+
        '<div class="seat seat-2"><div class="seat-identity with-dealer-tag">'+
        '<div class="avatar"><span class="dealer-tag">庄·20码</span></div>'+
        '<div class="riichi-marker"><div class="riichi-stick"></div><span class="riichi-label"></span></div>'+
        '</div><div class="seat-id">机器人3</div></div></div>')
      for(const [width,height] of [[480,320],[568,320],[640,480],[667,375],[720,540],[844,390],[932,430],[1080,720],[1024,768]]){
        await page.setViewportSize({width,height})
        for(const right of [false,true]) for(const open of [false,true]){
          const data=await page.evaluate(({right,open})=>{
            const find=s=>document.querySelector(s)
            find('.felt').className='felt live-rack'+(right?' clear-right-rack':'')
            find('.rack-1').classList.toggle('rack-with-marker',right)
            find('.riichi-marker').classList.toggle('open-marker',open)
            find('.riichi-label').textContent=open?'明立直':'立直'
            const box=s=>find(s).getBoundingClientRect()
            const avatar=box('.avatar'),tag=box('.riichi-marker')
            const overlaps=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>.5 &&
              Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.5
            return {size:[avatar.width,avatar.height],gap:tag.left-avatar.right,top:tag.top,
              clipped:tag.right>innerWidth || box('.riichi-label').bottom>tag.bottom,
              coversRack:overlaps(box('.seat-id'),box('.rack-1')),
              overlaps:['.dealer-tag','.seat-id','.rack-1','.rack-2'].filter(s=>overlaps(tag,box(s)))}
          },{right,open})
          const message=JSON.stringify({width,right,open,...data})
          assert.ok(Math.abs(data.size[0]-data.size[1])<.1,message)
          assert.ok(data.gap>=1 && data.top>=0 && !data.clipped,message)
          assert.equal(data.coversRack,false,message)
          assert.deepEqual(data.overlaps,[],message)
        }
      }
    })
}
