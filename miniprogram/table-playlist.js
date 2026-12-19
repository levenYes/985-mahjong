// Keep audio out of the lobby download. Only fetch a pack when its track is requested.
const packs={
  'music-lounge':()=>require.async('./music-lounge/ready.js'),
  'music-strings':()=>require.async('./music-strings/ready.js'),
  'table-music':()=>require.async('./table-music/ready.js'),
  'music-bossa':()=>require.async('./music-bossa/ready.js')
}
const tracks=[
  {title:'Guzheng City',pack:'music-lounge',file:'guzheng'},
  {title:'Easy Lemon',pack:'music-strings',file:'lemon'},
  {title:'Ishikari Lore',pack:'table-music',file:'ishikari'},
  {title:'Lobby Time',pack:'music-lounge',file:'lobby'},
  {title:'Ripples',pack:'music-strings',file:'ripples'},
  {title:'Bossa Antigua',pack:'music-bossa',file:'bossa'},
  {title:'Shenyang',pack:'table-music',file:'shenyang'}
]
const nextKey='practice-next-track'
const enabled=p=>p.active && !p.replayRound && !p.watchMode && p.data.sound && p.data.musicVolume

function select(p,index){
  p.musicIndex=index
  p.musicPosition=0
  const {title,file}=tracks[index]
  p.setData({musicTrack:{title,license:file==='shenyang'?'3.0':'4.0'}})
}

function advance(p,failures){
  p.stopMusic()
  if(failures>=tracks.length)return
  select(p,(p.musicIndex+1)%tracks.length)
  return p.syncMusic(failures)
}

module.exports={
  initMusic(){
    let saved
    try{saved=wx.getStorageSync(nextKey)}catch(_){}
    select(this,Math.max(0,tracks.findIndex(t=>t.file===saved)))
  },
  nextMusic(){
    return advance(this,0)
  },
  stopMusic(){
    this.musicRequest=null
    const audio=this.musicAudio
    this.musicAudio=null
    if(audio){
      if(audio.currentTime>0)this.musicPosition=audio.currentTime
      audio.destroy()
    }
  },
  loadMusicPackage(pack){
    return packs[pack]()
  },
  async syncMusic(failures=0){
    if(!enabled(this))return this.stopMusic()
    if(this.musicAudio){
      this.musicAudio.volume=this.data.musicVolume/100
      return
    }
    if(this.musicRequest)return
    const {pack,file}=tracks[this.musicIndex]
    if(!this.musicReady)this.musicReady=new Set()
    if(!this.musicReady.has(pack)){
      const request=this.musicRequest={}
      try{
        await this.loadMusicPackage(pack)
        this.musicReady.add(pack)
        if(this.musicRequest!==request || !enabled(this))return
      }catch(_){
        if(this.musicRequest===request && enabled(this))return advance(this,failures+1)
        return
      }finally{
        if(this.musicRequest===request)this.musicRequest=null
      }
    }
    try{
      const audio=this.musicAudio=wx.createInnerAudioContext()
      audio.volume=this.data.musicVolume/100
      audio.loop=false
      audio.startTime=this.musicPosition
      audio.onEnded(()=>{if(this.musicAudio===audio)advance(this,0)})
      audio.onError(()=>{if(this.musicAudio===audio)advance(this,failures+1)})
      audio.src='/'+pack+'/'+file+'.m4a'
      audio.play()
      if(this.musicAudio===audio){
        try{wx.setStorageSync(nextKey,tracks[(this.musicIndex+1)%tracks.length].file)}catch(_){}
      }
    }catch(_){
      return advance(this,failures+1)
    }
  }
}
