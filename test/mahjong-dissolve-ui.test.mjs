import test from 'node:test'
import assert from 'node:assert/strict'
import {mounted} from './wechat-page.mjs'
import {idle,localTable} from './local-room.mjs'

async function setup(t) {
  const h=await localTable(t)
  const clients=Array.from({length:4},()=>h.device())
  await Promise.all(clients.map(c=>c.boot()))
  const call=(i,a,b)=>clients[i].page.call(a,b)
  const {room:{number,id}}=await call(0,'mjcreate')
  for (const i of [1,2,3])await call(i,'mjjoin',{number})
  const pages=clients.map((c,i)=>{
    const notices=[],nav=[],calls=[]
    const api={call:(a,b)=>{calls.push(a);return call(i,a,b)}}
    const ui=mounted('table',api,{showToast:o=>notices.push(o.title),navigateBack:()=>nav.push(1),reLaunch:()=>nav.push(1)})
    const p=ui.page
    p.onLoad({id})
    p.setData({sound:false})
    p.active=true
    p.schedule=()=>{}
    t.after(()=>p.onHide())
    return {...ui,p,notices,nav,calls}
  })
  for(const {p} of pages)await p.refresh()
  return {h,clients,call,pages,id}
}

test('四席共用相同申请入口，发起前可取消，进度通过同版同步，拒绝或撤回不离桌',async t=>{
  const {h,pages}=await setup(t)
  for(const {p,use,find,draw} of pages) {
    await use('toggleMenu')
    assert.ok(find(draw(),'bindtap','requestDissolve'))
    assert.equal(find(draw(),'bindtap','dissolveRoom'),undefined)
    await use('requestDissolve')
    assert.match(p.data.choiceCard.content,/3 分钟/)
    await use('closeChoice')
    await use('toggleMenu')
  }
  const a=pages[1],b=pages[0]
  const ask=async()=>{await a.use('toggleMenu');await a.use('requestDissolve');await a.use('submitChoice')}
  await ask()
  assert.equal(a.p.data.dissolveConsent.agreed,1)
  assert.equal(a.p.data.dissolveClock,'3:00')
  assert.equal(a.p.data.sheet,'')
  h.advance(91000)
  await idle(b.p)
  await b.p.refresh()
  assert.equal(b.p.data.dissolveClock,'1:29')
  const old=b.p.data.dissolveConsent
  await b.use('voteDissolve',{match:{'data-decision':'reject'}})
  await idle(a.p)
  await a.p.refresh()
  assert.ok(!a.p.data.dissolveConsent.proposal)
  assert.ok(a.notices.some(m=>/拒绝/.test(m)))
  b.p.updateDissolve(old)
  assert.ok(!b.p.data.dissolveConsent.proposal)
  await ask()
  await idle(b.p)
  await b.p.refresh()
  b.p.voteDissolve({currentTarget:{dataset:{proposal:old.proposal,decision:'agree'}}})
  assert.equal(b.calls.filter(x=>x==='mjdissolvevote').length,1)
  await a.use('voteDissolve',{match:{'data-decision':'reject'}})
  assert.ok(!a.p.data.dissolveConsent.proposal)
  for (const page of pages)assert.equal(page.nav.length,0)
})

test('最后一票丢回复、在线长轮询和四端重连都只回大厅一次，提示房间已解散',async t=>{
  const {clients,pages}=await setup(t)
  await pages[0].use('toggleMenu')
  await pages[0].use('requestDissolve')
  await pages[0].use('submitChoice')
  for(const i of [1,2,3]){
    const ui=pages[i]
    await idle(ui.p)
    await ui.p.refresh()
    if(i===3)clients[i].faults.push({action:'mjdissolvevote',phase:'after'})
    await ui.use('voteDissolve',{match:{'data-decision':'agree'}})
  }
  for(const ui of pages){
    await idle(ui.p)
    await ui.p.refresh()
    assert.deepEqual(ui.nav,[1])
    assert.deepEqual(ui.notices,['房间已解散'])
    assert.equal(ui.calls.filter(a=>a==='mjdissolvevote').length,ui===pages[0]?0:1)
  }
})
