import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'

const area=(left,top,width,height)=>({left,top,width,height,right:left+width,bottom:top+height})
const plate=area(751,158,45,26),clock=area(378,104,88,67)
function fixture(run=done=>done([area(0,0,844,390),plate,area(122,52,126,48),[plate,clock]])){
  const shown=[]
  const table=mounted('table',{},{
    showToast:options=>shown.push(options.title),
    createSelectorQuery:()=>({in(){return this},select(){return this},selectAll(){return this},
      boundingClientRect(){return this},exec:run})
  })
  const detail=()=>table.find(table.draw(),'class','seat-detail')
  const part=name=>table.find(detail(),'class','seat-detail-'+name)?.children.join('')
  const tap=seat=>table.use('showSeatName',{event:'catchtap',match:{'data-seat':seat}})
  return {...table,shown,detail,part,tap}
}

test('四家轮庄的长名与正负五位分各占一行，庄码跟随头像，回放也能点开全名',{skip:!existsSync(compiler)},async ()=>{
  const table=fixture()
  const players=['今夜清风吹满堂','WWWW985WWWW985','白云深处有人家','山高水长路亦长'].map((name,seat)=>({
    seat,name,score:seat%2?'-12345':'+12345',scoreTone:seat%2?'loss':'gain',
    stars:3,backs:[],melds:[],river:[],roundChange:'+12345',roundTone:'gain'
  }))
  for (const replayMode of [false,true]) for (const dealer of [0,1,2,3]) {
    const seats=players.map(p=>({...p,wind:'东南西北'[(p.seat+4-dealer)%4],dealer:p.seat===dealer,showReveal:replayMode && p.seat!==0,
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
    assert.equal(table.part('name'),players[dealer].name)
    assert.equal(table.part('wind'),'东家')
    assert.deepEqual(table.shown,[],'全名应贴近座位，不能再弹桌心提示')
    await table.tap(dealer)
    assert.equal(table.detail(),undefined)
  }
  table.page.setData({dealerMaCount:0})
  assert.equal(table.find(table.draw(),'class','dealer-tag'),undefined)
  table.page.setData({phase:'ended',dealerMaCount:10})
  const end=table.draw()
  assert.equal(table.find(end,'class','dealer-tag'),undefined)
  assert.equal(table.find(end,'catchtap','showSeatName'),undefined)
  assert.ok(table.find(end,'ariaLabel','本局+12345分'))
})

const ui={skip:!existsSync(compiler)}
function tableWithScores(run){
  const table=fixture(run)
  const players=['青竹','WWWW985WWWW985','白云','山月'].map((name,seat)=>({
    name,seat,wind:'东南西北'[seat],score:['-12345','+12345','-54321','-12345'][seat],
    backs:[],melds:[],river:[]
  }))
  table.page.setData({players,phase:'turn'})
  return table
}

test('只按桌面公开分数计算分差，切换名牌、同分、本人和观战视角各有明确口径',ui,async ()=>{
  const t=tableWithScores()
  Object.defineProperty(t.page,'g',{get(){assert.fail('不能读取未公开的分数或手牌')}})
  for(const [seat,text] of [[1,'比我多 24,690 分'],[2,'比我少 41,976 分'],[3,'与我同分'],[0,'我的座位']]){
    await t.tap(seat)
    assert.equal(t.detail()?.attr['data-seat'],seat)
    assert.equal(t.part('wind'),'东南西北'[seat]+'家')
    assert.equal(t.part('gap'),text)
  }
  t.page.setData({watchMode:true,watchVisible:true})
  await t.tap(1)
  assert.equal(t.part('gap'),'比东家多 24,690 分')
  t.page.setData({watchMode:false,replayMode:true,sharedReplay:true,replayReady:true})
  await t.tap(2)
  assert.equal(t.part('gap'),'比东家少 41,976 分')
  await t.tap(0)
  assert.equal(t.part('gap'),'当前视角')
  assert.deepEqual(t.shown,[])
})

test('缺分不按零算，机器人沿用展示名，进入应答或结算立即收起',ui,async ()=>{
  const t=tableWithScores()
  const data=t.page.data
  for (const score of ['',null,'未结算',NaN,Infinity]){
    Object.assign(data.players[1],{score,botLabel:'练习牌友'})
    await t.tap(1)
    assert.equal(t.part('name'),'练习牌友')
    assert.equal(t.part('gap'),'暂无分差')
    await t.tap(1)
  }
  await t.tap(3)
  assert.ok(t.detail())
  t.page.setData({phase:'response',claim:{seat:1,tile:'west'},actions:[{kind:'pon'}]})
  assert.equal(t.detail(),undefined)
  await t.tap(1)
  assert.equal(t.detail(),undefined)
  t.page.setData({phase:'ended',claim:null,actions:[]})
  assert.equal(t.detail(),undefined)
})

test('旧位置回调不能把已收起的名牌带回来，遮挡时避开倒计时与座位',ui,async ()=>{
  const callbacks=[],t=tableWithScores(cb=>callbacks.push(cb))
  const redraw=[area(0,0,844,390),plate,area(0,0,126,48),[plate,clock,area(700,80,45,160)]]
  await t.tap(1)
  await t.tap(1)
  callbacks.shift()(redraw)
  assert.equal(t.detail(),undefined)
  await t.tap(1)
  callbacks.shift()(redraw)
  const style=t.detail().attr.style
  const x=parseFloat(style.match(/left:([\d.]+)px/)[1]),y=parseFloat(style.match(/top:([\d.]+)px/)[1])
  assert.ok(x>=0 && y>=0 && x+126<=844 && y+48<=390)
  for(const r of redraw[3]) assert.ok(x+126<=r.left || x>=r.right || y+48<=r.top || y>=r.bottom)
  await t.tap(2)
  callbacks.shift()([])
  assert.equal(t.detail(),undefined)
})

test('满牌河先换紧凑名牌再测位，撤回观战后不保留昵称或迟到的测量',ui,async ()=>{
  const callbacks=[],t=tableWithScores(cb=>callbacks.push(cb))
  const p=t.page
  p.watchMode=true
  p.setData({watchMode:true,watchVisible:true})
  const table=area(0,0,568,320),far=area(399,64,34,23)
  const measure=width=>[table,far,area(0,0,width,55),[area(0,0,348,320),area(398,0,170,188)]]
  await t.tap(2)
  callbacks.shift()(measure(108))
  assert.ok(p.data.seatDetail?.compact)
  callbacks.shift()(measure(45))
  assert.ok(parseFloat(t.detail().attr.style.match(/top:([\d.]+)px/)[1])<100,'对家名牌应优先使用座位旁的空位')
  assert.equal(t.part('name'),'白云')
  assert.equal(t.part('gap'),'比东家少 41,976 分')
  await t.tap(3)
  p.closeWatchView('观战已结束')
  callbacks.shift()(measure(45))
  assert.equal(p.data.seatDetail,null)
  assert.equal(t.detail(),undefined)
})

test('观战重复同一画面时保留名牌，新一局收起，普通桌按照显示的起分比较',ui,async ()=>{
  const t=fixture(),p=t.page
  p.onLoad({id:'demo',watch:'1'})
  p.setData({watchVisible:true,sound:false,vibration:false})
  const names=['清风','青竹','小满','冬至']
  const hand='1m 2m 3m 4m 5m 6m 7m 8m 9m 2p 2p 3p 4p'.split(' ')
  const room={id:'demo',version:1,seats:names.map((name,seat)=>({name,self:!seat})),game:{
    round:1,dealer:0,turn:1,actor:1,phase:'turn',eventNumber:8,options:[],results:[],names,
    openingScores:[-12345,12345,0,0],dice:[3,6],received:[],marks:[],indicators:['4p'],
    wallCount:79,event:{seat:1,text:'摸牌'},kongPayments:[],
    players:names.map((_,seat)=>({handCount:seat===1?14:13,score:seat===0?5:-5,river:[],melds:[],...(!seat?{hand}:{})}))
  }}
  try {
    p.accept(structuredClone(room))
    await t.tap(1)
    assert.equal(t.part('gap'),'比东家多 24,690 分')
    p.accept(structuredClone(room))
    assert.equal(t.part('gap'),'比东家多 24,690 分')
    p.accept({...room,version:2,game:{...room.game,round:2}})
    assert.equal(p.data.seatDetail,null)
  } finally {p.onHide()}
})

test('短屏满牌河且有本局不碰时，窄卡放不下就用手牌上方的横条',ui,async ()=>{
  const rows=[]
  const t=tableWithScores(cb=>rows.push(cb))
  const felt=area(0,0,568,320),right=area(523,143,41,26)
  // Right rack above, the switch on the right and the upright hand below.
  const occupied=[area(0,0,568,228),area(440,229,88,30),area(0,266,568,54)]
  await t.tap(1)
  for(const [w,h] of [[106,53],[102,45],[170,29]]){
    assert.equal(rows.length,1)
    rows.shift()([felt,right,area(0,0,w,h),occupied])
  }
  const strip=t.detail()
  assert.equal(strip.attr.id,'seat-strip')
  assert.equal(t.part('name'),'WWWW985WWWW985')
  assert.equal(t.part('gap'),'比我多 24,690 分')
  const [x,y]=strip.attr.style.match(/[\d.]+/g).map(Number)
  assert.ok(x+170<=440 && y>228 && y+29<266)
})

test('回放中点名牌先收起正向手牌，不让浮层互相挡住',{skip:!existsSync(compiler)},async()=>{
  const table=fixture()
  const players=['小寒','小满','小雪','白露'].map((name,seat)=>({
    name,seat,wind:'东南西北'[seat],score:0,backs:[],river:[],melds:[]
  }))
  table.page.setData({players,phase:'turn',replayMode:true,replayReady:true,godMode:true,replayRackSeat:1})
  await table.tap(2)
  assert.ok(table.detail())
  assert.equal(table.page.data.replayRackSeat,0)
})
