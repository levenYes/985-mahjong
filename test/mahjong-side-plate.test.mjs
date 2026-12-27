import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'

let browsers
try { browsers=createRequire(import.meta.url)('playwright-core') } catch(error) {
  if(error.code!=='MODULE_NOT_FOUND')throw error
}
const sheet=name=>readFileSync(new URL('../miniprogram/mahjong/pages/table/'+name+'.wxss',import.meta.url),'utf8')
const css=sheet('table').replace(/^@import .*$/gm,'')+sheet('champion').replace(/\bimage\b/g,'img')
const html='<div class="felt live-rack"><div class="table-plane"><div class="wall-row wall-row-1">'+
  '<div class="wall-stack"></div>'.repeat(17)+'</div><div class="rack rack-1"></div></div>'+
  '<div class="seat seat-1"><div class="seat-identity with-dealer-tag"><div class="avatar">'+
  '<div class="champion-stars stars-3"><img><img><img></div><span class="dealer-tag">庄·10码</span></div></div>'+
  '<div class="seat-id"><span class="seat-name">WWWW985WWWW985</span>'+
  '<span class="points score-long">+12345</span></div></div></div>'

for(const name of ['chromium','webkit'])test(name+' 下家带星庄家名牌、碰牌后的手牌和牌墙互不遮挡',
  {skip:!browsers},async t=>{
    let browser
    try { browser=await browsers[name].launch({headless:true}) } catch(error) {
      if(error.message.includes("Executable doesn't exist"))return t.skip('browser missing')
      throw error
    }
    t.after(()=>browser.close())
    const page=await browser.newPage({offline:true})
    for(const [width,height,inset=0] of [[844,390],[844,390,47],[812,375,44],[896,414,44],[932,430,59],[640,320],[640,320,24],[720,360],[720,360,34],[740,360],[780,360],[800,360],[640,320,44],[720,360,44],[480,320],[568,320],[830,400,50],[853,393,52],[667,375],[1024,768]]){
      await page.setViewportSize({width,height})
      await page.setContent('<style>body{margin:0}'+css.replaceAll('env(safe-area-inset-right)',inset+'px')+'</style>'+html)
      const cases=await page.evaluate(()=>{
        const one=s=>document.querySelector(s),boxes=s=>Array.from(document.querySelectorAll(s),e=>e.getBoundingClientRect())
        // Project individual tiles. The outside corners of a perspective rack contain empty felt.
        const gap=(left,right)=>Math.min(...left.flatMap(a=>right.filter(b=>
          Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1).map(b=>b.left-a.right)))
        const out=[]
        for(const stars of [true,false])for(const count of [10,11,13,14]){
          const meld=count<13,rack=one('.rack')
          one('.seat-identity').classList.toggle('decorated',stars)
          one('.stars-3').style.display=stars?'flex':'none'
          one('.seat').classList.toggle('seat-with-melds',meld)
          rack.classList.toggle('with-melds',meld)
          rack.innerHTML='<div class="back"></div>'.repeat(count)+(meld?'<div class="melds melds-1"><div class="meld-set">'+
            '<div class="table-piece"></div>'.repeat(3)+'</div></div>':'')
          const tiles=boxes('.back,.table-piece')
          out.push({count,stars,plate:gap(tiles,boxes('.seat-id,.avatar,.dealer-tag,.champion-stars')),wall:gap(boxes('.wall-stack'),tiles)})
        }
        return out
      })
      for(const c of cases)for(const key of ['plate','wall'])
        assert.ok(Number.isFinite(c[key])&&c[key]>=1,JSON.stringify({width,height,inset,...c}))
    }
  })
