import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'
import {compiler,mounted} from './wechat-page.mjs'
import {roundBills,winPaymentLabel} from '../miniprogram/mahjong/pages/table/round-bills.js'
import {parseCompactTiles,tileLabel} from '../miniprogram/mahjong/engine/tiles.js'
import {scoreWinningHand} from '../miniprogram/mahjong/engine/scoring.js'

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

// Exercise the real settlement projection even on machines without the WXML compiler.
function settlementPage(change) {
  const file=new URL('../miniprogram/mahjong/pages/table/table.js',import.meta.url)
  const load=createRequire(file),room=fixture()
  let page
  runInNewContext(readFileSync(file,'utf8'),{
    wx:{},getApp:()=>({account:{profile:null}}),getCurrentPages:()=>[{},page],
    Page:p=>{page=p},require:p=>p==='../../room'?{}:load(p),clearTimeout,setTimeout
  })
  page.setData=(patch,done)=>{Object.assign(page.data,patch);done?.()}
  change(room.game,room.game.results[0])
  const before=structuredClone(room.game)
  page.onLoad({id:room.id})
  page.accept(room)
  assert.deepEqual(room.game,before)
  return page
}

function dealerMaExample(g,w) {
  // Viewed from the west. The dealer is seat 2, regardless of whose bill is selected.
  const groups=['1s 5p 9s 9m 1p 5s red 5s 9s red 1m east 5s 5m','green 6p 6m green 2m 2s green 2s',
    'white 7p 3s west 7p','4s 8m 8s north 8s 8s 8p 4p 8m']
  const cards=groups.flatMap((tiles,i)=>tiles.split(' ').map(tile=>({tile,seat:(g.dealer+i)%4})))
  g.dealerMa={cards,delta:[-48,0,18,30],fresh:true}
  g.players.forEach((p,i)=>{p.score=[-54,0,18,36][i];p.river=i===0?['7m']:[]})
  w.source=0
  Object.assign(w.result,{totalFan:3,pointsPerPayer:6,totalIncome:6})
}

test('庄买36张按命中座位显示庄家输赢，切换个人账单不改变分组',{skip:!existsSync(compiler)},async()=>{
  const {page,draw,find,use}=mounted('table',{},{}),room=fixture()
  dealerMaExample(room.game,room.game.results[0])
  page.onLoad({id:room.id})
  page.accept(room)
  page.setData({sheet:'result'})
  const ma=page.data.dealerMa
  assert.deepEqual(Array.from(ma.groups,x=>[x.wind,x.count,x.net,x.netTone]),[
    ['东',14,'0','even'],['南',8,'+48','gain'],['西',5,'-30','loss'],['北',9,'0','even']])
  assert.equal(ma.total,'+18')
  for (const seat of [2,3,0,1]) {
    await use('inspectWinner',{match:{'data-seat':seat}})
    const view=draw(),detail=text(find(view,'class','winner ma-result'))
    assert.match(detail,/庄家买码.*36张.*另开新牌.*合计 \+18 分/)
    assert.match(detail,/中14码 · 庄家 0.*中8码 · 庄家 \+48.*中5码 · 庄家 -30.*中9码 · 庄家 0/)
    assert.doesNotMatch(detail,/本家码分|含跟杠/)
    assert.equal(page.data.bills[seat].summary,[
      '点炮 -6　买码 -48　合计 -54 分','合计 0 分','买码 +18　合计 +18 分','胡牌 +6　买码 +30　合计 +36 分'][seat])
    assert.equal(page.data.billSeat,seat)
  }
})

