import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {existsSync,readdirSync,readFileSync} from 'node:fs'
import test from 'node:test'
import {compileFunction} from 'node:vm'
const require=createRequire(import.meta.url)
const {TILE_IDS}=require('../miniprogram/mahjong/engine/tiles')
let page
globalThis.Page=definition=>{page=definition}
require('../miniprogram/mahjong/pages/table/table')
delete globalThis.Page

test('四个视角在同一房间座位听到相同音色，所有可报告的牌名和动作均已打包',()=>{
  for (let viewer=0;viewer<4;viewer++) {
    for (let seat=0;seat<4;seat++) {
      const speaker=['serena','dylan','serena','dylan'][(viewer+seat)%4]
      for (const cue of [...TILE_IDS,'pon','kong','win','discard-win','self-draw','draw','riichi','open-riichi','count-3','count-2','count-1']) {
        let clip
        page.play.call({...page,g:{viewSeat:viewer},playClip:value=>{clip=value}},cue,seat)
        if (TILE_IDS.includes(cue)) assert.ok(clip.startsWith('/table-audio/tile-voice/'))
        assert.ok(clip.endsWith('/'+speaker+'/'+cue+'.mp3'))
        assert.ok(existsSync(new URL('../miniprogram'+clip,import.meta.url)))
      }
    }
  }
})
test('语音包移除专属录音，保留男女声对应的全部片段',()=>{
  for (const folder of ['mahjong/assets/voice','table-audio/tile-voice','table-audio/win-voice','table-audio/quick-voice']) {
    const root=new URL('../miniprogram/'+folder+'/',import.meta.url)
    assert.ok(!existsSync(new URL('ye/',root)),folder)
    assert.deepEqual(readdirSync(new URL('dylan/',root)).sort(),readdirSync(new URL('serena/',root)).sort(),folder)
  }
  for (const speaker of ['dylan','serena']) {
    const clip=cue=>readFileSync(new URL('../miniprogram/mahjong/assets/voice/'+speaker+'/'+cue+'.mp3',import.meta.url))
    assert.ok(!clip('open-riichi').equals(clip('riichi')),speaker+' 的两种立直应分别报音')
  }
})

test('语音分包冷启动只报最新牌名，静音、离桌、过期或新动作取消待播，下载失败可重试',async t=>{
  const tableFile=require.resolve('../miniprogram/mahjong/pages/table/table.js')
  const loader=createRequire(tableFile), played=[]
  let resolvePack,rejectPack,requests=0
  loader.async=path=>{
    assert.equal(path,'../../../table-audio/ready.js')
    requests++
    return new Promise((resolve,reject)=>{resolvePack=resolve;rejectPack=reject})
  }
  const wx={createInnerAudioContext(){return {play(){played.push(this.src)},destroy(){},onEnded(){},onStop(){},onError(){}}}}
  let definition
  compileFunction(readFileSync(tableFile,'utf8'),['require','Page','wx'])(loader,p=>{definition=p},wx)
  const fresh=()=>({...definition,active:true,data:{sound:true,effectsVolume:100}})
  const settle=()=>new Promise(resolve=>setImmediate(resolve))
  const p=fresh()
  p.play('1m');p.play('2m');assert.equal(requests,1);assert.deepEqual(played,[])
  rejectPack(Error('offline'));await settle()
  p.play('3m');p.play('4m');assert.equal(requests,2)
  resolvePack();await settle()
  assert.deepEqual(played,['/table-audio/tile-voice/serena/4m.mp3'])
  t.mock.timers.enable({apis:['Date'],now:10000})
  for(const cancel of [q=>q.stopVoice(),q=>{q.active=false},q=>{q.data.sound=false},()=>t.mock.timers.tick(5000)]){
    const q=fresh();q.play('5m');cancel(q);resolvePack();await settle()
  }
  const q=fresh();q.play('6m');q.play('pon');resolvePack();await settle()
  assert.deepEqual(played,['/table-audio/tile-voice/serena/4m.mp3','/mahjong/assets/voice/serena/pon.mp3'])
})

test('快打时只保留最新待报牌名，动作告警依次播放，静音后迟到回调无效',t=>{
  const tracks=[]
  t.after(()=>{delete globalThis.wx})
  globalThis.wx={createInnerAudioContext(){
    const a={onEnded(fn){this.ended=fn},onError(fn){this.error=fn},onStop(fn){this.stopped=fn},play(){},destroy(){}}
    tracks.push(a);return a
  }}
  const p={...page,g:{viewSeat:1},active:true,data:{sound:true}}
  p.play('3m',3)
  p.play('4m',2)
  p.play('5m',0)
  assert.equal(tracks.length,1)
  tracks[0].ended()
  assert.match(tracks[0].src,/serena\/3m\.mp3$/)
  assert.match(tracks[1].src,/dylan\/5m\.mp3$/)
  p.play('white',0)
  p.play('pon',0)
  p.play('east',0)
  p.play('kong',1)
  p.play('riichi',3)
  p.playClip('/mahjong/assets/meld-warnings/nine.mp3')
  p.play('red',2)
  p.play('green',3)
  const expected=['dylan/pon','serena/kong','serena/riichi','meld-warnings/nine','serena/green']
  for(const [i,clip] of expected.entries()){
    tracks[i+1].error()
    assert.ok(tracks[i+2].src.endsWith(clip+'.mp3'))
  }
  p.play('9p',0)
  p.stopVoice()
  tracks.at(-1).ended()
  tracks.at(-1).stopped()
  assert.equal(tracks.length,7)
  assert.deepEqual(p.voiceQueue,[])
})

test('捏牌动作图按两行八列排布，单帧比例与手腕定位一致',()=>{
  const sheet=readFileSync(new URL('../miniprogram/effects/win-grip.png',import.meta.url))
  const w=sheet.readUInt32BE(16),h=sheet.readUInt32BE(20)
  assert.equal(w%8,0)
  assert.equal(h%2,0)
  assert.equal((w/8)/(h/2),1024/704)
})

