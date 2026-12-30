import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {score,rankName} from '../server/poker/hands.mjs'

const {madeHand,format,raiseMenu}=createRequire(import.meta.url)('../miniprogram/poker/view.js')
test('成牌只取本人和公共牌，覆盖 A 低顺、双三条、公共顺和皇家同花顺',()=>{
  assert.equal(madeHand([]),'')
  assert.equal(madeHand(['Ac','Kd']),'高牌')
  assert.equal(madeHand(['Ac','Ah']),'一对')
  for(const line of ['Ah 2s 3c 4d 5s','Th Qh Ks Jh Ah Kh','2s 3s 4s 5s 6s As',
    '7s 7c 7d 4d 4s 4c Jd','Ts 9s 8s 4s 3s 7h 6c','3d 3c 6s 6d 7s 7d',
    '2d 2c Qc Qs Qh Qd 8s','9d 8d Jc Tc Qd Kd Ah','9s 9h 9c 2s 3c','Ac Kc 6s 7c 2d']){
    const cards=line.split(' ')
    assert.equal(madeHand(cards),rankName(score(cards)),line)
  }
})
test('BB 显示精确到 0.01，快捷档不会小于最小额或越过全下',()=>{
  assert.equal(format(250,true),'2.5 BB')
  assert.equal(format(99,true),'0.99 BB')
  assert.equal(format(0,true),'0 BB')
  assert.equal(format(0,false),'0')
  assert.equal(format(-705,true),'-7.05 BB')
  const turn=(minRaiseTo,maxRaiseTo,toCall=0,bet=0)=>({me:0,options:{minRaiseTo,maxRaiseTo,toCall},hand:{street:1,pot:501,streetBets:[bet,bet+toCall]}})
  assert.deepEqual(raiseMenu(turn(100,1200)).quick.map(v=>v.n),[167,251,334,501,602])
  const facing=raiseMenu(turn(250,2000,100,50))
  assert.equal(facing.value,451)
  assert.deepEqual(facing.quick.map(v=>v.n),[351,451,551,751,872])
  assert.deepEqual(raiseMenu(turn(100,100)).quick,[])
  assert.deepEqual(raiseMenu(turn(100,100)).choices.map(c=>c.n),[100])
  for(const [min,max] of [[100,301],[300,306],[100,501],[452,999],[330,330]]){
    const menu=raiseMenu(turn(min,max))
    const values=menu.quick.map(q=>q.n)
    assert.equal(new Set(values).size,values.length)
    assert.ok(values.every(n=>n>=min&&n<max))
    assert.ok(menu.value>=min && menu.value<=max)
  }
})
