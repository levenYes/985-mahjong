import assert from 'node:assert/strict'
import test from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {localTable} from './local-room.mjs'

const profileKey='score985-cloud-profile-v1'
async function legacy(table) {
  const d=table.device()
  await d.boot()
  const profile={...d.page.profile,name:'原牌友'}
  const {data:room}=await table.post('create',{key:randomUUID()},profile.token)
  await table.post('transfer',{code:room.code,key:randomUUID(),to:'tea',amount:'222'},profile.token)
  await table.post('end',{code:room.code},profile.token)
  // Reconstruct an unbound pre-WeChat ledger in the isolated database.
  const db=new DatabaseSync(table.file)
  try {
    db.prepare('DELETE FROM wechat_sessions WHERE person=?').run(profile.id)
    db.prepare('DELETE FROM wechat_accounts WHERE person=?').run(profile.id)
    db.prepare('UPDATE people SET name=?,token=? WHERE id=?').run(profile.name,profile.token,profile.id)
  } finally {db.close()}
  return {profile,room}
}
test('旧体验版玩家首次绑定后保留昵称、座位与战绩；同一微信换机并发登录、重启和清缓存恢复',async t=>{
  const table=await localTable(t)
  const {profile,room}=await legacy(table)
  const first=table.device(new Map([[profileKey,profile]]),'甲的微信')
  first.fail('login','after')
  await first.boot()
  assert.ok(first.page.data.error)
  assert.equal(first.storage.get(profileKey).token,profile.token)
  await first.boot()
  assert.equal(first.page.profile.id,profile.id)
  assert.equal(first.page.profile.name,'原牌友')
  assert.notEqual(first.page.profile.token,profile.token)
  const other=table.device(new Map(),'甲的微信'),third=table.device(new Map(),'甲的微信')
  await Promise.all([other.boot(),third.boot()])
  for(const d of [first,other,third]){
    assert.equal(d.page.profile.id,profile.id)
    assert.equal(d.page.data.history[0].code,room.code)
    assert.equal(d.page.data.history[0].points,0)
    assert.deepEqual(Object.keys(d.page.profile).sort(),['id','name','token'])
  }
  assert.equal(new Set([first,other,third].map(d=>d.page.profile.token)).size,3)
  await table.restart()
  await first.boot()
  assert.equal((await first.page.call('history')).list.length,1)
  assert.equal((await table.post('history',{},profile.token)).status,401)
})
test('不同微信使用同一份设备缓存也不能继承已绑定的玩家；旧设备待处理记录按身份隔离',async t=>{
  const table=await localTable(t), storage=new Map()
  const first=table.device(storage,'甲'), second=table.device(storage,'乙')
  await first.boot();await first.page.create()
  const original=first.page.data.room.code
  await second.boot()
  assert.notEqual(first.page.profile.id,second.page.profile.id)
  assert.equal(second.page.data.room,null)
  assert.equal((await table.post('state',{code:original},second.page.profile.token)).status,403)
  await table.device(storage,'甲').boot()
  assert.equal(storage.get('score985-cloud-code-v1'),original)
})
test('两个有记录的身份相遇时须明确选择，取消不动原账，切换也不合并两份流水',async t=>{
  const table=await localTable(t), bound=table.device(new Map(),'甲')
  await bound.boot()
  await bound.page.create()
  const {profile}=await legacy(table)
  const old=table.device(new Map([[profileKey,profile]]),'甲')
  old.confirm=false
  await old.boot()
  assert.match(old.page.data.error,/独立/)
  assert.equal(old.storage.get(profileKey).id,profile.id)
  old.confirm=true
  await old.boot()
  assert.equal(old.page.profile.id,bound.page.profile.id)
  assert.equal(old.page.data.history.length,0)
  assert.equal((await table.post('history',{},profile.token)).status,401)
  const recovered=table.device(new Map([[profileKey,profile]]),'乙')
  await recovered.boot()
  assert.equal(recovered.page.data.history[0].points,0)
})
test('登录必须用微信临时凭证；异常不会降级建客号；会话过期后同一微信可恢复',async t=>{
  const table=await localTable(t)
  assert.equal((await table.post('login',{openid:'未经微信验证'})).status,400)
  assert.equal((await table.post('login',{code:'未签发的测试码'})).status,400)
  const d=table.device()
  await d.boot();const id=d.page.profile.id, token=d.page.profile.token
  table.advance(31*24*60*60_000)
  assert.equal((await table.post('history',{},token)).status,401)
  await d.page.call('history')
  assert.equal(d.page.profile.id,id)
  assert.notEqual(d.page.profile.token,token)
})

test('微信先在空设备登录，再从有旧战绩的手机绑定时保留旧玩家',async t=>{
  const table=await localTable(t)
  const empty=table.device(new Map(),'同一个微信')
  await empty.boot()
  const oldSession=empty.page.profile.token
  const {profile,room}=await legacy(table)
  const phone=table.device(new Map([[profileKey,profile]]),'同一个微信')
  phone.confirm=false
  await phone.boot()
  assert.equal(phone.page.profile.id,profile.id)
  assert.equal(phone.page.data.history[0].code,room.code)
  assert.equal((await table.post('history',{},oldSession)).status,401)
  const reopened=table.device(empty.storage,'同一个微信')
  await reopened.boot()
  assert.equal(reopened.page.profile.id,profile.id)
})

test('个人信息仅本人可写，跨设备读取，并同步给同桌及保留回放头像',async t=>{
  const table=await localTable(t), a=table.device(), b=table.device()
  await a.boot();await b.boot()
  const call=(client,action,body={})=>table.post(action,body,client.page.profile.token)
  const profile={name:'一筒',gender:'female',avatar:'p2'}
  assert.equal((await table.post('saveprofile',profile)).status,401)
  const {data:{room}}=await call(a,'mjcreate')
  await call(b,'mjjoin',{number:room.number})
  await call(a,'mjready',{id:room.id})
  const {data:{room:ready}}=await call(b,'mjready',{id:room.id})
  await call(a,'mjstart',{id:room.id,version:ready.version})
  assert.deepEqual((await call(a,'saveprofile',profile)).data,profile)
  const {data:{room:seen}}=await call(b,'mjcurrent')
  assert.equal(seen.seats[0].name,'一筒');assert.equal(seen.game.players[3].avatar,'p2')
  assert.equal(seen.seats[0].gender,undefined)
  assert.equal((await call(a,'saveprofile',{...profile,photo:'12'})).status,400)
  assert.equal((await call(a,'saveprofile',{...profile,avatar:'https://example.org/1.jpg'})).status,400)
  assert.equal((await call(a,'saveprofile',{...profile,gender:'x'})).status,400)
  assert.equal((await call(b,'myprofile')).data.gender,'private')
  await table.restart()
  assert.deepEqual((await call(a,'myprofile')).data,profile)
})