test('先落胡牌，再随每段音频的实际播放显示对应牌型，结算刷新或迟到回调不会抢播',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {scoreWinningHand}=require('../miniprogram/mahjong/engine/scoring')
  const result=scoreWinningHand({concealedTiles:['1m','1m','2m','2m','4m','4m','5m','5m','7m','7m','east','east','red','red'],winTile:'red'})
  const tracks=[],selectors=[]
  const rect=(left,top)=>({left,top,width:20,height:30})
  globalThis.wx={createSelectorQuery(){return {in(){return this},select(s){selectors.push(s);return this},boundingClientRect(){return this},
    exec(done){done([rect(360,100),rect(600,40),rect(480,230)])}}},
    createInnerAudioContext(){
      const audio={onPlay(fn){this.begin=fn},onEnded(fn){this.end=fn},onError(fn){this.fail=fn},play(){},destroy(){}}
      tracks.push(audio);return audio
    }}
  t.after(()=>{delete globalThis.wx})
  const p={...page,active:true,g:{round:1,eventNumber:3,event:{fromDiscard:true},names:['我','下家','对家','上家'],viewSeat:1,results:[{seat:0,source:2,tile:'red',result}]},
    data:{sheet:'winReveal',sound:true,effectsVolume:70},setData(v,done){Object.assign(this.data,v);done?.()}}
  p.playWin({callCue:'discard-win'},0)
  assert.ok(selectors.includes('.river-2 .losing-piece'))
  assert.ok(selectors.includes('.hand .winning-piece'))
  assert.match(p.data.winFlights[0].style,/--dx:-120px/)
  assert.match(p.data.winFlights[0].style,/--grip-width:158px;--grip-height:109px;--grip-offset:0px;.*--turn:0deg;/,'对家来牌在牌角捏住，不在指间空转半圈')
  assert.deepEqual(p.data.winBursts,[{seat:0,style:'left:490px;top:245px;--hit:686ms;'}])
  assert.match(tracks[0].src,/dylan\/discard-win.mp3$/)
  tracks[0].begin();tracks[0].end()
  assert.equal(tracks.length,2)
  assert.equal(tracks[1].src,'/effects/tile-slap.wav')
  let strikes=0
  tracks[1].play=()=>strikes++
  p.winTileLanded({target:{dataset:{}},currentTarget:{dataset:{seat:0}}})
  assert.equal(p.data.winStage,'claim')
  t.mock.timers.tick(685)
  assert.equal(strikes,0)
  t.mock.timers.tick(1)
  assert.equal(strikes,1)
  assert.equal(tracks[1].volume,.7)
  p.winTileLanded({currentTarget:{dataset:{seat:0}}})
  assert.equal(strikes,1)
  assert.deepEqual(p.data.winFlights,[])
  assert.equal(p.data.winBursts.length,1,'手离开后保留落点余光')
  assert.equal(tracks.length,3)
  assert.match(tracks[2].src,/dylan\/seven-pairs.mp3$/)
  assert.ok(!p.data.winPattern)
  tracks[2].begin()
  assert.equal(p.data.winPattern.label,'七对')
  tracks[2].end()
  tracks[3].begin()
  assert.equal(p.data.winPattern.label,'混一色')
  assert.match(tracks[3].src,/dylan\/half-flush.mp3$/)
  p.cancelWinShow()
  assert.deepEqual(p.data.winBursts,[])
  tracks[3].end()
  assert.equal(p.data.winPattern,null)
  assert.equal(tracks.length,4)
})

test('小屏右上角自摸从本人手边短提，小屏左下角腕部也朝可见空间伸展',t=>{
  const {WinPresentation}=require('../miniprogram/mahjong/pages/table/win-presentation')
  t.mock.timers.enable({apis:['setTimeout']})
  for (const [seat,left,top] of [[1,540,5],[3,80,292]]) {
    const box={left,top,width:21,height:14}
    const platform={createSelectorQuery:()=>({in(){return this},select(){return this},boundingClientRect(){return this},exec(done){done([box])}})}
    const p={...page,tableSize:{windowWidth:667,windowHeight:320},data:{sound:false},
      g:{event:{},names:['我','下家','对家','上家'],results:[{seat,source:null,tile:'red',result:{qualifications:[]}}]},
      setData(v,done){Object.assign(this.data,v);done?.()}}
    const show=new WinPresentation(p,platform)
    show.start('self-draw')
    const flight=p.data.winFlights[0]
    assert.equal(flight.selfDraw,true)
    assert.match(p.data.winBursts[0].style,/--hit:468ms;/)
    assert.match(flight.style,/--dx:0px;--dy:0px;/)
    assert.match(flight.style,/--travel:600ms/)
    assert.match(flight.style,seat===1?/--raise-y:34px;/:/--raise-y:-25px;/)
    assert.match(flight.style,/--grip-width:111px;--grip-height:76px;--grip-offset:0px;/)
    assert.match(flight.style,seat===1?/--rest-angle:-90deg;--tilt:45deg;/:/--rest-angle:90deg;--tilt:45deg;/)
    show.stop()
  }
})

test('静音多响等到所有胡牌落定，再用中央文字逐家报型',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {WinPresentation}=require('../miniprogram/mahjong/pages/table/win-presentation')
  const rect={left:50,top:60,width:20,height:30}
  const wx={createSelectorQuery(){return {in(){return this},select(){return this},boundingClientRect(){return this},
    exec(done){done([rect,rect,rect,rect])}}}}
  const p={...page,g:{event:{fromDiscard:true},names:['我','下家','对家','上家'],
    results:[0,2].map(seat=>({seat,source:3,tile:'red',result:{qualifications:[{code:'half-flush',label:'混一色'}]}}))},
    data:{winStage:'claim',sheet:'winReveal',sound:false},setData(v,done){Object.assign(this.data,v);done?.()}}
  p.winShow=new WinPresentation(p,wx)
  p.winShow.start('discard-win')
  t.mock.timers.tick(1)
  assert.deepEqual(p.data.winBursts.map(b=>b.seat),[0,2])
  p.winShow.landed(2)
  assert.equal(p.data.winStage,'claim')
  p.winShow.landed(0)
  assert.equal(p.data.winPattern.name,'我')
  t.mock.timers.tick(1200)
  assert.equal(p.data.winPattern.name,'对家')
  t.mock.timers.tick(1200)
  assert.equal(p.winShow,null)
})

