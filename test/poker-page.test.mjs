import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync,existsSync} from 'node:fs'
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import vm from 'node:vm'
import {compiler,mini} from './wechat-page.mjs'
import {localTable} from './local-room.mjs'
import {deal,options,perspective} from '../server/poker/engine.mjs'

const read=path=>readFileSync(new URL(path,mini),'utf8')
const path='poker/index'
test('985Poker 是麻将馆首屏独立分包，旧大厅、记分和练习留在原处',()=>{
  const app=JSON.parse(read('app.json'))
  assert.equal(app.entryPagePath,'hall/pages/lobby/lobby')
  assert.ok(app.subPackages.some(p=>p.root==='poker' && p.pages.includes('index')))
  const lobby=read(app.entryPagePath+'.wxml')
  assert.match(lobby,/url="\/poker\/index"/)
  assert.match(lobby,/985Poker/)
  assert.match(lobby,/url="\/pages\/table\/table"/)
  assert.match(lobby,/bindtap="openPractice"/)
  assert.equal(JSON.parse(read(path+'.json')).pageOrientation,'portrait')
  assert.equal(JSON.parse(read(app.entryPagePath+'.json')).pageOrientation,'landscape')
})

const compile=existsSync(compiler)

test('整副牌的点数和四色花色对应中文牌名，未公开的底牌不生成牌面',{skip:!compile},()=>{
  const {describe}=createRequire(import.meta.url)('../miniprogram/poker/view.js')
  const ctx={window:{},console}
  vm.runInNewContext(execFileSync(compiler,[path+'.wxml'],{cwd:mini,encoding:'utf8'}),ctx)
  const draw=ctx.$gwx(path+'.wxml')
  const hand=deal([10000,10000],0)
  const room={players:[{name:'我'},{name:'牌友'}],me:0,phase:'playing',hand:perspective(hand,0)}
  const flat=n=>n&&typeof n==='object'?[n,...(n.children||[]).flatMap(flat)]:[]
  const suits={s:['黑桃','♠'],h:['红桃','♥'],c:['梅花','♣'],d:['方块','♦']}
  for(const [suit,[label,symbol]] of Object.entries(suits)){
    for(const value of '23456789TJQKA'){
      const rank=value==='T'?'10':value
      room.hand.holes[0]=[value+suit,value+(suit==='c'?'d':'c')]
      const faces=flat(draw({room,v:describe(room)})).filter(n=>n.attr?.class?.split(' ').includes('face'))
      assert.equal(faces.length,2)
      const [first]=faces
      assert.equal(first.attr.ariaLabel,label+rank)
      assert.ok(first.attr.class.split(' ').includes('suit-'+suit))
      assert.ok(first.attr.class.split(' ').includes('rank-'+rank),label+rank)
      assert.deepEqual(Array.from(first.children,n=>n.children.join('')),[rank,symbol])
    }
  }
})

function mounted(t,d) {
  let page
  const file=new URL(path+'.js',mini)
  const account={ensureProfile:()=>d.page.ensureProfile(),call:(...args)=>d.page.call(...args),get profile(){return d.page.profile}}
  const wx={createInnerAudioContext:()=>d.makeClip?.(),getStorageSync:k=>d.storage.get(k),setStorageSync:(k,v)=>d.storage.set(k,v),
    removeStorageSync:k=>d.storage.delete(k),showToast(o){d.toast=o.title;d.toasts=(d.toasts||0)+1},
    hideShareMenu(){d.sharing=false},showShareMenu(){d.sharing=true}}
  vm.runInNewContext(read(path+'.js'),{Page:p=>{page=p},getApp:()=>({account}),wx,require:createRequire(file),
    setTimeout,clearTimeout,setInterval,clearInterval,console})
  page.setData=(patch,cb)=>{Object.assign(page.data,patch); cb?.()}
  t.after(()=>page.onUnload())
  const context={window:{},console}
  vm.runInNewContext(execFileSync(compiler,[path+'.wxml'],{cwd:mini,encoding:'utf8'}),context)
  const render=context.$gwx(path+'.wxml')
  const flat=node=>typeof node!=='object'||node==null?[]:[node,...(node.children||[]).flatMap(flat)]
  const nodes=()=>flat(render(page.data))
  async function tap(selector) {
    const button=nodes().find(n=>n.attr?.class?.split(/\s+/).includes(selector))
    assert.ok(button,'可见控件 '+selector)
    assert.ok(!button.attr.disabled,'可用控件 '+selector)
    const dataset=Object.fromEntries(Object.entries(button.attr).filter(([k])=>k.startsWith('data-')).map(([k,v])=>[k.slice(5),v]))
    await page[button.attr.bindtap||button.attr.catchtap]({currentTarget:{dataset}})
  }
  const show=async(query={})=>{page.onLoad(query);await page.onShow()}
  return {page,show,tap,nodes,data:page.data}
}

