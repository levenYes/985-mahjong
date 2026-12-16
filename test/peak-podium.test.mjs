import test from 'node:test'
import assert from 'node:assert/strict'
import {mounted} from './wechat-page.mjs'

function nodes(root,cls){
  if(!root?.children)return []
  return [
    ...(root.attr?.class?.split(/\s+/).includes(cls)?[root]:[]),
    ...root.children.flatMap(child=>nodes(child,cls))
  ]
}
function label(node){
  return node?.children ? node.children.map(label).join('') : String(node)
}
async function standings(t,ranks,mine=-1){
  const rows=ranks.map((rank,i)=>({rank,name:'牌友'+i,rating:1100-rank,tier:'黄金',level:2,mine:i===mine}))
  const board={season:1,endsAt:99,qualify:10,rows,
    mine:rows[mine]?{...rows[mine],played:12,best:1111,gap:mine?1:0}:{played:4,tier:'定位中',level:-1,rating:1000,best:1000}}
  const ui=mounted('peak',{call:async()=>board},{})
  ui.page.visible=true
  t.after(()=>ui.page.onHide())
  await ui.page.refresh()
  return ui
}

test('前三名使用服务端排名，三席之外的并列者保留奖牌，自己的名次和分差常驻',async t=>{
  const ui=await standings(t,[1,1,3,3,5],4)
  const view=ui.draw()
  assert.deepEqual(nodes(view,'medal').map(n=>n.attr.src.split('/').pop()),['medal-1.svg','medal-1.svg','medal-3.svg','medal-3.svg'])
  assert.equal(nodes(view,'peak-row').length,2)
  for(let i=0;i<5;i++)assert.equal(label(view).split('牌友'+i).length,2)
  assert.match(label(nodes(view,'peak-standing')[0]),/第\s*5\s*名.*距上一名\s*1\s*分/)
  assert.match(label(nodes(view,'mine')[0]),/牌友4/)
  assert.equal(nodes(view,'peak-badge')[0].attr.src,'/assets/peak/2.png')
  await ui.use('toggleRules')
  assert.equal(nodes(ui.draw(),'medal').length,0)
  await ui.use('toggleRules')
  assert.equal(nodes(ui.draw(),'medal').length,4)
})

test('榜首本人和定位中的空榜均不显示虚构名次',async t=>{
  const leader=(await standings(t,[1],0)).draw()
  assert.equal(nodes(leader,'mine').length,1)
  assert.match(label(nodes(leader,'mine')[0]),/牌友0/)
  assert.doesNotMatch(label(leader),/距上一名/)
  const empty=(await standings(t,[])).draw()
  assert.equal(nodes(empty,'peak-badge').length,0)
  assert.equal(nodes(empty,'mine').length,0)
  assert.match(label(empty),/再打\s*6\s*局/)
  assert.doesNotMatch(label(empty),/第\s*\d+\s*名/)
})

test('个人段位、领奖台和榜单只显示已获得的金星，零星不占位',async t=>{
  const ui=await standings(t,[1,2,3,4,5],3)
  const {mine,rows}=ui.page.data.board
  rows.forEach((r,i)=>Object.assign(r,{nextTier:'铂金',stars:4-i}))
  Object.assign(mine,rows[3])
  const icons=node=>nodes(node,'rank-star').map(n=>n.attr.src.split('/').pop())
  const on='star-gold.svg'
  const view=ui.draw()
  assert.deepEqual(icons(nodes(view,'peak-tier')[0]),[on])
  assert.deepEqual(icons(nodes(view,'plinth')[0]),[on,on,on,on])
  assert.deepEqual(nodes(view,'plinth').map(n=>icons(n).length),[4,3,2])
  assert.deepEqual(nodes(view,'peak-row').map(icons),[[on],[]])
  mine.stars=0
  const tier=nodes(ui.draw(),'peak-tier')[0]
  assert.deepEqual(nodes(tier,'rank-stars'),[])
  assert.doesNotMatch(label(tier),/段内 0 星/)
  Object.assign(mine,{tier:'最强王者',level:6,nextTier:''})
  assert.deepEqual(icons(nodes(ui.draw(),'peak-tier')[0]),[])
  assert.deepEqual(icons((await standings(t,[])).draw()),[])
})

test('前三活跃倒计时按服务端剩余时间变色，展示本场进度和个人扣分记录，退出前三隐藏计时',async t=>{
  const activity={now:1000,dueAt:1000+86400000,completed:3,history:[{at:1000,previous:1010,rating:1000}]}
  const board={season:1,endsAt:1e9,qualify:10,official:20,mine:{rank:3,played:23},rows:[],activity}
  const ui=mounted('peak',{call:async()=>board},{})
  const p=ui.page
  p.visible=true
  t.after(()=>p.onHide())
  await p.refresh()
  assert.equal(p.data.clock.time,'24:00:00')
  assert.equal(nodes(ui.draw(),'done').length,3)
  assert.match(label(ui.draw()),/再打 1 局重置/)
  for(const [hours,tone] of [[7,''],[6,'soon'],[1,'urgent']]){
    activity.dueAt=activity.now+hours*3600000
    await p.refresh()
    assert.equal(p.data.clock.tone,tone)
  }
  await ui.use('toggleHistory')
  assert.match(label(ui.draw()),/1010 → 1000/)
  await ui.use('toggleHistory')
  activity.dueAt=null
  await p.refresh()
  assert.equal(nodes(ui.draw(),'idle-card').length,0)
  assert.equal(nodes(ui.draw(),'idle-history-link').length,1)
})

test('巅峰背景随段位资源异步加载，保持铺满整个页面',async t=>{
  const scene=nodes((await standings(t,[])).draw(),'peak-scene')[0]
  assert.equal(scene.attr.src,'/assets/peak/summit.svg')
  assert.equal(scene.attr.mode,'scaleToFill')
})
