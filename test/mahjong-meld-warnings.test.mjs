import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {createRequire} from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const {newMeldWarnings} = require('../miniprogram/mahjong/pages/table/meld-warnings')
let page
globalThis.Page = definition => { page = definition }
require('../miniprogram/mahjong/pages/table/table')
delete globalThis.Page

const pon = tile => ({tile, kind:'pon'})
const kan = (tile, kind='openKan') => ({tile, kind})
function game(melds, caller=2) {
  return {round:1, phase:'turn', names:['我','小周','小李','小吴'],
    players:[0,1,2,3].map(seat => ({melds:seat === caller ? melds : []}))}
}

test('同一动作可触发两种告警，四家各自看见正确座位', () => {
  for (const [honors, kind] of [[['east','south'],'winds'], [['red','white'],'dragons']]) {
    const before = [pon('5m'), pon(honors[0])]
    const after = [...before, kan(honors[1])]
    for (let caller=0; caller<4; caller++) {
      const alerts = newMeldWarnings(game(before,caller), game(after,caller))
      assert.deepEqual(alerts.map(a => a.kind), [kind,'nine'])
      for (const alert of alerts) assert.equal(alert.seat,caller)
    }
  }
})

test('暗杠计入落地副数，加杠、重复快照、换局及结算不会重复报警', () => {
  const before = [kan('north','concealedKan'), pon('east')]
  const third = game([...before,pon('2p')])
  assert.deepEqual(newMeldWarnings(game(before),third).map(a=>a.kind),['nine'])
  const upgrade = game([before[0],kan('east','addedKan'),pon('2p')])
  assert.deepEqual(newMeldWarnings(third,upgrade),[])
  const fourth = game([...upgrade.players[2].melds,kan('west')])
  assert.deepEqual(newMeldWarnings(upgrade,fourth).map(a=>a.kind),['winds'])
  for (const prior of [null, fourth, {...upgrade, round:0}]) assert.deepEqual(newMeldWarnings(prior,fourth),[])
  assert.deepEqual(newMeldWarnings(upgrade,{...fourth,phase:'ended'}),[])
})

test('真实牌桌接收快照后依次显示告警，静音保留文字', t => {
  t.mock.timers.enable({apis:['setTimeout']})
  const tracks = []
  globalThis.wx = {createInnerAudioContext() {
    const audio = {onEnded(fn){this.finish=fn},onStop(){},onError(){},play(){tracks.push(this)},destroy(){}}
    return audio
  }}
  t.after(()=>{delete globalThis.wx})
  const p = {...page, active:true, version:0, data:{...page.data,sound:true,effectsVolume:35},
    setData(data){Object.assign(this.data,data)}, render(){}, syncTurnClock(){}, clearExchangeFeedback(){}}
  const accept = (melds,version) => {
    const g = {...game(melds), received:[], eventNumber:version, actor:2}
    g.players[0].hand = []
    p.accept({version, seats:g.names.map((name,i)=>({name,self:i===0})), game:g})
  }
  accept([pon('east'),pon('5m')],1)
  const after = [pon('east'),pon('5m'),kan('south')]
  accept(after,2)
  assert.deepEqual(p.data.meldNotice,{seat:2,key:'2winds',name:'小李',position:'对家',kind:'winds',label:'四喜报警'})
  assert.equal(tracks[0].volume,.35)
  assert.equal(tracks[0].src,'/mahjong/assets/meld-warnings/winds.mp3')
  accept(after,2)
  p.data.sound = false
  t.mock.timers.tick(1800)
  assert.equal(p.data.meldNotice.label,'9张落地')
  assert.equal(tracks.length,1)
  t.mock.timers.tick(1800)
  assert.equal(p.data.meldNotice,null)
  for (const kind of ['winds','dragons','nine']) {
    assert.ok(existsSync(new URL('../miniprogram/mahjong/assets/meld-warnings/'+kind+'.mp3',import.meta.url)))
  }
})

test('重进即可看到当前包牌风险，第三种字牌和第四副落地时分别撤签', () => {
  const {activeMeldWarning} = require('../miniprogram/mahjong/pages/table/meld-warnings')
  function badge(melds, options={}) {
    const g = {...game(melds),wallCount:24,...options}
    return activeMeldWarning(g,2)
  }
  const winds = [pon('east'),kan('south','addedKan')]
  assert.match(badge(winds).details[0].text,/西风或北风/)
  assert.equal(badge([...winds,pon('5m')]).label,'四喜 · 9张落地')
  assert.equal(badge([...winds,pon('west')]).label,'9张落地')
  assert.equal(badge([...winds,pon('west'),pon('north')]),null)
  const dragons = [pon('red'),kan('green')]
  assert.match(badge(dragons).details[0].text,/你打白让对方碰或明杠/)
  assert.equal(badge([...dragons,kan('white','concealedKan')]).label,'9张落地')
  assert.equal(badge([pon('east'),kan('south','concealedKan')]),null)
  assert.match(badge(dragons,{wallCount:3}).details[0].text,/让对方明杠/)
  assert.match(badge(winds,{wallCount:2}).details[0].text,/让对方明杠/)
  assert.equal(badge(winds,{wallCount:1}),null)
  assert.equal(badge(winds,{phase:'ended'}),null)
  for (const [melds, label] of [[winds,'四喜'],[dragons,'三元']]) {
    const g = {...game([...melds,pon('5m')],0),wallCount:24}
    const own = activeMeldWarning(g,0)
    assert.equal(own.label,label+' · 9张落地')
    for (const row of own.details) assert.match(row.text,/由供牌人包三份/)
  }
})

test('告警播报排在正在播放的语音后，两种告警连续出现时逐条读完', t => {
  const played = []
  globalThis.wx = {createInnerAudioContext() {
    return {onEnded(fn){this.finish=fn},onError(){},onStop(){},play(){played.push(this)},destroy(){}}
  }}
  t.after(()=>{delete globalThis.wx})
  const p = {...page,active:true,data:{...page.data}}
  const clips = ['/mahjong/assets/voice/serena/pon.mp3','/mahjong/assets/meld-warnings/dragons.mp3',
    '/mahjong/assets/meld-warnings/nine.mp3','/table-audio/tile-voice/dylan/white.mp3']
  for (const clip of clips) p.playClip(clip)
  assert.equal(played.length,1)
  for (let i=0;i<clips.length;i++) {
    assert.equal(played[i].src,clips[i])
    played[i].finish()
  }
  assert.equal(p.audio,null)
})
