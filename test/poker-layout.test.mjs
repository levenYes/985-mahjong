import assert from 'node:assert/strict'
import test from 'node:test'
import {existsSync,readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {compiler,mini,mounted} from './wechat-page.mjs'

let engines
try {engines=createRequire(import.meta.url)('playwright-core')} catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e}

const styles=file=>readFileSync(new URL(file,mini),'utf8').replace(/@import "[^"]+";/g,'')
function find(node) {
  if(node?.attr?.class==='contest-links')return node
  for(const child of node?.children||[]){const found=find(child);if(found)return found}
}
function html(node){
  if(typeof node!=='object')return String(node)
  const tag=node.tag.slice(3)
  return '<'+tag+' class="'+(node.attr.class||'')+'">'+(node.children||[]).map(html).join('')+'</'+tag+'>'
}
for(const engine of ['chromium','webkit']){
  test(engine+' 麻将馆新增扑克后，原三项赛事标题和继续提示仍完整可点',{skip:!engines || !existsSync(compiler)},async t=>{
    const browser=await engines[engine].launch({headless:true})
    t.after(()=>browser.close())
    const page=await browser.newPage()
    const lobby=mounted('lobby',{}, {})
    const css=styles('hall/pages/pregame/base.wxss')+styles('hall/pages/lobby/lobby.wxss')
    for(const state of [{weekendLeft:0},{weekendLeft:48},{announceWeekend:true}]){
      lobby.page.setData(state)
      const links=html(find(lobby.draw()))
      await page.setContent('<style>body{margin:0;font-family:-apple-system,"PingFang SC",sans-serif}view{display:block}'+css+'</style><div class="pg lobby"><div class="pg-inner"><div class="pg-grid"><div class="pg-hero">'+links+'</div><div class="pg-surface pg-card"></div></div></div></div>')
      for(const [width,height] of [[844,390],[667,375],[568,320],[812,375],[1024,768],[1366,1024],[390,844]]){
        await page.setViewportSize({width,height})
        const result=await page.evaluate(()=>[...document.querySelectorAll('navigator')].map(el=>{
          const box=el.getBoundingClientRect()
          return {label:el.innerText,valid:[...el.querySelectorAll('text')].every(title=>{
            const b=title.getBoundingClientRect()
            return b.left>=box.left+1 && b.right<=box.right-1 && b.height>0
          }) && document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest('navigator')===el}
        }))
        assert.equal(result.length,4)
        assert.deepEqual(result.filter(r=>!r.valid),[],width+'×'+height+' 入口文字须在按钮内')
      }
    }
  })
}