test('真人只能设置自己的房间报牌声，重进保留，离桌后机器人恢复座位音色', async t => {
  const {localTable} = await import('./local-room.mjs')
  const table = await localTable(t)
  const [host, guest, outsider] = Array.from({length: 3}, () => table.device())
  await Promise.all([host.boot(), guest.boot(), outsider.boot()])
  const {room: {id, number}} = await host.page.call('mjcreate')
  await guest.page.call('mjjoin', {number})
  const choose = (client, speaker) => client.page.call('mjvoice', {id, speaker})
  await assert.rejects(choose(outsider, 'serena'), e => e.status === 403)
  await assert.rejects(choose(guest, 'other'), e => e.status === 400)
  const choice = (await choose(guest, 'ye')).room
  assert.equal(choice.seats[1].voicePack, 'ye')
  assert.equal((await choose(guest, 'ye')).room.version, choice.version)
  await choose(host, 'dylan')
  await table.restart()
  for (const client of [host, guest]) {
    const {room} = await client.page.call('mjcurrent')
    assert.deepEqual(room.seats.map(s => s.speaker), ['dylan','dylan','serena','dylan'])
    await client.page.call('mjready', {id})
  }
  const {room} = await host.page.call('mjstate', {id})
  await host.page.call('mjstart', {id, version: room.version})
  await choose(host, 'serena')
  const view = (await guest.page.call('mjstate', {id})).room
  const ctx = {...page, version: 0, setData(){}, clearExchangeFeedback(){}, render(){}, playClip(src){this.clip = src}}
  ctx.accept(view)
  ctx.play('3m', 3)
  assert.equal(ctx.clip, '/table-audio/tile-voice/serena/3m.mp3')
  ctx.play('pon', 0)
  assert.equal(ctx.clip, '/mahjong/assets/voice/dylan/pon.mp3')
  ctx.play('3m', 2)
  assert.equal(ctx.clip, '/table-audio/tile-voice/dylan/3m.mp3')
  await assert.rejects(guest.page.call('mjleave', {id}),e=>e.status===409)
  const next = (await host.page.call('mjstate', {id})).room
  assert.equal(next.seats[1].voicePack, 'ye')
})

test('同一微信换设备、换房和换座位都沿用最后一次主动选择，包括选中当前默认值', async t => {
  const {localTable} = await import('./local-room.mjs')
  const table = await localTable(t)
  const open = async identity => {
    const device = table.device(new Map(),identity)
    await device.boot()
    return (action,body) => device.page.call(action,body)
  }
  const a = await open('甲'), b = await open('乙')
  const {room:first} = await a('mjcreate')
  await a('mjvoice',{id:first.id,speaker:'serena'})
  await a('mjleave',{id:first.id})
  await table.restart()
  const same = await open('甲')
  const {room:second} = await b('mjcreate')
  const {room:joined} = await same('mjjoin',{number:second.number})
  assert.deepEqual(joined.seats.map(s=>s.speaker),['serena','serena','serena','dylan'])
  await same('mjvoice',{id:second.id,speaker:'dylan'})
  await same('mjleave',{id:second.id})
  const {room:third} = await a('mjcreate')
  assert.deepEqual(third.seats.map(s=>s.speaker),['dylan','dylan','serena','dylan'])
  assert.equal((await b('mjcurrent')).room.seats[0].speaker,'serena')
})

test('升级后保留旧房间中主动选过的报牌声，默认座位音色不会成为账号偏好', async t => {
  const {DatabaseSync} = await import('node:sqlite')
  const {localTable} = await import('./local-room.mjs')
  const table = await localTable(t, filename => {
    const db = new DatabaseSync(filename)
    db.exec(`CREATE TABLE mahjong_speaker_preferences(person TEXT PRIMARY KEY,speaker TEXT NOT NULL CHECK(speaker IN ('serena','dylan')),chosen_at INTEGER NOT NULL);
      INSERT INTO mahjong_speaker_preferences VALUES('b','dylan',123);
      CREATE TABLE people(id TEXT PRIMARY KEY,token TEXT UNIQUE,name TEXT NOT NULL);
      CREATE TABLE mahjong_rooms(id TEXT PRIMARY KEY,number TEXT UNIQUE,updated INTEGER,version INTEGER,data TEXT);
      CREATE TABLE mahjong_members(person TEXT PRIMARY KEY,room TEXT NOT NULL);
      INSERT INTO people VALUES('a','key-a','甲'),('b','key-b','乙');
      INSERT INTO mahjong_members VALUES('a','old'),('b','old');`)
    const people = [{id:'a',name:'甲',speaker:'dylan'},{id:'b',name:'乙'},null,null]
    db.prepare('INSERT INTO mahjong_rooms VALUES(?,?,?,?,?)').run('old','12',Date.UTC(2026,0,1,10),1,JSON.stringify({host:0,people,game:null}))
    db.close()
  })
  for (const [id,expected] of [['a','dylan'],['b','dylan']]) {
    const d=table.device(new Map([['score985-cloud-profile-v1',{id,token:'key-'+id}]]))
    await d.boot()
    const {token}=d.page.profile
    assert.equal((await table.post('mjleave',{id:'old'},token)).status,200)
    const {data:{room}} = await table.post('mjcreate',{},token)
    assert.equal(room.seats[0].speaker,expected)
    const selected=await table.post('mjvoice',{id:room.id,speaker:'ye'},token)
    assert.equal(selected.data.room.seats[0].voicePack,'ye')
  }
})

test('相邻快照即使跳过立直弃牌仍按座位宣告，同一状态只报一次，重进只显示标记',t=>{
  const calls=[]
  const p={...page,data:{sound:true},play:(cue,seat)=>calls.push([cue,seat]),setData(update){Object.assign(this.data,update)}}
  const board=(flags)=>({round:2,phase:'turn',names:['阿业','小周','阿鹏','小林'],players:flags.map(riichi=>({riichi}))})
  const before=board([false,false,false,false]),after=board([false,true,false,true])
  after.players[3].openHand=['1p']
  t.after(()=>clearTimeout(p.riichiTimer))
  t.mock.timers.enable({apis:['setTimeout']})
  p.announceRiichi(null,before)
  p.announceRiichi(before,after)
  p.announceRiichi(after,after)
  assert.deepEqual(calls,[['riichi',1],['open-riichi',3]])
  assert.equal(p.data.riichiNotice,'小周、小林')
  assert.deepEqual(p.data.riichiThrows,{1:true,3:true})
  const later=board([true,true,false,true])
  p.announceRiichi(after,later)
  assert.deepEqual(p.data.riichiThrows,{0:true,1:true,3:true})
  t.mock.timers.tick(2400)
  assert.deepEqual(p.data.riichiThrows,{})
  p.announceRiichi(null,after)
  p.announceRiichi(later,later)
  assert.deepEqual(p.data.riichiThrows,{})
  assert.equal(calls.length,3)
})

