import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import registry from '../miniprogram/mahjong/sichuan.js'
import atlas from '../miniprogram/mahjong/pages/hands/blood-examples.js'

test('血战图鉴全牌例按实战判胡，封顶只影响实收，龙七对扣去首根',async()=>{
  const engine=await registry.load()
  const items=atlas.groups.flatMap(g=>g.items)
  const expected=[0,1,2,2,3, 2,3,4, 2,3,4,5, 1,3,1,1, 1,2,1]
  for(const cap of [3,4,5]){
    const names=new Set()
    const results=items.map(item=>{
      const {groups,score,input}=atlas.evaluate(item,engine,cap)
      const cards=groups.flatMap(g=>g.cards.map(c=>c.tile))
      assert.ok(cards.every(t=>/^[1-9][mp]$/.test(t)&&cards.filter(c=>c===t).length<=4))
      assert.deepEqual(cards,[...input.melds.flatMap(m=>Array(m.kind==='pon'?3:4).fill(m.tile)),...input.concealedTiles])
      const missing=input.concealedTiles[0][1]
      assert.equal(engine.score({melds:input.melds,missing},input.concealedTiles,cap,input.context),null)
      assert.ok(score,item.label)
      for(const entry of score.qualifications.concat(score.bonuses)) names.add(entry.label)
      assert.equal(score.pointsPerPayer,2**Math.min(score.rawFan,cap))
      return score.rawFan
    })
    assert.deepEqual(results,expected)
    assert.deepEqual(names,new Set('平胡 碰碰胡 金钩钓 带幺九 将对 七对 龙七对 清一色 1根 自摸 杠上花 杠上炮 抢杠胡 海底捞月 海底炮'.split(' ')))
  }
})

test('川麻规则直达血战图鉴，按本桌封顶，能切换牌例和定缺，返回收起规则',{skip:!existsSync(compiler)},async()=>{
  for(const cap of [3,4,5]){
    let navigation
    const table=mounted('table',{}, {navigateTo:opts=>{navigation=opts}})
    table.page.setData({sheet:'rules',blood:true,phase:'turn',cap})
    await table.use('openHandGuide')
    const url=new URL(navigation.url,'https://local.test')
    assert.equal(url.pathname,'/mahjong/pages/hands/hands')
    const guide=mounted('hands',{},{}),p=guide.page
    await p.onLoad(Object.fromEntries(url.searchParams))
    assert.equal(p.data.cap,cap)
    assert.equal(p.data.tab,1)
    assert.equal(p.data.example.label,'平胡')
    assert.ok(guide.find(guide.draw(),'openType','navigateBack'))
    const tap=(handler,index)=>guide.use(handler,{match:{'data-index':index}})
    for(const [i,g] of atlas.groups.entries()){
      await tap('selectGroup',i)
      for(const [j,item] of g.items.entries()){
        assert.equal(p.data.items[j],item.label)
        await tap('selectItem',j)
        assert.equal(p.data.example.label,item.label)
        if(item.label==='清龙七对') assert.ok(p.data.example.summary.includes(2**cap+' 分'))
      }
    }
    await tap('switchTab',0)
    for(const i of [0,1,2]){
      await tap('compareTile',i)
      assert.equal(p.data.demo.label,i===2?'可以胡':'不能胡')
    }
    await tap('switchTab',2)
    assert.doesNotMatch(JSON.stringify(guide.draw()),/国士无双|立直|门清|三色同顺|全部资格/)
    navigation.success()
    assert.equal(table.page.data.sheet,'')
  }
})
