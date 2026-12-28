import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import vm from 'node:vm'
import {event,idle,localTable} from './local-room.mjs'
import {compiler,mini} from './wechat-page.mjs'

const options={skip:existsSync(compiler)?false:'未安装微信开发者工具编译器'}
const id=d=>d.page.profile.id
const text=node=>typeof node==='string'?node:(node.children||[]).map(text).join('')
function find(node,cls,target){
  if(node.attr?.class?.split(/\s+/).includes(cls) && (!target || node.attr['data-id']===target))return node
  for(const child of node.children||[]){
    const match=find(child,cls,target)
    if(match)return match
  }
}

function controls(){
  const template='pages/table/table.wxml',context={window:{},console}
  vm.runInNewContext(execFileSync(compiler,[template],{cwd:mini,encoding:'utf8'}),context)
  const draw=context.$gwx(template)
  const get=(device,cls,target)=>find(draw(device.page.data),cls,target)
  async function press(device,cls,target){
    const {page}=device,button=get(device,cls,target)
    const handler=button?.attr[target?'bindlongpress':'bindtap']
    assert.ok(handler && !button.attr.disabled,cls)
    const dataset=Object.fromEntries(Object.entries(button.attr).filter(([k])=>k.startsWith('data-')).map(([k,v])=>[k.slice(5),v]))
    await page[handler](event(dataset))
    await idle(page)
    assert.ok(!page.data.error,page.data.error)
    return text(button)
  }
  return {get,press}
}

async function takeout(host){
  const page=host.page
  page.showRoom(await page.call('expense',{code:page.data.room.code,key:'takeout-for-the-table',category:'外卖',to:id(host),amount:'100'}))
}

for(const spectate of [false,true]){
  test('零分第五人回首页保留席位，'+(spectate?'房主转观战后四人平摊':'未转观战仍按五人平摊'),options,async t=>{
    const table=await localTable(t),[host,other]=await table.four(),guest=table.device()
    const {get,press}=controls()
    const {code,number}=host.page.data.room
    const bill=()=>Array.from(host.page.data.room.bill.rows,r=>Number(r.final))
    await other.pay(id(host),'40')
    await takeout(host)
    assert.deepEqual(bill(),[115,-65,-25,-25])
    await guest.boot()
    await guest.join(number)
    assert.equal(guest.page.data.room.seats.find(s=>s.isMe).settlementScore,'-20')
    assert.ok(!get(guest,'seatMain',id(host)).attr.bindlongpress)
    const label=await press(guest,'leaveRoom')
    assert.equal(guest.page.data.screen,'room')
    assert.equal(label,'回首页')
    const message=text(get(guest,'modal'))
    assert.match(message,/保留席位/)
    assert.match(message,/预计应付 20 分/)
    assert.match(message,/没记过分.*仍参与本场费用分摊/)
    assert.match(message,/请房主.*长按你的头像.*转为观战者/)
    assert.equal(await press(guest,'stayRoom'),'留在房间')
    assert.equal(guest.page.data.sheet,'')
    assert.equal(guest.page.data.room.code,code)
    await press(guest,'leaveRoom')
    assert.equal(await press(guest,'confirmHome'),'回首页')
    assert.equal(guest.page.data.screen,'home')
    assert.equal(guest.page.data.resume,number)
    await host.page.refresh()
    assert.deepEqual(bill(),[120,-60,-20,-20,-20])
    await press(guest,'resumeRoom')
    assert.equal(guest.page.data.room.code,code)
    assert.equal(guest.page.data.room.spectator,false)
    await press(guest,'leaveRoom')
    if(spectate){
      await press(host,'seatMain',id(guest))
      await press(host,'accent')
      await guest.page.refresh()
      assert.equal(guest.page.data.sheet,'')
      assert.equal(guest.page.data.room.spectator,true)
      assert.deepEqual(bill(),[115,-65,-25,-25])
      assert.equal(await press(guest,'leaveRoom'),'回首页')
    }else await press(guest,'confirmHome')
    assert.equal(guest.page.data.screen,'home')
    await press(host,'endRoom')
    const record=(await guest.page.call('history')).list.find(row=>row.code===code)
    const net=host.page.data.room.bill.transfers.reduce((sum,row)=>sum+(row.toId===id(guest)?row.value:row.fromId===id(guest)?-row.value:0),0)
    assert.equal(record.points,0)
    assert.equal(record.finalPoints,spectate?0:-2000)
    assert.equal(net,record.finalPoints)
    await press(host,'closeBill')
    assert.equal(await press(host,'outline'),'回首页')
    assert.equal(host.page.data.screen,'home')
  })
}

test('房主回首页仍是房主，转观战保留已有输赢，封顶时赢家仍可能承担费用',options,async t=>{
  const table=await localTable(t),[host,loser,winner]=await table.four()
  const {get,press}=controls()
  await loser.pay(id(winner),'1100')
  await takeout(host)
  await press(host,'leaveRoom')
  assert.equal(host.page.data.screen,'room')
  const message=text(get(host,'modal'))
  assert.match(message,/保留席位.*费用分摊.*仍是房主/)
  assert.doesNotMatch(message,/请房主/)
  await press(host,'confirmHome')
  await press(host,'resumeRoom')
  assert.equal(host.page.data.room.host,true)
  await press(host,'seatMain',id(winner))
  const warning=text(get(host,'modal'))
  assert.match(warning,/保留原始分和流水/)
  assert.match(warning,/重新计算全桌费用分摊/)
  assert.match(warning,/不再按人数平摊/)
  assert.equal(host.requests.includes('spectate'),false)
  await press(host,'accent')
  const seat=host.page.lastSnapshot.seats.find(s=>s.id===id(winner))
  assert.equal(seat.spectator,true)
  assert.deepEqual([seat.points,seat.settledPoints,seat.finalPoints],[110000,92000,82000])
})
