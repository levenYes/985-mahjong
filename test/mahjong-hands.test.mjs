import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {compiler,mounted,mini} from './wechat-page.mjs'
import book from '../miniprogram/mahjong/pages/hands/examples.js'
import tiles from '../miniprogram/mahjong/engine/tiles.js'
import {scoreWinningHand} from '../miniprogram/mahjong/engine/scoring.js'

test('985 桌从规则直达全部资格，返回牌桌收起规则，两种桌面记录都不显示入口',{skip:!existsSync(compiler)},async()=>{
  let navigation
  const table=mounted('table',{}, {navigateTo:opts=>{navigation=opts}})
  const {page,find,draw,use}=table
  page.setData({sheet:'rules',blood:false,phase:'turn'})
  await use('openHandGuide')
  const url=new URL(navigation.url,'https://local.test')
  assert.equal(url.pathname,'/mahjong/pages/hands/hands')
  const guide=mounted('hands',{},{})
  guide.page.onLoad(Object.fromEntries(url.searchParams))
  assert.equal(guide.page.data.tab,1)
  assert.equal(guide.page.data.tabs[1],'全部资格 25')
  assert.ok(guide.find(guide.draw(),'openType','navigateBack'))
  navigation.success()
  assert.equal(page.data.sheet,'')
  for(const blood of [true,false]){
    page.setData({sheet:'record',blood})
    assert.ok(!find(draw(),'bindtap','openHandGuide'))
  }
})

test('图鉴逐项覆盖计分代码，示例牌均真实成立，包含杠、四暗刻和指定胡牌张',()=>{
  const source=readFileSync(new URL('mahjong/engine/scoring.js',mini),'utf8')
  for (const [kind,rows] of [['qualification',book.groups.flatMap(g=>g.items)],['bonus',book.bonuses]]) {
    const codes=Array.from(source.matchAll(/\b(qualification|bonus)\("([^"]+)"/g)).filter(m=>m[1]===kind).map(m=>m[2])
    assert.deepEqual(rows.map(r=>r.code).sort(),codes.sort())
  }
  for(const item of book.groups.flatMap(g=>g.items)){
    const {input,score,groups}=book.evaluate(item)
    assert.deepEqual(tiles.validatePhysicalCounts(tiles.knownPhysicalCounts(input)),[],item.code)
    assert.deepEqual(scoreWinningHand(input),score)
    if (item.code==='three-dora') assert.equal(score.doraCount,3)
    assert.ok(score.legal && score.qualifications.some(q=>q.code===item.code),item.code)
    assert.deepEqual(groups.flatMap(g=>g.cards.map(c=>c.tile)).sort(),[...input.concealedTiles,...input.melds.flatMap(tiles.physicalTilesForMeld)].sort())
  }
  assert.equal(tiles.nextDora('north'),'red')
  assert.equal(tiles.nextDora('white'),'east')
})

test('同手换一张区分未成形、无资格、可胡，三宝牌需要有完整牌形',()=>{
  assert.deepEqual(book.compare.map(item=>book.evaluate(item).verdict),[0,1,2])
  assert.deepEqual(book.drills.map(item=>book.evaluate(item).verdict),[1,2,0,2,1,2,0,2])
  assert.deepEqual(book.drills.slice(4,6).map(item=>book.evaluate(item).score.doraCount),[1,3])
  assert.equal(book.evaluate(book.drills[6]).input.concealedTiles.filter(t=>t==='4p').length,3)
  assert.equal(book.overview().flatMap(g=>g.names.split('　')).length,25)
  for(const item of [...book.compare,...book.drills]){
    const {input}=book.evaluate(item)
    assert.deepEqual(tiles.validatePhysicalCounts(tiles.knownPhysicalCounts(input)),[])
  }
})
test('图鉴分类可切换，练习答完停留、查看图鉴后仍能返回原题，整组练完再重来',{skip:!existsSync(compiler)},async()=>{
  const ui=mounted('hands',{},{}),p=ui.page
  p.onLoad({})
  const tap=(fn,index)=>p[fn]({currentTarget:{dataset:{index}}})
  for(let i=0;i<3;i++){tap('compareTile',i);assert.equal(p.data.demo.verdict,i)}
  tap('switchTab',1)
  for(let i=0;i<book.groups.length;i++){
    tap('selectGroup',i)
    for(let j=0;j<book.groups[i].items.length;j++){
      tap('selectItem',j)
      assert.equal(p.data.example.code,book.groups[i].items[j].code)
      assert.ok(ui.draw())
    }
  }
  tap('switchTab',3)
  for(let i=0;i<book.drills.length;i++){
    const answer=book.evaluate(book.drills[i]).verdict
    assert.ok(!p.data.feedback)
    tap('judge',(answer+1)%3)
    assert.equal(p.data.feedback.correct,false)
    tap('switchTab',1);tap('switchTab',3)
    assert.equal(p.data.question,i)
    assert.ok(p.data.feedback)
    tap('judge',answer)
    assert.equal(p.data.feedback.correct,true)
    assert.equal(p.data.question,i)
    await ui.use('nextDrill')
  }
  assert.equal(p.data.question,0)
  assert.ok(!p.data.feedback)
})

test('怎么胡把小鸟标为一索，切换后只突出实际换入的那张牌，组线仍说明牌形',{skip:!existsSync(compiler)},async()=>{
  const ui=mounted('hands',{},{}),p=ui.page
  p.onLoad({})
  const tap=(handler,index)=>ui.use(handler,{match:{'data-index':index}})
  function byClass(node,name) {
    const found=node.attr?.class?.split(' ').includes(name)?[node]:[]
    for(const child of node.children || []) found.push(...byClass(child,name))
    return found
  }
  function check(index,label,prompt) {
    const tree=ui.draw(),cards=byClass(tree,'swap-target')
    assert.equal(cards.length,1)
    assert.equal(byClass(cards[0],'tile-art')[0].attr.ariaLabel,label)
    assert.equal(byClass(tree,'swap-prompt')[0].children.join(''),prompt)
    assert.equal(byClass(tree,'key-set').length,index===2?3:1)
    assert.equal(byClass(tree,'pick').find(b=>b.attr.class.includes('active')).attr['data-index'],index)
    assert.equal(p.data.demo.verdict,index)
  }
  check(2,'1索','把小鸟（一索）换成四索，还能胡吗？')
  await tap('compareTile',1)
  check(1,'4索','把四索换成五索，还能成顺子吗？')
  await tap('compareTile',0)
  check(0,'5索','把五索换成小鸟（一索），能胡吗？')
  await tap('compareTile',2)
  check(2,'1索','把小鸟（一索）换成四索，还能胡吗？')
  await tap('switchTab',1)
  assert.equal(byClass(ui.draw(),'swap-target').length,0)
  const blood=mounted('hands',{}, {})
  await blood.page.onLoad({variant:'sichuan'})
  await blood.use('switchTab',{match:{'data-index':0}})
  assert.equal(byClass(blood.draw(),'swap-target').length,0)
  assert.match(JSON.stringify(blood.draw()),/同一手牌，换个定缺试试/)
})
