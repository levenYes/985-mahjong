import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {compiler,mini,mounted} from './wechat-page.mjs'

const css=readFileSync(new URL('mahjong/pages/table/table.wxss',mini),'utf8')
function rule(selector) {
  const body=css.split(selector+' {')[1]?.split('}')[0]
  assert.ok(body,selector+' 要有独立样式')
  return body.replace(/\s+/g,'')
}

test('回放六条、二条的宝牌角签随牌缩放，只占左上角，不挤压手牌角标',()=>{
  const seal=rule('.river .small .dora-badge')
  for(const prop of ['width','height']){
    const ratio=Number(seal.match(new RegExp(prop+':([.0-9]+)%;'))?.[1])
    assert.ok(ratio>0 && ratio<=16,prop+' 必须相对牌面尺寸，8.4 × 8.8 的牌也要看得清')
  }
  assert.match(seal,/clip-path:polygon\(00,100%0,0100%\)/)
  assert.match(seal,/font-size:0;/)
  assert.match(seal,/overflow:hidden;/)
  assert.match(css,/\.tile-body\s*\{\s*--dora-size:\s*clamp\(/)
})

test('第二、三排的最新弃牌只在自身边缘提示，不把箭头伸到相邻牌上',()=>{
  const rim=rule('.river .last-discard::before')
  assert.match(rim,/inset:0;/)
  assert.match(rim,/z-index:[2-9];/,'必须盖在不透明印刷牌面和同牌光效上方')
  assert.match(rim,/pointer-events:none;/)
  assert.doesNotMatch(rim,/outline:|filter:|transform:/)
  const corner=rule('.river .last-discard::after')
  assert.match(corner,/top:0;right:0;/)
  assert.match(corner,/clip-path:polygon\(/)
  assert.match(corner,/pointer-events:none;/)
  assert.doesNotMatch(css,/\.last-discard::(?:before|after)\s*\{[^}]*(?:translate|bottom:\s*92%|[0-9]v[hw])/)
  assert.match(rule('.river .river-match .discard-art::after'),/river-match-breathe/)
  assert.match(rule('.river .small.losing-piece'),/outline-color:/)
})

test('四家立直横牌同时是最新、同牌或点炮时，角标及无障碍牌名不丢失',{skip:!existsSync(compiler)},()=>{
  const t=mounted('table',{},{})
  for(let active=0;active<4;active++){
    t.page.setData({phase:'turn',riverLineSize:7,selectedRiverTile:'6s',publicDora:{'6s':1,'2s':1},
      players:[0,1,2,3].map(seat=>({seat,riverGroups:3,river:[
        {tile:'2s',key:0,label:'二条',row:1,column:1},
        {tile:'6s',key:1,label:'六条',row:2,column:1,declaration:true,latest:active===seat,losing:seat===(active+1)%4}
      ]}))})
    const tree=t.draw()
    for(let seat=0;seat<4;seat++){
      const river=t.find(tree,'class','river river-'+seat)
      const [two,six]=river.children
      assert.equal(two.attr.ariaLabel,'二条，宝牌')
      assert.ok(t.find(six,'class','dora-badge'))
      assert.match(six.attr.ariaLabel,/^六条，宝牌，立直/)
      assert.match(six.attr.class,/\bdeclaration\b.*\briver-match\b/)
      assert.equal(six.attr.class.includes('last-discard'),seat===active)
      assert.equal(six.attr.ariaLabel.includes('最新弃牌'),seat===active)
      assert.equal(six.attr.ariaLabel.includes('点炮'),seat===(active+1)%4)
    }
  }
})