test('庄码分组含跟杠按庄家视角，每组可与逐张开码、庄家合计核对',()=>{
  const d=settlementPage((g,w)=>{
    dealerMaExample(g,w)
    g.kongPayments=[{kind:'openKan',to:1,payers:[0],amount:3}]
    g.dealerMa.kongDelta=[-27,15,12,0]
    g.dealerMa.delta=[-75,15,30,30]
    g.players.forEach((p,i)=>{p.score=[-84,18,30,36][i]})
  }).data
  const ma=d.dealerMa
  assert.deepEqual(Array.from(ma.groups,x=>[x.net,x.kongNet,x.kongTone]),[
    ['0','0','even'],['+48','0','even'],['-45','-15','loss'],['+27','+27','gain']])
  assert.equal(ma.total,'+30')
  for(const group of ma.groups){
    const labels=ma.cards.filter(c=>c.wind===group.wind).map(c=>Number(c.scoreLabel.split(' ')[1]))
    assert.equal(labels.reduce((a,b)=>a+b,0),Number(group.net))
  }
})

test('旧局缺失收付或码分不符时不伪造分组，零张仍可与有分的玩家账单区分',()=>{
  for(const change of [(g,w)=>{delete w.result},g=>{g.dealerMa.delta=[-42,0,12,30]}]){
    const {dealerMa:ma}=settlementPage((g,w)=>{dealerMaExample(g,w);change(g,w)}).data
    assert.ok(ma.groups.every(x=>x.net==='待核实' && x.netTone==='even'))
    assert.ok(ma.cards.every(c=>c.scoreLabel==='待核实'))
  }
  const {dealerMa:ma}=settlementPage((g,w)=>{
    dealerMaExample(g,w)
    g.dealerMa.cards=[{seat:3,tile:'2s'}]
    g.dealerMa.delta=[-6,0,6,0]
    g.players.forEach((p,i)=>{p.score=[-12,0,6,6][i]})
  }).data
  assert.deepEqual(Array.from(ma.groups,x=>[x.count,x.net]),[[0,'0'],[1,'+6'],[0,'0'],[0,'0']])
})

test('杠记录缺少分值时，庄码组和逐张开码均不显示伪造的跟杠金额',()=>{
  const {dealerMa:ma,kongBills}=settlementPage((g,w)=>{
    dealerMaExample(g,w)
    g.kongPayments=[{kind:'openKan',to:1,payers:[0]}]
  }).data
  assert.equal(kongBills[0].paid,'杠分待核实')
  assert.doesNotMatch(JSON.stringify(ma),/NaN|undefined/)
  assert.ok(ma.groups.every(x=>x.net==='待核实' && x.kongNet===null))
  assert.ok(ma.cards.every(c=>c.scoreLabel==='待核实'))
})

test('期初或期末缺分时，只保留有依据的分差和座位，不用零补账',()=>{
  for(const change of [
    g=>{delete g.openingScores}, g=>{g.openingScores=[0]},
    g=>{g.openingScores[1]=null}, g=>{g.openingScores[1]='0'}, g=>{delete g.players[1].score}
  ]) {
    const page=settlementPage(change),d=page.data
    assert.equal(d.players[1].roundChange,'—')
    assert.equal(d.bills[1].owner,'北家 小满')
    assert.equal(d.bills[1].summary,'合计 待核实')
    assert.equal(d.winReveal.exact,false)
    assert.ok(d.bills.every(b=>b.winDelta===null && !b.peers))
    assert.ok(d.winReveal.sides.flat().every(c=>!c.amount))
    assert.doesNotMatch(JSON.stringify([d.bills,d.players,d.results]),/NaN|undefined/)
    page.openWinBill({currentTarget:{dataset:{seat:1,sheet:'result'}}})
    assert.equal(d.sheet,'result')
    assert.equal(d.billSeat,1)
  }
  const known=settlementPage(g=>{g.openingScores[1]=null}).data
  assert.equal(known.players[3].roundChange,'+22')
  assert.equal(known.bills[3].summary,'合计 +22 分')
  const draw=settlementPage(g=>{g.results=[];delete g.openingScores}).data
  assert.equal(draw.drawScoresUnknown,true)
  assert.ok(draw.players.every(p=>p.roundChange==='—'))
})