test('微信控件能从好友邀请入座、双人加注、断线核对、重回原桌并准备下一手',{skip:!compile},async t=>{
  const table=await localTable(t)
  const a=table.device(), b=table.device()
  await Promise.all([a.boot(),b.boot()])
  const host=mounted(t,a), guest=mounted(t,b)
  await host.show()
  await host.tap('create-friends')
  const invite=host.page.onShareAppMessage()
  const url=new URL(invite.path,'https://local')
  assert.equal(url.pathname,'/poker/index')
  assert.equal(url.searchParams.get('code'),host.data.room.code)
  assert.ok(!invite.path.includes(a.page.profile.id))
  await guest.show(Object.fromEntries(url.searchParams))
  assert.equal(guest.data.room,null,'查看邀请不自动入桌')
  await guest.tap('join-table')
  await host.page.refresh()
  await host.tap('start-table')
  await host.tap('show-raise')
  const context=()=>host.nodes().find(n=>n.attr?.class==='bet-context')
  assert.ok(context(),'输入加注额仍能看清手牌和底池')
  const labels=node=>[node.attr?.ariaLabel,...(node.children||[]).flatMap(c=>typeof c==='object'?labels(c):[])].filter(Boolean)
  assert.deepEqual(labels(context()),host.data.v.self.cards.map(c=>c.label))
  await host.tap('confirm-raise')
  const {id,hand,version}=host.data.room
  assert.equal(hand.history.at(-1).action,'raise')
  const paid=hand.streetBets[0]
  assert.ok(paid>=200)
  await guest.page.refresh()
  b.fail('poker','before')
  await guest.tap('call-action')
  assert.equal(guest.data.room.version,version)
  assert.equal(guest.data.room.hand.stacks[1],9900)
  b.fail('poker','after')
  await guest.tap('call-action')
  assert.equal(guest.data.room.hand.stacks[1],10000-paid)
  assert.equal(guest.data.room.hand.history.filter(x=>x.action==='call').length,1)
  assert.equal(guest.data.room.hand.street,1)
  guest.page.onHide()
  await guest.page.onShow()
  assert.equal(guest.data.room.id,id)
  await guest.tap('check-action')
  assert.equal(guest.data.motion.actions[0].seat,1)
  assert.ok(guest.nodes().some(n=>n.attr?.class==='cue cue-check slot-0'))
  await host.page.refresh()
  assert.ok(host.nodes().some(n=>n.attr?.class==='cue cue-check slot-4'))
  await host.tap('show-raise')
  assert.deepEqual(labels(context()),[...host.data.v.board.filter(c=>c.rank),...host.data.v.self.cards].map(c=>c.label))
  await host.tap('confirm-raise')
  assert.match(host.data.v.history.at(-1).move,/^下注/)
  await guest.page.refresh()
  await guest.tap('fold-action')
  assert.equal(guest.data.room.phase,'settled')
  assert.ok(guest.nodes().some(n=>n.attr?.class==='cue cue-fold slot-0'))
  assert.ok(!guest.nodes().some(n=>n.attr?.class==='shown'))
  assert.equal(guest.data.motion.reveals,undefined)
  await guest.tap('next-hand')
  await host.page.refresh()
  await host.tap('next-hand')
  assert.equal(host.data.room.number,2)
  assert.equal(host.data.room.hand.button,1)
})
test('单人练习从自己翻前首次决定，下一手轮庄，离开前可取消',{skip:!compile},async t=>{
  const table=await localTable(t)
  const a=table.device()
  await a.boot()
  const {show,tap,data,page}=mounted(t,a)
  await show()
  await tap('start-solo')
  assert.equal(data.room.players.length,8)
  assert.equal(data.room.hand.actor,data.room.me)
  await tap('toggle-sound')
  await tap('fold-action')
  assert.equal(data.sound,false)
  assert.equal(data.motion.actions[0].kind,'fold')
  for(let i=0;data.room.phase==='playing' && i<75;i++){table.advance(1000);await page.refresh()}
  assert.equal(data.room.phase,'settled')
  await tap('next-hand')
  assert.equal(data.room.number,2)
  await tap('show-menu')
  await tap('show-leave')
  await tap('close-sheet')
  assert.equal(data.room.number,2)
  await tap('show-menu')
  await tap('show-leave')
  await tap('confirm-leave')
  assert.equal(data.room,null)
})

