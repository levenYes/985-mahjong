import test from 'node:test'
import assert from 'node:assert/strict'
import stage from '../miniprogram/mahjong/pages/table/peak-ceremony.js'

function fixture(t) {
  const saved = new Map()
  t.mock.method(globalThis, 'setTimeout', () => 0)
  globalThis.wx = { getStorageSync: (k) => saved.get(k), setStorageSync: (k, v) => saved.set(k, v) }
  t.after(() => delete globalThis.wx)
  const p = {
    active: true,
    id: 'table',
    g: { phase: 'ended' },
    data: { sheet: 'result' },
    setData(x) {
      Object.assign(this.data, x)
    },
  }
  function finish(round, delta = 18, previousTier = '白银', tier = '黄金', total = 38, change = null, idlePenalty = 0) {
    p.g.round = round
    p.g.matchFinished = round === 4
    p.data.peak = {
      season: 100,
      result: { number: 12 + round, tier, delta, rating: 1032 + total, change },
      summary: round === 4 ? { previousTier, previous: 1032, delta: total, idlePenalty } : undefined,
    }
    stage.present(p)
    return p.data.rankCeremony
  }
  return { p, finish }
}
test('前三局即使升段也只计本局，第四局按四把总变化播一次', (t) => {
  const { p, finish } = fixture(t)
  for (const [i, d] of [16, -8, 12].entries()) {
    assert.ok(!finish(i + 1, d, '白银', '黄金', 20, { kind: 'up', from: '白银' }))
    stage.present(p)
  }
  const show = finish(4)
  assert.equal(show.kind, 'up')
  assert.deepEqual(show.hands, [16, -8, 12, 18])
  assert.equal(show.previous, 1032)
  assert.equal(show.delta, 38)
  stage.dismiss(p)
  stage.present(p)
  assert.ok(!p.data.rankCeremony)
})
for (const [from, to, total, kind] of [
  ['白银', '白银', 3, 'gain'],
  ['白银', '白银', -5, 'loss'],
  ['白银', '白银', 0, 'even'],
  ['白银', '青铜', -56, 'down'],
  ['定位中', '黄金', 25, 'place'],
  ['定位中', '定位中', -1, 'loss'],
  ['钻石', '王者', 280, 'up'],
  ['王者', '最强王者', 8, 'king'],
  ['最强王者', '王者', -10, 'down'],
])
  test('只比较整场首尾 ' + kind, (t) => {
    const { finish } = fixture(t)
    const show = finish(4, 2, from, to, total, { kind: 'up', from: '青铜' })
    assert.equal(show.kind, kind)
    assert.equal(show.hands, null, '缺少前局记录不能编造分数')
  })
test('先完成胡牌展示，离开牌桌不再播放', (t) => {
  const { p, finish } = fixture(t)
  p.data.sheet = 'maReveal'
  assert.ok(!finish(4))
  p.data.sheet = 'result'
  p.active = false
  stage.present(p)
  assert.ok(!p.data.rankCeremony)
  p.active = true
  stage.present(p)
  assert.equal(p.data.rankCeremony.kind, 'up')
})

test('本机重进续上前三局，其他桌和同桌错误总分不混用', (t) => {
  const { p, finish } = fixture(t)
  finish(1, 16)
  finish(2, -8)
  delete p.peakCard
  finish(3, 12)
  assert.deepEqual(finish(4).hands, [16, -8, 12, 18])
  stage.dismiss(p)
  p.id = 'another'
  assert.equal(finish(4).hands, null)
  stage.dismiss(p)
  p.id = 'third'
  for (let i = 1; i <= 3; i++) finish(i, 1)
  assert.equal(finish(4).hands, null)
})

test('所有段位在各阶段均能绘制，静音、跳过和延迟回调不遗留播放', async (t) => {
  const { drawFrame } = await import('../miniprogram/mahjong/pages/table/peak-stage.js')
  const ctx = new Proxy(
    {},
    {
      get(o, k) {
        return o[k] ?? (() => ({ addColorStop() {} }))
      },
    },
  )
  const images = Array.from({ length: 7 }, () => ({ width: 520, height: 360 }))
  for (const [kind, before, level] of [
    ['gain', -1, -1],
    ['place', -1, 0],
    ['up', 0, 1],
    ['up', 1, 2],
    ['down', 4, 3],
    ['loss', 4, 4],
    ['up', 4, 5],
    ['king', 5, 6],
    ['down', 6, 5],
    ['even', 5, 5],
  ]) {
    for (let frame = 0; frame < 160; frame++)
      drawFrame(
        ctx,
        1280,
        600,
        { kind, before, level, previous: 1032, rating: 1070, delta: 38, hands: [16, -8, 12, 18] },
        images,
        frame / 20,
      )
  }
  const { p, finish } = fixture(t)
  let played = 0,
    closed = 0,
    stopped = 0,
    after
  const canvas = {
    createImage() {
      return {
        set src(v) {
          this.onload()
        },
      }
    },
    getContext: () => ctx,
    requestAnimationFrame: (fn) => {
      after = fn
      return 1
    },
    cancelAnimationFrame: () => {
      stopped++
    },
  }
  globalThis.wx.createSelectorQuery = () => ({
    in() {
      return this
    },
    select() {
      return this
    },
    fields() {},
    exec(fn) {
      fn([{ node: canvas, width: 900, height: 420 }])
    },
  })
  globalThis.wx.createInnerAudioContext = () => ({
    onEnded() {},
    onError() {},
    play() {
      played++
    },
    destroy() {
      closed++
    },
  })
  p.setData = (x, cb) => {
    Object.assign(p.data, x)
    cb?.()
  }
  p.data.effectsVolume = 60
  p.data.sound = true
  const tick = () => new Promise((resolve) => setImmediate(resolve))
  finish(4)
  await tick()
  assert.equal(played, 1)
  assert.equal(p.rankAudio.volume, 0.6)
  stage.dismiss(p)
  after()
  assert.deepEqual([closed, stopped, p.rankRun], [1, 1, null])
  p.id = 'muted'
  p.data.sound = false
  finish(4)
  await tick()
  assert.equal(played, 1)
  stage.dismiss(p)
  p.id = 'left'
  p.data.sound = true
  finish(4)
  stage.dismiss(p)
  await tick()
  assert.equal(played, 1)
})

