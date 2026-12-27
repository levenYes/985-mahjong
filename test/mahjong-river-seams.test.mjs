import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'

let chromium
try { ({chromium}=createRequire(import.meta.url)('playwright-core')) }
catch(error) { if(error.code!=='MODULE_NOT_FOUND') throw error }

const css=readFileSync(new URL('../miniprogram/mahjong/pages/table/table.wxss',import.meta.url),'utf8').replace(/^@import .*$/gm,'')
async function launch(t){
  let browser
  try { browser=await chromium.launch({headless:true}) }
  catch(error) {
    if(error.message.includes("Executable doesn't exist")){ t.skip('browser missing');return }
    throw error
  }
  t.after(()=>browser.close())
  return browser
}

// Sample the projected felt on a blank face so printed green bamboo cannot pass as a seam.
test('四家每七张之间的深绿缝比同排更宽，密排牌身都向屏幕下缘露出厚度',{skip:!chromium},async t=>{
  const browser=await launch(t)
  if(!browser)return
  const page=await browser.newPage({deviceScaleFactor:2,offline:true})
  await page.setContent('<style>body{margin:0}'+css+'</style><div class="felt live-rack" style="background:#0c584c;--river-line:7;--river-groups:3;--far-wall:1;--near-wall:1"><div class="table-plane"></div></div>')
  await page.evaluate(()=>{
    for(let seat=0;seat<4;seat++){
      const river=document.createElement('div')
      river.className='river river-'+seat
      document.querySelector('.table-plane').appendChild(river)
      for(let i=0;i<14;i++){
        const tile=document.createElement('div'),row=Math.floor(i/7),slot=i%7
        tile.className='face small'
        tile.style.gridRow=[row+1,7-slot,3-row,slot+1][seat]
        tile.style.zIndex=tile.style.gridRow // Match the table's screen-row stacking order.
        tile.style.gridColumn=[slot+1,row+1,7-slot,3-row][seat]
        river.appendChild(tile)
      }
    }
  })
  for(const [width,height] of [[844,390],[568,320]]){
    await page.setViewportSize({width,height})
    const widths=await page.evaluate(async data=>{
      const img=new Image()
      img.src='data:image/png;base64,'+data
      await img.decode()
      const canvas=document.createElement('canvas')
      canvas.width=img.width
      canvas.height=img.height
      const ctx=canvas.getContext('2d')
      ctx.drawImage(img,0,0)
      const rgba=ctx.getImageData(0,0,img.width,img.height).data
      const dpr=devicePixelRatio
      return Array.from(document.querySelectorAll('.river'),(river,seat)=>{
        const rects=Array.from(river.children,el=>el.getBoundingClientRect())
        const seam=(a,b,vertical)=>{
          const x=Math.floor((Math.max(a.left,b.left)+Math.min(a.right,b.right))*dpr/2)
          const y=Math.floor((Math.max(a.top,b.top)+Math.min(a.bottom,b.bottom))*dpr/2)
          let dark=0
          for(let j=-5;j<=5;j++){
            const i=((y+(vertical?0:j))*img.width+x+(vertical?j:0))*4
            if(rgba[i]<125 && rgba[i+1]>rgba[i]+15) dark++
          }
          return dark/dpr
        }
        const mean=values=>values.reduce((a,b)=>a+b,0)/values.length
        // Only count the warm side inside the tile. A drop shadow or green felt
        // outside the box cannot stand in for thickness between dense rows.
        const band=(rect,lower)=>{
          const x=Math.floor((rect.left+rect.right)*dpr/2)
          const edge=Math.round((lower?rect.bottom:rect.top)*dpr)
          let side=0
          for(let j=0;j<4*dpr;j++){
            const i=((edge+(lower?-1-j:j))*img.width+x)*4
            const [r,g,b]=rgba.subarray(i,i+3)
            if(g>76 && g<200 && Math.max(r,g,b)-Math.min(r,g,b)<64)side++
          }
          return side/dpr
        }
        const thickness=lower=>rects.map(r=>band(r,lower)).sort((a,b)=>a-b)[Math.floor(rects.length/2)]
        return {
          front:thickness(true),back:thickness(false),
          across:mean(rects.slice(0,7).map((tile,i)=>seam(tile,rects[i+7],seat%2))),
          within:mean(rects.slice(0,6).map((tile,i)=>seam(tile,rects[i+1],!(seat%2))))
        }
      })
    },(await page.screenshot()).toString('base64'))
    for(const [seat,{across,within,front,back}] of widths.entries()){
      assert.ok(front>=1 && front>=back+.5,
        width+' seat '+seat+' front '+front+' vs back '+back+' px')
      // Leave one physical pixel for projection and raster rounding at 2x.
      assert.ok(across>=1 && across<=2.5 && across>=within+.5,
        width+' seat '+seat+' group gap '+across+' vs '+within+' px')
    }
  }
})

// The left river grows leftwards. A glow on #11 must not paint over the
// preceding column's #4 treasure marker, even when #4 is not highlighted.
test('左家第十一张高亮时仍能看见第四张的宝牌红角和末张橙框',{skip:!chromium},async t=>{
  const browser=await launch(t)
  if(!browser)return
  const page=await browser.newPage({viewport:{width:568,height:320},deviceScaleFactor:3,offline:true,reducedMotion:'reduce'})
  const tiles=Array.from({length:11},(_,i)=>{
    const row=i%7+1,col=3-Math.floor(i/7)
    return '<div class="face small'+(i===10?' river-match last-discard':'')+'" style="grid-row:'+row+';grid-column:'+col+';z-index:'+row+'">'+
      '<div class="discard-art"></div>'+(i===3?'<span class="dora-badge">宝</span>':'')+'</div>'
  }).join('')
  await page.setContent('<style>body{margin:0}'+css+'</style><div class="room"><div class="felt live-rack" style="--river-line:7;--river-groups:3;--far-wall:0;--near-wall:0">'+
    '<div class="table-plane"><div class="river river-3">'+tiles+'</div></div></div></div>')
  for(const same of [false,true]){
    await page.evaluate(same=>document.querySelector('.dora-badge').parentElement.classList.toggle('river-match',same),same)
    const colors=await page.evaluate(async data=>{
      const img=new Image()
      img.src='data:image/png;base64,'+data
      await img.decode()
      const canvas=document.createElement('canvas')
      canvas.width=img.width
      canvas.height=img.height
      const ctx=canvas.getContext('2d')
      ctx.drawImage(img,0,0)
      const count=(selector,test)=>{
        const box=document.querySelector(selector).getBoundingClientRect(),d=devicePixelRatio
        const pixels=ctx.getImageData(box.x*d,box.y*d,Math.ceil(box.width*d),Math.ceil(box.height*d)).data
        let n=0
        for(let i=0;i<pixels.length;i+=4)if(test(pixels[i],pixels[i+1],pixels[i+2]))n++
        return n
      }
      return [
        count('.dora-badge',(r,g,b)=>Math.hypot(r-192,g-25,b-51)<50),
        count('.last-discard',(r,g,b)=>r>200&&g>40&&g<135&&b<55),
        count('.last-discard',(r,g,b)=>r>220&&g>155&&b<140)
      ]
    },(await page.screenshot()).toString('base64'))
    assert.ok(colors[0]>=5&&colors[1]>=100&&colors[2]>=100,'红角、末张、高亮像素 '+colors+' 同牌 '+same)
  }
})