test('漏报的明牌立直和当前普通立直各按自己的座位播一次，最后报当前牌名',t=>{
  const calls=[]
  const seats=['serena','dylan','serena','dylan'].map((speaker,i)=>({speaker,self:i===0}))
  const before={round:1,phase:'turn',eventNumber:1,players:seats.map(()=>({riichi:false}))}
  const game={...before,names:['甲','乙','丙','丁'],received:[],eventNumber:3,event:{seat:1,voice:'3p',tile:'3p',text:'立直'},
    players:[{riichi:true,openHand:['1p']},{riichi:true},{},{}]}
  const room={seats,game,missedVoices:[{number:2,seat:0,voice:'9p',riichi:true}]}
  const p={...page,active:true,g:before,data:{sound:true},watchMode:true,
    setData(update){Object.assign(this.data,update)},render(){},playClip:src=>calls.push(src)}
  t.after(()=>clearTimeout(p.riichiTimer))
  p.accept(room)
  p.accept(room)
  assert.deepEqual(calls,['/mahjong/assets/voice/serena/open-riichi.mp3',
    '/mahjong/assets/voice/dylan/riichi.mp3','/table-audio/tile-voice/dylan/3p.mp3'])
})

test('回放先报立直种类再报弃牌，后续摸牌、暂停和静音时不重报',()=>{
  for (const [text,cue] of [['明牌立直','open-riichi'],['立直','riichi']]) {
    const calls=[]
    const frame={phase:'turn',wallCount:36,names:['甲','乙'],viewSeat:1,seatSpeakers:['dylan','dylan','serena','dylan'],
      players:[{},{riichi:true,openHand:cue==='open-riichi'?['1p']:undefined}],
      eventNumber:2,event:{seat:1,text,tile:'9p',voice:'9p'}}
    const p={...page,replayRound:1,data:{playing:true,sound:true},
      frames:[{...frame,eventNumber:1},frame,{...frame,wallCount:35}],
      setData(update){Object.assign(this.data,update)},render(){},cancelWinShow(){},scheduleMaReveal(){},
      playClip:src=>calls.push(src)}
    p.showReplayFrame(1)
    assert.ok(p.data.replayCaption.startsWith('乙'+text+'，打出'))
    p.showReplayFrame(2)
    p.data.playing=false
    p.showReplayFrame(1)
    Object.assign(p.data,{playing:true,sound:false})
    p.showReplayFrame(1)
    assert.deepEqual(calls,['/mahjong/assets/voice/serena/'+cue+'.mp3','/table-audio/tile-voice/serena/9p.mp3'])
  }
})

test('桌心只在出牌阶段走十秒，多次同步不重报，背景回来跳过错过的秒数',t=>{
  t.mock.timers.enable({apis:['Date','setTimeout']})
  const spoken=[]
  const p={...page,active:true,g:{round:1,eventNumber:1,actor:2,phase:'turn'},
    data:{sound:true,turnSeconds:null},setData(v){Object.assign(this.data,v)},playCountVoice(n,seat){spoken.push([n,seat])}}
  p.syncTurnClock(15900)
  t.mock.timers.tick(5900)
  assert.equal(p.data.turnSeconds,10)
  t.mock.timers.tick(7000)
  assert.equal(p.data.turnSeconds,3)
  p.syncTurnClock(3000)
  t.mock.timers.tick(1000)
  t.mock.timers.tick(1000)
  t.mock.timers.tick(1000)
  assert.deepEqual(spoken,[[3,2],[2,2],[1,2]])
  assert.equal(p.data.turnSeconds,0)
  p.g={...p.g,eventNumber:2,actor:1}
  p.syncTurnClock(10000)
  assert.equal(p.data.turnSeconds,10)
  p.active=false
  clearTimeout(p.turnTimer)
  t.mock.timers.tick(8800)
  p.active=true
  p.syncTurnClock(1200)
  assert.equal(p.data.turnSeconds,2)
  assert.deepEqual(spoken.at(-1),[2,1])
  p.data.sound=false
  t.mock.timers.tick(1000)
  assert.equal(spoken.length,4)
  for(const phase of ['response','rob','exchange','ended']){
    p.g.phase=phase
    p.syncTurnClock(null)
    assert.equal(p.data.turnSeconds,null)
  }
})

test('牌桌默认单曲循环，音乐和音效即时独立调节，静音及切后台释放播放', async t=>{
  const tracks=[], storage=new Map()
  const oldWx=globalThis.wx
  globalThis.wx={
    getStorageSync:k=>storage.get(k) ?? '',
    setStorageSync:(k,v)=>storage.set(k,v),
    createInnerAudioContext(){
      const a={play(){this.played=true},destroy(){this.destroyed=true},onError(){},onEnded(){},onStop(){}}
      tracks.push(a)
      return a
    },
  }
  t.after(()=>{globalThis.wx=oldWx})
  let loads=0, finish
  const setup=()=>({...page,data:{...page.data},setData(v){Object.assign(this.data,v)},refresh(){},scheduleMaReveal(){},
    loadMusicPackage(){loads++; return new Promise(resolve=>{finish=resolve})},
  })
  const p=setup()
  const change=(channel,value,type='change')=>p.adjustVolume({type,detail:{value},currentTarget:{dataset:{channel}}})
  p.onLoad({id:'test'})
  p.onShow()
  assert.equal(loads,1)
  p.syncMusic()
  assert.equal(loads,1)
  change('musicVolume',0)
  finish()
  await Promise.resolve()
  assert.equal(tracks.length,0)
  change('musicVolume',30)
  const music=tracks[0]
  assert.ok(music.src.endsWith('/'+p.data.musicTrack.file+'.m4a'))
  assert.ok(existsSync(new URL('../miniprogram'+music.src,import.meta.url)))
  assert.ok(music?.played && music.loop)
  assert.equal(music.volume,.3)
  p.play('1m',0)
  p.playDice(0)
  p.playCountVoice(2,0)
  change('effectsVolume',25,'changing')
  assert.deepEqual(tracks.slice(1).map(a=>a.volume),[.25,.25,.25])
  assert.equal(music.volume,.3)
  change('effectsVolume',25)
  change('musicVolume',0)
  assert.ok(music.destroyed)
  assert.equal(p.audio.volume,.25)
  change('musicVolume',50)
  assert.equal(p.musicAudio.volume,.5)
  p.toggleSound()
  assert.ok(tracks.every(a=>a.destroyed))
  p.onHide()
  const q=setup()
  q.onLoad({id:'test'})
  q.onShow()
  assert.equal(q.data.sound,false)
  assert.deepEqual([q.data.musicVolume,q.data.effectsVolume],[50,25])
  assert.ok(!q.musicAudio)
  assert.equal(loads,1)
  q.toggleSound()
  assert.equal(loads,2)
  q.onHide()
  finish()
  await Promise.resolve()
  assert.ok(!q.musicAudio)
  q.onShow()
  assert.equal(q.musicAudio.volume,.5)
  q.onHide()
  assert.ok(tracks.every(a=>a.destroyed))
})

