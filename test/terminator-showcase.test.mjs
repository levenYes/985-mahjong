import test from 'node:test'
import assert from 'node:assert/strict'
import {build, cases} from '../tools/terminator/showcase.mjs'

test('同牌演示只导出本人决策、公开线索和两条路径的结算摘要',()=>{
  const rows=cases()
  assert.deepEqual(rows.map(r=>[r.discard,r.wait,r.unseen,r.riverSeat,r.hand.length]),
    [['south','3m',2,'上家',14],['8m','4s',2,'对家',14]])
  assert.deepEqual(rows.map(r=>r.lines.map(l=>[l.action,l.net,l.fan,l.win])),
    [[['默听',304,8,'自摸3万'],['立直',456,12,'自摸3万']],
     [['默听',176,11,'吃胡7索'],['立直',0,0,'流局']]])
  assert.deepEqual(rows.map(r=>r.lines.map(l=>l.withoutMa)),[[48,72],[22,0]])
  assert.doesNotMatch(JSON.stringify(rows),/"(players|wall|wallKey|results|concealed|receivedBySeat|final)"/)
})

test('同牌演示是离线单文件，初始隐藏结算，不引入网络资源',()=>{
  const html=build()
  assert.match(html,/default-src 'none'/)
  assert.match(html,/id="result" hidden/)
  assert.match(html,/data:image\/png;base64,/)
  assert.doesNotMatch(html,/<(?:script|link|img) [^>]*(?:src|href)="https?:/)
})

test('第二版六手演示三条策略同局核对，可分开查看净分与庄码',async()=>{
  const {reviewCases}=await import('../tools/terminator/showcase.mjs')
  const demos=reviewCases()
  assert.deepEqual(demos.map(r=>[r.index,...r.lines.map(l=>l.net),r.v2]),
    [[38,304,456,1],[71,176,0,0],[319,-96,0,1],[259,-108,-162,1],[463,108,0,1],[387,0,-864,1]])
  assert.deepEqual(demos[3].lines.map(l=>l.withoutMa),[-18,-18])
  assert.equal(demos[5].lines[1].win,'7索加杠被抢')
  assert.deepEqual(demos[5].melds,['1s','5s','7s'])
  assert.ok(demos.every(r=>r.rivers.length===4 && r.hand.length+r.melds.length*3===14))
  assert.doesNotMatch(JSON.stringify(demos),/"(players|wall|wallKey|results|concealed|receivedBySeat|final)"/)
})
