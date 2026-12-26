import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'

test('四家轮庄的长名与正负五位分各占一行，庄码跟随头像，回放也能点开全名',{skip:!existsSync(compiler)},async ()=>{
  const shown=[]
  const table=mounted('table',{},{showToast:options=>shown.push(options.title)})
  const players=['今夜清风吹满堂','WWWW985WWWW985','白云深处有人家','山高水长路亦长'].map((name,seat)=>({
    seat,name,score:seat%2?'-12345':'+12345',scoreTone:seat%2?'loss':'gain',
    stars:3,backs:[],melds:[],river:[],roundChange:'+12345',roundTone:'gain'
  }))
  for (const replayMode of [false,true]) for (const dealer of [0,1,2,3]) {
    const seats=players.map(p=>({...p,dealer:p.seat===dealer,showReveal:replayMode && p.seat!==0,
      reveal:replayMode?Array.from({length:14},(_,key)=>({key,tile:'1m'})):[]}))
    table.page.setData({players:seats,phase:'turn',dealerMaCount:10,replayMode,replayReady:replayMode,godMode:replayMode})
    const tree=table.draw()
    for (const {seat,name,score} of seats) {
      const match={'data-seat':seat}
      const avatar=table.find(tree,'bindtap','openEmotes',match)
      assert.ok(avatar)
      assert.equal(table.find(avatar,'class','dealer-tag')?.children.join(''),seat===dealer?'庄·10码':undefined)
      assert.ok(table.find(avatar,'class','champion-stars stars-3'))
      const plate=table.find(tree,'catchtap','showSeatName',match)
      assert.ok(plate)
      assert.deepEqual(Array.from(plate.children,n=>n.children.join('')),[name,score])
      assert.equal(plate.children[0].attr.class,'seat-name')
      assert.match(plate.children[1].attr.class,/^points score-(gain|loss) score-long$/)
    }
    await table.use('showSeatName',{event:'catchtap',match:{'data-seat':dealer}})
    assert.equal(shown.at(-1),players[dealer].name)
  }
  table.page.setData({dealerMaCount:0})
  assert.equal(table.find(table.draw(),'class','dealer-tag'),undefined)
  table.page.setData({phase:'ended',dealerMaCount:10})
  const end=table.draw()
  assert.equal(table.find(end,'class','dealer-tag'),undefined)
  assert.equal(table.find(end,'catchtap','showSeatName'),undefined)
  assert.ok(table.find(end,'ariaLabel','本局+12345分'))
})
