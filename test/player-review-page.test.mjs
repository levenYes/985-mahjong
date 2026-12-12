import assert from 'node:assert/strict'
import test from 'node:test'
import {runInNewContext} from 'node:vm'
import {build} from '../tools/player-review/build.mjs'
import examples from '../tools/player-review/examples.cjs'

test('独立 HTML 无外部资源，三种手牌切换与导入重置',async()=>{
  const html=build()
  assert.match(html,/default-src 'none'/)
  assert.doesNotMatch(html,/<(?:script|img|link) [^>]*(?:src|href)="https?:/)
  const nodes=new Map()
  const getElementById=id=>{
    if(!nodes.has(id)) nodes.set(id,{children:[]})
    return nodes.get(id)
  }
  runInNewContext(html.match(/<script>([\s\S]+)<\/script>/)[1],{document:{getElementById},structuredClone})
  const detail=getElementById('detail')
  assert.match(detail.innerHTML,/改打东风，未见数多 3 张/)
  for(const [stage,length] of [[1,13],[2,13],[0,14]]){
    detail.onclick({target:{closest:()=>({dataset:{stage:String(stage)}})}})
    const hand=detail.innerHTML.split('class="hand">')[1].split('</div>')[0]
    assert.equal(hand.match(/<img /g).length,length)
  }
  const one=examples()[1]
  one.frames.at(-2).names=['<private-name>']
  const files=getElementById('files')
  files.files=[{size:20,text:async()=>'{bad input'},{size:2000,text:async()=>JSON.stringify(one)}]
  await files.onchange()
  assert.match(getElementById('source').textContent,/已读取 1/)
  assert.match(getElementById('notice').textContent,/1 份未读入/)
  assert.match(detail.innerHTML,/第 2 份/)
  assert.match(detail.innerHTML,/改打南风，未见数少 3 张/)
  assert.doesNotMatch(detail.innerHTML,/private-name/)
  getElementById('reset').onclick()
  assert.match(getElementById('source').textContent,/真实样本 0/)
})

test('一向听切换弃牌、假设摸牌和桌型，原听口可返回；单独导入时自动选中进张',async()=>{
  const html=build()
  const nodes=new Map()
  const getElementById=id=>{
    if(!nodes.has(id)) nodes.set(id,{children:[]})
    return nodes.get(id)
  }
  runInNewContext(html.match(/<script>([\s\S]+)<\/script>/)[1],{document:{getElementById},structuredClone})
  const detail=getElementById('detail')
  const click=(id,dataset)=>getElementById(id).onclick({target:{closest:()=>({dataset})}})
  click('modes',{mode:'approaches'})
  assert.match(detail.innerHTML,/有效进张多 3 张/)
  assert.match(detail.innerHTML,/假设摸西风/)
  assert.match(detail.innerHTML,/七对/)
  click('detail',{side:'0',draw:'1'})
  assert.match(detail.innerHTML,/假设摸北风/)
  click('detail',{alt:'1'})
  assert.match(detail.innerHTML,/有效进张相同/)
  click('tables',{table:'mixed'})
  click('detail',{side:'0',draw:'1'})
  assert.match(detail.innerHTML,/假设摸4索/)
  assert.match(detail.innerHTML,/无合法听口/)
  click('tables',{table:'human'})
  assert.match(detail.innerHTML,/有效 0 张/)
  click('modes',{mode:'points'})
  assert.match(detail.innerHTML,/改打东风，未见数多 1 张/)
  const files=getElementById('files')
  files.files=[{size:2000,text:async()=>JSON.stringify(examples.approaches()[0])}]
  await files.onchange()
  assert.match(detail.innerHTML,/有效进张多 3 张/)
  assert.match(getElementById('source').textContent,/已读取 1/)
})