test('二十个音效和十二句双声线及三句电影原声素材齐全，音效音量、静音和资源回收独立于报牌',t=>{
  const {expressions,interactions,quickPhrases}=require('../miniprogram/mahjong/emotes')
  const clips=[...expressions,...interactions].map(item=>'/effects/emotes/'+item.kind+'.mp3')
  for (const speaker of ['serena','dylan'])
    for (const p of quickPhrases.filter(p=>!p.recording)) clips.push('/table-audio/quick-voice/'+speaker+'/'+p.kind+'.mp3')
  for (const p of quickPhrases.filter(p=>p.recording)) clips.push(p.recording)
  assert.deepEqual(quickPhrases.map(p=>p.label),[
    '我要验牌',
    '牌没有问题',
    '给我擦皮鞋',
    '换的啥牌啊，没换对过一次',
    '牌来的有问题，我打的没问题',
    '义父在上，受我一拜',
    '后悔学会这个麻将了',
    '快点儿呗，慢得我烧心',
    '这牌那么好？我写的代码都不知道',
    '这张很关键，我得想一想',
    '别冲动，三元四喜要包的',
    '把钱还我，我要回家',
    '是人你就做个人，是狗你就吃巧克力',
    '下一把，重洗吧，这怎么打',
    '我弃胡了，我弃胡了还不行吗',
  ])
  const filenames=quickPhrases.filter(p=>!p.recording).map(p=>p.kind+'.mp3').sort()
  for (const speaker of ['serena','dylan']) {
    const dir=new URL('../miniprogram/table-audio/quick-voice/'+speaker+'/',import.meta.url)
    assert.deepEqual(readdirSync(dir).sort(),filenames)
  }
  assert.equal(clips.length,47)
  for (const clip of clips) assert.ok(existsSync(new URL('../miniprogram'+clip,import.meta.url)),clip)
  const tracks=[]
  globalThis.wx={createInnerAudioContext(){
    const audio={onEnded(fn){this.end=fn},onError(fn){this.fail=fn},play(){},destroy(){this.destroyed=true}}
    tracks.push(audio);return audio
  }}
  t.after(()=>{delete globalThis.wx})
  const p={...page,active:true,data:{sound:true,effectsVolume:35},setData(v){Object.assign(this.data,v)}}
  p.playSocialAudio(clips[0])
  p.playSocialAudio(clips[1])
  assert.equal(tracks[0].volume,.35)
  p.adjustVolume({currentTarget:{dataset:{channel:'effectsVolume'}},detail:{value:20}})
  assert.equal(tracks[1].volume,.2)
  tracks[0].end()
  p.toggleSound()
  assert.ok(tracks.every(a=>a.destroyed))
  assert.equal(p.socialAudio.size,0)
  tracks[1].fail()
  p.playSocialAudio(clips[2])
  assert.equal(tracks.length,2)
})

test('回放按当时的座位音色报牌，旧帧沿用原有默认音色',async t=>{
  const {localTable}=await import('./local-room.mjs')
  const h=await localTable(t),me=h.device()
  await me.boot()
  const call=(action,body)=>me.page.call(action,body)
  const {room:{id}}=await call('mjsolo',{})
  await call('mjvoice',{id,speaker:'ye'})
  await call('mjdrawrequest',{id,round:1,revision:0})
  const {frames}=await call('mjreplay',{id,round:1})
  const speaker=(g,seat)=>page.speakerAt.call({g,replayRound:1},seat)
  assert.equal(speaker(frames[0],0),'serena')
  assert.equal(speaker(frames.at(-1),0),'dylan')
  assert.equal(speaker({...frames.at(-1),viewSeat:1},3),'dylan')
  assert.equal(speaker({viewSeat:1},3),'serena')
  assert.equal(speaker({seatSpeakers:['ye']},0),'dylan')
})

