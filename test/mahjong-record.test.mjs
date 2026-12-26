import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'

function text(node) {
  return typeof node==='string' ? node : (node.children||[]).map(text).join('')
}
function byClass(node,name) {
  const match=node.attr?.class?.split(' ').includes(name)
  return [...(match?[node]:[]),...(node.children||[]).flatMap(child=>byClass(child,name))]
}

test('余牌旁明示记录，先读四家弃牌与副露，再读换牌和宝牌，血战仍打开规则',{skip:!existsSync(compiler)},async()=>{
  const {page,draw,find,use}=mounted('table',{},{})
  const players=Array.from('东南西北',(wind,seat)=>({
    seat,name:'牌友'+seat,wind,score:'-12345',
    river:Array.from({length:[22,14,1,0][seat]},(_,key)=>({
      tile:key%2?'east':'9m',key,label:key%2?'东':'九万',declaration:key===3
    })),
    melds:seat===2?[{key:0,tile:'east',label:'碰'}]:[]
  }))
  page.setData({phase:'turn',wallCount:0,blood:false,players,selectedRiverTile:'9m',
    publicDora:{east:true},dice:'3 · 1',direction:'对家',received:'一万、二万、三万',
    indicators:[{key:0,label:'五筒',dora:'六筒'}],
    extraIndicators:[{key:1,label:'八筒',dora:'九筒',reason:'立直',player:'牌友1',winner:'牌友2'}],multiWin:true})
  const entry=find(draw(),'ariaLabel','牌墙剩余 0 张，查看桌面记录')
  assert.match(text(entry),/0记录/)
  await use('showSheet',{match:{'data-sheet':'record'}})
  const record=byClass(draw(),'record-sheet')[0]
  const copy=text(record)
  assert.match(copy,/桌面记录.*按住.*牌河.*放大.*松开.*收起/)
  assert.match(copy,/牌友0.*-12345 分.*牌友1.*牌友2.*碰.*牌友3.*换牌骰.*对家.*三万.*宝牌指示.*五筒.*六筒.*八筒.*九筒.*立直.*牌友1.*计入牌友2/)
  const rows=byClass(record,'record-row')
  assert.deepEqual(rows.map(row=>byClass(row,'small').length),[22,14,1,0])
  assert.deepEqual(byClass(rows[0],'small').map(card=>card.attr.ariaLabel),
    players[0].river.map(card=>card.label+(card.declaration?'，立直':'')+(card.tile==='east'?'，宝牌':'')))
  assert.match(text(rows[3]),/暂无牌/)
  assert.equal(byClass(rows[0],'declaration').length,1)
  assert.equal(byClass(rows[0],'river-match').length,11)
  assert.equal(byClass(rows[0],'dora-badge').length,11)
  assert.equal(byClass(record,'record-meld').length,1)
  assert.ok(find(record,'bindtap','closeSheet'))
  page.setData({blood:true,sheet:''})
  const rules=find(draw(),'ariaLabel','牌墙剩余 0 张，查看规则')
  assert.equal(rules.attr['data-sheet'],'rules')
  assert.doesNotMatch(text(rules),/记录/)
  await use('showSheet',{match:{'data-sheet':'rules'}})
  assert.equal(page.data.sheet,'rules')
  assert.equal(byClass(draw(),'record-sheet').length,0)
})
