import test from 'node:test'
import assert from 'node:assert/strict'
import {settlement} from '../miniprogram/mahjong/peak-display.js'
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
  const board={season:1,endsAt:1e9,qualify:10,official:4,prizeMinimum:20,mine:{rank:3,played:64,prizeEligible:true},rows:[],
    day:1,limit:64,today:64,prize:288,previousPrize:true,previous:[{rank:1,prizeEligible:true,name:'甲',played:40},{rank:1,prizeEligible:true,name:'乙',played:24}],
    activity:{now:1000,dueAt:2000,completed:3,history:[{at:1000,previous:1010,rating:1000}]}}
  const ui=mounted('peak',{call:async()=>board},{})
  const p=ui.page
  p.visible=true
  t.after(()=>p.onHide())
  await p.refresh()
  assert.doesNotMatch(label(ui.draw()),/扣分|重置|距扣/)
  assert.match(label(ui.draw()),/赛季奖金 288 元/)
  assert.match(label(ui.draw()),/今日已打满/)
  assert.ok(nodes(ui.draw(),'peak-enter')[0].attr.disabled)
  await ui.use('togglePrevious')
  assert.match(label(ui.draw()),/上季奖金 288 元.*20 局.*甲.*达标.*乙.*达标/)
  await ui.use('toggleRules')
  assert.match(label(ui.draw()),/14 天一季.*满 20 局.*288 元.*线下发奖/)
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

test('四局有名次，奖金资格按赛季累计，进度和空态不混用',async t=>{
  const ui=await standings(t,[])
  const b=ui.page.data.board
  Object.assign(b,{day:1,official:4,qualify:10,prize:288,prizeMinimum:20,today:0,limit:64})
  Object.assign(b.mine,{played:3,prizeEligible:false})
  const standing=()=>label(nodes(ui.draw(),'peak-standing')[0])
  assert.match(standing(),/再打 1 局上榜/)
  await ui.use('toggleStats')
  assert.match(label(ui.draw()),/暂无满 4 局/)
  await ui.use('toggleStats')
  Object.assign(b.mine,{played:4,rank:1})
  b.rows=[{name:'甲',rank:1,rating:1060,played:4,mine:true,tier:'定位中',prizeEligible:false}]
  assert.match(standing(),/第 1 名/)
  assert.match(label(ui.draw()),/再打 16 局可争奖/)
  assert.match(label(ui.draw()),/再打 6 局定段/)
  Object.assign(b.mine,{played:19})
  assert.match(label(ui.draw()),/再打 1 局可争奖/)
  Object.assign(b.mine,{played:20,prizeEligible:true})
  b.rows[0].prizeEligible=true
  assert.match(label(ui.draw()),/已获争奖资格/)
  assert.doesNotMatch(label(ui.draw()),/再打 .*局可争奖/)
  await ui.use('toggleRules')
  assert.match(label(ui.draw()),/满 4 局上榜.*满 10 局定段.*满 20 局/)
})

test('开场前能看到实际权重，前一日明确预告，满额不预告下一场',async t=>{
  const ui=await standings(t,[])
  const b=ui.page.data.board
  Object.assign(b,{day:1,today:32,limit:64,prize:288,opponent:'天降',weightPercent:100,transitionDay:true})
  const count=()=>label(nodes(ui.draw(),'daily-count')[0])
  assert.match(count(),/天降.*100%/)
  await ui.use('toggleRules')
  assert.match(label(ui.draw()),/12 月 23 日.*100%.*50%.*25%/)
  Object.assign(b,{transitionDay:false,weightPercent:25})
  assert.match(count(),/天降.*25%/)
  assert.doesNotMatch(label(ui.draw()),/12 月 23 日/)
  Object.assign(b,{today:64,weightPercent:null,opponent:null})
  assert.doesNotMatch(count(),/%/)
})

test('四局结算保留权重，前后分数和涨跌统一显示整数',()=>{
  const ui=mounted('table',{},{})
  const result={tier:'白银',rating:1023.75,delta:3.75}
  const summary={previousTier:'白银',previous:1020,rawDelta:15,weightPercent:25,delta:3.75,wins:4,total:55}
  Object.assign(ui.page.data,{phase:'ended',round:4,sheet:'result',matchFinished:true,peak:settlement({day:1,result,summary})})
  const text=label(ui.draw())
  assert.match(text,/本场巅峰分 \+4.*1020 → 1024/)
  assert.match(text,/\+15 × 25%/)
})

test('小程序榜单、分差和上场涨跌显示整数，不把小于一分的差距算作并列',async t=>{
  const mine={rank:2,played:84,rating:1059.75,best:1060.25,gap:0.25,remaining:60.25,nextTier:'铂金'}
  const board={season:1,endsAt:99,day:1,qualify:10,mine,rows:[{rank:1,rating:1060},mine],
    last:{complete:true,previous:1060.25,delta:-0.5,wins:1.5}}
  const ui=mounted('peak',{call:async()=>board},{})
  ui.page.visible=true
  t.after(()=>ui.page.onHide())
  await ui.page.refresh()
  const text=label(ui.draw())
  assert.match(text,/1060\s*巅峰分/)
  assert.match(text,/距上一名 不足 1 分/)
  assert.match(text,/上场 1\.5 胜 · 0 分/)
  assert.doesNotMatch(text,/1059\.75|1060\.25|60\.25/)
  assert.equal(mine.rating,1059.75)
})
