import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import rules from '../miniprogram/mahjong/sichuan.js'
import hints from '../miniprogram/mahjong/engine/wait-hint.js'
import {localTable} from './local-room.mjs'
import {compiler,mounted} from './wechat-page.mjs'

const sc=await rules.load()
const seats=[0,1,2,3]
async function setup(t,key,cap,steps,dealer) {
  const h=await localTable(t),clients=seats.map(()=>h.device())
  for(const c of clients)await c.boot()
  const call=(i,name,body)=>clients[i].page.call(name,body)
  const {room:{id,number}}=await call(0,'mjcreate',{variant:'sichuan',bloodVersion:2,cap,roundLimit:4})
  for(const i of seats.slice(1))await call(i,'mjjoin',{number,supportsSichuan:true,bloodVersion:2,supportsHighCaps:true})
  for(const i of seats)await call(i,'mjready',{id})
  const state=async i=>(await call(i,'mjstate',{id})).room
  await call(0,'mjstart',{id,version:(await state(0)).version})

  // Start just before the discard. The client never sees the preceding kong.
  const db=new DatabaseSync(h.file)
  t.after(()=>db.close())
  const room=JSON.parse(db.prepare('SELECT data FROM mahjong_rooms WHERE id=?').get(id).data)
  const g=sc.newRound(null,cap,{key,dealer})
  sc.exchangeAll(g,g.players.map(p=>sc.suggestExchange(p.hand)))
  for(const i of seats)sc.chooseSuit(g,i,sc.suggestSuit(g.players[i].hand))
  for(let n=0;n<steps;n++)sc.autoStep(g)
  db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?').run(JSON.stringify({...room,game:g,eventNumber:steps,marks:seats.map(()=>[])}),id)
  async function discard(i,tile) {
    const {version,game}=await state(i)
    const index=game.players[0].hand.indexOf(tile)
    assert.ok(index>=0)
    return call(i,'mjturn',{id,version,round:1,kind:'discard',index,discardSource:'manual'})
  }
  async function reply(i,kind) {
    return (await call(i,'mjrespond',{id,version:(await state(i)).version,round:1,kind})).room
  }
  async function open() {
    const ui=mounted('table',{call:(name,body)=>call(1,name,body)},{getStorageSync:k=>k==='practice-sound'?false:undefined})
    const p=ui.page
    p.onLoad({id})
    p.accept(await state(1))
    p.active=true
    p.schedule=()=>{}
    t.after(()=>p.onUnload())
    ui.choose=kind=>ui.use('action',{match:{'data-index':p.data.actions.findIndex(a=>a.kind===kind)}})
    return ui
  }
  async function drawWin() {
    const {version,game}=await state(1)
    return (await call(1,'mjturn',{id,version,round:1,kind:'win',tile:game.drawn})).room
  }
  return {state,discard,reply,open,drawWin}
}

test('川麻重连后本人看到杠上炮实际番数，与直接胡牌结算相同',async t=>{
  const {state,discard,reply}=await setup(t,'H08:850',6,22)
  await discard(2,'2p')
  const {game}=await state(1)
  const hint=hints.waitHint(game,-1)
  assert.match(hint.cards.find(c=>c.tile==='2p').fan,/点胡3番/)
  assert.match(hint.cards.find(c=>c.tile==='8m').fan,/点胡3番/)
  assert.match(hint.notice,/杠上炮/)
  for(const i of [0,2,3])assert.equal((await state(i)).game.winOffer,undefined)
  const result=(await reply(1,'win')).game.results.at(-1).result
  assert.equal(result.totalFan,3)
  assert.equal(game.winOffer.fan,result.totalFan)
  assert.equal(result.totalIncome,8)
})

