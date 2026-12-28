import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {existsSync,writeFileSync} from 'node:fs'
import vm from 'node:vm'
import {localTable} from './local-room.mjs'
import {compiler,mini} from './wechat-page.mjs'

const options={skip:existsSync(compiler)?false:'未安装微信开发者工具编译器'}
const id=d=>d.page.profile.id
function cells(node,cls){
  const hits=node.attr?.class?.split(/\s+/).includes(cls)?[node]:[]
  for(const child of node.children||[])hits.push(...cells(child,cls))
  return hits
}
const text=node=>typeof node==='string'?node:(node.children||[]).map(text).join('')

function renderSeats(page){
  const template='pages/table/table.wxml',context={window:{},console}
  vm.runInNewContext(execFileSync(compiler,[template],{cwd:mini,encoding:'utf8'}),context)
  const draw=context.$gwx(template)
  return ()=>{
    const [seats]=cells(draw(page.data),'seats')
    assert.ok(seats)
    return seats
  }
}

function checkColumns(seats,heading,scores,finals){
  const headings=text(seats).replace(/\s/g,'').match(/牌友(?=原始分)|原始分|预计实结|实结/g)
  assert.deepEqual({headings,scores:cells(seats,'score').map(text),finals:cells(seats,'settledScore').map(text)},
    {headings:['牌友','原始分',heading],scores,finals})
  assert.doesNotMatch(text(seats),/[（(][+-]?\d+(?:\.\d+)?[）)]/)
}

test('线下房按桌显示一行表头，原始分与实结分列，结束后保留明细并收起记分和封顶提示',options,async t=>{
  const table=await localTable(t),[a,b,c,d]=await table.four()
  const page=a.page,draw=renderSeats(page)
  await d.pay(id(b),'12345.67')
  await c.pay(id(a),'36.5')
  await page.refresh()
  const scores=['+36.5','+12345.67','-36.5','-12345.67']
  const finals=['+2.82','+953.68','-36.5','-920']
  const active=draw()
  checkColumns(active,'预计实结',scores,finals)
  assert.deepEqual(cells(active,'capHint').map(text),['再净赢 11426 分可解除封顶'])
  assert.deepEqual(cells(active,'giveScore').map(n=>[n.attr.bindtap,n.attr['data-id']]),
    [b,c,d].map(d=>['score',id(d)]))
  page.showRoom(await page.call('end',{code:page.data.room.code}))
  const closed=draw()
  checkColumns(closed,'实结',scores,finals)
  assert.equal(cells(closed,'giveScore').length,0)
  assert.equal(cells(closed,'capHint').length,0)
  for(const seats of [active,closed]){
    const [details]=cells(seats,'billLink')
    assert.deepEqual([text(details),details.attr.bindtap,details.attr['data-sheet']],['明细','openSheet','bill'])
  }
})

test('零分不加符号，两人合计只显示一次实结，成员各保留自己的原始分',options,async t=>{
  const table=await localTable(t),[a,b,c]=await table.four()
  const page=a.page,draw=renderSeats(page)
  const zeros=['0','0','0','0']
  checkColumns(draw(),'预计实结',zeros,zeros)
  writeFileSync(table.file+'.pairs.json',JSON.stringify({since:0,pairs:[[id(a),id(c)]]}))
  await table.restart()
  await a.pay(id(b),'800')
  await c.pay(id(b),'700')
  await page.refresh()
  function checkPair(heading){
    const seats=draw()
    checkColumns(seats,heading,['-1500','-800','-700','+1500','0'],['-920','+920','0'])
    const [joint]=cells(seats,'jointTotal')
    assert.match(text(joint),/两人合计/)
    assert.deepEqual(cells(joint,'settledScore').map(text),['-920'])
    assert.deepEqual(cells(seats,'seat').map(row=>cells(row,'settledScore').map(text)),[[],[],['+920'],['0']])
  }
  checkPair('预计实结')
  page.showRoom(await page.call('end',{code:page.data.room.code}))
  checkPair('实结')
})

test('操作列只占一格，观战时留空。窄屏或长金额时全桌改为带标签的双行',options,async t=>{
  const table=await localTable(t),[a,b,,d]=await table.four()
  const page=a.page,draw=renderSeats(page)
  const actions=()=>cells(draw(),'seat').map(row=>Array.from(row.children,n=>n.attr?.class)
    .filter(cls=>['giveScore','billLink','seatSpacer'].includes(cls)))
  assert.deepEqual(actions(),[['billLink'],['giveScore'],['giveScore'],['giveScore']])
  const checkStacked=label=>{
    const seats=draw()
    assert.equal(cells(seats,'scoreHead').length,0)
    for(const row of cells(seats,'seat')){
      assert.deepEqual(cells(row,'scoreLabel').map(text),['原始分',label])
    }
  }
  page.onResize({size:{windowWidth:320}})
  checkStacked('预计实结')
  page.onResize({size:{windowWidth:390}})
  assert.equal(cells(draw(),'scoreHead').length,1)
  await a.pay(id(b),'9999999.99')
  checkStacked('预计实结')
  assert.deepEqual(cells(draw(),'score').map(text),['-9999999.99','+9999999.99','0','0'])
  await a.pay(id(b),'0.01')
  checkStacked('预计实结')
  assert.equal(text(cells(draw(),'score')[0]),'-10000000')
  page.showRoom(await page.call('spectate',{code:page.data.room.code,target:id(d)}))
  await d.page.refresh()
  const watched=renderSeats(d.page)()
  assert.equal(cells(watched,'giveScore').length,0)
  assert.equal(cells(watched,'seatSpacer').length,3)
  page.showRoom(await page.call('end',{code:page.data.room.code}))
  checkStacked('实结')
  assert.deepEqual(actions(),[['billLink'],['seatSpacer'],['seatSpacer']])
})
