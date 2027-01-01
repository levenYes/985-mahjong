import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'

const require=createRequire(import.meta.url)

test('QS01 近全下按本街目标取整，比例与全下同额均需确认，切单位不改金额',()=>{
  const {raiseMenu}=require('../miniprogram/poker/view')
  const room={edition:3,me:0,options:{toCall:1950,minRaiseTo:3900,maxRaiseTo:6500},
    hand:{pot:4600,street:1,streetBets:[0,1950]}}
  for(const bb of [true,false]) {
    const {quick,value}=raiseMenu(room,bb)
    assert.deepEqual(quick.map(x=>x.n),[4150,5000,6500,6500,10000])
    assert.deepEqual(quick.map(x=>x.main),['1/3','1/2','2/3','All-in','1.2'])
    if(!bb)assert.deepEqual(quick.map(x=>x.text),['83','100','130','130','200'])
    assert.equal(quick[2].confirmAll,true)
    assert.equal(quick[3].all,true)
    assert.equal(quick[4].disabled,true)
    assert.equal(value,5000)
  }
})

const sizes=input=>require('../miniprogram/poker/presets').quickSizes(input)
const quotes=(at,afterCall,lo,hi)=>sizes({at:at*50,afterCall:afterCall*50,lo:lo*50,hi:hi*50})

test('QS02 含已投的加到额只取整一次，小额、半池中点和跨百位取正确刻度',()=>{
  for(const [input,expected] of [
    [[4,17,8,81],[9,13,15,21,24]],
    [[0,17,2,194],[5,8,11,17,20]],
    [[0,19,2,176],[6,9,13,19,23]],
    [[4,23,8,196],[12,16,19,27,32]],
    [[21,57,38,199],[40,50,59,78,89]],
    [[23,138,46,167],[69,92,120,160,167]],
    [[0,131,2,91],[44,66,87,91,160]]
  ])assert.deepEqual(quotes(...input).map(x=>x.n/50),expected)
})

test('QS03 无法加注的比例档不挪位，短码全下用精确上限，不按报价刻度截断',()=>{
  const deep=quotes(32,76,60,185)
  assert.deepEqual(deep.map(q=>q.n/50),[57,70,83,110,120])
  assert.equal(deep[0].disabled,true)
  assert.equal(deep[1].main,'1/2')
  assert.ok(!deep[1].disabled)
  const short=quotes(26,105,52,59)
  assert.deepEqual(short.map(q=>q.n/50),[59,79,96,130,150])
  assert.equal(short[0].all,true)
  assert.ok(short.slice(1).every(q=>q.disabled))
  const only=sizes({at:100,afterCall:200,lo:187,hi:187})
  assert.deepEqual(only.filter(q=>!q.disabled).map(q=>[q.main,q.n]),[['All-in',187]])
  const tiny=sizes({at:0,afterCall:4,lo:1,hi:10})
  assert.deepEqual(tiny.filter(q=>!q.disabled).map(q=>[q.n,q.all]),[[10,true]])
})

test('QS04 原始值、舍入值分别碰上限时都不会直接全下，也不把未达上限的报价钳到全下',()=>{
  for(const [hi,main,flag,n] of [
    [5000,'All-in','all',5000],       // 原始 5225 越界
    [5225,'All-in','all',5225],       // 原始值恰到上限，舍入会降到 5000
    [6351,'All-in','all',6351],       // 原始 6316.67 合法，舍入会越界
    [6500,'2/3','confirmAll',6500],   // 舍入恰好等于上限
    [6501,'2/3',null,6500]            // 留一筹码仍是普通加注
  ]) {
    const q=sizes({at:1950,afterCall:6550,lo:3900,hi})
    const pick=q[hi<=5225?1:2]
    assert.equal(pick.main,main)
    assert.equal(pick.n,n)
    assert.ok(flag?pick[flag]:!pick.all&&!pick.confirmAll)
    assert.equal(q.filter(i=>i.all).length,1)
  }
})

test('QS05 没有合法加注区间或筹码输入错误时不给快捷档',()=>{
  const valid={at:200,afterCall:900,lo:400,hi:560}
  for(const input of [null,undefined,{},...[
    {at:-1},{afterCall:0},{lo:200},{hi:399},{hi:null},{at:1.2},{lo:'400'},
    {afterCall:NaN},{hi:Infinity},{afterCall:Number.MAX_SAFE_INTEGER}
  ].map(patch=>({...valid,...patch}))])assert.deepEqual(sizes(input),[])
})

test('QS06 相邻档重复、最小加注和非整格上限下，所有可执行金额仍合法',()=>{
  for(const at of [0,49,100,201,1577])for(const afterCall of [at+1,at+45,at+200,at+4659,at+15000])
    for(const lo of [at+1,at+50,at+101])for(const hi of [lo,lo+1,lo+19,lo+1000,lo+9001]) {
      const q=sizes({at,afterCall,lo,hi})
      assert.equal(q.length,5)
      assert.ok(q.filter(p=>p.all).length<=1)
      const regular=new Set()
      for(const p of q) {
        assert.ok(Number.isSafeInteger(p.n)&&p.n>0)
        if(p.disabled)continue
        assert.ok(p.n>=lo&&p.n<=hi)
        assert.equal(!!(p.all||p.confirmAll),p.n===hi)
        if(!p.all) {
          assert.ok(!regular.has(p.n))
          regular.add(p.n)
        }
      }
    }
})

test('QS07 旧池 5.02 BB 报半池 2.5 BB，手输只接受等价的整分',()=>{
  const {raiseMenu,parseAmount}=require('../miniprogram/poker/view')
  const room={edition:3,me:0,options:{toCall:0,minRaiseTo:100,maxRaiseTo:9749},
    hand:{pot:502,street:1,streetBets:[0,0]}}
  for(const [mode,label,input] of [[false,'5','5.02'],[true,'2.5','2.51']]){
    const {quick,value}=raiseMenu(room,mode)
    assert.deepEqual([quick[1].main,quick[1].text,quick[1].n,value],['1/2',label,250,250])
    assert.equal(parseAmount(input,mode),null)
    assert.equal(parseAmount(label,mode),250)
  }
})