test('放弃二筒前显示杠上炮与四番门槛，下次摸牌前未加番的八万不能胡',{skip:!existsSync(compiler)},async t=>{
  const {state,discard,reply,open}=await setup(t,'H08:850',6,22)
  await discard(2,'2p')
  const ui=await open()
  await ui.use('toggleWaits')
  const panel=JSON.stringify(ui.find(ui.draw(),'class','wait-panel wait-with-notice'))
  assert.ok(panel.includes('2筒，自摸3番 / 点胡3番'))
  assert.ok(panel.includes('杠上炮'))
  await ui.use('toggleWaits')
  await ui.choose('pass')
  const d=ui.page.data.passWinDialog
  assert.match(d.context,/2筒.*杠上炮.*3番/)
  assert.match(d.disclosure,/下次摸牌前.*4番/)
  await ui.use('closePassWin',{match:{class:'choice-back'}})
  assert.equal((await state(1)).game.passedFan,undefined)
  await ui.choose('pass')
  await ui.use('submitPassWin')
  assert.equal((await state(1)).game.passedFan,3)
  assert.equal((await state(3)).game.passedFan,undefined)
  await discard(3,'1m')
  await reply(2,'pon')
  await discard(2,'2m')
  await reply(3,'openKan')
  await discard(3,'7p')
  await discard(0,'8m')
  const {game}=await state(1)
  assert.equal(game.pending.tile,'8m')
  assert.ok(!game.options.some(o=>o.kind==='win'))
  assert.match(hints.waitHint(game,-1).notice,/下次摸牌前.*4番/)
  assert.equal((await reply(1,'pass')).game.passedFan,undefined)
})

test('过胡并碰后预选弃牌，提示仍生效，较高番仍可点胡',{skip:!existsSync(compiler)},async t=>{
  const {state,discard,reply,open}=await setup(t,'G07-14',5,45,0)
  await discard(2,'3s')
  const ui=await open()
  await ui.choose('pon')
  assert.match(ui.page.data.passWinDialog.disclosure,/下次摸牌前.*2番/)
  await ui.use('submitPassWin')
  const match={'data-index':ui.page.g.players[0].hand.indexOf('2s')}
  await ui.use('pick',{match})
  const hint=ui.page.data.readyHint
  assert.match(hint.notice,/下次摸牌前.*2番/)
  assert.match(hint.cards.find(c=>c.tile==='7s').fan,/需加番/)
  assert.match(hint.cards.find(c=>c.tile==='5s').fan,/点胡2番/)
  await ui.use('pick',{match})
  await discard(2,'5s')
  assert.equal((await state(1)).game.winOffer.fan,2)
  assert.equal((await reply(1,'win')).game.results.at(-1).result.totalFan,2)
})

for(const [key,steps,label,fan] of [[54,43,'抢杠胡',2],[373,73,'海底炮',3],[430,45,'杠上花',4]]){
  test('重连后的'+label+'提示与当场结算一致',async t=>{
    const {open,state,reply,drawWin}=await setup(t,'offer:'+key,5,steps)
    const {game}=await state(1)
    const hint=hints.waitHint(game,-1)
    assert.ok(hint.notice.includes(label))
    const self=game.phase==='turn'
    const tile=self ? game.drawn : game.pending.tile
    assert.ok(hint.cards.find(c=>c.tile===tile).fan.includes((self?'自摸':'点胡')+fan+'番'))
    if(self){
      assert.equal(hint.discard,'')
      if(existsSync(compiler)){
        const ui=await open()
        const match={'data-index':game.players[0].hand.lastIndexOf(tile)}
        await ui.use('pick',{match})
        assert.equal(ui.page.data.readyHint.notice,'')
        await ui.use('pick',{match})
        assert.match(ui.page.data.passWinDialog.context,/杠上花.*4番/)
        assert.ok(!ui.page.data.passWinDialog.disclosure)
        await ui.use('closePassWin')
      }
    }
    const end=self ? await drawWin() : await reply(1,'win')
    assert.equal(end.game.results.at(-1).result.totalFan,fan)
  })
}

test('已封顶过胡不再提示还能接更高番',{skip:!existsSync(compiler)},async t=>{
  const {open}=await setup(t,'offer:74',5,20)
  const ui=await open()
  await ui.choose('pass')
  assert.match(ui.page.data.passWinDialog.context,/5番/)
  assert.match(ui.page.data.passWinDialog.disclosure,/封顶.*下次摸牌前不能再接炮/)
})
