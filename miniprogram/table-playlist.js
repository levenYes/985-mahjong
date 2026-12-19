// Keep audio out of the lobby download. Only fetch a pack when its track is requested.
const packs={
  'music-lounge':()=>require.async('./music-lounge/ready.js'),
  'music-strings':()=>require.async('./music-strings/ready.js'),
  'table-music':()=>require.async('./table-music/ready.js'),
  'music-bossa':()=>require.async('./music-bossa/ready.js')
}
const tracks=[
  {title:'弦上长安',original:'Guzheng City',pack:'music-lounge',file:'guzheng'},
  {title:'柠檬午后',original:'Easy Lemon',pack:'music-strings',file:'lemon'},
  {title:'石狩笛声',original:'Ishikari Lore',pack:'table-music',file:'ishikari'},
  {title:'午夜琴廊',original:'Lobby Time',pack:'music-lounge',file:'lobby'},
  {title:'一池月色',original:'Ripples',pack:'music-strings',file:'ripples'},
  {title:'海风慢舞',original:'Bossa Antigua',pack:'music-bossa',file:'bossa'},
  {title:'盛京春早',original:'Shenyang',pack:'table-music',file:'shenyang'}
].map(t=>({...t,license:t.file==='shenyang'?'3.0':'4.0'}))
const modes=[
  {id:'game',title:'每场随机',hint:'每场随机选一首，整场循环'},
  {id:'fixed',title:'固定单曲',hint:'选一首，以后每场都播它'},
  {id:'shuffle',title:'随机轮播',hint:'七首打乱顺序，播完再洗牌'}
]
const find=file=>tracks.find(t=>t.file===file)
const enabled=p=>p.active && !p.replayRound && !p.watchMode && p.data.sound && p.data.musicVolume

function draw(pool){
  return pool.splice(Math.floor(Math.random()*pool.length),1)[0]
}
function start(p,mode,previous){
  const first=draw(tracks.filter(t=>t.file!==previous))
  const queue=[]
  if(mode==='shuffle'){
    const pool=tracks.filter(t=>t!==first)
    while(pool.length)queue.push(draw(pool).file)
  }
  return select(p,mode,first,queue)
}
function select(p,mode,track,queue){
  p.stopMusic()
  p.musicPosition=0
  p.musicQueue=queue
  p.setData({musicMode:mode,musicModeTitle:modes.find(m=>m.id===mode).title,
    musicTrack:track,musicPreview:'',musicFailed:false})
  if(p.id && !p.replayRound && !p.watchMode){
    try{wx.setStorageSync(p.musicKey,{mode,room:p.id,file:track.file,queue:queue.slice()})}catch(_){}
  }
}
function advance(p,failures){
  if(p.data.musicMode!=='shuffle')return
  const [next,...rest]=p.musicQueue
  if(next)select(p,'shuffle',find(next),rest)
  else start(p,'shuffle',p.data.musicTrack.file)
  return p.syncMusic(failures)
}
function failed(p,failures){
  p.stopMusic()
  if(p.data.musicPreview)return p.endMusicPreview()
  if(p.data.musicMode==='shuffle' && failures+1<tracks.length)return advance(p,failures+1)
  p.setData({musicFailed:true})
}

module.exports={
  initMusic(){
    let saved={}
    this.musicKey='practice-music-choice'
    try{
      const id=typeof getApp==='function' && getApp().account.profile?.id
      if(id)this.musicKey+=':'+id
      saved=wx.getStorageSync(this.musicKey)||{}
    }catch(_){}
    this.setData({musicModes:modes,musicTracks:tracks,musicPanel:''})
    const mode=modes.some(m=>m.id===saved.mode)?saved.mode:'game'
    const {room,file,queue}=saved
    if(find(file) && (mode==='fixed'||(room && room===this.id))){
      const valid=Array.isArray(queue) && queue.every(find) && new Set([file,...queue]).size===queue.length+1
      return select(this,mode,find(file),mode==='shuffle' && valid?queue:[])
    }
    start(this,mode,file)
  },
  openMusic(e){
    this.setData({musicPanel:e.currentTarget.dataset.value})
  },
  backMusic(){
    this.setData({musicPanel:'',musicAnchor:'tableMusic'})
    return this.endMusicPreview()
  },
  chooseMusicMode(e){
    const mode=e.currentTarget.dataset.value
    if(mode==='fixed')return this.setData({musicPanel:'tracks'})
    if(mode!==this.data.musicMode)start(this,mode,this.data.musicTrack.file)
    this.setData({musicPanel:'',musicAnchor:'tableMusic'})
    return this.syncMusic()
  },
  fixMusic(e){
    select(this,'fixed',find(e.currentTarget.dataset.value),[])
    this.setData({musicPanel:'',musicAnchor:'tableMusic'})
    return this.syncMusic()
  },
  previewMusic(e){
    if(!enabled(this))return
    const file=e.currentTarget.dataset.value
    if(this.data.musicPreview===file)return this.endMusicPreview()
    this.stopMusic()
    this.setData({musicPreview:file})
    return this.syncMusic()
  },
  endMusicPreview(){
    if(!this.data.musicPreview)return
    this.stopMusic()
    this.setData({musicPreview:''})
    return this.syncMusic()
  },
  retryMusic(){
    return this.syncMusic()
  },
  nextMusic(){
    return advance(this,0)
  },
  stopMusic(){
    clearTimeout(this.previewTimer)
    this.musicRequest=null
    const audio=this.musicAudio
    this.musicAudio=null
    if(audio){
      if(!this.data.musicPreview && audio.currentTime>0)this.musicPosition=audio.currentTime
      audio.destroy()
    }
  },
  loadMusicPackage(pack){
    return packs[pack]()
  },
  async syncMusic(failures=0){
    if(!enabled(this)){
      this.stopMusic()
      if(this.data.musicPreview)this.setData({musicPreview:''})
      return
    }
    if(this.musicAudio){
      this.musicAudio.volume=this.data.musicVolume/100
      return
    }
    if(this.musicRequest)return
    const preview=this.data.musicPreview
    const {pack,file}=find(preview)||this.data.musicTrack
    if(!this.musicReady)this.musicReady=new Set()
    if(!this.musicReady.has(pack)){
      const request=this.musicRequest={}
      try{
        await this.loadMusicPackage(pack)
        this.musicReady.add(pack)
        if(this.musicRequest!==request || !enabled(this))return
      }catch(_){
        if(this.musicRequest===request && enabled(this))return failed(this,failures)
        return
      }finally{
        if(this.musicRequest===request)this.musicRequest=null
      }
    }
    try{
      const audio=this.musicAudio=wx.createInnerAudioContext()
      audio.volume=this.data.musicVolume/100
      audio.startTime=preview?0:this.musicPosition
      audio.loop=!preview && this.data.musicMode!=='shuffle' && !audio.startTime
      audio.onEnded(()=>{
        if(this.musicAudio!==audio)return
        if(preview)return this.endMusicPreview()
        if(this.data.musicMode==='shuffle')return advance(this,0)
        // Resume at the saved offset only once. Later loops start at the beginning.
        this.stopMusic()
        this.musicPosition=0
        this.syncMusic()
      })
      audio.onError(()=>{if(this.musicAudio===audio)failed(this,failures)})
      audio.src='/'+pack+'/'+file+'.m4a'
      if(preview)this.previewTimer=setTimeout(()=>{if(this.musicAudio===audio)this.endMusicPreview()},15000)
      else if(this.data.musicFailed)this.setData({musicFailed:false})
      audio.play()
    }catch(_){
      return failed(this,failures)
    }
  }
}
