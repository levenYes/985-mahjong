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