test('切回小程序先核对账号，旧牌和旧回执不带给另一位牌友',{skip:!compile},async t=>{
  const table=await localTable(t)
  const a=table.device(), b=table.device()
  await Promise.all([a.boot(),b.boot()])
  const d={storage:a.storage,page:a.page}
  const {page,data,show,tap}=mounted(t,d)
  await show()
  await tap('start-solo')
  const original=data.room.id
  const oldKey='985-poker-pending:'+a.page.profile.id
  const nextKey='985-poker-pending:'+b.page.profile.id
  const held=Promise.withResolvers()
  a.faults.push({action:'poker',phase:'after',hold:held.promise})
  const sent=tap('call-action')
  assert.ok(a.storage.get(oldKey))
  page.onHide()
  const seen=[]
  a.storage.set(nextKey,{title:'加入',key:'another-device'})
  d.page={profile:b.page.profile,call:(name,body)=>{seen.push(body.key);return b.page.call(name,body)}}
  const refreshing=page.onShow()
  assert.equal(data.room,null,'账号改变后不应显示上一位的牌')
  await refreshing
  assert.deepEqual(seen,['another-device'])
  assert.ok(a.storage.get(oldKey))
  assert.equal(a.storage.get(nextKey),undefined)
  held.resolve()
  await sent
  assert.equal(data.room,null)
  page.onHide()
  d.page=a.page
  await page.onShow()
  assert.equal(data.room.id,original)
  assert.equal(data.room.hand.stacks[0],9900)
  assert.equal(a.storage.get(oldKey),undefined)
})

