import test from 'node:test'
import assert from 'node:assert/strict'
import {event,localTable} from './local-room.mjs'

test('名单、记分、补记和流水沿用账单的同名座号，转为观战不改变其他人的标号',async t=>{
  const table=await localTable(t)
  const [host,second,third,last]=await table.four()
  const players=[host,second,third,last]
  const names=['测试牌友','青竹','青竹','春风吹过麻将馆']
  const labels=['测试牌友','2·青竹','3·青竹','春风吹过麻将馆']
  for(const [i,d] of players.entries())await d.page.call('rename',{name:names[i]})
  const id=d=>d.page.profile.id
  await last.pay(id(second),'12345.67')
  await third.pay(id(host),'36.5')
  for(const d of players){
    await d.page.refresh()
    const {seats,bill}=d.page.data.room
    assert.deepEqual(Array.from(seats,s=>s.name),names)
    assert.deepEqual(Array.from(bill.rows,s=>s.name),labels)
    assert.deepEqual(Array.from(seats,s=>s.displayName),labels)
    assert.deepEqual(Array.from(seats,s=>s.score),['+36.5','+12345.67','-36.5','-12345.67'])
  }
  const page=host.page
  const hand=page.data.room.hands[0]
  const first=hand.summaries.find(s=>s.id===id(second))
  assert.equal(first.name,labels[1])
  assert.deepEqual([first.lines[0].from,first.lines[0].to,first.lines[0].score],[names[3],labels[1],'12345.67'])
  assert.equal(hand.summaries.find(s=>s.id===id(host)).lines[0].from,labels[2])
  page.showHandMenu(hand.id,first.lines[0].id)
  assert.match(page.data.correction.label,/春风吹过麻将馆 → 2·青竹 12345\.67 分/)
  page.openAddition()
  page.score(event({id:id(second)}))
  assert.deepEqual([page.data.selected,page.data.scorePlayer.displayName,page.data.scoreHand.id],[id(second),labels[1],hand.id])
  page.closeSheet()
  page.offerSpectator(event({id:id(second)}))
  assert.equal(page.data.spectateName,labels[1])
  await page.confirmSpectator()
  assert.deepEqual(Array.from(page.data.room.seats,s=>s.displayName),[labels[0],labels[2],labels[3]])
  assert.equal(page.data.room.hands[0].summaries.find(s=>s.id===id(second)).name,labels[1])
  page.score(event({id:id(second)}))
  assert.equal(page.data.sheet,'')
  page.score(event({id:id(third)}))
  assert.deepEqual([page.data.selected,page.data.scorePlayer.displayName],[id(third),labels[2]])
  await third.page.call('rename',{name:'青松'})
  await page.refresh()
  assert.deepEqual([page.data.selected,page.data.scorePlayer.displayName],[id(third),'青松'])
})