test('一次刷新跨过两张牌只报最新牌名，重发、切后台和过期事件不会补播', async t => {
  const {localTable} = await import('./local-room.mjs')
  const {mounted} = await import('./wechat-page.mjs')
  const engine = require('../miniprogram/mahjong/engine/table')
  let seed = 985
  t.mock.method(Math,'random',() => ((seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 2**32))
  const table = await localTable(t)
  const me = table.device()
  await me.boot()
  const call = (op, body) => me.page.call(op, body)
  const {room:opening} = await call('mjsolo', {})
  const id = opening.id, indices = [], hand = opening.game.players[0].hand
  for (const tile of engine.suggestExchange(hand))
    indices.push(hand.findIndex((v,i) => v === tile && !indices.includes(i)))
  const {room:baseline} = await call('mjexchange', {id, indices, round:1})
  const {page:p} = mounted('table', {}, {getStorageSync:()=>''})
  const calls = []
  Object.assign(p, {active:true, feedbackRound:1, picks:[], syncTurnClock(){}, exchangeFeedback(){}, animateDiscard(){},
    play:(voice,seat) => calls.push([voice,seat])})
  p.accept(baseline)
  const cursor = p.voiceCursor()
  const events = []
  let room = baseline
  table.advance(6000)
  for (let i=0; i<15 && events.length<2; i++) {
    const g = room.game
    if (g.phase === 'turn' && g.actor === 0)
      room = (await call('mjturn',{id, round:1, version:room.version, kind:'discard', index:g.players[0].hand.length-1})).room
    else if (g.phase === 'response' && g.options.length)
      room = (await call('mjrespond',{id, round:1, version:room.version, kind:'pass'})).room
    else {
      table.advance(600)
      room = (await call('mjstate',{id})).room
    }
    if (room.game.eventNumber !== g.eventNumber && room.game.event.voice)
      events.push([room.game.event.voice, room.game.event.seat])
  }
  assert.equal(events.length,2)
  await table.restart()
  const read = async extra => (await call('mjcurrent',{id,...extra})).room
  const latest = await read(cursor)
  assert.deepEqual(latest.missedVoices.map(e => [e.voice,e.seat]),events.slice(0,-1))
  p.accept(latest)
  const expectedCues=events.filter(([voice],i)=>i===events.length-1 || !TILE_IDS.includes(voice))
  const declarations=latest.game.players.flatMap((player,seat)=>player.riichi && !baseline.game.players[seat].riichi ? [seat] : [])
  assert.deepEqual(calls.filter(([voice])=>voice!=='riichi'),expectedCues)
  assert.deepEqual(calls.filter(([voice])=>voice==='riichi').map(([,seat])=>seat).sort(),declarations)
  const firstCalls=calls.slice()
  p.accept(latest)
  assert.deepEqual(calls,firstCalls)
  p.needRiichiBaseline = true
  p.g = baseline.game
  assert.deepEqual({...p.voiceCursor()},{})
  p.accept(latest)
  assert.deepEqual(calls,firstCalls)
  assert.equal((await read({...cursor,round:2})).missedVoices,undefined)
  table.advance(4000)
  assert.deepEqual((await read(cursor)).missedVoices,[])
  clearTimeout(p.flashTimer)
})

test('本人倒计时结束只提醒一次，回桌提示随操作消失',t=>{
  t.mock.timers.enable({apis:['Date','setTimeout']})
  const cues=[], buzz=[]
  const oldWx=globalThis.wx
  globalThis.wx={vibrateLong:()=>buzz.push('long'),vibrateShort:({type})=>buzz.push(type)}
  t.after(()=>{globalThis.wx=oldWx})
  const p={...page,active:true,g:{round:1,eventNumber:8,actor:0,phase:'turn',drawn:'7p'},
    data:{sound:true,vibration:true,effectsVolume:100,turnSeconds:null},setData(v){Object.assign(this.data,v)},
    playCountVoice(n){cues.push(n)}}
  p.syncTurnClock(3000)
  for (let i=0;i<3;i++) t.mock.timers.tick(1000)
  assert.deepEqual(cues,[3,2,1,0])
  p.syncTurnClock(0)
  p.showReturnNotice(p.g)
  assert.match(p.data.returnNotice,/7筒.*出牌/)
  assert.deepEqual(buzz,['long'])
  t.mock.timers.tick(3500)
  assert.equal(p.data.returnNotice,'')
  p.g={round:1,eventNumber:9,actor:0,phase:'response',pending:{source:3,tile:'4m'}}
  p.syncTurnClock(null)
  p.showReturnNotice(p.g)
  assert.match(p.data.returnNotice,/上家.*4万.*选择/)
  assert.deepEqual(buzz,['long','heavy'])
  p.data.vibration=false
  p.showReturnNotice(p.g)
  assert.deepEqual(buzz,['long','heavy'])
  p.clearReturnNotice()
  p.g={round:1,eventNumber:10,actor:0,phase:'turn'}
  p.syncTurnClock(1000)
  p.g={...p.g,eventNumber:11,actor:1}
  p.syncTurnClock(1000)
  t.mock.timers.tick(1000)
  assert.deepEqual(cues.filter(n=>n===0),[0])
})

test('吃胡不按音色拉长动作，转向走短弧，落牌后仍等报胡语音结束',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {WinPresentation}=require('../miniprogram/mahjong/pages/table/win-presentation')
  for(const sound of [true,false]){
    const tracks=[]
    const wx={createSelectorQuery:()=>({in(){return this},select(){return this},boundingClientRect(){return this},
      exec(done){done([{left:130,top:90,width:18,height:26},null,{left:540,top:20,width:30,height:20}])}}),
      createInnerAudioContext(){
        const a={onPlay(){},onEnded(fn){this.end=fn},onError(){},play(){this.hit=true},destroy(){}}
        tracks.push(a);return a
      }}
    const p={tableSize:{windowWidth:667,windowHeight:320},g:{event:{},names:['我','下家','对家','上家'],results:[{seat:1,source:2,tile:'red',result:{qualifications:[]}}]},
      data:{sound,effectsVolume:70,winStage:'claim'},speakerAt:()=>'serena',setData(v,done){Object.assign(this.data,v);done?.()},
      cancelWinShow(){this.show.stop()},scheduleMaReveal(){this.revealed=true}}
    p.show=new WinPresentation(p,wx)
    p.show.start('discard-win')
    const f=p.data.winFlights[0]
    assert.match(f.style,/--travel:880ms/)
    assert.match(f.style,/--turn:90deg;--rest-angle:-90deg;--tilt:45deg;/,'右上角横牌沿短弧转动')
    assert.match(f.style,/--arc-y:[1-9]\d*px/,'靠上边的胡牌应向桌内划弧')
    assert.match(f.style,/--grip-width:158px;--grip-height:109px;/,'同尺寸的横牌与竖牌应使用相同大小的手势')
    assert.equal(f.selfDraw,false)
    t.mock.timers.tick(685)
    assert.ok(!tracks[1]?.hit)
    t.mock.timers.tick(1)
    assert.equal(!!tracks[1]?.hit,sound)
    p.show.landed(1)
    if(sound){assert.ok(!p.revealed);tracks[0].end()}
    t.mock.timers.tick(1)
    assert.ok(p.revealed)
  }
})