test('开桌在送达前切后台后返回，等原写完成再核对，原账号只坐一桌',{skip:!compile},async t=>{
  const table=await localTable(t)
  const a=table.device()
  await a.boot()
  const held=Promise.withResolvers()
  const d={storage:a.storage,page:{profile:a.page.profile,async call(n,body){
    if(body.op==='create')await held.promise
    return a.page.call(n,body)
  }}}
  const {show,tap,data,page}=mounted(t,d)
  await show()
  const opened=tap('create-friends')
  const ref='985-poker-pending:'+a.page.profile.id
  page.onHide()
  await page.onShow()
  const waiting=!!a.storage.get(ref)
  held.resolve()
  await opened
  assert.ok(waiting,'在途请求完成前应保留回执')
  assert.equal(data.room.phase,'waiting')
  assert.equal(data.room.id,(await a.page.call('poker',{op:'state'})).room.id)
  assert.equal(a.storage.get(ref),undefined)
  assert.equal(d.sharing,true)
})
test('邀请中断后仍能确认加入，拒绝切换不连环弹窗，旧桌仅一次提醒',{skip:!compile},async t=>{
  const table=await localTable(t)
  const a=table.device(),b=table.device()
  await Promise.all([a.boot(),b.boot()])
  const {room}=await a.page.call('poker',{op:'create',mode:'friends',key:'invite-host'})
  const query={code:room.code,invite:room.id}
  const d={storage:b.storage,page:{async ensureProfile(){throw Object.assign(new Error('已取消'),{status:409})}}}
  const {show,page,data,tap}=mounted(t,d)
  await show(query)
  assert.equal(data.uncertain,true)
  assert.ok(!page.timer,'等待主动重试')
  d.page=b.page
  b.fail('poker','before')
  await page.refresh()
  assert.equal(data.uncertain,true)
  await page.refresh()
  assert.equal(data.sheet,'join')
  assert.equal(data.code,room.code)
  assert.equal(data.room,null)
  await tap('close-sheet')
  await page.refresh()
  assert.equal(data.sheet,'')
  await tap('start-solo')
  assert.equal(d.sharing,false)
  page.onUnload()
  const again=mounted(t,d)
  await again.show(query)
  const count=d.toasts
  await again.tap('fold-action')
  table.advance(500)
  await again.page.refresh()
  assert.equal(d.toasts,count)
  await again.tap('show-menu')
  await again.tap('show-leave')
  await again.tap('confirm-leave')
  assert.equal(again.data.sheet,'join')
  assert.equal(again.data.room,null)
  await again.tap('join-table')
  assert.equal(again.data.room.id,room.id)
})
test('延迟的下一手点击不变成同意重开，相同版本的新桌也不接收旧动作',{skip:!compile},async t=>{
  const table=await localTable(t)
  const a=table.device()
  await a.boot()
  const {show,tap,data,page}=mounted(t,a)
  await show()
  await tap('start-solo')
  const sent=[]
  page.send=(op)=>sent.push(op)
  const {id,version}=data.room
  page.play({currentTarget:{dataset:{action:'call',version,id:'another-room'}}})
  data.room.phase='finished'
  page.next({currentTarget:{dataset:{id,version:version-1,op:'next'}}})
  page.next({currentTarget:{dataset:{id,version,op:'next'}}})
  assert.deepEqual(sent,[])
})

test('竖屏玩家可以切换桌布和单位，弧形快捷加注只预填，核对后才下注',{skip:!compile},async t=>{
  const table=await localTable(t), device=table.device()
  await device.boot()
  const screen=mounted(t,device), {show,tap,page,data,nodes}=screen
  const select=cls=>nodes().filter(n=>n.attr?.class?.split(' ').includes(cls))
  await show()
  await tap('start-solo')
  const {id,version}=data.room
  assert.equal(data.bb,true)
  assert.equal(data.green,true)
  assert.equal(data.v.self.balance,'100 BB')
  assert.equal(select('seat').length,7)
  assert.equal(select('hero-seat').length,1)
  assert.equal(select('quick-size').length,5)
  assert.ok(['高牌','一对'].includes(data.v.made))
  assert.equal(select('table-head').length,0,'牌桌只有一排工具')
  assert.equal(select('ghost-suit').length,0,'未发牌留空')
  assert.equal(select('board-card').length,0)
  assert.equal(select('quick-caption').length,0)
  assert.equal(select('stack').length,8)
  assert.ok(select('stack').every(el=>!el.children.join('').includes('BB')),'桌头共用一个单位')
  assert.equal(select('toggle-felt').length,0)
  assert.equal(select('backs').length,0)
  assert.equal(select('toggle-sound').length,1)
  await tap('show-menu')
  await tap('toggle-unit')
  await tap('toggle-felt')
  await tap('close-sheet')
  assert.equal(data.green,false)
  assert.equal(data.v.self.balance,'10000')
  assert.equal(data.room.version,version)
  await tap('quick-size')
  assert.equal(data.sheet,'raise')
  assert.equal(data.amount,200)
  await tap('close-sheet')
  assert.equal(data.room.hand.stacks[data.room.me],10000)
  assert.equal(data.room.version,version)
  await tap('show-menu')
  await tap('toggle-unit')
  await tap('close-sheet')
  await tap('show-raise')
  assert.equal(data.amount,250)
  assert.equal(data.edit,'2.5')
  assert.ok(Number(select('amount-input')[0].attr.maxlength)>='100.001'.length,'错误小数不能被控件截成可提交金额')
  for(const raw of ['100.001','2.555','-1','1.99','100.01','','2e2']) {
    page.size({currentTarget:{dataset:{input:true}},detail:{value:raw}})
    assert.equal(data.invalid,true,raw)
    const confirm=select('confirm-raise')[0]
    assert.ok(confirm.attr.disabled)
    assert.match(confirm.children.join(''),/两位小数/)
  }
  page.size({currentTarget:{dataset:{input:true}},detail:{value:'3.01'}})
  assert.equal(data.amount,301)
  assert.equal(data.invalid,false)
  await tap('confirm-raise')
  assert.equal(data.room.hand.history.at(-1).to,301)
  page.onHide()
  const reopened=mounted(t,device)
  await reopened.show()
  assert.equal(reopened.data.green,false)
  assert.equal(reopened.data.bb,true)
  assert.equal(reopened.data.room.id,id)
  assert.equal(reopened.data.room.hand.stacks[0],9699)
  assert.equal(reopened.data.v.self.balance,'96.99 BB')
})