test('缺失胡牌结果或包牌原因时保留已记总分，不推断番数、包付或免付',()=>{
  for(const change of [
    (g,w)=>{delete w.result;g.dealerMa={cards:[{seat:1,tile:'north'}],delta:[0,0,-22,22]}},
    (g,w)=>{revealLiability(g,w,'fourthSet');w.result=null},
    (g,w)=>{revealLiability(g,w,'fourthSet');delete w.liability.reason},
    (g,w)=>{revealLiability(g,w,'fourthSet');w.liability.reason='unknown'}
  ]) {
    const page=settlementPage(change),d=page.data,w=page.g.results[0]
    assert.equal(d.winReveal.exact,false)
    assert.equal(d.bills[3].summary,'合计 +'+page.g.players[3].score+' 分')
    assert.ok(d.bills.every(b=>!b.peers))
    assert.match(winPaymentLabel(w,page.g.names),/记录不全/)
    if(d.dealerMa) assert.equal(d.dealerMa.cards[0].scoreLabel,'待核实')
    assert.doesNotMatch(JSON.stringify([d.results,d.fourthNotes,d.winReveal,d.bills]),/undefined|NaN|包付三份|免付/)
    if(!w.result) {
      assert.equal(d.players[3].fourthPayer,null)
      assert.equal(d.players[3].honorPayer,null)
      assert.equal(d.results[0].fan,'—')
      assert.equal(d.results[0].groups.length,0)
      page.playWin(d.winReveal)
      assert.ok(!d.winStage)
    }
  }
  const normal=settlementPage(()=>{}).data
  assert.equal(normal.winReveal.exact,true)
  assert.equal(normal.bills[1].summary,'点炮 -22　合计 -22 分')
  assert.equal(normal.bills[1].peers,'向南家 小满净付 22 分')
})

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

