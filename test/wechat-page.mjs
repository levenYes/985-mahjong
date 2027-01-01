import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import vm from 'node:vm'
import {fileURLToPath} from 'node:url'

export const mini=new URL('../miniprogram/',import.meta.url)
export const compiler=(process.env.WECHAT_COMPILERS || '/Applications/wechatwebdevtools.app/Contents/Resources/app.asar.unpacked/node_modules/wcc-exec')+'/wcc'
export function mounted(name,api,wx,previous={}) {
  const inPages=['cup','king','profile'].includes(name)
  const path=inPages?'pages/'+name+'/'+name:name==='settlement'?'settlement/index':(name==='lobby'?'hall':'mahjong')+'/pages/'+name+'/'+name
  const file=new URL(path+'.js',mini)
  const relative=path+'.wxml'
  const context={window:{},console}
  vm.runInNewContext(execFileSync(compiler,[relative,'music-settings.wxml','mahjong/pages/peak/stars.wxml','hall/pages/tiles/face.wxml','hall/pages/choice/cards.wxml','mahjong/pages/proofs/detail.wxml'],{cwd:fileURLToPath(mini),encoding:'utf8'}),context)
  const draw=context.$gwx(relative)
  let page
  vm.runInNewContext(readFileSync(file,'utf8'),{wx,getApp:()=>({account:inPages?api:{profile:null}}),getCurrentPages:()=>[previous,page],Page:p=>{page=p},require:p=>p==='../../room'?api:createRequire(file)(p),clearTimeout,setTimeout})
  page.setData=(patch,done)=>{Object.assign(page.data,patch);done?.()}
  function find(node,event,handler,match={}) {
    if(node?.attr?.[event]===handler && Object.entries(match).every(([k,v])=>node.attr[k]===v)) return node
    for(const child of node?.children || []){const hit=find(child,event,handler,match);if(hit)return hit}
  }
  async function use(handler,{event='bindtap',value,match}={}) {
    const control=find(draw(page.data),event,handler,match)
    assert.ok(control,handler+' rendered')
    const dataset=Object.fromEntries(Object.entries(control.attr).filter(([k])=>k.startsWith('data-')).map(([k,v])=>[k.slice(5),v]))
    await page[handler]({currentTarget:{dataset},detail:{value}})
  }
  return {page,use,draw:()=>draw(page.data),find}
}
