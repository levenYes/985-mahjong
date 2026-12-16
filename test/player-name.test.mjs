import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {existsSync,readFileSync} from 'node:fs'
import vm from 'node:vm'
import {compiler,mini} from './wechat-page.mjs'
import {event,localTable} from './local-room.mjs'

const oldName='很久以前取的长名字😀😀😀😀😀😀😀'
const valid=['一二三四五六七','ABCDEFGHIJKLMN','一二三四五六AB','一二三四五六７','一二三四五六😀','一二三四五六𠀀','一二三四五六ｱｲ']
const invalid=['一二三四五六七八','ABCDEFGHIJKLMNO','一二三四五六ABC','一二三四五六７8','一二三四五六😀A','一二三四五六𠀀A','一二三四五六ｱｲa']
const hint=/7 个汉字.*14 个半角字符/
const profile={avatar:'p1',gender:'private'}
function legacy(t){
  return localTable(t,file=>{
    const db=new DatabaseSync(file)
    db.exec('CREATE TABLE people(id TEXT PRIMARY KEY,token TEXT UNIQUE,name TEXT NOT NULL)')
    db.prepare('INSERT INTO people VALUES(?,?,?)').run('existing','legacy',oldName)
    db.close()
  })
}

test('输入新名字按宽度混算，微信改名和保存资料使用同一上限',async t=>{
  const table=await localTable(t)
  const device=table.device()
  await device.boot()
  const me=device.page.profile
  assert.match(me.name,/^牌友\d{4}$/)
  for(const action of ['rename','saveprofile']){
    for(const name of valid){
      const r=await table.post(action,{...profile,name:'  '+name+'  '},me.token)
      assert.equal(r.status,200,name)
      assert.equal(r.data.name,name)
    }
    for(const name of invalid){
      const r=await table.post(action,{...profile,name},me.token)
      assert.equal(r.status,400,action+' '+name)
      assert.match(r.data.error,hint)
    }
    for(const name of ['   ',123])assert.equal((await table.post(action,{...profile,name},me.token)).status,400)
  }
})

test('旧名超过新上限时首次绑定微信和换机登录都不会改名',async t=>{
  const table=await legacy(t)
  const saved={id:'existing',token:'legacy',name:oldName}
  const cache=new Map([['score985-cloud-profile-v1',saved]])
  for(const storage of [cache,new Map()]){
    const device=table.device(storage,'同一测试用户')
    await device.boot()
    assert.equal(device.page.profile.id,saved.id)
    assert.equal(device.page.data.name,oldName)
  }
})

test('长旧名可保存头像和性别、重启和进房，改名后不能把旧名当特例写回',async t=>{
  const table=await legacy(t)
  const device=table.device(new Map([['score985-cloud-profile-v1',{id:'existing',token:'legacy',name:oldName}]]))
  await device.boot()
  const call=(action,body)=>table.post(action,body,device.page.profile.token)
  assert.equal((await call('myprofile')).data.name,oldName)
  assert.equal((await call('rename',{name:oldName})).status,200)
  const {data:{room}}=await call('mjcreate')
  const saved={name:oldName,gender:'female',avatar:'p2'}
  assert.deepEqual((await call('saveprofile',saved)).data,saved)
  await table.restart()
  assert.deepEqual((await call('myprofile')).data,saved)
  const current=async()=> (await call('mjcurrent')).data.room
  assert.equal((await current()).id,room.id)
  assert.equal((await current()).seats[0].name,oldName)
  const version=(await current()).version
  for(const action of ['saveprofile','rename']){
    assert.equal((await call(action,{...profile,name:invalid[0],originalName:invalid[0]})).status,400)
    assert.deepEqual((await call('myprofile')).data,saved)
    assert.equal((await current()).version,version)
  }
  assert.equal((await call('rename',{name:' 新名字 '})).data.name,'新名字')
  assert.equal((await current()).seats[0].name,'新名字')
  assert.equal((await call('saveprofile',saved)).status,400)
  assert.equal((await call('myprofile')).data.name,'新名字')
})

test('个人资料页编译后能完整保留长旧名，超长新名立即提示，恢复原名仍可单改头像',{skip:!existsSync(compiler)},async()=>{
  const file=new URL('pages/profile/profile.js',mini)
  const template='pages/profile/profile.wxml',ctx={window:{},console}
  vm.runInNewContext(execFileSync(compiler,[template],{cwd:mini,encoding:'utf8'}),ctx)
  const draw=ctx.$gwx(template)
  const sent=[],requests=[]
  const account={
    call:async(action,body)=>{
      requests.push(action)
      if(action==='myprofile') return {...profile,name:oldName}
      assert.equal(action,'saveprofile')
      sent.push(body)
      return body
    },
    applyPersonalProfile(){}
  }
  const wx={showToast(){},navigateBack(){}}
  let page
  vm.runInNewContext(readFileSync(file,'utf8'),{wx,require:createRequire(file),getApp:()=>({account}),Page:x=>{page=x}})
  page.setData=patch=>Object.assign(page.data,patch)
  await page.onLoad()
  assert.deepEqual(requests,['myprofile'])
  function find(node,field,handler){
    if(node?.attr?.[field]===handler) return node.attr
    for(const child of node?.children || []){
      const hit=find(child,field,handler)
      if(hit) return hit
    }
  }
  const ui=()=>JSON.stringify(draw(page.data))
  const saveButton=()=>find(draw(page.data),'bindtap','save')
  const input=find(draw(page.data),'bindinput','nameInput')
  assert.equal(input.value,oldName)
  assert.equal(Number(input.maxlength),-1)
  assert.ok(!saveButton().disabled)
  const type=value=>page.nameInput({detail:{value}})
  assert.ok(ui().includes(oldName))
  assert.match(page.data.nameHint,/原名可保留/)
  assert.match(ui(),hint)
  assert.equal(page.data.nameTooLong,false)
  for(const name of invalid){
    type(name)
    assert.equal(page.data.name,name)
    assert.equal(page.data.nameTooLong,true)
    assert.ok(saveButton().disabled)
    await page.save()
  }
  assert.equal(sent.length,0)
  type(oldName)
  assert.ok(!saveButton().disabled)
  page.preset(event({key:'p3'}))
  await page.save()
  assert.equal(sent[0].name,oldName)
  assert.equal(sent[0].avatar,'p3')
  for(const name of valid){
    type(name)
    assert.equal(page.data.nameTooLong,false)
  }
  await page.save()
  assert.equal(sent[1].name,valid.at(-1))
})
