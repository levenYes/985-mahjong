import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {join,dirname} from 'node:path'
import {randomUUID} from 'node:crypto'
import {localTable} from './local-room.mjs'

test('Poker 与麻将同一个微信登录，牌桌、房号、重连互不占用',async t=>{
  const table=await localTable(t)
  const a=table.device(), b=table.device()
  await Promise.all([a.boot(),b.boot()])
  const p=(d,body)=>d.page.call('poker',body)
  const state={op:'state'}
  assert.equal((await table.post('poker',state)).status,401)
  const empty=await table.post('poker',state,a.page.profile.token)
  assert.equal(empty.status,200,'已登录的微信用户能读取 Poker 当前桌')
  assert.equal(empty.data.room,null)
  const before=await a.page.call('mjcurrent')
  const {room}=await p(a,{op:'create',mode:'friends',key:randomUUID()})
  const joined=await p(b,{op:'join',code:room.code,invite:room.id,key:randomUUID()})
  assert.equal(joined.room.players.length,2)
  assert.equal((await p(a,state)).room.id,room.id)
  assert.deepEqual((await a.page.call('mjcurrent')).room,before.room)
  assert.equal((await table.post('poker',state,'invalid')).status,401)
  await table.restart()
  assert.equal((await p(b,state)).room.id,room.id)
})

test('独立扑克服务复用有效会话，拒绝伪造身份、跨站和大请求，姓名仅取自登录资料',async t=>{
  const {pokerServer}=await import('../server/poker/http.mjs')
  const table=await localTable(t)
  const d=table.device()
  await d.boot()
  const server=pokerServer({identity:table.file,filename:join(dirname(table.file),'private.sqlite'),now:()=>Date.UTC(2026,0,1,10)})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const request=async(body,token,extra={},url='poker')=>fetch('http://127.0.0.1:'+server.address().port+'/api/'+url,{
    method:'POST',headers:{'content-type':'application/json','x-demo-session':token||'',...extra},body:JSON.stringify(body)})
  const state={op:'state'}
  const token=d.page.profile.token
  assert.equal((await request(state,'')).status,401)
  assert.equal((await request(state,token,{},'login')).status,404)
  assert.equal((await request(state,token,{origin:'https://other.example'})).status,403)
  assert.equal((await request([],token)).status,400)
  assert.equal((await request({op:'state',msg:'牛'.repeat(2000)},token)).status,413)
  const created=await request({op:'create',mode:'friends',key:randomUUID(),name:'伪造',id:'bad'},token)
  assert.equal(created.status,200)
  const data=await created.json()
  assert.equal(data.room.players[0].name,d.page.profile.name)
  assert.equal(data.room.players[0].bot,false)
  assert.equal(created.headers.get('cache-control'),'no-store')
  assert.ok(!JSON.stringify(data).includes(d.page.profile.id))
  assert.ok(!JSON.stringify(data).includes(token))
  assert.equal((await request(state,d.page.profile.id)).status,401)
})
