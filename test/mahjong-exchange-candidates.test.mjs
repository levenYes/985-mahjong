import assert from 'node:assert/strict'
import test from 'node:test'
import {mounted} from './wechat-page.mjs'
import {tableHarness} from '../tools/table-perf/render.mjs'
import sichuan from '../miniprogram/mahjong/sichuan.js'

const ui=mounted('table',{},{}), tap=index=>({currentTarget:{dataset:{index}}})
function deal(cards,variant) {
  const hand=cards.split(' '),names=['我','下家','对家','上家']
  const seats=names.map((name,i)=>({self:!i,name,ready:true}))
  const game={variant,round:1,dealer:1,turn:1,actor:null,phase:'exchange',eventNumber:0,options:[],results:[],
    openingScores:[0,0,0,0],dice:[],received:[],marks:[],indicators:[],submitted:false,wallCount:83,
    viewSeat:0,names,event:{seat:1,text:'开局'},kongPayments:[],
    players:seats.map((s,i)=>({handCount:i===1?14:13,score:0,river:[],melds:[],riichi:false,
      progress:i?'auto':'choosing',...(!i?{hand}:{})}))}
  const {page:p,measure}=tableHarness()
  Object.assign(p,{id:'demo',picks:[],audioPackReady:true,syncMusic(){},measureTable(){}})
  measure(()=>p.accept({version:2,game,seats,id:p.id,number:'offline',host:true}))
  ui.page.data=p.data
  const read=()=>{
    const root=ui.draw()
    const marked=hand.flatMap((_,i)=>ui.find(ui.find(root,'bindtap','pick',{'data-index':i}),'class','swap-mark')?[i]:[])
    return {marked,detail:ui.find(root,'class','swap-detail')?.children.join('')}
  }
  return {p,read,pick:i=>p.pick(tap(i))}
}

test('换牌按实体位置标出全部可选牌，重复的二索可分别选，换满、撤回和重选即时更新',()=>{
  const {p,pick,read}=deal('3m 4m 5m 7m 7m 9m 3p 8p 2s 2s 7s 8s 9s')
  const initial=[0,1,2,3,4,5,8,9,10,11,12]
  assert.deepEqual(read().marked,initial)
  pick(10);pick(11)
  const two={marked:[8,9,12],detail:'再选 1 张索子'}
  assert.deepEqual(read(),two)
  p.render()
  assert.deepEqual(read(),two)
  pick(7)
  assert.deepEqual(Array.from(p.picks),[10,11])
  assert.deepEqual(read().marked,two.marked)
  pick(9)
  assert.equal(p.data.canExchange,true)
  assert.deepEqual(read().marked,[])
  p.removeExchangeTile(tap(9))
  assert.deepEqual(read(),two)
  pick(11)
  assert.deepEqual(read(),{marked:[8,9,11,12],detail:'再选 2 张索子'})
  p.resetExchange()
  assert.deepEqual(read().marked,initial)
})

test('普通麻将区分同门、幺九字牌和两者并存，四川麻将只标同门',async()=>{
  const {pick,read}=deal('1m 2m 3m 4m 9m 1p 2p 6p 9p 3s east west red')
  pick(0)
  assert.deepEqual(read(),{marked:[1,2,3,4,5,8,10,11,12],detail:'再选 2 张万子或 2 张幺九字牌'})
  pick(4)
  assert.deepEqual(read(),{marked:[1,2,3,5,8,10,11,12],detail:'再选 1 张万子或 1 张幺九字牌'})
  pick(4);pick(10)
  assert.deepEqual(read(),{marked:[4,5,8,11,12],detail:'再选 1 张幺九字牌'})
  await sichuan.load()
  const sc=deal('1m 2m 3m 4m 9m 1p 2p 6p 9p 3s 4s 5s 9s','sichuan')
  sc.pick(0);sc.pick(4)
  assert.deepEqual(sc.read(),{marked:[1,2,3],detail:'再选 1 张万子'})
})

test('已选字牌后，余下幺九即使全在同一门，也不提示该门中张可换',()=>{
  const {pick,read}=deal('1m 2m 3m 4m 9m 2p 6p 7p 8p 3s 5s 6s east')
  pick(12)
  assert.deepEqual(read(),{marked:[0,4],detail:'再选 2 张幺九字牌'})
  pick(0)
  assert.deepEqual(read(),{marked:[4],detail:'再选 1 张幺九字牌'})
  const honors=deal('2m 3m 4m 2p 6p 7p 8p 3s 5s 6s east south white')
  honors.pick(10)
  assert.deepEqual(honors.read(),{marked:[11,12],detail:'再选 2 张字牌'})
})

test('观战、回放、自动换牌、已确认与换牌动画都不显示可选标记',()=>{
  const {p,pick,read}=deal('3m 4m 5m 7m 7m 9m 3p 8p 2s 2s 7s 8s 9s')
  pick(10)
  assert.equal(read().marked.length,4)
  for(const state of [{watchMode:true},{replayMode:true},{submitted:true},{motionStage:'dice'},{roomAction:'mjexchange'}]){
    const data=p.data
    ui.page.data={...data,...state}
    assert.deepEqual(read().marked,[])
  }
  ui.page.data=p.data
  p.g.players[0].progress='auto'
  p.render()
  assert.deepEqual(read().marked,[])
})