test('国士先报胡或自摸、再报牌型，语音结束才出场，结算保留其他牌型且不重报',async t=>{
  const {localTable}=await import('./local-room.mjs')
  const h=await localTable(t), me=h.device()
  await me.boot()
  const {room}=await me.page.call('mjsolo')
  const tracks=[]
  globalThis.wx={createInnerAudioContext(){
    return {onPlay(){},onEnded(fn){this.end=fn},onError(fn){this.fail=fn},play(){tracks.push(this)},destroy(){this.stopped=true}}
  }}
  t.after(()=>delete globalThis.wx)
  t.mock.timers.enable({apis:['setTimeout']})
  const p={...page,data:{...page.data},setData(v,done){Object.assign(this.data,v);done?.()}}
  p.onLoad({id:room.id})
  p.active=true
  p.setData({sound:true,effectsVolume:55})
  const accept=(round,seat,count,dice=null)=>{
    const players=room.game.players.map((v,i)=>i===seat?{...v,handCount:count}:v)
    const game={...room.game,players,round,phase:'kokushiRoll',actor:dice?null:seat,kokushiRoll:{seat,dice}}
    p.accept({...room,game})
  }
  accept(1,1,14)
  accept(1,1,14)
  assert.equal(tracks.length,1)
  assert.match(tracks[0].src,/self-draw\.mp3$/)
  assert.equal(tracks[0].volume,.55)
  assert.equal(p.data.kokushiRoll,null)
  tracks[0].end()
  assert.match(tracks[1].src,/kokushi\.mp3$/)
  assert.equal(p.data.kokushiRoll,null)
  tracks[1].end()
  assert.match(tracks[2].src,/summon/)
  assert.equal(p.data.kokushiRoll.fan.length,13)
  accept(1,1,14,[6,1])
  assert.match(tracks[3].src,/count/)
  p.g.results=[{seat:1,source:null,result:{qualifications:[{code:'kokushi'},{code:'riichi'}]}}]
  p.playWin({callCue:'self-draw'})
  p.winShow.landed()
  assert.deepEqual(tracks.slice(4).map(a=>a.src.split('/').pop()),['tile-slap.wav','riichi.mp3'])
  p.cancelWinShow()
  accept(2,2,13)
  assert.match(tracks.at(-1).src,/discard-win\.mp3$/)
  accept(2,2,13,[6,1])
  assert.equal(p.data.kokushiRoll,null)
  tracks.at(-1).end()
  tracks.at(-1).end()
  assert.equal(p.data.kokushiRoll.fan,19)
  assert.match(tracks.at(-1).src,/count/)
  accept(2,3,13)
  assert.match(tracks.at(-1).src,/discard-win\.mp3$/)
  const late=tracks.at(-1)
  late.fail()
  assert.ok(p.data.kokushiRoll)
  late.end()
  assert.match(tracks.at(-1).src,/summon/)
  accept(3,1,13)
  t.mock.timers.tick(3500)
  assert.ok(p.data.kokushiRoll)
  accept(4,1,14)
  const old=tracks.at(-1)
  p.onHide()
  old.end()
  assert.equal(old.stopped,true)
  assert.equal(tracks.at(-1),old)
})

test('国士自动回放等报型后再切骰点，暂停可以直接逐帧看结果',t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const tracks=[]
  globalThis.wx={createInnerAudioContext(){
    return {onEnded(fn){this.end=fn},onError(){},play(){tracks.push(this)},destroy(){}}
  }}
  t.after(()=>delete globalThis.wx)
  const g={round:1,names:['甲'],event:{seat:0,text:'国士无双'},phase:'kokushiRoll',players:[{handCount:14}]}
  const frames=[{...g,phase:'turn'},... [null,[6,1]].map(dice=>({...g,kokushiRoll:{seat:0,dice}})),{...g,phase:'turn'}]
  const p={...page,frames,g:frames[0],active:true,replayRound:1,data:{sound:true,effectsVolume:40,replayIndex:0,replayLast:3},
    render(){},setData(v){Object.assign(this.data,v)}}
  p.togglePlayback()
  t.mock.timers.tick(1100)
  tracks[0].end()
  t.mock.timers.tick(1200)
  assert.equal(p.data.replayIndex,1)
  tracks[1].end()
  t.mock.timers.tick(1599)
  assert.equal(p.data.replayIndex,1)
  t.mock.timers.tick(1)
  assert.deepEqual(p.g.kokushiRoll.dice,[6,1])
  t.mock.timers.tick(2200)
  assert.equal(p.data.replayIndex,2)
  p.seekReplay({detail:{value:0}})
  p.togglePlayback()
  t.mock.timers.tick(1100)
  p.pauseReplay()
  tracks.at(-1).end()
  p.stepReplay({currentTarget:{dataset:{delta:1}}})
  t.mock.timers.tick(5000)
  assert.equal(p.data.replayIndex,2)
  assert.equal(tracks.length,3)
})

const pick=value=>({currentTarget:{dataset:{value}}})
function musicTable(t){
  const storage=new Map(),sounds=[]
  const old=globalThis.wx
  t.after(()=>{globalThis.wx=old})
  globalThis.wx={
    getStorageSync:k=>storage.get(k)??'',setStorageSync:(k,v)=>storage.set(k,v),
    createInnerAudioContext(){
      const a={onEnded(fn){this.end=fn},onError(fn){this.err=fn},destroy(){this.dead=true},play(){sounds.push(this)}}
      return a
    }
  }
  const build=(id='table')=>{
    const p={...page,data:{...page.data},active:true,setData(x){Object.assign(this.data,x)},loadMusicPackage:async()=>{}}
    p.onLoad({id})
    return p
  }
  const settle=()=>new Promise(resolve=>setImmediate(resolve))
  return {build,sounds,settle}
}

test('每场随机只抽一次，新场避开上一首，固定单曲跨场且按玩家隔离',async t=>{
  const old=globalThis.getApp
  t.after(()=>{globalThis.getApp=old})
  let id='A'
  globalThis.getApp=()=>({account:{profile:{id}}})
  const {build}=musicTable(t)
  t.mock.method(Math,'random',()=>0.99)
  const p=build()
  assert.equal(p.data.musicMode,'game')
  assert.equal(p.data.musicTrack.file,'shenyang')
  await p.syncMusic()
  assert.equal(p.musicAudio.loop,true)
  assert.equal(build().data.musicTrack.file,'shenyang')
  const q=build('other')
  assert.notEqual(q.data.musicTrack.file,'shenyang')
  await q.fixMusic(pick('lemon'))
  assert.equal(q.musicAudio.loop,true)
  assert.equal(build('next').data.musicTrack.file,'lemon')
  id='B'
  assert.equal(build().data.musicMode,'game')
  id='A'
  assert.equal(build('next').data.musicMode,'fixed')
  await q.chooseMusicMode(pick('game'))
  assert.notEqual(q.data.musicTrack.file,'lemon')
  assert.equal(build('last').data.musicMode,'game')
})

