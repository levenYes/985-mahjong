// One short local clip at a time. Keep the platform's mute behaviour and leave
// global audio settings, the Mahjong table and other apps alone.
function createTableSound(wx) {
  let enabled=true, paused=false, destroyed=false
  let previous, current=null, queue=[]

  function release() {
    const clip=current
    current=null
    if(!clip)return
    clearTimeout(clip.timer)
    try {clip.audio?.stop?.()} catch(_) {}
    try {clip.audio?.destroy()} catch(_) {}
  }
  function clear() {
    queue=[]
    release()
  }
  function playNext() {
    if(current || !queue.length || paused || destroyed || !enabled)return
    const clip=current={name:queue.shift()}
    const finish=()=>{
      if(current!==clip)return
      release()
      playNext()
    }
    try {
      const audio=clip.audio=wx.createInnerAudioContext()
      audio.onEnded(finish)
      audio.onError(finish)
      audio.onStop?.(finish)
      // On decoder timeout, skip directly to the latest cue (turn or pot
      // when applicable). Never drain a backlog of stale moves.
      clip.timer=setTimeout(()=>{
        if(current!==clip)return
        queue=queue.slice(-1)
        finish()
      },1500)
      audio.src='/poker/sfx/'+clip.name+'.mp3'
      if(current===clip)audio.play()
    } catch(_) {finish()}
  }
  function update(room) {
    if(destroyed)return
    const prev=previous
    const same=room && prev && room.id===prev.id && room.me===prev.me
    const hand=room?.hand
    const count=hand?.history.length || 0, board=hand?.board.length || 0
    const done=!!hand?.result
    const turn=!!hand && !done && hand.actor===room.me
    // An initial read can contain a whole hand. From an empty lobby (null),
    // only a first hand with just the blinds is a fresh deal on this device.
    const inProgress=prev===null && hand && (room.number>1 || count>2 || done)
    const restored=paused || prev===undefined || (prev && !same) || inProgress
    paused=false
    if(!restored && same && room.version<=prev.version)return
    previous=room && {id:room.id,me:room.me,version:room.version,number:room.number,
      dealt:!!hand,count,board,turn,done}
    if(!hand || !enabled)return clear()
    if(restored) {
      clear()
      if(turn)queue.push('turn')
      return playNext()
    }

    const fresh=!prev?.dealt || prev.number!==room.number
    if(!fresh && count===prev.count && board===prev.board && done===prev.done && turn===prev.turn)return
    if(fresh || done)clear()
    else {
      // Do not tell the player to act after the move has already landed.
      queue=queue.filter(name=>name!=='turn')
      if(current?.name==='turn')release()
    }
    if(fresh)queue.push('deal')
    let reveal=!fresh && board>prev.board
    // Polls can span multiple moves. On settlement, only the closing action
    // is still timely. A runout shown all at once needs just one card cue.
    const start=Math.max(fresh?0:prev.count,count-(done?1:3))
    for(const move of hand.history.slice(start)) {
      if(reveal && move.street===hand.street) {
        queue.push('deal')
        reveal=false
      }
      if(move.action==='call' || move.action==='raise')queue.push(move.allIn?'allin':move.action)
      else if(move.action==='check' || move.action==='fold')queue.push(move.action)
    }
    if(reveal)queue.push('deal')
    queue=queue.slice(-4)
    if(done)queue.push('win')
    else if(turn)queue.push('turn')
    playNext()
  }

  return {
    setEnabled(value) {
      enabled=value===true
      if(!enabled)clear()
    },
    update,
    preview() {
      if(!enabled || paused || destroyed)return
      clear()
      queue.push('turn')
      playNext()
    },
    pause() {paused=true; clear()},
    destroy() {destroyed=true; previous=undefined; clear()}
  }
}
module.exports={createTableSound}
