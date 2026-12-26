import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import test from 'node:test'
import {compiler,mounted} from './wechat-page.mjs'
import {localTable} from './local-room.mjs'

const ui={skip:!existsSync(compiler)}
const tea={id:1,from:1,to:0,round:1,kind:'tea'}

function screen(t,id='test',measure) {
  const played=[]
  const {page:p}=mounted('table',{},{
    getStorageSync:()=>'',setStorageSync(){},
    createInnerAudioContext:()=>({onEnded(){},onError(){},destroy(){},play(){played.push(this.src)}}),
    createSelectorQuery:()=>({
      in(){return this},select(){return this},selectAll(){return this},boundingClientRect(){return this},
      exec(done){
        const finish=()=>done([Array.from({length:4},(_,i)=>({left:50+i*90,top:90,width:40,height:40}))])
        if(measure)measure(finish)
        else finish()
      },
    })
  })
  p.onLoad({id})
  p.active=true
  p.socialSeats=['me','guest','peer','fourth']
  p.g={phase:'response',actor:0,round:1,options:[{kind:'pon'},{kind:'pass'}]}
  t.after(()=>p.onHide())
  return {p,played}
}

test('碰杠胡决策后只播一次礼物，同批快捷语音和个人表情照常播放',ui,async t=>{
  const h=await localTable(t),device=h.device()
  await device.boot()
  const {room}=await device.page.call('mjsolo')
  const {p,played}=screen(t,room.id)
  p.g=null
  room.seats[1].playerId='guest'
  const show=(phase,kinds)=>{
    const g=structuredClone(room.game)
    Object.assign(g,{phase,actor:kinds.length?0:1,eventNumber:++room.version,options:kinds.map(kind=>({kind})),
      pending:phase==='response'||phase==='rob'?{tile:'east',source:1}:null,event:{}})
    p.accept({...room,game:g})
  }
  show('response',['pon','openKan','pass'])
  const batch=[tea,{...tea,id:2,to:1,kind:'inspect'},{...tea,id:3,to:1,kind:'clap'}]
  p.showEmoteEffects(batch)
  assert.equal(p.emoteAfter,3)
  assert.equal(p.data.quickBubble.kind,'inspect')
  assert.deepEqual(Array.from(p.data.emoteEffects,e=>e.kind),['clap'])
  assert.deepEqual(played,['/table-audio/quick-voice/movie/inspect.mp3','/effects/emotes/clap.mp3'])
  assert.equal(p.data.emoteReplies.length,0)
  const deadline=p.recentGifts[0].expires
  show('rob',['win','pass'])
  assert.equal(p.data.emoteReplies.length,0)
  show('turn',[])
  p.showEmoteEffects(batch)
  show('turn',[])
  assert.deepEqual(Array.from(p.data.emoteEffects,e=>e.kind),['clap','tea'])
  assert.equal(played.filter(src=>src.endsWith('/tea.mp3')).length,1)
  assert.equal(p.data.emoteReplies.length,1)
  assert.equal(p.data.emoteReplies[0].expires,deadline)
})

test('延播沿用回敬有效期，超时只留仍有效的回敬，换局、换人、静音和离桌不补播',ui,t=>{
  for(const [index,kind] of ['pon','openKan','concealedKan','addedKan','win'].entries()){
    const {p,played}=screen(t)
    p.g.options=[{kind}]
    p.showEmoteEffects([tea])
    assert.equal(p.data.emoteEffects.length,0,kind)
    const deadline=p.recentGifts[0].expires
    p.g.options=[]
    if(index===0)p.g.round++
    if(index===1)p.socialSeats[1]='other'
    if(index===2)p.mutedPlayers=new Set(['guest'])
    if(index===3)p.onHide()
    p.presentEmotes([],index===4?deadline:Date.now())
    assert.equal(p.data.emoteEffects.length,0,kind)
    assert.equal(p.data.emoteReplies.length,0,kind)
    assert.deepEqual(played,[])
  }
  const {p,played}=screen(t)
  p.showEmoteEffects([tea])
  const deadline=p.recentGifts[0].expires
  p.g.options=[]
  p.presentEmotes([],deadline-3500)
  assert.equal(p.data.emoteEffects.length,0)
  assert.equal(p.data.emoteReplies[0].expires,deadline)
  assert.deepEqual(played,[])
})

test('只可立直时不延播，保留回敬配对与关闭声音设置',ui,t=>{
  const {p,played}=screen(t)
  p.setData({sound:false})
  p.showEmoteEffects([tea])
  p.g.options=[{kind:'riichi'}]
  p.presentEmotes()
  p.showEmoteEffects([{...tea,id:2,from:0,to:1}])
  assert.deepEqual(Array.from(p.data.emoteEffects,e=>e.paired),[false,true])
  assert.deepEqual(played,[])
})

test('量头像期间出现碰牌也先让玩家选择，离开后旧回调不能补播',ui,t=>{
  let measured
  const {p,played}=screen(t,'test',done=>{measured=done})
  p.g.options=[]
  p.showEmoteEffects([tea])
  p.g.options=[{kind:'pon'},{kind:'pass'}]
  measured()
  assert.equal(p.data.emoteEffects.length,0)
  p.g.options=[]
  p.presentEmotes()
  p.showEmoteEffects([{...tea,id:2,kind:'flower'},{...tea,id:3,kind:'clap',to:1}])
  measured()
  assert.deepEqual(Array.from(p.data.emoteEffects,e=>e.id),[1,2,3])
  p.showEmoteEffects([{...tea,id:4,kind:'bomb'}])
  p.onHide()
  measured()
  assert.equal(p.data.emoteEffects.length,0)
  assert.equal(played.length,3)
})
