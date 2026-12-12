import test from 'node:test'
import assert from 'node:assert/strict'
import stage from '../miniprogram/mahjong/pages/table/kokushi-stage.js'

test('国士动画同一手牌只响一次，快速摇骰、多人胡牌和离桌会取消旧演出',t=>{
  const clips=[],queries=[]
  globalThis.wx={
    createInnerAudioContext(){
      const audio={play(){clips.push(this)},destroy(){this.stopped=true},onEnded(f){this.end=f},onError(){}}
      return audio
    },
    createSelectorQuery(){return {in(){return this},select(){return this},fields(){},exec(fn){queries.push(fn)}}}
  }
  t.after(()=>delete globalThis.wx)
  const page={active:true,data:{sound:true,effectsVolume:35},g:{round:1,kokushiRoll:{seat:0,dice:null}}}
  stage.sync(page)
  stage.sync(page)
  assert.equal(clips.length,1)
  assert.equal(clips[0].volume,.35)
  assert.match(clips[0].src,/summon/)
  page.g.kokushiRoll.dice=[1,6]
  stage.sync(page)
  assert.equal(clips[0].stopped,true)
  assert.match(clips[1].src,/count/)
  clips[0].end()
  assert.equal(page.kokushiAudio,clips[1])
  queries[0]([{get node(){throw Error('旧画布不应启动')}}])
  page.g.kokushiRoll={seat:2,dice:null}
  stage.sync(page)
  assert.equal(clips[1].stopped,true)
  assert.equal(clips.length,3)
  stage.stop(page)
  assert.equal(clips[2].stopped,true)
  assert.equal(page.kokushiRun,null)
  stage.sync(page)
  assert.equal(clips.length,3)
  page.g.kokushiRoll.dice=[4,4]
  page.data.sound=false
  stage.sync(page)
  assert.equal(clips.length,3)
  page.g.kokushiRoll=null
  stage.sync(page)
  assert.equal(page.kokushiRun,null)
})
