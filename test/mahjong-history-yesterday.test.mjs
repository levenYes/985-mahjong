import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'

async function pickDate(screen,edge,value) {
  await screen.use('openRangeWheel',{match:{'data-edge':edge}})
  const wheel=screen.page.data.rangeWheel
  await screen.use('changeRangeWheel',{event:'bindchange',value:[wheel.columns[0].values.indexOf(value)]})
  await screen.use('confirmRangeWheel')
}

test('昨天快捷筛选按北京时间自然日跨年取数，无记录且来回切换正常', {skip:!existsSync(compiler)}, async ()=>{
  const historyNow=Date.parse('2026-01-01T12:00:00+08:00')
  const item=(id,finished,total)=>({id,finished,total,round:1,names:['我','东','南','北']})
  const rows=[
    item('today',Date.parse('2026-01-01T00:00:00+08:00'),10),
    item('yesterday-end',Date.parse('2025-12-31T23:59:59+08:00'),2),
    item('yesterday-start',Date.parse('2025-12-31T00:00:00+08:00'),1),
    item('before-yesterday',Date.parse('2025-12-30T23:59:59+08:00'),-4),
    item('window-start',Date.parse('2025-12-18T00:00:00+08:00'),5),
    item('before-window',Date.parse('2025-12-17T23:59:59+08:00'),99)
  ]
  const h=mounted('history',{call:async()=>({historyNow,items:rows})},{})
  await h.page.onLoad({})
  const range=key=>h.use('selectRange',{match:{'data-range':key}})
  const yesterday=h.find(h.draw(),'bindtap','selectRange',{'data-range':'yesterday'})
  assert.ok(yesterday)
  assert.equal(yesterday.children.join(''),'昨天')

  await range('yesterday')
  assert.deepEqual([h.page.data.start,h.page.data.end],['2025-12-31','2025-12-31'])
  assert.deepEqual(Array.from(h.page.data.items,row=>row.id),['yesterday-end','yesterday-start'])
  assert.deepEqual([h.page.data.net,h.page.data.rounds],['+3 分',2])
  await range('today')
  assert.deepEqual([h.page.data.net,h.page.data.items.length],['+10 分',1])
  await range('yesterday')
  assert.equal(h.page.data.net,'+3 分')
  await range('week')
  assert.deepEqual([h.page.data.net,h.page.data.items.length],['+9 分',4])
  await range('month')
  assert.deepEqual([h.page.data.net,h.page.data.items.length],['+14 分',5])
  await range('custom')
  await pickDate(h,'start','2025-12-31')
  await pickDate(h,'end','2025-12-31')
  assert.deepEqual([h.page.data.net,h.page.data.items.length],['+3 分',2])
  await range('yesterday')
  await range('custom')
  assert.deepEqual([h.page.data.start,h.page.data.end],['2025-12-31','2025-12-31'])

  const empty=mounted('history',{call:async()=>({historyNow,items:[rows[0]]})},{})
  await empty.page.onLoad({})
  await empty.use('selectRange',{match:{'data-range':'yesterday'}})
  assert.deepEqual([empty.page.data.net,empty.page.data.rounds,empty.page.data.items.length],['0 分',0,0])
  assert.match(JSON.stringify(empty.draw()),/暂无符合时段的场次/)
})
