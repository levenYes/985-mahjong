import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import vm from 'node:vm'
import {mini} from './wechat-page.mjs'
import {event,localTable} from './local-room.mjs'
import portraits from '../miniprogram/profile-avatar.js'

const {sparrows,avatarUrl,avatarList}=portraits
const file=new URL('pages/profile/profile.js',mini)
const profile={name:'小满',gender:'private',avatar:'p1'}
const photo=url=>readFileSync(new URL(url.slice(1),mini),'base64')

test('八款麻雀都能用现有资料接口保存、回读，自动分配避开本人选中的款式',async t=>{
  assert.equal(sparrows?.length,8)
  const table=await localTable(t), user=table.device()
  await user.boot()
  const others=Array.from({length:7},(_,tie)=>({name:profile.name,avatar:'',tie}))
  const urls=new Set(sparrows.map(bird=>bird.url))
  assert.equal(urls.size,8)
  for(const {key,url,label} of sparrows){
    assert.ok(label.trim())
    assert.match(url,/^\/assets\/portraits\/sparro[w1-7]\.jpg$/)
    const saved=await user.page.call('saveprofile',{...profile,avatar:'',photo:photo(url)})
    assert.equal(saved.avatar,key)
    assert.equal((await user.page.call('myprofile')).avatar,key)
    assert.equal(avatarUrl(key),url)
    const assigned=avatarList([{name:profile.name,avatar:key},...others])
    assert.equal(assigned[0],url)
    assert.deepEqual(new Set(assigned),urls)
  }
})

async function openProfile(){
  const sent=[],reads=[]
  const account={
    async call(action,body){
      if(action==='myprofile') return {...profile}
      sent.push({action,body})
      return body
    },
    applyPersonalProfile(){}
  }
  const fs={
    readFile({filePath,encoding,success,fail}){
      reads.push({filePath,encoding})
      if(this.broken) return fail({errMsg:'readFile:fail'})
      success({data:readFileSync(new URL(filePath,mini),encoding)})
    }
  }
  const wx={getFileSystemManager:()=>fs,showToast(){},navigateBack(){}}
  let page
  vm.runInNewContext(readFileSync(file,'utf8'),{wx,require:createRequire(file),getApp:()=>({account}),Page:x=>{page=x}})
  page.setData=patch=>Object.assign(page.data,patch)
  await page.onLoad()
  assert.equal(page.data.preview,avatarUrl('p1'))
  assert.equal(page.data.people,true)
  page.switchPortraits(event({kind:'birds'}))
  assert.equal(page.data.people,false)
  return {page,sent,reads,fs}
}

test('点选麻雀只预览，点保存才提交所选的本地图片',async()=>{
  const {page,reads,sent}=await openProfile()
  await page.pickBird(event({index:2}))
  const {url}=sparrows[2]
  assert.deepEqual(reads,[{filePath:url.slice(1),encoding:'base64'}])
  assert.equal(page.data.preview,url)
  assert.equal(sent.length,0)
  await page.save()
  assert.equal(sent.length,1)
  assert.equal(sent[0].action,'saveprofile')
  assert.equal(sent[0].body.photo,photo(url))
})

test('点选麻雀后改回自动或人物预设，保存时清掉之前选中的图片',async()=>{
  for(const key of ['', 'p2']){
    const {page,sent}=await openProfile()
    await page.pickBird(event({index:2}))
    assert.equal(page.data.preview,sparrows[2].url)
    page.preset(event({key}))
    assert.equal(page.data.preview,avatarUrl(key,null,profile.name))
    await page.save()
    assert.equal(sent.length,1)
    assert.equal(sent[0].action,'saveprofile')
    assert.equal(sent[0].body.avatar,key)
    assert.ok(!('photo' in sent[0].body))
  }
})

test('保存途中重复点击只提交一次，不改头像、名字与性别',async()=>{
  const {page,reads,sent}=await openProfile()
  const pending=page.save()
  assert.equal(page.data.busy,true)
  const again=page.save()
  const pick=page.pickBird(event({index:2}))
  page.switchPortraits(event({kind:'people'}))
  page.preset(event({key:'p2'}))
  page.nameInput({detail:{value:'芒种'}})
  page.selectGender(event({id:'female'}))
  await Promise.all([pending,again,pick])
  assert.equal(sent.length,1)
  assert.equal(reads.length,0)
  assert.equal(page.data.people,false)
  assert.equal(page.data.name,profile.name)
  assert.equal(page.data.gender,profile.gender)
  assert.equal(page.data.preview,avatarUrl('p1'))
})

test('读取失败给出提示，原预览仍在，恢复后可以重选',async()=>{
  const {page,reads,sent,fs}=await openProfile()
  fs.broken=true
  await page.pickBird(event({index:2}))
  assert.equal(reads.length,1)
  assert.ok(page.data.error)
  assert.equal(page.data.busy,false)
  assert.equal(page.data.avatar,'p1')
  assert.equal(page.data.preview,avatarUrl('p1'))
  fs.broken=false
  await page.pickBird(event({index:2}))
  assert.equal(page.data.preview,sparrows[2].url)
  assert.equal(page.data.error,'')
  assert.equal(sent.length,0)
})
