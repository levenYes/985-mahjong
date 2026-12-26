import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {compiler,mounted} from './wechat-page.mjs'
import {roundBills} from '../miniprogram/mahjong/pages/table/round-bills.js'

const seats=[0,1,2,3]
const text=node=>typeof node==='string'?node:(node?.children||[]).map(text).join('')
const win=(seat,source,pointsPerPayer,extra={})=>({seat,source,result:{pointsPerPayer},...extra})
const game=(scores,results,other={})=>({names:['甲','乙','丙','丁'],dealer:0,openingScores:[0,0,0,0],
  players:scores.map(score=>({score})),results,...other})

test('点炮和他家自摸分开列支，多响、杠分、买码仍逐家净额对账',()=>{
  const multi=game([-5,7,4,-6],[win(1,0,3),win(2,0,2)],{dealer:3,
    kongPayments:[{to:1,payers:[3],amount:1}],dealerMa:{cards:[{seat:0}],delta:[0,3,2,-5]}})
  const before=structuredClone(multi), bills=roundBills(multi)
  assert.equal(bills[0].summary,'点炮 -5　合计 -5 分')
  assert.equal(bills[0].peers,'向乙净付 3 分 · 向丙净付 2 分')
  assert.match(bills[1].summary,/胡牌 \+3.*杠分 \+1.*买码 \+3.*合计 \+7/)
  assert.equal(bills[3].summary,'杠分 -1　买码 -5　合计 -6 分')
  assert.deepEqual(multi,before)
  const blood=roundBills(game([-2,3,2,-3],[win(1,0,3),win(2,null,1,{payers:[0,3]}),win(0,3,2)]))
  assert.equal(blood[0].summary,'胡牌 +2　点炮 -3　付自摸分 -1　合计 -2 分')
  assert.equal(blood[0].peers,'向乙净付 3 分 · 向丙净付 1 分 · 从丁净收 2 分')
})

test('被抢杠、包付、立直另付、国士免付与流局旧账均按实际收付展示',()=>{
  const liability=reason=>({liability:{reason,payer:1},payers:[1]})
  const rob=roundBills(game([12,-12,0,0],[win(0,1,4,liability('rob'))]))
  assert.equal(rob[1].summary,'被抢杠 -12　合计 -12 分')
  const supplement={riichiPayment:{payers:[1],amount:4}}
  const all=roundBills(game([16,-16,0,0],[win(0,null,4,{...liability('rinshan'),...supplement})]))
  assert.equal(all[1].summary,'包付 -16　合计 -16 分')
  const draw=roundBills(game([12,-8,-4,0],[win(0,null,4,{payers:[1,2],...supplement})]))
  assert.equal(draw[1].summary,'付自摸分 -8　合计 -8 分')
  assert.equal(draw[3].summary,'合计 0 分')
  const none=roundBills(game([0,0,0,0],[]))
  assert.ok(none.every(b=>b.summary==='合计 0 分' && !b.peers))
  const legacy=roundBills(game([3,-3,0,0],[]))
  assert.equal(legacy[1].summary,'其他已记分 -3　合计 -3 分')
  assert.equal(legacy[1].peers,'')
})

// Same four names, absolute view 2. The public snapshot has already rotated
// everything into the viewer's order 西、北、东、南, including the dealer.
function fixture() {
  const hand='1m 1m 2m 2m 3m 3m 4m 4m 5m 5m 6m 6m 7m'.split(' ')
  const result={totalFan:11,pointsPerPayer:22,totalIncome:22,bonuses:[],
    qualifications:[{label:'七对',code:'seven-pairs',fan:5},{label:'清一色',code:'full-flush',fan:6}],shape:'seven-pairs'}
  return {id:'identity',version:1,roundLimit:4,seats:seats.map(i=>({name:'小满',playerId:'fake-'+i,self:i===2})),
    game:{round:2,roundLimit:4,viewSeat:2,dealer:2,phase:'ended',actor:null,turn:1,
      dice:[1,2],wallCount:22,eventNumber:17,event:{seat:3,text:'胡牌',fromDiscard:true},
      received:[],marks:[],indicators:['6p'],options:[],openingScores:[0,0,0,0],names:Array(4).fill('小满'),
      results:[{seat:3,source:1,tile:'7m',extra:[],concealed:hand.concat('7m'),result}],
      players:seats.map(i=>({score:[0,-22,0,22][i],melds:[],river:i===1?['7m']:[],handCount:13,
        ...(i===0?{hand}:{}),revealedHand:hand}))}}
}

