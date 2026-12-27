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

test('985 左上只显示余牌、宝牌与换牌方向，四家弃牌仍在桌上，血战仍打开规则',{skip:!existsSync(compiler)},async()=>{
  const {page,draw,find,use}=mounted('table',{},{})
  const players=Array.from('东南西北',(wind,seat)=>({
    seat,name:'牌友'+seat,wind,score:'-12345',
    river:Array.from({length:[22,14,1,0][seat]},(_,key)=>({
      tile:key%2?'east':'9m',key,label:key%2?'东':'九万',declaration:key===3
    })),
    melds:seat===2?[{key:0,tile:'east',label:'碰'}]:[]
  }))
  page.setData({phase:'turn',wallCount:0,blood:false,players,selectedRiverTile:'9m',showExchangeOrder:true,
    publicDora:{east:true},direction:'对家',
    indicators:[{key:0,tile:'5p',label:'五筒',dora:'六筒'}],
    extraIndicators:[{key:1,tile:'8p',label:'八筒',dora:'九筒',reason:'立直',player:'牌友1',winner:'牌友2'}],multiWin:true})
  const tree=draw(), counters=byClass(tree,'table-counters')[0]
  const total=find(counters,'ariaLabel','牌墙剩余 0 张')
  assert.ok(total,'剩余零张可独立读出')
  assert.equal(text(total),'0')
  for(const attr of ['bindtap','catchtap','data-sheet','hoverClass','ariaRole'])assert.equal(counters.attr[attr],undefined)
  assert.equal(find(tree,'data-sheet','record'),undefined)
  assert.doesNotMatch(text(counters),/记录/)
  assert.ok(find(counters,'ariaLabel','指示牌五筒，宝牌六筒'))
  assert.ok(find(counters,'ariaLabel','立直，指示牌八筒，宝牌九筒'))
  assert.equal(text(byClass(counters,'exchange-order')[0]),'我⇄对家')
  const rows=byClass(tree,'river')
  assert.deepEqual(rows.map(row=>byClass(row,'small').length),[22,14,1,0])
  assert.deepEqual(byClass(rows[0],'small').map(card=>card.attr.ariaLabel),
    players[0].river.map(card=>card.label+(card.tile==='east'?'，宝牌':'')+(card.declaration?'，立直':'')))
  assert.equal(byClass(rows[0],'declaration').length,1)
  assert.equal(byClass(rows[0],'river-match').length,11)
  assert.equal(byClass(rows[0],'dora-badge').length,11)
  page.setData({wallCount:null})
  assert.equal(byClass(draw(),'counter-total').length,0)
  assert.ok(find(draw(),'ariaLabel','指示牌五筒，宝牌六筒'))
  page.setData({blood:true,wallCount:0,cap:3,sheet:''})
  const rules=find(draw(),'ariaLabel','牌墙剩余 0 张，查看规则')
  assert.equal(rules.attr['data-sheet'],'rules')
  assert.equal(rules.attr.ariaRole,'button')
  assert.doesNotMatch(text(rules),/记录/)
  assert.equal(byClass(rules,'indicator').length,0)
  await use('showSheet',{match:{'data-sheet':'rules'}})
  assert.equal(page.data.sheet,'rules')
  assert.match(text(byClass(draw(),'sheet')[0]),/本桌规则.*四川麻将 · 血战到底/)
  assert.equal(byClass(draw(),'record-sheet').length,0)
})
