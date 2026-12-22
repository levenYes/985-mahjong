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

test('新赛季移除活跃倒计时和扣分提示，显示每日上限、上季并列及发奖方式',async t=>{
  const board={season:1,endsAt:1e9,qualify:10,official:20,mine:{rank:3,played:64},rows:[],
    day:1,limit:64,today:64,prize:288,previousPrize:true,previous:[{rank:1,name:'甲',played:40},{rank:1,name:'乙',played:24}],
    activity:{now:1000,dueAt:2000,completed:3,history:[{at:1000,previous:1010,rating:1000}]}}
  const ui=mounted('peak',{call:async()=>board},{})
  const p=ui.page
  p.visible=true
  t.after(()=>p.onHide())
  await p.refresh()
  assert.doesNotMatch(label(ui.draw()),/扣分|重置|距扣/)
  assert.match(label(ui.draw()),/赛季第一名奖金 288 元/)
  assert.match(label(ui.draw()),/今日已打满/)
  assert.ok(nodes(ui.draw(),'peak-enter')[0].attr.disabled)
  await ui.use('togglePrevious')
  assert.match(label(ui.draw()),/第一名奖金 288 元，并列平分.*甲.*乙/)
  await ui.use('toggleRules')
  assert.match(label(ui.draw()),/14 天一季.*第一名奖励 288 元.*线下发奖/)
  assert.doesNotMatch(label(ui.draw()),/活跃扣分|逐局计分/)
})

test('巅峰背景随段位资源异步加载，保持铺满整个页面',async t=>{
  const scene=nodes((await standings(t,[])).draw(),'peak-scene')[0]
  assert.equal(scene.attr.src,'/assets/peak/summit.svg')
  assert.equal(scene.attr.mode,'scaleToFill')
})

test('巅峰单排进桌前显示实际对手，规则说明每日上限与两次升级',async t=>{
  const ui=await standings(t,[])
  Object.assign(ui.page.data.board,{day:1,today:16,limit:64,prize:288,opponent:'终结者'})
  assert.match(label(nodes(ui.draw(),'daily-count')[0]),/16.*终结者/)
  await ui.use('toggleRules')
  assert.match(label(ui.draw()),/每场 4 局.*每天最多 64 局.*前 16 局.*初代.*17.*32.*终结者.*33.*64.*天降/)
  assert.doesNotMatch(label(ui.draw()),/固定对战三位初代/)
})