test('四局动画以结算后的段位显示距下段的分差，最强王者和定位期除外',async()=>{
  const {drawFrame}=await import('../miniprogram/mahjong/pages/table/peak-stage.js')
  const images=Array.from({length:7},()=>({width:520,height:360}))
  for(const [kind,before,level,rating,goal] of [
    ['gain',1,1,1022,'距黄金还差 18 分'],['up',1,2,1042,'距铂金还差 78 分'],
    ['loss',2,2,1010,'距铂金还差 110 分'],['down',2,1,1009,'距黄金还差 31 分'],
    ['up',4,5,1280,'距最强王者还差 80 分'],['king',5,6,1360,null],['gain',-1,-1,1042,null],
  ]){
    const labels=[]
    const ctx=new Proxy({fillText:s=>labels.push(s)},{get:(o,k)=>o[k]??(()=>({addColorStop(){}}))})
    drawFrame(ctx,1280,600,{kind,before,level,previous:1040,rating,delta:rating-1040},images,8)
    assert.deepEqual(labels.filter(s=>String(s).includes('还差')),goal?[goal]:[])
  }
})

test('四局动画仅绘制已点亮的星，升星、掉星及零星没有空星轮廓',async()=>{
  const {drawFrame}=await import('../miniprogram/mahjong/pages/table/peak-stage.js')
  const images=Array.from({length:7},()=>({width:520,height:360}))
  for(const [previous,rating,stars] of [[976,975,0],[975,976,1],[1008,1007,2],[1007,1008,3],[1023,1024,4]]){
    const outlines=[]
    const ctx=new Proxy({stroke(){
      if(this.strokeStyle==='#fff3aa'||this.strokeStyle==='#a1b7c1')outlines.push(this.strokeStyle)
    }},{get:(o,k)=>o[k]??(()=>({addColorStop(){}}))})
    drawFrame(ctx,1280,600,{kind:rating>previous?'gain':'loss',before:1,level:1,previous,rating,delta:rating-previous},images,2.4)
    assert.deepEqual(outlines,Array(stars).fill('#fff3aa'))
  }
})

test('本场中途扣分，四张成绩卡保留单局分数，总变化单列活跃扣分',t=>{
  const {p,finish}=fixture(t)
  for (let i=1;i<4;i++)finish(i,2)
  const show=finish(4,1,'白银','白银',-3,null,10)
  assert.deepEqual(show.hands,[2,2,2,1])
  assert.equal(show.idlePenalty,10)
  assert.equal(show.delta,-3)
  stage.dismiss(p)
})

test('四局成绩卡把补分和奖励计入总分，独立展示末局变化',t=>{
  const {p,finish}=fixture(t)
  for(let i=1;i<=3;i++)finish(i,-3)
  p.g.round=4
  p.g.matchFinished=true
  p.data.peak={season:100,result:{number:16,tier:'白银',delta:1,rating:1026},
    summary:{previousTier:'白银',previous:1032,delta:-6,idlePenalty:10,bonus:12}}
  stage.present(p)
  assert.deepEqual(p.data.rankCeremony.hands,[-3,-3,-3,1])
  assert.equal(p.data.rankCeremony.bonus,12)
  stage.dismiss(p)
})

test('结算动画只显示整数，星级门槛前不提前亮星',async()=>{
  const {drawFrame}=await import('../miniprogram/mahjong/pages/table/peak-stage.js')
  const images=Array.from({length:7},()=>({width:520,height:360}))
  for(const [previous,rating] of [[1020,1023.75],[1024.25,1023.75],[1023.75,1024]]){
    const labels=[],stars=[]
    const ctx=new Proxy({fillText:s=>labels.push(s),stroke(){
      if(this.strokeStyle==='#fff3aa')stars.push(1)
    }},{get:(o,k)=>o[k]??(()=>({addColorStop(){}}))})
    drawFrame(ctx,1280,600,{kind:rating>previous?'gain':'loss',before:1,level:1,previous,rating,delta:rating-previous},images,2.4)
    assert.ok(labels.includes(String(Math.round(rating))),labels.join(' '))
    const shown=Math.round(rating)-Math.round(previous)
    if (shown) assert.ok(labels.includes((shown>0?'+':'')+shown))
    else {
      assert.ok(labels.includes(rating>previous?'涨幅不足 1 分':'降幅不足 1 分'))
      assert.ok(!labels.includes('0'))
    }
    assert.doesNotMatch(labels.join(' '),/\d\.\d/)
    assert.equal(stars.length,rating<1024?3:4)
  }
})
