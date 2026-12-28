import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {existsSync,readFileSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'

let engines
try { engines=createRequire(import.meta.url)('playwright-core') }
catch(error) { if(error.code!=='MODULE_NOT_FOUND')throw error }

// A WeChat button draws its hairline using an absolutely positioned layer.
// Its border may be invisible but its hit area must stay inside the button.
const baseCss='body{margin:0}wx-view{display:block}wx-button{position:relative;display:block;overflow:hidden}'+
  'wx-button::after{content:"";position:absolute;top:0;left:0;width:200%;height:200%;transform:scale(.5);transform-origin:0 0}'
const css=baseCss+readFileSync(new URL('../miniprogram/mahjong/pages/table/table.wxss',import.meta.url),'utf8')
    .replace(/^@import .*$/gm,'').replace(/(?<![\w.-])button(?![\w-])/g,'wx-button')
function markup(node) {
  if(!node.tag)return String(node)
  const attr=node.attr
  return '<'+node.tag+' class="'+(attr.class||'')+'" data-action="'+(attr.bindtap||attr.catchtap||'')+
    '" data-sheet="'+(attr['data-sheet']||'')+'">'+node.children.map(markup).join('')+'</'+node.tag+'>'
}

async function touchPage(t,name) {
  let browser
  try { browser=await engines[name].launch({headless:true,...(name==='chromium'?{args:['--mute-audio']}:{})}) } catch(error) {
    if(error.message.includes("Executable doesn't exist"))return t.skip('browser missing')
    throw error
  }
  t.after(()=>browser.close())
  return browser.newPage({offline:true,hasTouch:true,viewport:{width:844,height:390}})
}

for(const name of ['webkit','chromium'])test(name+' 按可见位置点离桌、原班续桌和相邻入口只触发各自动作',
  {skip:!engines||!existsSync(compiler)},async t=>{
  const tab=await touchPage(t,name)
  if(!tab)return
  await tab.setContent('<style>'+css+'</style>')
  for(const sheet of ['', 'result'])for(const count of [0,3])
  for(const label of ['离桌','原班续桌',sheet?'回放本局':'全场总成绩']){
    const writes=[],routes=[]
    const ui=mounted('table',{call:async action=>{writes.push(action);return {room:null}}},{
      navigateBack:()=>routes.push('back'),navigateTo:({url,complete})=>{routes.push(url);complete()}
    })
    const p=ui.page
    p.onLoad({id:'old'})
    t.after(()=>p.onUnload())
    Object.assign(p,{active:true,version:8,g:{phase:'ended',round:8,matchFinished:true}})
    p.setData({phase:'ended',round:8,matchFinished:true,sheet,canReplayRound:true,rematch:{total:4,mine:false,count}})
    const row=markup(ui.find(ui.draw(),'class',sheet?'result-footer':'actions end-actions'))
    const html=sheet?'<div class="settlement"><div style="flex:1"></div>'+row+'</div>'
      :'<div class="show-final">'+row+'</div>'
    // Tap by screen coordinates and dispatch the binding that actually won.
    const {xs,y}=await tab.evaluate(({html,label})=>{
      document.body.innerHTML=html
      window.hits=[]
      document.onpointerdown=e=>{
        const hit=e.target.closest('wx-button')
        window.hits.push(hit?{...hit.dataset}:null)
      }
      const button=[...document.querySelectorAll('wx-button')].find(b=>b.textContent.startsWith(label))
      const {left,right,top,height}=button.getBoundingClientRect()
      return {xs:[(left+right)/2,left+4,right-4],y:top+height/2}
    },{html,label})
    for(const x of xs)await tab.touchscreen.tap(x,y)
    const hits=await tab.evaluate(()=>window.hits)
    assert.equal(hits.length,xs.length,label)
    assert.ok(hits.every(h=>h?.action && h.action===hits[0].action),label+' 边缘与中心命中不同')
    const {action,sheet:target}=hits[0]
    await p[action]({currentTarget:{dataset:{sheet:target}}})
    const where=[sheet||'牌桌',count,label,action].join(' / ')
    assert.deepEqual(writes,label==='离桌'?['mjleave']:[],where)
    assert.equal(p.data.choiceCard?.confirmText,label==='原班续桌'?'确认续桌':undefined,where)
    if(label==='全场总成绩')assert.equal(p.data.sheet,'result')
    if(label==='回放本局')assert.match(routes.pop(),/replay=8/)
    if(label==='原班续桌')p.closeChoice()
    if(label==='离桌')assert.deepEqual(routes,['back'])
  }
})

for(const name of ['webkit','chromium'])test(name+' 战绩行按实际位置点分数、明细、回放和收藏互不遮挡',
  {skip:!engines||!existsSync(compiler)},async t=>{
  const tab=await touchPage(t,name)
  if(!tab)return
  const file=new URL('../miniprogram/mahjong/pages/history/history.wxss',import.meta.url)
  const styles=readFileSync(file,'utf8')
    .replace(/@import "([^"]+)";/g,(_,path)=>readFileSync(new URL(path,file),'utf8'))
    .replace(/(?<![\w.-])button(?![\w-])/g,'wx-button')
  const historyNow=Date.now()
  const participants=[10,-5,-5,0].map((score,i)=>({name:'牌友'+i,key:'person-'+i,score}))
  const hand=(id,round)=>({id,round,finished:historyNow-round,total:10,participants,humansOnly:true})
  const items=[hand('one',1),hand('many',2),hand('many',1)]
  const ui=mounted('history',{call:async()=>({historyNow,byRound:true,items})},{})
  await ui.page.onLoad({})
  const rows=[0,1].map(i=>markup(ui.find(ui.draw(),'id','match-'+i))).join('')
  assert.doesNotMatch(rows,/复制/)
  await tab.setContent('<style>'+baseCss+styles+'</style><div class="layout"><div class="ledger">'+rows+'</div></div>')
  const targets=['.when','.match-scores','.round-link','.quick-replay','.star']
  for(const width of [844,640]){
    await tab.setViewportSize({width,height:390})
    const points=await tab.evaluate(targets=>{
      window.hits=[]
      document.onpointerdown=e=>window.hits.push(e.target.closest('wx-button')?.dataset.action)
      return [...document.querySelectorAll('.replay-row')].flatMap(row=>targets.map(selector=>{
        const {x,y,width,height}=row.querySelector(selector).getBoundingClientRect()
        return [x+width/2,y+height/2]
      }))
    },targets)
    for(const [x,y] of points)await tab.touchscreen.tap(x,y)
    const expected=['selectMatch','selectMatch','selectMatch','quickReplay','favorite']
    assert.deepEqual(await tab.evaluate(()=>window.hits),[...expected,...expected],width+'px 单局与多局场次')
  }
})
