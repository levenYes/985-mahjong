import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'

const text=n=>typeof n==='string'?n:(n?.children || []).map(text).join('')
function node(n,cls){
  if(n?.attr?.class?.split(/\s+/).includes(cls)) return n
  for(const child of n?.children || []){
    const hit=node(child,cls)
    if(hit) return hit
  }
}
const silver={tier:'白银',rating:976,nextTier:'黄金',remaining:64,stars:1,number:12,delta:-1}
const summary={previousTier:'白银',previous:977,delta:-1}
function table(t){
  const ui=mounted('table',{},{}), page=ui.page
  page.onLoad({id:'card'})
  t.after(()=>page.onUnload())
  const names=['甲','乙','丙','丁'],hand='1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 4p'.split(' ')
  let version=0
  function show(peak,paid=false,round=4){
    const game={round,roundLimit:4,matchFinished:round===4,viewSeat:0,dealer:0,phase:'ended',actor:null,turn:1,
      dice:[1,2],wallCount:0,eventNumber:17,event:{text:'流局'},names,
      received:[],marks:[],indicators:['6p'],options:[],openingScores:[0,0,0,0],results:[],
      kongPayments:paid?[{to:1,payers:[0],amount:3,kind:'openKan'}]:[],
      players:names.map((_,i)=>({score:paid?[-3,3,0,0][i]:0,melds:[],river:[],handCount:13,...(!i?{hand}:{})}))}
    page.accept({id:'card',version:++version,roundLimit:4,peak,game,seats:names.map((name,i)=>({self:!i,name}))})
    page.setData({sheet:'result'})
    return ui.draw()
  }
  return {...ui,show}
}
const local={skip:!existsSync(compiler) && '缺少本机 WXML 编译器'}
test('四局空账单保留银翼、取整分和两端门槛，按原始分展示不足一分',local,t=>{
  const ui=table(t)
  const peak={result:silver,summary}, before=structuredClone(peak)
  const card=node(ui.show(peak),'peak-card')
  assert.ok(card)
  assert.ok(!node(card,'peak-compact'))
  assert.equal(node(card,'peak-emblem').attr.src,'/assets/peak/1.png')
  assert.equal(text(node(card,'peak-points')),'976')
  assert.match(text(card),/本场巅峰分 -1/)
  assert.match(text(card),/距黄金还差 64 分/)
  assert.match(text(node(card,'peak-ends')),/白银 960.*黄金 1040/)
  assert.match(node(card,'peak-fill').attr.style,/width:\s*20%/)
  assert.deepEqual(peak,before)
  const edge=node(ui.show({day:1,result:{...silver,rating:1039.75,remaining:.25,stars:4},
    summary:{...summary,previous:1040,delta:-.25,total:2,wins:0,rawDelta:-1,weightPercent:25}}),'peak-card')
  assert.equal(text(node(edge,'peak-points')),'1040')
  assert.match(text(edge),/降幅不足 1 分/)
  assert.match(text(edge),/距黄金还差 不足 1 分/)
  assert.doesNotMatch(text(edge),/1039\.75|晋升线|1040 → 1040/)
})
test('切换有收付的账单，段位收紧，巅峰分和牌桌净分独立，扣分与奖励保留',local,async t=>{
  const ui=table(t)
  const view=ui.show({result:silver,summary:{...summary,bonus:7,idlePenalty:10}},true)
  assert.ok(node(view,'peak-compact'))
  assert.match(text(view),/四局净赢奖励 \+4.*保底补分 \+3.*活跃扣分 −10/)
  assert.match(text(node(view,'peak-card')),/本场巅峰分 -1/)
  assert.match(text(node(view,'bill-line')),/-3 分/)
  await ui.use('inspectWinner',{match:{'data-seat':1}})
  assert.match(text(node(ui.draw(),'bill-line')),/\+3 分/)
  assert.equal(text(node(ui.draw(),'peak-points')),'976')
  assert.ok(node(ui.draw(),'peak-compact'))
  const daily=ui.show({day:1,result:silver,summary:{...summary,total:-3,wins:0,rawDelta:-2,weightPercent:50}},true)
  assert.match(text(daily),/牌桌净分 -3/)
  assert.match(text(daily),/-2 × 50%/)
})
test('保段、最高段、未定段、缺失数据均不虚构目标，其他桌和单局不插卡',local,t=>{
  const ui=table(t)
  const card=result=>node(ui.show({result,summary}),'peak-card')
  const kept=card({...silver,tier:'黄金',rating:1010,nextTier:'铂金',remaining:110,stars:0,protected:true,demotion:1010})
  assert.match(text(kept),/保段线 1010 分/)
  assert.match(text(kept),/距铂金还差 110 分/)
  assert.doesNotMatch(text(kept),/段内 0 星/)
  const below=card({...silver,rating:941,remaining:99,stars:0,protected:true,demotion:930})
  assert.match(text(node(below,'peak-ends')),/保段线 930 分.*距黄金还差 99 分.*黄金 1040/)
  assert.match(node(below,'peak-fill').attr.style,/width:\s*10%/)
  const king=card({tier:'最强王者',rating:1390})
  assert.equal(node(king,'peak-emblem').attr.src,'/assets/peak/5.png')
  assert.match(text(king),/最高段/)
  for(const part of [king,card({tier:'定位中',rating:1001}),card({tier:'白银',rating:null,nextTier:'黄金'})]){
    assert.ok(part)
    assert.ok(!node(part,'peak-track'))
    assert.doesNotMatch(text(part),/还差|undefined|NaN|null/)
  }
  assert.ok(!node(ui.show(null),'peak-card'))
  assert.ok(!node(ui.show({result:silver},false,3),'peak-card'))
  assert.ok(!node(ui.show({result:silver,summary},false,3),'peak-card'))
})

