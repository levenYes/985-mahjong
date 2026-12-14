import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {compiler,mini,mounted} from './wechat-page.mjs'

const skip=!existsSync(compiler)
const url='/mahjong/pages/promise/promise'
test('公平承诺在大厅直接可读，加载中、已选房号和有未完牌局时都保留入口',{skip},()=>{
  const app=JSON.parse(readFileSync(new URL('app.json',mini),'utf8'))
  const pack=app.subPackages.find(p=>p.root==='mahjong')
  assert.ok(pack.pages.includes('pages/promise/promise'))
  const lobby=mounted('lobby',{}, {})
  for(const state of [{},{loaded:true,number:'3'},{room:{number:'3',id:'active'}}]){
    lobby.page.setData(state)
    const view=lobby.draw()
    assert.ok(lobby.find(view,'url',url))
    assert.ok(lobby.find(view,'bindtap','recentProofs'))
    assert.ok(lobby.find(view,'bindtap','history'))
  }
})

test('给牌友的承诺可返回大厅或直接转到本机验牌，不要求登录、同意或提交数据',{skip},()=>{
  const page=mounted('promise',{}, {})
  const view=page.draw()
  assert.ok(page.find(view,'openType','navigateBack'))
  assert.ok(page.find(view,'url','/mahjong/pages/proofs/proofs',{'openType':'redirect'}))
  const content=JSON.stringify(view)
  for(const phrase of ['朋友','赚钱','操控牌局的后台','服务器','暗牌','乐趣','工程师','时间','不划算','成了朋友','一起进步','还愿意凑一桌']) assert.ok(content.includes(phrase),phrase)
})
