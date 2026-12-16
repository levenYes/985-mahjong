const {usage}=require('../../../usage')
const {chapters,rack} = require('./scenes')
const {validExchange,sorted} = require('../../engine/table')
const {tileLabel,isTileId} = require('../../engine/tiles')
const course = chapters()
const progressKey = '985-learn-v1'

function read(key) {
  try { return wx.getStorageSync(key) } catch (_) {}
}
function save(key,value) {
  try { wx.setStorageSync(key,value) } catch (_) {}
}

Page({
  data:{scene:null,finish:null,total:course.length,chapter:0,step:0,completed:0,chapters:[]},
  onLoad() {
    usage.feature('learn')
    const saved=read(progressKey)
    this.done=new Set(Array.isArray(saved)?saved.filter(i=>Number.isInteger(i) && course[i]):[])
    this.setData({sound:read('985-learn-sound')!==false && read('practice-sound')!==false})
    this.catalog()
  },
  catalog() {
    this.stopAudio()
    const chapters=course.map(({title,intro,steps},i)=>({
      title,intro,count:steps.length,done:this.done.has(i)
    }))
    this.setData({scene:null,finish:null,correct:false,chapters,completed:chapters.filter(c=>c.done).length})
  },
  openChapter(e) {
    this.skipped=0
    this.show(Number(e.currentTarget.dataset.index),0)
  },
  show(chapter,step) {
    this.stopAudio()
    const lesson=course[chapter], scene=lesson.steps[step]
    if (scene.overview && !this.data.families) {
      this.setData({families:require('../hands/examples').overview()})
    }
    const focus=scene.focus?rack(scene.focus).map(c=>c.tile):[]
    const hand=rack(scene.tiles).map(c=>({...c,focus:focus.includes(c.tile)}))
    this.setData({chapter,step,scene,hand,title:lesson.title,count:lesson.steps.length,
      picked:[],received:[],example:'',correct:false,wrong:-1,feedback:'',showHint:false,
      last:step===lesson.steps.length-1,finish:null})
  },
  retry() {
    this.show(this.data.chapter,this.data.step)
  },
  hint() { this.setData({showHint:!this.data.showHint}) },
  pick(e) {
    if (!this.data.scene?.swap || this.data.correct) return
    const index=Number(e.currentTarget.dataset.index)
    const picked=this.data.picked.slice()
    if (picked.includes(index)) picked.splice(picked.indexOf(index),1)
    else if (picked.length<3) picked.push(index)
    else return this.setData({feedback:'先点一下已选的牌放回，再选另一张。'})
    this.setData({picked,feedback:'',hand:this.data.hand.map(c=>({...c,picked:picked.includes(c.key)}))})
  },
  confirmSwap() {
    const {hand,picked,correct,scene}=this.data
    if (correct || !scene?.swap || picked.length!==3) return
    if (!validExchange(picked.map(i=>hand[i].tile))) {
      return this.setData({feedback:'这三张不能换。试试二、四、六万，或选三张字牌。'})
    }
    const received=rack('123p')
    const kept=hand.filter(c=>!c.picked)
    const tiles=sorted(kept.concat(received).map(c=>c.tile))
    this.setData({received,hand:tiles.map((tile,key)=>({
      key,tile,label:tileLabel(tile),focus:received.some(c=>c.tile===tile)
    }))})
    this.solved()
  },
  answer(e) {
    const {scene,correct}=this.data
    if (!scene || scene.swap || correct || this.data.finish) return
    const index=Number(e.currentTarget.dataset.index)
    if (scene.waitExample) {
      const good=index===scene.answer
      const hand=rack(good?'123m 123p 123s 567m 55p':'123m 123p 234s 567m 55p')
      this.setData({hand:hand.map(c=>({...c,focus:good && c.key<9})),example:good?'一索组成三色同顺':'四索只能组成二三四索'})
    }
    if (index===scene.answer) return this.solved()
    this.setData({wrong:index,feedback:scene.explain})
    const tile=scene.choiceTiles?.[index]
    if (tile) this.play(tile)
  },
  solved() {
    const {scene,last}=this.data
    const answer={correct:true,wrong:-1,showHint:false,feedback:scene.explain}
    if (last) this.finishChapter(answer)
    else this.setData(answer)
    this.play(scene.voice)
  },
  finishChapter(answer) {
    const {chapter}=this.data
    if (!this.skipped) {
      this.done.add(chapter)
      save(progressKey,Array.from(this.done))
    }
    const progress=course.map((_,i)=>this.done.has(i))
    let next=progress.findIndex((done,i)=>i>chapter && !done)
    if (next<0) next=progress.findIndex((done,i)=>i!==chapter && !done)
    this.setData({...answer,completed:this.done.size,finish:{
      skipped:this.skipped,progress,next,nextTitle:course[next]?.title || ''
    }})
  },
  continueCourse() {
    const next=this.data.finish?.next
    if (next===undefined || next<0) return
    this.skipped=0
    this.show(next,0)
  },
  next() {
    const {correct,chapter,step,last}=this.data
    if (correct && !last) this.show(chapter,step+1)
  },
  skip() {
    const {chapter,step,last,scene,finish,correct}=this.data
    if (!scene || finish || correct) return
    this.skipped++
    if (last) this.finishChapter({feedback:scene.explain,wrong:-1,showHint:false})
    else this.show(chapter,step+1)
  },
  toggleSound() {
    const sound=!this.data.sound
    this.setData({sound})
    save('985-learn-sound',sound)
    if (!sound) this.stopAudio()
    else if (this.data.correct) this.play(this.data.scene.voice)
  },
  async play(code) {
    this.stopAudio()
    if (!this.data.sound || !code || !wx.createInnerAudioContext) return
    const turn=this.audioTurn
    let folder='/mahjong/assets/voice/serena/'
    if (['winds','dragons','nine'].includes(code)) folder='/mahjong/assets/meld-warnings/'
    else if (isTileId(code) || code.includes('-') || code==='straight') {
      if (!require.async) return
      try { await require.async('../../../table-audio/ready.js') } catch (_) { return }
      if (this.audioTurn!==turn) return
      folder=isTileId(code) ? '/table-audio/tile-voice/serena/' : '/table-audio/win-voice/serena/'
    }
    this.audio=wx.createInnerAudioContext()
    this.audio.src=folder+code+'.mp3'
    this.audio.play()
  },
  stopAudio() {
    this.audioTurn=(this.audioTurn || 0)+1
    this.audio?.destroy()
    this.audio=null
  },
  onHide() { this.stopAudio() },
  onUnload() { this.stopAudio() },
})
