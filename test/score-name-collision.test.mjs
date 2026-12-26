import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'
import {labels,preview,summary} from '../miniprogram/pages/table/expenses.js'
import {refreshTrend} from '../miniprogram/pages/table/score-trend.js'

const nicknames=['2·小满','小满','小满','春风']
const expected=['1·2·小满','2·小满','3·小满','春风']
const names=rows=>Array.from(rows,p=>p.name)
const event=dataset=>({currentTarget:{dataset}})
function fixture() {
  const seats=nicknames.map((name,i)=>({id:'abcd'[i],name,host:i===3,
    points:[-2000,1900,0,0][i],settledPoints:[-1900,1900,0,0][i]}))
  return {code:'sample',handGapMs:120000,serverTime:123,tea:100,seats,
    entries:[{id:'tea1',stamp:2,handId:'h',sender:'b',recipient:'tea',value:100},
      {id:'pay',stamp:1,handId:'h',sender:'a',recipient:'b',value:2000}]}
}

test('昵称与座号拼出的显示名重复时仅给相关玩家加座号，连环重名也能分开',()=>{
  const display=list=>[...labels(list.map((name,id)=>({name,id}))).values()]
  assert.deepEqual(display(nicknames),expected)
  assert.deepEqual(display([...nicknames,'1·2·小满','5·1·2·小满']),[...expected,'5·1·2·小满','6·5·1·2·小满'])
  assert.deepEqual(display(['春风','小满','小满']),['春风','2·小满','3·小满'])
  assert.deepEqual(display(['2·小满','小满','3·小满']),['2·小满','小满','3·小满'])
})

test('账单、垫付人、预览和转账建议区分同名与带座号的昵称，收付仍按原 ID 和金额',()=>{
  const raw=fixture()
  raw.closed=true
  raw.expenses=[{payer:'b',author:'a',value:300,stamp:2,cancelled:3}]
  const before=structuredClone(raw)
  for(const self of raw.seats){
    const bill=summary(raw,raw.seats,self,String)
    assert.deepEqual(names(bill.rows),expected)
    assert.deepEqual(names(bill.payers),expected)
    assert.equal(bill.entries[0].authorName,expected[0])
    assert.equal(bill.entries[0].payerName,expected[1])
    const [route]=bill.transfers
    assert.deepEqual([route.fromId,route.from,route.toId,route.to,route.value],['a',expected[0],'b',expected[1],1900])
  }
  assert.deepEqual(names(preview(raw,'b','5').rows),expected)
  assert.deepEqual(raw,before)
})

test('原分与实结趋势、合计曲线和被吃胡详情沿用同一组座号，仍标记我和我家',()=>{
  const raw=fixture(), page={profile:raw.seats[3]}
  for(const mode of ['raw','settled']){
    const {players}=refreshTrend(page,raw,mode)
    assert.deepEqual(names(players),[...expected.slice(0,3),'我'])
    const [line]=players[0].dealInDetails
    assert.deepEqual([line.fromName,line.winnerName],[expected[0],expected[1]])
  }
  raw.groups=raw.seats.slice(0,3).map((p,i)=>({...p,ids:i===2?['c','d']:[p.id]}))
  const trend=refreshTrend(page,raw,'raw')
  assert.deepEqual(names(trend.players),[expected[0],expected[1],'我家'])
  assert.deepEqual(names(summary(raw,raw.seats,page.profile,String).rows),[expected[0],expected[1],'3·小满＋春风'])
})

test('带座号的昵称与同名牌友记分时，名单、流水和确认使用同一称呼，转为观战不重排', async()=>{
  const file=new URL('../miniprogram/pages/table/table.js',import.meta.url)
  let page,submitted
  runInNewContext(readFileSync(file,'utf8'),{require:createRequire(file),Page:p=>{page=p},
    wx:{getStorageSync(){},setStorageSync(){},setNavigationBarTitle(){}}})
  const raw=fixture()
  page.profile=raw.seats[3]
  page.setData=patch=>Object.assign(page.data,patch)
  page.submitPayment=body=>{submitted=body}
  page.showRoom(raw)
  const roster=()=>Array.from(page.data.room.seats,p=>p.displayName)
  assert.deepEqual(roster(),expected)
  assert.deepEqual(names(page.data.room.seats),nicknames)
  const row=page.data.room.hands[0].summaries[0].lines[0]
  assert.deepEqual([row.from,row.to],[expected[0],expected[1]])
  page.showHandMenu('h','pay')
  assert.equal(page.data.correction.label,'第 1 把 · 1·2·小满 → 2·小满 20 分')
  page.closeSheet()
  for(const [i,id] of ['a','b','c'].entries()){
    page.score(event({id}))
    assert.equal(page.data.scorePlayer.displayName,expected[i])
    page.setData({amount:'8.25'})
    await page.send(event({mode:'give'}))
    assert.deepEqual([submitted.to,submitted.amount],[id,'8.25'])
    page.closeSheet()
  }
  // A third player can change the label of the already selected recipient.
  const renamed=structuredClone(raw)
  renamed.seats[2].name='青竹'
  page.showRoom(renamed)
  page.score(event({id:'a'}))
  assert.equal(page.data.scorePlayer.displayName,'2·小满')
  page.showRoom(raw)
  assert.equal(page.data.scorePlayer.displayName,expected[0])
  assert.equal(page.data.selected,'a')
  page.closeSheet()
  page.openSheet(event({sheet:'expense'}))
  page.choosePayer({detail:{value:1}})
  page.input({...event({field:'amount'}),detail:{value:'5'}})
  assert.equal(page.data.payerName,expected[1])
  assert.deepEqual(names(page.data.preview.rows),expected)
  await page.send(event({mode:'expense'}))
  assert.deepEqual([submitted.mode,submitted.to,submitted.amount],['expense','b','5'])
  page.closeSheet()
  raw.seats[1].spectator=true
  page.showRoom(raw)
  assert.deepEqual(roster(),[expected[0],expected[2],expected[3]])
  assert.equal(page.data.room.bill.rows[1].name,expected[1])
  assert.equal(page.data.room.hands[0].summaries[0].name,expected[1])
})

test('趋势保留本人简称，其他人名为“我”时也不能与带序号的昵称撞名',()=>{
  const raw=fixture()
  raw.seats[0].name='2·我'
  raw.seats[1].name='我'
  const trend=refreshTrend({profile:raw.seats[3]},raw,'raw')
  assert.deepEqual(names(trend.players),['1·2·我','2·我','小满','我'])
  const [line]=trend.players[0].dealInDetails
  assert.deepEqual([line.fromName,line.winnerName],['1·2·我','2·我'])
})