test('试听临时替换背景音乐，返回恢复进度，试听结束和迟到回调不覆盖已选曲目',async t=>{
  const {build,settle}=musicTable(t)
  const p=build()
  await p.syncMusic()
  const original=p.musicAudio
  original.currentTime=21
  const file=p.data.musicTracks.find(x=>x.file!==p.data.musicTrack.file).file
  await p.previewMusic(pick(file))
  assert.ok(original.dead)
  assert.equal(p.musicAudio.loop,false)
  assert.equal(build().data.musicTrack.file,p.data.musicTrack.file)
  p.musicAudio.end()
  await settle()
  assert.equal(p.musicAudio.src,original.src)
  assert.equal(p.musicAudio.startTime,21)
  await p.previewMusic(pick(file))
  const sample=p.musicAudio
  await p.backMusic()
  assert.equal(p.musicAudio.src,original.src)
  await p.fixMusic(pick(file))
  sample.end()
  assert.equal(p.data.musicMode,'fixed')
  assert.equal(p.data.musicTrack.file,file)
  p.musicAudio.err()
  assert.equal(p.data.musicTrack.file,file)
  assert.ok(!p.musicAudio)
  p.onHide()
})

test('随机轮播七首无重复，重连保留余下顺序，切后台续播，跨轮不连播同一首',async t=>{
  const {build,sounds,settle}=musicTable(t)
  const p=build()
  await p.chooseMusicMode(pick('shuffle'))
  for(let n=1;n<=7;n++){
    const prev=p.musicAudio
    assert.equal(prev.loop,false)
    if(n===2)p.nextMusic()
    else prev.end()
    await settle()
    assert.ok(prev.dead)
    const current=p.musicAudio
    prev.end();prev.err()
    assert.equal(p.musicAudio,current)
    assert.equal(sounds.length,n+1)
    assert.equal(current.volume,.3)
  }
  assert.equal(new Set(sounds.slice(0,7).map(a=>a.src)).size,7)
  assert.notEqual(sounds[7].src,sounds[6].src)
  assert.ok(sounds.some(s=>s.src==='/table-music/shenyang.m4a'))
  for(const a of sounds)assert.ok(existsSync(new URL('../miniprogram'+a.src,import.meta.url)),a.src)
  p.musicAudio.currentTime=17
  p.onHide()
  assert.ok(sounds.every(s=>s.dead))
  p.active=true
  await p.syncMusic()
  assert.equal(p.musicAudio.startTime,17)
  p.stopMusic()
  const q=build()
  await q.syncMusic()
  assert.equal(q.musicAudio.src,sounds[7].src)
  assert.deepEqual(q.musicQueue,p.musicQueue)
  assert.equal(q.musicQueue.length,6)
  q.stopMusic()
})

test('曲包慢回不抢播，静音可选曲，失败逐首跳过且最多一轮，观战与回放不加载',async t=>{
  const old=globalThis.wx,played=[]
  t.after(()=>{globalThis.wx=old})
  globalThis.wx={createInnerAudioContext(){
    return {onEnded(){},onError(fn){this.err=fn},destroy(){},play(){played.push(this.src)}}
  }}
  const settle=()=>new Promise(resolve=>setImmediate(resolve))
  const p={...page,data:{...page.data},active:true,setData(x){Object.assign(this.data,x)}}
  p.onLoad({id:'table'})
  let resolveFirst,calls=0
  p.loadMusicPackage=()=>++calls===1?new Promise(r=>{resolveFirst=r}):Promise.resolve()
  p.chooseMusicMode(pick('shuffle'))
  p.nextMusic()
  await settle()
  assert.equal(played.length,1)
  resolveFirst()
  await settle()
  assert.equal(played.length,1)
  p.musicAudio.err()
  await settle()
  assert.equal(played.length,2)
  assert.notEqual(played[0],played[1])
  p.data.sound=false
  p.syncMusic()
  const title=p.data.musicTrack.title
  p.nextMusic()
  assert.notEqual(p.data.musicTrack.title,title)
  assert.equal(played.length,2)
  const offline={...page,data:{...page.data},active:true,setData(x){Object.assign(this.data,x)}}
  offline.onLoad({id:'table'})
  offline.active=false
  offline.chooseMusicMode(pick('shuffle'))
  offline.active=true
  let attempts=0
  offline.loadMusicPackage=async()=>{if(++attempts>7)return;throw Error('offline')}
  offline.watchMode=true
  await offline.syncMusic()
  offline.watchMode=false
  offline.replayRound=1
  await offline.syncMusic()
  assert.equal(attempts,0)
  offline.replayRound=0
  await offline.syncMusic()
  await settle()
  assert.ok(attempts>0 && attempts<=7)
  assert.ok(!offline.musicAudio)
  assert.equal(played.length,2)
})

test('快速牌桌只加快实战牌名，队列里的动作、回放与旧版音速不变',t=>{
  const clips=[]
  t.after(()=>{delete globalThis.wx})
  globalThis.wx={createInnerAudioContext(){
    const audio={playbackRate:1,onEnded(cb){this.end=cb},onError(){},onStop(){},destroy(){},play(){clips.push(this.playbackRate)}}
    return audio
  }}
  const p={...page,g:{viewSeat:0},active:true,data:{sound:true,effectsVolume:50},quickBotTurns:true}
  p.play('2s',1)
  p.play('pon',2)
  p.play('3p',2)
  p.audio.end()
  p.audio.end()
  p.audio.end()
  p.replayRound=1;p.play('4s',3);p.audio.end()
  p.replayRound=0;p.watchMode=true;p.play('6m',2);p.audio.end()
  p.watchMode=false;p.quickBotTurns=false;p.play('red');p.audio.end()
  assert.deepEqual(clips,[1.25,1,1.25,1,1,1])
})

test('旧音频实现拒绝变速时仍播放一次，音量和释放行为不变',t=>{
  const events=[]
  t.after(()=>{delete globalThis.wx})
  globalThis.wx={createInnerAudioContext:()=>({
    set playbackRate(value){throw Error('unsupported')},
    onEnded(cb){this.end=cb},onError(){},onStop(){},
    play(){events.push([this.src,this.volume])},destroy(){events.push('released')}
  })}
  const p={...page,g:{viewSeat:0},active:true,data:{sound:true,effectsVolume:45},quickBotTurns:true}
  p.play('2s',1)
  p.audio.end()
  assert.deepEqual(events,[['/table-audio/tile-voice/dylan/2s.mp3',.45],'released'])
})