test('短码仍可加注时先确认全下，仅够跟注时不显示加注入口',{skip:!compile},async t=>{
  const table=await localTable(t), device=table.device()
  await device.boot()
  const {show,page,tap,nodes,data}=mounted(t,device)
  await show()
  const select=cls=>nodes().find(n=>n.attr?.class?.split(' ').includes(cls))
  function short(chips) {
    const hand=deal([chips,20000-chips],0)
    const room={id:'short',number:1,version:chips,code:'123456',mode:'friends',phase:'playing',me:0,
      players:[{name:'本机',total:0},{name:'对手',total:0}],hand:perspective(hand,0),options:options(hand)}
    page.display({room,serverTime:Date.now()})
  }
  short(150)
  assert.equal(select('quick-size'),undefined)
  assert.match(select('activity').children.join(''),/全下/)
  assert.match(select('show-raise').children.join(''),/全下/)
  await tap('show-raise')
  assert.equal(select('amount-input'),undefined)
  assert.match(select('confirm-raise').children.join(''),/全下至 1\.5 BB/)
  await tap('close-sheet')
  assert.equal(data.room.hand.stacks[0],100)
  short(75)
  assert.equal(select('show-raise'),undefined)
  assert.match(select('activity').children.join(''),/只能跟注或弃牌/)
  assert.ok(select('call-action'))
  assert.ok(select('fold-action'))
})

test('牌桌默认有声，关声即停，偏好跨回桌，恢复不重放整手',{skip:!compile},async t=>{
  const table=await localTable(t), d=table.device()
  await d.boot()
  const events=[]
  d.makeClip=()=>({
    onEnded(fn){this.end=fn},onError(){},play(){events.push(this.src);this.end()},stop(){},destroy(){}
  })
  const p=mounted(t,d)
  await p.show()
  assert.deepEqual(events,[])
  await p.tap('start-solo')
  assert.deepEqual(events,['/poker/sfx/deal.mp3'])
  await new Promise(resolve=>setTimeout(resolve,480))
  assert.deepEqual(events,['/poker/sfx/deal.mp3','/poker/sfx/turn.mp3'])
  await p.page.refresh()
  assert.equal(events.length,2)
  await p.tap('toggle-sound')
  assert.equal(p.data.sound,false)
  const previous=p.data.room.version
  p.page.onHide()
  const resumed=mounted(t,d)
  await resumed.show()
  assert.equal(resumed.data.sound,false)
  assert.equal(events.length,2)
  await resumed.tap('toggle-sound')
  assert.equal(resumed.data.sound,true)
  assert.equal(events.length,3)
  assert.equal(events.at(-1),'/poker/sfx/turn.mp3')
  assert.equal(resumed.data.room.version,previous)
  await resumed.tap('show-menu')
  await resumed.tap('show-record')
  assert.equal(resumed.data.sheet,'record')
  await resumed.tap('close-sheet')
  await resumed.tap('show-menu')
  await resumed.tap('show-help')
  assert.equal(resumed.data.sheet,'help')
  await resumed.tap('close-sheet')
  await resumed.tap('call-action')
  assert.equal(events[3],'/poker/sfx/call.mp3')
})