test('四家同名时顶栏、点侧牌、切换赢家、重连与旁观视角使用一致身份',{skip:!existsSync(compiler)},async()=>{
  const {page,find,draw,use}=mounted('table',{},{}),room=fixture()
  page.onLoad({id:room.id})
  page.accept(room)
  await use('showRevealedHand',{match:{'data-rack-seat':1}})
  const rendered=cls=>text(find(draw(),'class',cls))
  const checkPayer=()=>{
    assert.equal(rendered('bill-owner'),'北家 小满 · 本局账单')
    assert.equal(rendered('bill-peers'),'向南家 小满净付 22 分')
    const line=rendered('bill-line')
    assert.match(line,/点炮.*合计 -22 分/)
    assert.equal(line.split('-22').length-1,1)
    assert.match(text(find(draw(),'id','hand-1')),/北家 小满 · 手牌/)
    assert.match(text(find(draw(),'id','winner-3')),/南家 小满.*胡牌.*北家 小满点炮.*北家 小满付22 分/)
    assert.ok(!text(draw()).includes('胡牌 -22'))
    assert.equal(page.data.bills[1].summary,'点炮 -22　合计 -22 分')
  }
  checkPayer()
  assert.match(rendered('scoreboard'),/西家（我）.*小满.*北家.*小满.*东家.*小满.*南家.*小满/)
  page.accept({...structuredClone(room),version:2})
  checkPayer()
  await use('inspectWinner',{match:{'data-seat':3}})
  assert.equal(rendered('bill-owner'),'南家 小满 · 本局账单')
  assert.equal(rendered('bill-peers'),'从北家 小满净收 22 分')
  assert.match(rendered('bill-line'),/胡牌.*合计 \+22 分/)
  assert.equal(rendered('bill-line').split('+22').length-1,1)
  assert.equal(page.data.bills[3].summary,'胡牌 +22　合计 +22 分')
  await use('inspectWinner',{match:{'data-seat':0}})
  assert.equal(rendered('bill-owner'),'西家（我） 小满 · 本局账单')
  for (const watch of [true,false]) {
    page.watchMode=watch
    page.setData({watchMode:watch,watchVisible:watch,sharedReplay:!watch,replayMode:!watch,replayReady:!watch})
    page.render()
    assert.equal(rendered('bill-owner'),'西家 小满 · 本局账单')
    assert.doesNotMatch(text(find(draw(),'class','settlement')),/我/)
  }
})

test('三家同名多响逐家辨认，点炮标签明确，杠分收付使用同一组座风',{skip:!existsSync(compiler)},()=>{
  const {page,find,draw}=mounted('table',{},{}),room=fixture(),g=room.game
  g.results.push({...structuredClone(g.results[0]),seat:0},{...structuredClone(g.results[0]),seat:2})
  g.kongPayments=[{kind:'openKan',to:1,payers:[3],amount:3}]
  g.players.forEach((p,i)=>p.score=[22,-63,22,19][i])
  page.onLoad({id:room.id})
  page.accept(room)
  page.setData({sheet:'result',billSeat:1})
  const root=draw()
  assert.equal(text(find(root,'class','score-payer')),'点炮')
  assert.match(text(find(root,'class','bill-line')),/点炮 -66.*杠分 \+3.*合计 -63 分/)
  assert.equal(page.data.bills[1].summary,'点炮 -66　杠分 +3　合计 -63 分')
  assert.deepEqual(Array.from(page.data.bills[1].peerLines),[
    '向西家（我） 小满净付 22 分','向东家 小满净付 22 分','向南家 小满净付 19 分'])
  assert.match(text(find(root,'class','winner kong-result')),/北家 小满收，南家 小满 付 3 分/)
})

test('本人赛事回放保留我，观战和持码回放不把胡家标作我',{skip:!existsSync(compiler)},()=>{
  const {page}=mounted('table',{},{}),room=fixture(),g=room.game
  g.results[0].seat=0
  g.players[0].score=22
  g.players[3].score=0
  page.onLoad({id:room.id})
  page.accept(room)
  for (const mode of ['cup','watch','code']) {
    page.watchMode=mode==='watch'
    page.setData({watchMode:page.watchMode,sharedReplay:mode!=='watch',cupReplay:mode==='cup'})
    page.render()
    if (mode==='cup') assert.equal(page.data.bills[0].owner,'西家（我） 小满')
    else {
      assert.equal(page.data.bills[0].owner,'西家 小满')
      assert.equal(page.data.results[0].position,'西家')
      assert.doesNotMatch(page.data.winReveal.headline,/我/)
    }
  }
})

test('流局说明核对四席本局分差，查看零分席也不误报全桌零分',{skip:!existsSync(compiler)},()=>{
  for(const changes of [[0,0,0,0],[3,-3,0,0],[0,0,4,-4]]) {
    const {page,draw,find}=mounted('table',{},{}), room=fixture()
    room.game.results=[]
    room.game.event={text:'流局',drawReason:'wall',seat:1}
    room.game.openingScores=[5,4,-3,-6]
    room.game.players.forEach((player,i)=>player.score=room.game.openingScores[i]+changes[i])
    page.onLoad({id:room.id})
    page.accept(room)
    page.setData({sheet:'result',billSeat:changes.indexOf(0)})
    const message=text(find(draw(),'class','draw-result'))
    if(changes.some(Boolean)) {
      assert.doesNotMatch(message,/四家本局均为 0 分/)
      assert.match(message,/查看账单/)
    } else assert.match(message,/四家本局均为 0 分/)
  }
})
