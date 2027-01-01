const {createTableTimeline}=require('./motion')

// One short local clip at a time. Keep the platform's mute behaviour and leave
// global audio settings, the Mahjong table and other apps alone.
function createTableSound(wx) {
  const timeline=createTableTimeline()
  let enabled=true, paused=false, destroyed=false
  let generation=0, current=null, timer, running=false

  function release() {
    const clip=current
    current=null
    if(!clip)return
    clearTimeout(clip.timer)
    try {clip.audio?.stop?.()} catch(_) {}
    try {clip.audio?.destroy()} catch(_) {}
  }
  function clear() {
    generation++
    running=false
    clearTimeout(timer)
    release()
  }
  function play(name) {
    release()
    const clip=current={}
    const finish=()=>{if(current===clip)release()}
    try {
      const audio=clip.audio=wx.createInnerAudioContext()
      audio.onEnded(finish)
      audio.onError(finish)
      audio.onStop?.(finish)
      clip.timer=setTimeout(finish,1500)
      audio.src='/poker/sfx/'+name+'.mp3'
      if(current===clip)audio.play()
    } catch(_) {finish()}
  }
  // Anchor the cues to the render, not the duration or decoder callbacks of
  // previous MP3s. Skip missed beats if the device was busy.
  function score(sounds) {
    const id=generation
    return ()=>{
      const origin=Date.now()
      let i=0
      function beat() {
        if(id!==generation || !enabled&&!running || destroyed || paused || i>=sounds.length)return
        const elapsed=Date.now()-origin
        while(i+1<sounds.length && sounds[i+1].at<=elapsed)i++
        const cue=sounds[i++]
        if(enabled)play(cue.name)
        if(i===sounds.length)running=false
        if(i<sounds.length && id===generation)
          timer=setTimeout(beat,Math.max(0,origin+sounds[i].at-Date.now()))
      }
      beat()
    }
  }
  function update(room,render,dealt,fastFold) {
    if(destroyed)return
    paused=false
    const plan=timeline.advance(room,dealt,fastFold)
    if(!plan) {
      render?.()
      return
    }
    clear()
    running=!!plan.motion?.runout
    const start=score(plan.sounds)
    if(render)render(plan.motion,start)
    else start()
    return plan.motion
  }
  return {
    setEnabled(value) {
      enabled=value===true
      // A long runout may span a mute and unmute. Keep its clock advancing
      // silently, with no audio contexts and no replay of a missed street.
      if(!enabled) {
        if(running)release()
        else clear()
      }
    },
    update,
    preview() {
      if(!enabled || paused || destroyed)return
      clear()
      play('turn')
    },
    pause() {paused=true; timeline.reset(); clear()},
    destroy() {destroyed=true; timeline.reset(); clear()}
  }
}
module.exports={createTableSound}