test('上一版已选深海和筹码，升级后沿用原选择且默认开启声音',{skip:!compile},async t=>{
  const table=await localTable(t), d=table.device()
  await d.boot()
  d.storage.set('985-poker-view-v1',{green:false,bb:false})
  const p=mounted(t,d)
  await p.show()
  await p.tap('start-solo')
  assert.equal(p.data.green,false)
  assert.equal(p.data.v.self.balance,'10000')
  assert.equal(p.data.sound,true)
  await p.tap('toggle-sound')
  assert.equal(d.storage.get('985-poker-view-v1').bb,false)
  assert.equal(d.storage.get('985-poker-view-v1').green,false)
})

test('扑克发底牌与翻公共牌分开，所有反馈均使用本地 MP3 文件',()=>{
  for(const key of ['allin','board','call','check','deal','fold','raise','showdown','sweep','turn','win']){
    const mp3=readFileSync(new URL('poker/sfx/'+key+'.mp3',mini))
    assert.ok(mp3.byteLength>500 && mp3.byteLength<40000,key)
    assert.ok(mp3[0]===255 || mp3.toString('ascii',0,3)==='ID3')
  }
})

test('微信实页同步发牌与筹码，不把预填、取消、重复查询或恢复当作新动作',{skip:!compile},async t=>{
  const table=await localTable(t), d=table.device()
  await d.boot()
  const {show,tap,data,page,nodes}=mounted(t,d)
  const select=key=>nodes().filter(n=>n.attr?.class?.split(' ').includes(key))
  await show()
  await tap('start-solo')
  const id=data.room.id
  assert.equal(select('deal-pair').length,8,'每个座位收到一对暗牌')
  assert.equal(select('moving-chip').length,4,'两份盲注')
  const original=data.motion
  await page.refresh()
  assert.equal(data.motion,original)
  await tap('quick-size')
  await tap('close-sheet')
  assert.equal(data.motion,original)
  await tap('toggle-sound')
  await tap('show-raise')
  await tap('confirm-raise')
  assert.equal(data.room.id,id)
  assert.equal(select('deal-pair').length,0)
  assert.ok(select('moving-chip').length>=3)
  assert.equal(data.motion.transfers[0].seat,0)
  assert.equal(data.motion.transfers[0].amount,250)
  page.onHide()
  assert.equal(select('moving-chip').length,0)
  await page.onShow()
  assert.equal(data.room.id,id)
  assert.equal(data.motion,null)
  assert.equal(select('deal-pair').length,0)
})

test('加注回包未到时不扣筹码或播放，确认后只出现一次，重新读取同一局不重放',{skip:!compile},async t=>{
  const table=await localTable(t),d=table.device()
  await d.boot()
  const events=[]
  d.makeClip=()=>({
    onEnded(fn){this.end=fn},onError(){},play(){events.push(this.src);this.end()},stop(){},destroy(){}
  })
  const {show,tap,data,page,nodes}=mounted(t,d)
  await show()
  await tap('start-solo')
  await new Promise(resolve=>setTimeout(resolve,540))
  assert.equal(data.motion,null)
  await tap('show-raise')
  assert.equal(data.amount,250)
  assert.ok(nodes().some(n=>n.attr?.class?.split(' ').includes('confirm-raise')))
  let release
  d.faults.push({action:'poker',hold:new Promise(r=>{release=r})})
  const sent=tap('confirm-raise')
  const raises=()=>events.filter(e=>e==='/poker/sfx/raise.mp3').length
  try {
    assert.equal(data.busy,true)
    assert.equal(data.motion,null)
    assert.equal(data.room.hand.stacks[0],10000)
    assert.equal(raises(),0)
  } finally {release()}
  await sent
  assert.equal(data.sheet,'')
  assert.equal(data.room.hand.stacks[0],9750)
  assert.equal(data.motion.transfers.filter(t=>t.kind==='bet' && t.seat===0).length,1)
  assert.equal(raises(),1)
  page.display({room:data.room,serverTime:Date.now()})
  assert.equal(raises(),1)
})