test('流局缺期初分时不声称全桌零分或已有变动',{skip:!existsSync(compiler)},()=>{
  const {page,draw,find}=mounted('table',{},{}),room=fixture()
  room.game.results=[]
  delete room.game.openingScores
  page.onLoad({id:room.id})
  page.accept(room)
  page.setData({sheet:'result'})
  const message=text(find(draw(),'class','draw-result'))
  assert.match(message,/本局净分待核实/)
  assert.doesNotMatch(message,/均为 0 分|分数有变动/)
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

test('点炮家先见胡牌张、资格番与胡分，切到胡家后杠分仍只计入净账',{skip:!existsSync(compiler)},async()=>{
  const {page,draw,find,use}=mounted('table',{},{}),room=fixture()
  room.game.kongPayments=[{kind:'openKan',to:1,payers:[3],amount:3}]
  room.game.players[1].score=-19
  room.game.players[3].score=19
  page.onLoad({id:room.id})
  page.accept(room)
  await use('showRevealedHand',{match:{'data-rack-seat':1}})
  assert.match(text(find(draw(),'class','bill-line')),/北家 小满.*点炮 -22.*杠分 \+3.*合计 -19 分/)
  for(const seat of [1,3]){
    if(seat===3)await use('inspectWinner',{match:{'data-seat':3}})
    const t=draw(),win=find(t,'id','winner-3')
    assert.equal(!!find(t,'id','hand-1'),seat===1)
    const title=find(win,'class','win-summary')
    assert.match(text(title).replace(/\s/g,''),/南家小满·胡牌.*七对5番＋清一色6番.*11番.*胡牌\+22分/)
    assert.equal(find(find(title,'class','face win-face'),'class','tile-art').attr.ariaLabel,'7万')
    const groups=find(win,'class','hand-groups').children
    assert.equal(groups.length,7)
    const hit=groups.flatMap(g=>find(g,'class','group-cards').children).filter(c=>c.attr.class.includes('win-hit'))
    assert.equal(hit.length,1)
    assert.equal(find(hit[0],'class','tile-art').attr.ariaLabel,'7万')
    assert.deepEqual(Array.from(groups,g=>Array.from(find(g,'class','group-cards').children,
      tile=>find(tile,'class','tile-art').attr.ariaLabel)),Array.from({length:7},(_,i)=>Array(2).fill(i+1+'万')))
    assert.match(text(win),/清一色.*北家 小满点炮.*北家 小满付22 分/)
  }
  assert.match(text(find(draw(),'class','bill-line')),/南家 小满.*胡牌 \+22.*杠分 -3.*合计 \+19 分/)
})

// Positions are [group, card] in the actual scoring decomposition, both zero-based.
for(const [title,hand,tile,shape,hits,melds=[]] of [
  ['顺子里的唯一二万','12334567878999m','2m','standard',[[0,1]]],
  ['三万分属两个顺子，仅标题标示','12334567878999m','3m','standard',[]],
  ['九万同时在顺子和将牌里，仅标题标示','12334567878999m','9m','standard',[]],
  ['已碰的二万不参与定位','12334567899m','2m','standard',[[1,1]],[{kind:'pon',tile:'2m'}]],
  ['暗刻只标最后一张','11133355588899m','8m','standard',[[3,2]]],
  ['将牌只标最后一张','11133355588899m','9m','standard',[[4,1]]],
  ['国士无双的第二张东','19m 19p 19s EESWNPFC','east','kokushi',[[0,7]]],
  ['龙七对两对一万，仅标题标示','11112233445566m','1m','seven-pairs',[]],
  ['龙七对另一组唯一对子','11112233445566m','2m','seven-pairs',[[2,1]]]
])test('成牌定位 · '+title,{skip:!existsSync(compiler)},()=>{
  const {page,draw,find}=mounted('table',{},{}),room=fixture(),g=room.game
  const concealed=parseCompactTiles(hand)
  const result=scoreWinningHand({concealedTiles:concealed,winTile:tile,melds})
  assert.ok(result.legal)
  assert.equal(result.shape,shape)
  Object.assign(g.results[0],{concealed,tile,result})
  g.players[1].river=[tile]
  g.players[1].score=-result.totalIncome
  g.players[3].score=result.totalIncome
  g.players[3].melds=melds
  page.onLoad({id:room.id})
  page.accept(room)
  page.setData({sheet:'result'})
  const win=find(draw(),'id','winner-3')
  const face=el=>find(el,'class','tile-art').attr.ariaLabel
  assert.equal(face(find(win,'class','face win-face')),tileLabel(tile))
  const marked=[]
  find(win,'class','hand-groups').children.forEach((group,i)=>{
    find(group,'class','group-cards').children.forEach((card,j)=>{
      if(card.attr.class.includes('win-hit')){
        assert.equal(face(card),tileLabel(tile))
        marked.push([i,j])
      }
    })
  })
  assert.deepEqual(marked,hits)
})

test('结算传入模板前七对已无重复组名，普通顺子、刻子和将牌仍显示',{skip:!existsSync(compiler)},()=>{
  const {page,draw,find}=mounted('table',{},{}),room=fixture()
  page.onLoad({id:room.id})
  page.accept(room)
  page.setData({sheet:'result'})
  const labels=()=>Array.from(page.data.results[0].groups,g=>g.label)
  assert.deepEqual(labels(),Array(7).fill(''))
  assert.doesNotMatch(text(find(draw(),'class','hand-groups')),/对子/)
  for(const [hand,tile,label] of [['12334567878999m','2m','顺子'],['11133355588899m','8m','刻子']]){
    const concealed=parseCompactTiles(hand)
    const result=scoreWinningHand({concealedTiles:concealed,winTile:tile})
    Object.assign(room.game.results[0],{concealed,tile,result})
    room.game.players[1].river=[tile]
    room.game.players[1].score=-result.totalIncome
    room.game.players[3].score=result.totalIncome
    room.version++
    page.accept({...room})
    assert.deepEqual(labels(),[label,label,label,label,'将牌'])
    assert.equal(text(find(draw(),'class','hand-groups')),label.repeat(4)+'将牌')
  }
})

test('结算传入模板前资格与加番各自从空分隔符开始，保持原始计分',{skip:!existsSync(compiler)},()=>{
  const {page,draw,find}=mounted('table',{},{}),room=fixture(),g=room.game,w=g.results[0]
  w.result=scoreWinningHand({concealedTiles:w.concealed,winTile:w.tile,context:{winMethod:'ron',riichi:true,firstRon:true}})
  g.players[1].score=-w.result.totalIncome
  g.players[3].score=w.result.totalIncome
  const original=structuredClone(w.result)
  page.onLoad({id:room.id})
  page.accept(room)
  page.setData({sheet:'result'})
  const win=page.data.results[0]
  for(const field of ['qualifications','bonuses']){
    assert.deepEqual(Array.from(win[field],entry=>entry.prefix),['','＋ '])
    assert.deepEqual(Array.from(win[field],({prefix,...entry})=>entry),original[field])
  }
  assert.deepEqual(w.result,original)
  const row=cls=>text(find(draw(),'class','fan-line '+cls)).replace(/\s/g,'')
  assert.equal(row('win-fan'),'胡牌资格七对5番＋清一色6番')
  assert.equal(row('win-add'),'加番立直2番＋初炮2番')
  // A changed prefix also has to reach the rendered control, independent of loop indexes.
  const names=['qualifications','bonuses']
  const patch=Object.fromEntries(names.map(k=>[k,[win[k][0],{...win[k][1],prefix:'·'}]]))
  page.setData({results:[{...win,...patch}]})
  assert.equal(row('win-fan'),'胡牌资格七对5番·清一色6番')
  assert.equal(row('win-add'),'加番立直2番·初炮2番')
})

function revealRoom(setup=()=>{}) {
  const room=fixture(),ui=mounted('table',{},{}),{page}=ui
  setup(room.game,room.game.results[0])
  page.onLoad({id:room.id})
  page.accept(room)
  const announcement=()=>ui.find(ui.draw(),'class','win-announcement')
  const role=seat=>ui.find(announcement(),'class','win-bill-seat',{'data-seat':seat})
  const transfer=seat=>text(ui.find(role(seat),'class','win-transfer'))
  return {...ui,announcement,role,transfer}
}

test('摊牌同名点头像直达对应账单，胡分与杠分分开',{skip:!existsSync(compiler)},async()=>{
  for(const seat of [1,3]) {
    const {page,find,draw,use,announcement,role,transfer}=revealRoom(g=>{
      g.kongPayments=[{to:1,payers:[3],amount:3}]
      g.players[1].score=-19
      g.players[3].score=19
    })
    assert.match(text(role(1)),/北家.*小满/)
    assert.match(text(role(3)),/南家.*小满/)
    assert.ok(find(role(seat),'src',page.data.players[seat].photo))
    assert.equal(transfer(1),'点炮 -22')
    assert.equal(transfer(3),'胡牌 +22')
    assert.match(text(find(announcement(),'class','win-net')),/本局净分.*北.*-19.*南.*\+19/)
    await use('openWinBill',{event:'catchtap',match:{'data-seat':seat}})
    assert.equal(page.data.billSeat,seat)
    assert.equal(page.data.sheet,'result')
    assert.equal(page.data.winnerAnchor,seat===1?'hand-1':'winner-3')
    assert.equal(text(find(draw(),'class','bill-owner')),page.data.bills[seat].owner+' · 本局账单')
    assert.equal(text(find(draw(),'class','bill-peers')),seat===1?'向南家 小满净付 19 分':'从北家 小满净收 19 分')
  }
})

test('摊牌多响、抢杠包付、自摸立直差额、免付和庄码按结算流水显示',{skip:!existsSync(compiler)},()=>{
  for (const [extra,scores,expected] of [
    [{multi:true},[22,-44,0,22],['胡牌 +22','点炮 -44','','胡牌 +22']],
    [{source:1,payers:[1],liability:{reason:'rob',payer:1}},[0,-66,0,66],['','被抢杠 -66','','胡牌 +66']],
    [{source:null,payers:[1,0],riichiPayment:{payers:[1],amount:4}},[-22,-26,0,48],['付自摸 -22','付自摸 -26','','自摸 +48']],
    [{source:null,payers:[1],liability:{reason:'rinshan',payer:1}},[0,-66,0,66],['','包付 -66','','自摸 +66']],
    [{ma:true},[0,-22,-22,44],['','点炮 -22','','胡牌 +22']],
    [{payers:[]},[0,0,0,0],['','点炮 免付','','胡牌 0']],
  ]) {
    const {transfer,announcement,find}=revealRoom((g,w)=>{
      if (extra.multi) g.results.push({...structuredClone(w),seat:0})
      if (extra.ma) g.dealerMa={cards:[{seat:1,tile:'north'}],delta:[0,0,-22,22]}
      Object.assign(w,extra)
      w.result.totalIncome=extra.ma?22:scores[3]
      g.players.forEach((p,i)=>p.score=scores[i])
    })
    assert.deepEqual(seats.map(transfer),expected)
    assert.doesNotMatch(text(announcement()),/无人付胡分|付款方待核对/)
    assert.ok(find(announcement(),'class','win-call-pattern'))
    if (extra.ma) assert.match(text(find(announcement(),'class','win-net')),/东.*-22.*南.*\+44/)
  }
})

test('摊牌旧账缺口留身份，不推算收付，观战、回放和过期点击不切换账单',{skip:!existsSync(compiler)},()=>{
  const {page,announcement,find,role,transfer}=revealRoom(g=>{g.players[1].score=-27})
  assert.match(text(role(1)),/北家.*点炮/)
  assert.equal(transfer(1),'点炮')
  assert.equal(transfer(3),'胡牌')
  const click=seat=>page.openWinBill({currentTarget:{dataset:{seat,sheet:'result'}}})
  click(2)
  assert.equal(page.data.sheet,'winReveal')
  for(const mode of ['watchMode','replayMode']) {
    page.setData({watchMode:false,replayMode:false,[mode]:true})
    assert.ok(!find(announcement(),'catchtap','openWinBill'))
    click(1)
    assert.equal(page.data.sheet,'winReveal')
  }
  page.setData({replayMode:false,sheet:''})
  click(1)
  assert.equal(page.data.sheet,'')
})

test('摊牌缺付款方或付款方向冲突时不编造胡分，仍可按座位打开原账单',{skip:!existsSync(compiler)},async()=>{
  for(const change of [
    w=>{w.payers=[2]},
    w=>{w.payers=[7]},
    w=>{w.liability={reason:'rob',payer:1}},
    w=>{w.riichiPayment={amount:4}},
    w=>{delete w.result.pointsPerPayer},
    w=>{w.result.totalIncome=33}
  ]) {
    const {page,use,transfer}=revealRoom((g,w)=>{
      change(w)
      if (w.payers?.[0]===2) {g.players[1].score=0;g.players[2].score=-22}
    })
    assert.doesNotMatch(transfer(1)+transfer(3),/\d|NaN|undefined/)
    await use('openWinBill',{event:'catchtap',match:{'data-seat':3}})
    assert.equal(page.data.sheet,'result')
    assert.equal(page.data.billSeat,3)
  }
})

test('摊牌短缺或空白点击不等同于本人席位',{skip:!existsSync(compiler)},()=>{
  const {page}=revealRoom((g,w)=>{
    w.seat=0
    g.players[0].score=22
    g.players[3].score=0
  })
  for(const seat of ['',null,false,[],undefined]){
    page.openWinBill({currentTarget:{dataset:{seat,sheet:'result'}}})
    assert.equal(page.data.sheet,'winReveal')
  }
})

test('摊牌实收与账单冲突时，点胡家后也不重复冲突的金额',{skip:!existsSync(compiler)},async()=>{
  const {use,draw,find}=revealRoom((_,w)=>{w.result.totalIncome=66})
  await use('openWinBill',{event:'catchtap',match:{'data-seat':3}})
  const detail=text(find(draw(),'id','winner-3'))
  assert.doesNotMatch(detail,/66/)
  assert.match(detail,/七对.*清一色/)
  assert.match(text(find(draw(),'class','bill-line')),/南家 小满.*合计 \+22 分/)
})

function revealLiability(g,w,reason) {
  Object.assign(w,{source:null,liability:{reason,payer:1},payers:[1]})
  w.result.totalIncome=66
  g.players[1].score=-66
  g.players[3].score=66
  g.event={seat:3,text:'自摸',fromDiscard:false}
  if (reason==='fourthSet') Object.assign(g.players[3],{
    fourthSetPayer:1,fourthSetReview:{source:1,waits:['7m']},
    melds:['1m','2m','3m','4m'].map(tile=>({tile,kind:'pon'}))
  })
}

for(const type of ['fourthSet','threeDragons','fourWinds'])test('摊牌缺包牌付款名单不能按免付或三份展示 · '+type,{skip:!existsSync(compiler)},async()=>{
  const {page,use,transfer}=revealRoom((g,w)=>{
    revealLiability(g,w,type)
    delete w.payers
  })
  assert.equal(page.data.winReveal.exact,false)
  assert.equal(transfer(1),'包付')
  const {honorPayer,fourthPayer}=page.data.players[3]
  assert.doesNotMatch(JSON.stringify([honorPayer,fourthPayer,page.data.fourthNotes]),/免付|付三份/)
  await use('openWinBill',{event:'catchtap',match:{'data-seat':1}})
  assert.equal(page.data.billSeat,1)
  assert.equal(page.data.sheet,'result')
})

test('摊牌第四副解释与账单同源，区分实付、明确免付与实收冲突',{skip:!existsSync(compiler)},async()=>{
  for (const income of [66,0,132]){
    const {page,use,draw}=revealRoom((g,w)=>{
      revealLiability(g,w,'fourthSet')
      if(!income){w.payers=[];g.players.forEach(p=>p.score=0)}
      w.result.totalIncome=income
    })
    const note=page.data.fourthNotes[0].text
    if (income===66) assert.match(note,/包付三份.*66 分/)
    else if (!income) assert.match(note,/免胡分/)
    else {
      assert.equal(page.data.winReveal.exact,false)
      assert.doesNotMatch(note,/132|包付三份|免付/)
      assert.doesNotMatch(page.data.results[0].paymentLabel,/132/)
      await use('openWinBill',{event:'catchtap',match:{'data-seat':3}})
      assert.doesNotMatch(text(draw()),/132 分/)
    }
  }
})

test('摊牌多响的胡家、来源、胡牌张和收入须逐项核对',{skip:!existsSync(compiler)},()=>{
  for(const mode of ['doubleSeat','selfSource','wrongTile','otherSource','badSeat','wrongTotal','wrongLiability']){
    const {page,announcement,find}=revealRoom((g,w)=>{
      const other={...structuredClone(w),seat:0}
      g.results.push(other)
      g.players[1].score=-44
      g.players[0].score=22
      if(mode==='doubleSeat') {
        other.seat=3
        g.players[0].score=0
        g.players[3].score=44
      }
      if(mode==='badSeat') other.seat=4
      if(mode==='selfSource') other.source=other.seat
      if(mode==='otherSource') other.source=2
      if(mode==='wrongTile') other.tile='8m'
      if(mode==='wrongTotal') other.result.totalIncome=44
      if(mode==='wrongLiability'){
        other.liability={reason:'rinshan',payer:1}
        other.payers=[1]
        other.result.totalIncome=66
        g.players[0].score=66
        g.players[1].score=-88
      }
    })
    const {winReveal}=page.data
    assert.equal(winReveal.exact,false,mode)
    assert.ok(winReveal.sides.flat().every(card=>!card.amount && [0,1,2,3].includes(card.seat)),mode)
    assert.equal(new Set(winReveal.sides.flat().map(c=>c.seat)).size,winReveal.sides.flat().length,mode)
    if(mode==='wrongTile') assert.equal(find(announcement(),'class','face win-call-tile'),undefined)
  }
})

test('摊牌残缺码账、杠分席位越界或无效胡家时仍能打开账单',{skip:!existsSync(compiler)},async()=>{
  for(const change of [
    g=>{g.dealerMa={cards:[{seat:1,tile:'north'}]}},
    g=>{g.kongPayments=[{kind:'openKan',to:1,payers:[4],amount:3}]},
    g=>{g.results[0].seat=4}
  ]){
    const {page,use}=revealRoom(change)
    assert.equal(page.data.winReveal.exact,false)
    await use('openWinBill',{event:'catchtap',match:{'data-seat':1}})
    assert.equal(page.data.sheet,'result')
    assert.equal(page.data.billSeat,1)
  }
})

test('摊牌收起后仍按同一对座风查账，包牌原因与来源冲突不冒认抢杠',{skip:!existsSync(compiler)},()=>{
  const {page}=revealRoom()
  assert.equal(page.data.winReveal.headline,'北家点炮 · 南家胡')
  const mixed=revealRoom((g,w)=>{revealLiability(g,w,'fourthSet');w.source=1})
  assert.equal(mixed.page.data.winReveal.exact,false)
  assert.doesNotMatch(text(mixed.announcement()),/被抢杠|点炮|包付|66/)
  assert.doesNotMatch(mixed.page.data.fourthNotes[0].text,/未触发|付三份/)
})

test('单项账单直接标记原因，不在原生列表内重复计算金额是否隐藏',()=>{
  const kongPayments=[{to:1,payers:[0],amount:3,kind:'openKan'}]
  const entries=roundBills(game([-3,3,0,0],[],{kongPayments}))
  for (const [seat,signed] of [[0,'-3'],[1,'+3']]) {
    const amounts=entries[seat].amounts
    assert.equal(amounts.length,2)
    assert.equal(amounts[0].reasonOnly,true)
    assert.equal(amounts[0].label,'杠分')
    assert.equal(amounts[0].amount,signed)
    assert.ok(!amounts[1].reasonOnly)
    assert.equal(amounts[1].amount,signed+' 分')
  }
  assert.ok(!entries[2].amounts[0].reasonOnly)
  const multi=roundBills(game([-7,7,0,0],[win(1,0,4)],{kongPayments}))
  assert.deepEqual(multi[0].amounts.map(a=>a.amount),['-4','-3','-7 分'])
  assert.ok(multi.every(bill=>bill.amounts.every(a=>!a.reasonOnly)))
})

test('摊牌只有付款侧确实无人时才显示空态，记录不全另行提示',{skip:!existsSync(compiler)},()=>{
  for (const known of [true,false]) {
    const {announcement,find,page}=revealRoom((g,w)=>{
      w.source=null
      w.payers=[]
      w.result.totalIncome=0
      g.players.forEach(p=>p.score=0)
      if (!known) delete g.openingScores
    })
    assert.equal(page.data.winReveal.exact,known)
    const panel=announcement()
    const message=known?'无人付胡分':'付款方待核对'
    assert.equal(text(find(panel,'class','win-bill-side win-side-0')),message)
    assert.doesNotMatch(text(find(panel,'class','win-bill-side win-side-1')),/无人付胡分|付款方待核对/)
    assert.equal(text(panel).split(message).length,2)
  }
})