test('旧赛季保留可核对的牌桌净分，缺失单局涨跌或门槛时不显示虚构数值',local,t=>{
  const ui=table(t)
  const result={tier:'白银',rating:976,stars:1,nextTier:'黄金',score:0,reference:0}
  const view=ui.show({result,summary})
  assert.match(text(node(view,'peak-result')),/末局牌桌净分 0/)
  assert.doesNotMatch(text(node(view,'peak-result')),/undefined|NaN|null/)
  assert.ok(!node(view,'peak-track'))
  assert.match(text(node(view,'peak-card')),/段内 1 星/)
  assert.match(text(ui.show({day:1,result})),/本场巅峰分暂缺/)
})

test('同段跨过起分线，涨分后进度只前进，保段线与段位起分同时可见',local,async t=>{
  const {peakRank}=await import('../server/mahjong-peak.mjs')
  const ui=table(t)
  const readings=[1039,1040.5].map((rating,i)=>{
    const previous=i?1039:1040,delta=rating-previous
    const result={rating,number:i?24:20,previous,delta,...peakRank(rating,20,2)}
    const view=ui.show({day:1,result,summary:{previous,delta,previousTier:'黄金'}})
    return {percent:parseFloat(node(view,'peak-fill').attr.style.split(':')[1]),ends:text(node(view,'peak-ends'))}
  })
  assert.ok(readings[1].percent>readings[0].percent,JSON.stringify(readings))
  for(const {percent,ends} of readings){
    assert.match(ends,/保段线 1010 分.*黄金 1040.*铂金 1120/)
    assert.ok(percent>26 && percent<28)
  }
  const low=ui.show({result:{rating:828,delta:0,...peakRank(828,24,0)},summary:{previous:828,delta:0}})
  assert.match(text(node(low,'peak-ends')),/青铜 880.*距白银还差 132 分.*白银 960/)
  assert.match(node(low,'peak-fill').attr.style,/width:\s*0%/)
})

test('切西家账单后仍明确标出本人的末局及四局净分',local,async t=>{
  const ui=table(t)
  for(const daily of [false,true]){
    const peak={result:{...silver,score:-3,reference:0},summary}
    if(daily)Object.assign(peak,{day:1,summary:{...summary,total:-3,wins:0}})
    ui.show(peak,true)
    await ui.use('inspectWinner',{match:{'data-seat':2}})
    const view=ui.draw()
    assert.match(text(node(view,'bill-owner')),/西家/)
    assert.match(text(node(view,'bill-line')),/合计 0 分/)
    assert.match(text(node(view,'peak-result')),daily?/我的四局牌桌净分 -3/:/我的末局牌桌净分 -3/)
  }
})
