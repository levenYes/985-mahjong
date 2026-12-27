import test from 'node:test'
import {existsSync,readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import vm from 'node:vm'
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
  assert.equal(clips[1].src,'/table-audio/kokushi-count.mp3')
  assert.ok(existsSync(new URL('../miniprogram'+clips[1].src,import.meta.url)))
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

test('盘龙按时间取帧，入画后才显示题字，切后台、已掷骰和回放不重播',t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000})
  const images=[],frames=[],draws=[],clips=[]
  const canvas={
    createImage(){const image={};images.push(image);return image},
    getContext(){return {setTransform(){},drawImage(...args){draws.push(args)},clearRect(){}}},
    requestAnimationFrame(f){frames.push(f);return frames.length},cancelAnimationFrame(){}
  }
  globalThis.wx={
    createInnerAudioContext(){return {play(){clips.push(this.src)},destroy(){},onEnded(){},onError(){}}},
    createSelectorQuery(){return {in(){return this},select(){return this},fields(){},exec(fn){fn([{node:canvas,width:800,height:304}])}}}
  }
  t.after(()=>delete globalThis.wx)
  const g={round:1,kokushiRoll:{seat:0,dice:null}}
  const page={active:true,data:{sound:true,effectsVolume:60},g,setData(patch){Object.assign(this.data,patch)}}
  assert.equal(stage.flying(page,g),false)
  page.kokushiReady=true
  page.data.kokushiFlying=stage.flying(page,g)
  assert.equal(page.data.kokushiFlying,true)
  stage.sync(page)
  images[0].onload()
  images[1].onload()
  assert.match(clips[0],/dragon-flight/)
  t.mock.timers.tick(496)
  frames.shift()()
  assert.equal(draws.at(-1)[0],images[1])
  assert.equal(draws.at(-1)[2],304)
  assert.equal(stage.flying(page,g),true)
  t.mock.timers.tick(3000)
  assert.equal(page.data.kokushiFlying,false)
  assert.equal(stage.flying(page,g),false)
  stage.stop(page)
  stage.sync(page)
  assert.equal(clips.length,1)
  g.round++
  page.data.kokushiFlying=stage.flying(page,g)
  stage.sync(page)
  const late=images.at(-1)
  g.kokushiRoll.dice=[1,6]
  assert.equal(stage.flying(page,g),false)
  stage.sync(page)
  late.onload?.()
  t.mock.timers.tick(4000)
  assert.match(clips.at(-1),/count/)
  stage.stop(page)
  page.replayRound=1
  g.kokushiRoll.dice=null
  assert.equal(stage.flying(page,g),false)
})

test('首张图迟到也能掷骰，逾时回调不覆盖牌桌',t=>{
  t.mock.timers.enable({apis:['Date','setTimeout']})
  let image
  const canvas={createImage(){return image={}},getContext(){return {setTransform(){}}}}
  globalThis.wx={createSelectorQuery(){return {in(){return this},select(){return this},fields(){},
    exec(fn){fn([{node:canvas,width:800,height:304}])}}}}
  t.after(()=>delete globalThis.wx)
  const page={active:true,kokushiReady:true,data:{kokushiFlying:true,sound:false},
    g:{round:1,kokushiRoll:{seat:0}},setData(patch){Object.assign(this.data,patch)}}
  stage.sync(page)
  t.mock.timers.tick(500)
  image.onload()
  assert.equal(page.data.kokushiFlying,false)
  assert.equal(stage.flying(page,page.g),false)
  stage.stop(page)
})

test('点数声沿用牌桌音频包，迟到、静音、退桌或下载失败都不补播',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1000})
  const file=new URL('../miniprogram/mahjong/pages/table/kokushi-stage.js',import.meta.url)
  const loader=createRequire(file),mod={exports:{}},clips=[]
  let done,failed,requests=0
  loader.async=path=>{
    assert.equal(path,'../../../table-audio/ready.js')
    requests++
    return new Promise((resolve,reject)=>{done=resolve;failed=reject})
  }
  const wx={createInnerAudioContext(){return {play(){clips.push(this.src)},destroy(){},onEnded(){},onError(){}}}}
  vm.runInNewContext(readFileSync(file,'utf8'),{module:mod,require:loader,wx,Date,Math,setTimeout,clearTimeout})
  const page={active:true,data:{sound:true,effectsVolume:50},g:{round:0,kokushiRoll:{seat:0,dice:[1,2]}}}
  const step=()=>{page.g.round++;mod.exports.sync(page);mod.exports.sync(page)}
  step()
  assert.deepEqual(clips,[])
  done()
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(clips,['/table-audio/kokushi-count.mp3'])
  step()
  t.mock.timers.tick(2000)
  done()
  await new Promise(resolve=>setImmediate(resolve))
  step()
  mod.exports.stopSound(page)
  done()
  await new Promise(resolve=>setImmediate(resolve))
  step()
  mod.exports.stop(page)
  done()
  await new Promise(resolve=>setImmediate(resolve))
  step()
  failed(Error('offline'))
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(requests,5)
  assert.equal(clips.length,1)
  page.audioPackReady=true
  step()
  assert.equal(clips.length,2)
  assert.equal(requests,5)
})
