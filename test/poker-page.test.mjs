import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync,existsSync} from 'node:fs'
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import vm from 'node:vm'
import {compiler,mini} from './wechat-page.mjs'
import {localTable} from './local-room.mjs'
import {grantTrial,setTrial,hands as yearHands,read as yearRead,poll as yearPoll} from './newyear-fixture.mjs'
import {act,deal,options,perspective} from '../server/poker/engine.mjs'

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
  const wx={navigateTo:({url})=>{d.destination=url},createInnerAudioContext:()=>d.makeClip?.(),getStorageSync:k=>d.storage.get(k),setStorageSync:(k,v)=>d.storage.set(k,v),
    navigateBack:()=>{d.backs=(d.backs||0)+1},redirectTo:({url})=>{d.destination=url},showModal:dialog=>{d.modal=dialog},
    removeStorageSync:k=>d.storage.delete(k),showToast(o){d.toast=o.title;d.toasts=(d.toasts||0)+1},hideToast(){d.toast=''},
    hideShareMenu(){d.sharing=false},showShareMenu(){d.sharing=true}}
  vm.runInNewContext(read(path+'.js'),{Page:p=>{page=p},getApp:()=>({account}),getCurrentPages:()=>[{},page],wx,require:createRequire(file),
    setTimeout,clearTimeout,setInterval,clearInterval,console})
  page.setData=(patch,cb)=>{Object.assign(page.data,patch); cb?.()}
  t.after(()=>page.onUnload())
  const context={window:{},console}
  vm.runInNewContext(execFileSync(compiler,[path+'.wxml'],{cwd:mini,encoding:'utf8'}),context)
  const render=context.$gwx(path+'.wxml')
  const flat=node=>typeof node!=='object'||node==null?[]:[node,...(node.children||[]).flatMap(flat)]
  const nodes=()=>flat(render(page.data))
  async function controls(){
    const limit=Date.now()+(page.data.motion?.runout?10000:5000)
    while(page.data.controlsPending && Date.now()<limit)await new Promise(next=>setTimeout(next,8))
    assert.equal(page.data.controlsPending,false,'动作结束后必须恢复操作')
  }
  async function tap(selector) {
    if(page.data.controlsPending && !nodes().some(n=>n.attr?.class?.split(/\s+/).includes(selector)))await controls()
    const button=nodes().find(n=>n.attr?.class?.split(/\s+/).includes(selector))
    assert.ok(button,'可见控件 '+selector)
    assert.ok(!button.attr.disabled,'可用控件 '+selector)
    const dataset=Object.fromEntries(Object.entries(button.attr).filter(([k])=>k.startsWith('data-')).map(([k,v])=>[k.slice(5),v]))
    await page[button.attr.bindtap||button.attr.catchtap]({currentTarget:{dataset}})
  }
  const show=async(query={})=>{page.onLoad(query);await page.onShow()}
  return {page,show,tap,nodes,controls,data:page.data}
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
  const context=()=>({children:host.nodes().filter(n=>n.attr?.class?.split(' ').includes('face'))})
  assert.equal(ui(host,'pot').length,1,'输入加注额时仍能看清底池')
  assert.equal(ui(host,'raise-dock').length,1)
  assert.equal(ui(host,'my-cards').length,1)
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
  assert.equal(guest.data.room.hand.stacks[1],9850)
  b.fail('poker','after')
  await guest.tap('call-action')
  assert.equal(guest.data.room.hand.stacks[1],9950-paid)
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
// Exercise compatibility with pre-buy-in solo tables, including their original
// 1/2 pricing, old confirmation drafts and two-blind deal animation.
const startLegacy=page=>page.send('create',{mode:'solo',edition:3,turnSeconds:12})

test('单人练习从自己翻前首次决定，下一手轮庄，离开前可取消',{skip:!compile},async t=>{
  const table=await localTable(t)
  const a=table.device()
  await a.boot()
  const {show,tap,data,page}=mounted(t,a)
  await show()
  await startLegacy(page)
  assert.equal(data.room.players.length,8)
  assert.equal(data.room.hand.actor,data.room.me)
  await tap('toggle-sound')
  await tap('fold-action')
  assert.equal(data.sound,false)
  assert.equal(data.motion.actions[0].kind,'fold')
  for(let i=0;data.room.phase==='playing' && i<75;i++){table.advance(2500);await page.refresh()}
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
  const {page,data,show,tap,controls}=mounted(t,d)
  await show()
  await startLegacy(page)
  await controls()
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
  await startLegacy(page)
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
  await startLegacy(page)
  const sent=[]
  page.send=(op)=>sent.push(op)
  const {id,version}=data.room
  page.play({currentTarget:{dataset:{action:'call',version,id:'another-room'}}})
  data.room.phase='finished'
  page.next({currentTarget:{dataset:{id,version:version-1,op:'next'}}})
  page.next({currentTarget:{dataset:{id,version,op:'next'}}})
  assert.deepEqual(sent,[])
})

test('竖屏玩家可以切换桌布和单位，自定义面板档位只预填，核对后才下注',{skip:!compile},async t=>{
  const table=await localTable(t), device=table.device()
  await device.boot()
  const screen=mounted(t,device), {show,tap,page,data,nodes}=screen
  const select=cls=>nodes().filter(n=>n.attr?.class?.split(' ').includes(cls))
  await show()
  await startLegacy(page)
  const {id,version}=data.room
  assert.equal(data.bb,false)
  assert.equal(data.v.self.balance,'200 积分')
  await tap('my-stack')
  assert.equal(data.bb,true)
  assert.equal(data.green,true)
  assert.equal(data.v.self.balance,'100 BB')
  assert.equal(select('seat').length,7)
  assert.equal(select('hero-seat').length,1)
  assert.equal(select('quick-size').length,0)
  await new Promise(resolve=>setTimeout(resolve,data.motion.controlsAt+15))
  assert.equal(select('quick-size').length,5)
  assert.ok(['高牌','一对'].includes(data.v.made))
  assert.equal(select('table-head').length,0,'牌桌只有一排工具')
  assert.equal(select('ghost-suit').length,0,'未发牌留空')
  assert.equal(select('board-card').length,0)
  assert.equal(select('quick-caption').length,5)
  assert.equal(select('stack').length,8)
  assert.ok(select('stack').every(el=>!el.children.join('').includes('BB')),'桌头共用一个单位')
  assert.equal(select('toggle-felt').length,0)
  assert.equal(select('held-pair').length,7)
  assert.equal(select('toggle-sound').length,1)
  await tap('show-menu')
  await tap('toggle-unit')
  await tap('toggle-felt')
  await tap('close-sheet')
  assert.equal(data.green,false)
  assert.equal(data.v.self.balance,'200 积分')
  assert.equal(data.room.version,version)
  await tap('show-raise')
  await tap('size-option')
  assert.equal(data.sheet,'raise')
  assert.equal(data.amount,200)
  await tap('close-sheet')
  assert.equal(data.room.hand.stacks[data.room.me],10000)
  assert.equal(data.room.version,version)
  await tap('show-menu')
  await tap('toggle-unit')
  await tap('close-sheet')
  await tap('show-raise')
  assert.equal(data.amount,200)
  assert.equal(data.edit,'2')
  assert.ok(Number(select('amount-input')[0].attr.maxlength)>='100.001'.length,'错误小数不能被控件截成可提交金额')
  for(const raw of ['100.001','2.51','3.01','2.555','-1','1.99','100.01','','2e2']) {
    page.size({currentTarget:{dataset:{input:true}},detail:{value:raw}})
    assert.equal(data.invalid,true,raw)
    const confirm=select('confirm-raise')[0]
    assert.ok(confirm.attr.disabled)
    assert.match(confirm.children.join(''),/0\.5 BB/)
  }
  page.size({currentTarget:{dataset:{input:true}},detail:{value:'0.5'}})
  assert.ok(data.invalid)
  assert.match(select('confirm-raise')[0].children.join(''),/范围内的金额/)
  page.size({currentTarget:{dataset:{input:true}},detail:{value:'3.5'}})
  assert.equal(data.amount,350)
  assert.equal(data.invalid,false)
  await tap('confirm-raise')
  assert.equal(data.room.hand.history.at(-1).to,350)
  page.onHide()
  const reopened=mounted(t,device)
  await reopened.show()
  assert.equal(reopened.data.green,false)
  assert.equal(reopened.data.bb,true)
  assert.equal(reopened.data.room.id,id)
  assert.equal(reopened.data.room.hand.stacks[0],9650)
  assert.equal(reopened.data.v.self.balance,'96.5 BB')
})

test('短码仍可加注时先确认全下，仅够跟注时不显示加注入口',{skip:!compile},async t=>{
  const table=await localTable(t), device=table.device()
  await device.boot()
  const {show,page,tap,nodes,data,controls}=mounted(t,device)
  await show()
  const select=cls=>nodes().find(n=>n.attr?.class?.split(' ').includes(cls))
  function short(chips) {
    const hand=deal([chips,20000-chips],0)
    const room={id:'short',number:1,version:chips,code:'123456',mode:'friends',phase:'playing',me:0,
      players:[{name:'本机',total:0},{name:'对手',total:0}],hand:perspective(hand,0),options:options(hand)}
    page.display({room,serverTime:Date.now()})
  }
  short(150)
  await controls()
  await tap('my-stack')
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
  await startLegacy(p.page)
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
  await startLegacy(p.page)
  assert.equal(p.data.green,false)
  assert.equal(p.data.v.self.balance,'200 积分')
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
  await startLegacy(page)
  const id=data.room.id
  assert.equal(select('deal-pair').length,8,'每个座位收到一对暗牌')
  assert.equal(select('moving-chip').length,4,'两份盲注')
  const original=data.motion
  await page.refresh()
  assert.equal(data.motion,original)
  await tap('show-raise')
  await tap('size-option')
  await tap('close-sheet')
  assert.equal(data.motion,original)
  await tap('toggle-sound')
  await tap('show-raise')
  await tap('confirm-raise')
  assert.equal(data.room.id,id)
  assert.equal(select('deal-pair').length,0)
  assert.ok(select('moving-chip').length>=3)
  assert.equal(data.motion.transfers[0].seat,0)
  assert.equal(data.motion.transfers[0].amount,200)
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
  await startLegacy(page)
  await new Promise(resolve=>setTimeout(resolve,data.motion.until+50))
  assert.equal(data.motion,null)
  await tap('show-raise')
  assert.equal(data.amount,200)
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
  assert.equal(data.room.hand.stacks[0],9800)
  assert.equal(data.motion.transfers.filter(t=>t.kind==='bet' && t.seat===0).length,1)
  assert.equal(raises(),1)
  page.display({room:data.room,serverTime:Date.now()})
  assert.equal(raises(),1)
})

async function twoNewSeats(t,current=false) {
  const table=await localTable(t)
  const a=table.device(), b=table.device()
  await Promise.all([a.boot(),b.boot()])
  const host=mounted(t,a), guest=mounted(t,b)
  await host.show()
  if(current)await host.tap('create-friends')
  else await host.page.send('create',{mode:'friends',edition:2}) // exercise an existing second-edition table
  const query={code:host.data.room.code,invite:host.data.room.id}
  await guest.show(query)
  await guest.tap('join-table')
  await host.page.refresh()
  await host.tap('start-table')
  await guest.page.refresh()
  // Keep the two-seat decimal-input suite in BB through the real unit controls.
  await host.tap('my-stack')
  await guest.tap('rival-stack')
  await Promise.all([host.controls(),guest.controls()])
  return {table,host,guest,a,b,query}
}

test('P01–04、06–10 双层池、两张小牌背、预弃撤回、可过提示和快捷实扣',{skip:!compile},async t=>{
  const {host,guest}=await twoNewSeats(t)
  const count=(seat,cls)=>seat.nodes().filter(n=>n.attr?.class?.split(' ').includes(cls)).length
  assert.equal(count(host,'held-pair'),1)
  assert.equal(count(host,'banked'),1)
  assert.equal(count(host,'turn-clock'),1)
  assert.equal(count(guest,'pre-fold'),1)
  await guest.tap('pre-fold')
  assert.equal(guest.data.prefold,true)
  await guest.tap('pre-fold')
  assert.equal(guest.data.prefold,false)
  await guest.tap('pre-fold')
  await host.tap('call-action')
  assert.equal(host.data.v.self.label,'跟注')
  assert.equal(count(host,'my-last'),1)
  await guest.page.refresh()
  assert.equal(guest.data.prefold,false,'无须跟注时保留免费过牌')
  assert.equal(count(guest,'fold-action'),1)
  assert.equal(count(guest,'check-action'),1)
  await guest.tap('fold-action')
  assert.equal(guest.data.sheet,'freeFold')
  await guest.tap('close-sheet')
  await guest.tap('check-action')
  assert.equal(guest.data.v.banked,'2 BB')
  await guest.tap('quick-size')
  assert.equal(guest.data.sheet,'')
  assert.equal(guest.data.room.hand.history.at(-1).to,100)
  assert.equal(guest.data.v.pot,'3 BB')
  assert.equal(guest.data.v.banked,'2 BB')
  assert.equal(guest.data.v.self.label,'下注')
  await host.page.refresh()
  await host.tap('call-action')
  assert.equal(host.data.v.banked,'4 BB')
  assert.equal(host.data.room.hand.board.length,4)
  await guest.page.refresh()
  await guest.tap('fold-action')
  await guest.tap('confirm-fold')
  assert.equal(guest.data.room.phase,'settled')
})

test('P06 翻前预弃在付费决定触发一次，留在后台时取消',{skip:!compile},async t=>{
  const {host,guest}=await twoNewSeats(t)
  await guest.tap('pre-fold')
  guest.page.onHide()
  await guest.page.onShow()
  assert.equal(guest.data.prefold,false)
  await guest.tap('pre-fold')
  await host.tap('quick-size')
  assert.equal(host.data.room.hand.streetBets[0],200)
  await guest.page.refresh()
  assert.equal(guest.data.room.hand.history.at(-1).action,'fold')
  await guest.page.refresh()
  assert.equal(guest.data.room.hand.history.filter(m=>m.action==='fold').length,1)
  assert.equal(guest.data.prefold,false)
})

test('P14、16、17、19、20 控件覆盖补入、确认亮牌、私下发发看、暂停下一手与资料',{skip:!compile},async t=>{
  const {host,guest,b}=await twoNewSeats(t)
  await guest.tap('show-menu')
  await guest.tap('show-topup')
  guest.page.size({currentTarget:{dataset:{input:true}},detail:{value:'20'}})
  assert.equal(guest.data.amount,2000)
  b.fail('poker','after')
  await guest.tap('confirm-topup')
  assert.equal(guest.data.v.self.pending,2000)
  await host.page.refresh()
  await host.tap('fold-action')
  assert.equal(host.data.autoNext,true)
  await host.controls()
  assert.ok(host.data.nextSeconds>0)
  await host.tap('pause-next')
  assert.equal(host.data.nextSeconds,0)
  await host.tap('peek')
  assert.equal(host.data.peek.length,3)
  assert.equal(host.data.room.hand.board.length,0)
  await guest.page.refresh()
  assert.equal(guest.data.peek.length,0)
  assert.equal(guest.data.v.others[0].cards.length,0)
  await guest.tap('offer-show')
  assert.equal(guest.data.sheet,'show')
  await guest.tap('confirm-show')
  await host.page.refresh()
  assert.equal(host.data.v.others[0].cards.length,2)
  await host.tap('seat-stats')
  assert.equal(host.data.sheet,'stats')
  assert.equal(host.data.profile.table.hands,1)
  assert.equal(host.data.profile.history,null)
  await host.tap('close-sheet')
  await guest.tap('next-hand')
  await host.page.refresh()
  await host.tap('next-hand')
  assert.equal(host.data.peek.length,0)
  assert.equal(host.data.room.number,2)
  assert.equal(host.data.room.players[1].added,2000)
})

test('P05/18 等候者重新进入，发下一手才有自己的牌，加入不改活动手牌',{skip:!compile},async t=>{
  const {host,guest,query,table}=await twoNewSeats(t)
  const d=table.device();await d.boot()
  const waiter=mounted(t,d)
  await waiter.show(query)
  await waiter.tap('join-table')
  assert.equal(waiter.data.room.phase,'queued')
  assert.equal(waiter.data.room.hand,null)
  assert.ok(waiter.nodes().find(n=>n.attr?.class==='guest-note'))
  const old=host.data.room.hand
  await host.page.refresh()
  assert.deepEqual(host.data.room.hand,old)
  assert.ok(host.data.v.reserved.length)
  const invitation=host.page.onShareAppMessage()
  assert.ok(invitation.path.includes(query.invite))
  assert.equal(invitation.imageUrl,'/poker/deep.jpg','分享不从在打牌面自动截取图片')
  await host.tap('fold-action')
  await host.tap('next-hand')
  await guest.page.refresh();await guest.tap('next-hand')
  await waiter.page.refresh()
  assert.equal(waiter.data.v.self.cards.length,2)
  assert.equal(waiter.data.room.hand.pot,350)
  assert.equal(waiter.data.room.hand.history[2].action,'straddle')
})

test('P17 结算轮询不会重置倒计时，前台自动准备一次，后台不确认，偏好可关闭',{skip:!compile},async t=>{
  const {host,guest,a}=await twoNewSeats(t)
  await host.tap('fold-action')
  assert.equal(host.page.autoAt,0)
  await host.controls()
  const at=host.page.autoAt
  assert.ok(at>Date.now())
  await guest.page.refresh()
  await guest.controls()
  assert.ok(guest.data.nextSeconds>0)
  guest.page.onHide()
  assert.equal(guest.data.nextSeconds,0)
  await host.page.refresh()
  assert.equal(host.page.autoAt,at)
  const version=host.data.room.version
  await new Promise(resolve=>setTimeout(resolve,Math.max(0,at-Date.now())+300))
  await host.page.refresh()
  assert.equal(host.data.v.ready,true)
  assert.equal(host.data.room.version,version+1)
  assert.equal(host.data.room.number,1)
  assert.equal(host.data.nextSeconds,0)
  await guest.page.onShow()
  assert.equal(guest.data.v.ready,false)
  assert.equal(guest.data.nextSeconds,0)
  await host.tap('show-menu')
  await host.tap('toggle-auto')
  await host.tap('close-sheet')
  assert.equal(a.storage.get('985-poker-view-v1').autoNext,false)
  await guest.tap('next-hand')
  await guest.tap('fold-action')
  await host.page.refresh()
  assert.equal(host.data.room.number,2)
  assert.equal(host.data.nextSeconds,0)
})

test('P20 本人历史开关、撤回立即收回面板，关窗后迟到的查询不复活',{skip:!compile},async t=>{
  const {host,guest,a}=await twoNewSeats(t)
  await host.tap('fold-action')
  await guest.page.refresh()
  await guest.tap('hand-value')
  await guest.tap('scope-history')
  assert.equal(guest.data.historyStats,true)
  await guest.tap('share-stats')
  await host.page.refresh()
  await host.tap('seat-stats')
  await host.tap('scope-history')
  assert.equal(host.data.profile.history.hands,1)
  await guest.tap('hand-value')
  await guest.tap('share-stats')
  await host.page.refresh()
  assert.equal(host.data.historyStats,false)
  assert.equal(host.data.profile.history,null)
  await host.tap('close-sheet')
  let release
  a.faults.push({action:'poker',hold:new Promise(r=>{release=r})})
  const delayed=host.tap('seat-stats')
  try {
    assert.equal(host.data.sheet,'stats')
    await host.tap('close-sheet')
  } finally {release()}
  await delayed
  assert.equal(host.data.sheet,'')
  assert.equal(host.data.profile,null)
})

test('P08/09/10 弧形快捷档双击只扣一次，全下档和免费弃牌二次点原位置均不提交',{skip:!compile},async t=>{
  const {host,guest,a}=await twoNewSeats(t)
  let release
  a.faults.push({action:'poker',hold:new Promise(r=>{release=r})})
  const first=host.tap('quick-size')
  try {
    assert.equal(host.data.busy,true)
    const {id,version}=host.data.room
    await host.page.quick({currentTarget:{dataset:{id,version,n:200}}})
  } finally {release()}
  await first
  assert.equal(host.data.room.hand.history.filter(m=>m.action==='raise').length,1)
  await guest.page.refresh()
  await guest.tap('call-action')
  await guest.tap('fold-action')
  await guest.tap('fold-action')
  assert.equal(guest.data.room.phase,'playing')
  await guest.tap('close-sheet')
  const h=deal([8500,13000,8500],0,{freeFold:true})
  for(const move of [{action:'raise',raiseTo:2600},...['call','fold','check','check','check'].map(action=>({action}))])act(h,h.actor,move)
  const room={...host.data.room,id:'short-all',deadline:Date.now()+45000,players:[...host.data.room.players,{name:'朋友',total:0}],version:100,hand:perspective(h,0),options:options(h)}
  host.page.display({room,serverTime:Date.now()})
  await host.tap('all-size')
  assert.equal(host.data.sheet,'raise')
  assert.equal(host.data.amount,5900)
  await host.tap('close-sheet')
  assert.equal(host.data.room.hand.stacks[0],5900)
  const heads=deal([75,19925],0,{freeFold:true})
  host.page.display({room:{...room,version:101,players:room.players.slice(0,2),hand:perspective(heads,0),options:options(heads)},serverTime:Date.now()})
  await host.tap('call-action')
  await host.tap('call-action')
  assert.equal(host.data.sheet,'allCall')
  assert.equal(host.data.room.hand.stacks[0],25)
  await host.tap('close-sheet')
  assert.equal(host.data.room.version,101)
})

test('P09 输入加注时同桌修改资料和补筹不关闭金额面板，旧决定在下一次本人行动失效',{skip:!compile},async t=>{
  const {host,guest}=await twoNewSeats(t)
  const {id,version}=host.data.room
  await host.tap('show-raise')
  host.page.size({currentTarget:{dataset:{input:true}},detail:{value:'3.5'}})
  const confirm=fromButton(host,'confirm-raise')
  assert.deepEqual([confirm.currentTarget.dataset.id,confirm.currentTarget.dataset.version],[id,version])
  await guest.tap('hand-value')
  await guest.tap('share-stats')
  await host.page.refresh()
  assert.equal(host.data.sheet,'raise')
  assert.equal(host.data.amount,350)
  await host.page.play(confirm)
  assert.equal(host.data.v.self.bet,350)
  await guest.page.refresh()
  await guest.tap('call-action')
  await guest.tap('check-action')
  await host.page.refresh()
  await host.tap('show-raise')
  await host.page.play(confirm)
  assert.equal(host.data.sheet,'raise')
  assert.equal(host.data.v.self.bet,0)
})

const ui=(p,key)=>p.nodes().filter(n=>n.attr?.class?.split(' ').includes(key))
test('新桌01/16 加注滑动留在原桌，松手和取消不扣款，补筹滑动只在下一手生效',{skip:!compile},async t=>{
  const {host,guest}=await twoNewSeats(t,true)
  assert.equal(host.data.room.edition,3)
  const r=host.data.room
  assert.equal(r.ante,true)
  assert.equal(host.data.v.banked,'1 BB')
  const ids=['pot','my-cards','wager','stack','seat'].map(cls=>ui(host,cls).length)
  await host.tap('show-raise')
  assert.equal(ui(host,'raise-dock').length,1)
  assert.equal(ui(host,'shade').length,0)
  assert.deepEqual(['pot','my-cards','wager','stack','seat'].map(cls=>ui(host,cls).length),ids)
  const slider=ui(host,'wager-slider')[0]
  assert.equal(Number(slider.attr.step),50)
  host.page.size({currentTarget:{dataset:{}},detail:{value:844}})
  assert.ok(host.data.invalid)
  assert.ok(ui(host,'confirm-raise')[0].attr.disabled)
  for(const event of ['bindchanging','bindchange'])host.page[slider.attr[event]]({currentTarget:{dataset:{}},detail:{value:850}})
  assert.equal(host.data.amount,850)
  assert.equal(host.data.room.version,r.version)
  assert.equal(host.data.raiseLeft,'91 BB')
  await guest.tap('show-menu')
  await guest.tap('show-topup')
  const top=ui(guest,'topup-slider')[0]
  assert.equal(Number(top.attr.step),50)
  guest.page.size({currentTarget:{dataset:{input:true}},detail:{value:'30.51'}})
  assert.ok(guest.data.invalid && ui(guest,'confirm-topup')[0].attr.disabled)
  guest.page[top.attr.bindchange]({currentTarget:{dataset:{}},detail:{value:3050}})
  assert.equal(guest.data.topupTotal,'129 BB')
  await guest.tap('confirm-topup')
  await host.page.refresh()
  assert.equal(host.data.sheet,'raise')
  assert.equal(host.data.amount,850)
  await host.tap('close-sheet')
  assert.equal(host.data.room.hand.pot,r.hand.pot)
  await host.tap('show-raise')
  await host.tap('confirm-raise')
  assert.equal(host.data.room.hand.history.filter(a=>a.action==='raise').length,1)
  await guest.page.refresh()
  assert.equal(guest.data.v.self.pending,3050)
  await guest.tap('fold-action')
  await guest.tap('next-hand')
  await host.page.refresh()
  await host.tap('next-hand')
  await guest.page.refresh()
  assert.equal(guest.data.v.self.added,3050)
  assert.equal(guest.data.v.self.pending,0)
})

test('新桌02/03 预选只过牌遇加注失效，过或弃遇加注只弃一次',{skip:!compile},async t=>{
  const {host,guest}=await twoNewSeats(t,true)
  assert.equal(guest.data.room.price,0)
  await guest.tap('pre-check')
  assert.equal(guest.data.prefold,'check')
  await host.tap('show-raise')
  await host.tap('confirm-raise')
  await guest.page.refresh()
  assert.equal(guest.data.prefold,false)
  assert.ok(guest.data.room.options.toCall>0)
  await guest.tap('call-action')
  await host.page.refresh()
  await host.tap('pre-checkfold')
  await guest.tap('show-raise')
  await guest.tap('confirm-raise')
  await host.page.refresh()
  assert.equal(host.data.room.phase,'settled')
  assert.equal(host.data.room.hand.history.filter(a=>a.action==='fold').length,1)
})
test('新桌03 预先过牌免费时执行，换街不重复，手动撤销后不执行',{skip:!compile},async t=>{
  const {host,guest}=await twoNewSeats(t,true)
  await guest.tap('pre-check')
  await host.tap('call-action')
  await guest.page.refresh()
  assert.equal(guest.data.room.hand.street,1)
  assert.equal(guest.data.room.hand.history.at(-1).action,'check')
  assert.equal(guest.data.prefold,false)
  await host.page.refresh()
  await host.tap('pre-checkfold')
  await host.tap('pre-checkfold')
  await guest.tap('check-action')
  await host.page.refresh()
  assert.ok(host.data.room.options)
  assert.equal(host.data.prefold,false)
})
test('新桌14/15/18–20 局间互动与举报，保座、回桌、围观与牌权隔离',{skip:!compile},async t=>{
  const {host,guest,a}=await twoNewSeats(t,true)
  await host.tap('fold-action')
  await guest.page.refresh()
  await guest.tap('pause-next')
  await host.tap('seat-stats')
  assert.equal(ui(host,'stats-row').length,7)
  a.fail('poker','after')
  await host.tap('react-like')
  assert.equal(host.data.room.social.likes[1],1)
  await guest.page.refresh()
  assert.equal(ui(guest,'reactions').length,1)
  await guest.tap('seat-stats')
  await guest.tap('mute-seat')
  assert.deepEqual(guest.data.room.social.muted,[0])
  await guest.tap('seat-stats')
  await guest.tap('show-report')
  await guest.tap('confirm-report')
  assert.deepEqual(guest.data.room.social.reported,[0])
  await host.page.refresh()
  await host.tap('show-menu')
  await host.tap('show-away')
  await host.tap('confirm-away')
  assert.ok(host.data.room.players[0].awayUntil)
  assert.equal(ui(host,'next-hand').length,0)
  await guest.page.refresh()
  assert.ok(ui(guest,'away-clock').length)
  await host.tap('resume-seat')
  await host.tap('show-menu')
  await host.tap('show-watch')
  await host.tap('confirm-watch')
  assert.equal(host.data.room.watching,true)
  assert.equal(host.data.room.me,-1)
  assert.equal(host.data.room.hand.holes.flat().length,0)
  for(const key of ['my-cards','pre-fold','next-hand','peek','show-topup','hand-value'])assert.equal(ui(host,key).length,0,key)
  await host.tap('sit-down')
  assert.equal(host.data.room.phase,'queued')
  assert.equal(host.data.room.hand,null)
  assert.equal(host.data.room.players[host.data.room.me].balance,9900)
})

test('新桌07/14 侧栏可静音，下手暂离可撤销，当前手仍正常行动，保座从结算起算',{skip:!compile},async t=>{
  const {host,guest}=await twoNewSeats(t,true)
  const h=host.data.room
  await host.tap('show-menu')
  await host.tap('menu-sound')
  assert.equal(host.data.sound,false)
  await host.tap('show-away-next')
  await host.tap('confirm-away-next')
  assert.ok(host.data.room.awayNext)
  assert.equal(host.data.room.deadline,h.deadline)
  assert.equal(host.data.room.players[0].awayUntil,0)
  assert.ok(host.data.room.options)
  assert.equal(ui(host,'scheduled-away').length,1)
  await guest.page.refresh()
  assert.equal(guest.data.room.awayNext,false)
  await host.tap('show-menu')
  await host.tap('cancel-away-next')
  assert.equal(host.data.room.awayNext,false)
  await host.tap('show-menu')
  await host.tap('show-away-next')
  await host.tap('confirm-away-next')
  await host.tap('fold-action')
  assert.ok(host.data.room.players[0].awayUntil)
  assert.equal(ui(host,'next-hand').length,0)
  await host.tap('resume-seat')
  assert.equal(ui(host,'next-hand').length,1)
  assert.equal(host.data.room.awayNext,false)
  assert.equal(host.data.v.self.chips,9900)
})

// Rendered WXML, real local rooms and fake geometry in CSS pixels. A draft must
// never outlive the editor, take another finger's position, or send on release.
function attachRail(p) {
  const measurements=[]
  p.page.createSelectorQuery=()=>({
    select(sel){this.sel=sel;return this},
    boundingClientRect(cb){this.cb=cb;return this},
    exec(){measurements.push(this)}
  })
  return (sheet,left=40,width=200)=>{
    const q=measurements.shift()
    assert.equal(q?.sel,sheet==='raise'?'.wager-slider':'.topup-slider')
    q.cb({left,width})
    const hit=ui(p,sheet+'-hit')[0]
    if(!hit)return
    const dataset={slide:hit.attr['data-slide']}
    return (kind,clientX,identifier=35)=>{
      const changedTouches=[{identifier,clientX}]
      const touches=kind==='end'||kind==='cancel'?[]:changedTouches
      p.page[hit.attr['bindtouch'+kind]||hit.attr['catchtouch'+kind]]({currentTarget:{dataset},changedTouches,touches})
    }
  }
}
test('新桌01/16 扩大滑杆触区，同指跟手，打断恢复原值，确认不抢拖动',{skip:!compile},async t=>{
  const {host,guest}=await twoNewSeats(t,true)
  const rail=attachRail(host)
  await host.tap('show-raise')
  const {menu:{lo,hi},room,amount}=host.data
  const slide=rail('raise')
  slide('start',140)
  assert.equal(host.data.amount,50*Math.round((lo+hi)/100))
  slide('move',-30,42)
  slide('end',240,42)
  assert.equal(host.data.amount,50*Math.round((lo+hi)/100))
  slide('move',-30)
  assert.equal(host.data.amount,lo)
  slide('move',290)
  assert.equal(host.data.amount,hi)
  await host.tap('confirm-raise')
  assert.equal(host.data.room.version,room.version)
  slide('cancel',125)
  assert.equal(host.data.amount,amount)
  slide('start',43)
  assert.equal(host.data.amount,amount,'按下滑块本身不会跳值')
  slide('move',120)
  slide('end',240)
  assert.equal(host.data.amount,hi)
  assert.equal(host.data.raiseLeft,'0 BB')
  assert.equal(host.data.room.version,room.version)
  await host.tap('close-sheet')
  const top=attachRail(guest)
  await guest.tap('show-menu')
  await guest.tap('show-topup')
  const move=top('topup')
  move('start',238)
  move('move',40)
  assert.equal(guest.data.amount,50)
  move('end',140)
  assert.equal(guest.data.amount,50*Math.round((guest.data.menu.hi+50)/100))
  assert.equal(guest.data.topupTotal,(guest.data.amount+guest.data.v.self.chips)/100+' BB')
  await host.page.refresh()
  assert.equal(host.data.room.version,room.version)
})

test('新桌01 旧触点、迟到的几何回调、横竖切换与返回前台不能复用旧滑杆',{skip:!compile},async t=>{
  const {host}=await twoNewSeats(t,true)
  const rail=attachRail(host)
  await host.tap('show-raise')
  await host.tap('close-sheet')
  await host.tap('show-raise')
  assert.equal(rail('raise'),undefined)
  const old=rail('raise')
  old('start',155)
  host.page.onResize()
  const now=rail('raise',55,180)
  const saved=host.data.amount
  old('move',235)
  old('end',235)
  assert.equal(host.data.amount,saved)
  now('start',145)
  const middle=50*Math.round((host.data.menu.lo+host.data.menu.hi)/100)
  assert.equal(host.data.amount,middle)
  host.page.onHide()
  await host.page.onShow()
  await host.tap('show-raise')
  rail('raise')
  const fresh=host.data.amount
  now('start',240)
  now('end',240)
  assert.equal(host.data.amount,fresh)
  assert.notEqual(fresh,middle)
})

test('积分为初始单位，旧版开过音效也不默认成 BB。点余额和底池即时等值切换，头像仍打开统计',{skip:!compile},async t=>{
  const table=await localTable(t), device=table.device()
  device.storage.set('985-poker-view-v1',{green:false,bb:true,sound:false,autoNext:false,quiet:true})
  await device.boot()
  const p=mounted(t,device), {data:d,tap,page}=p
  await p.show()
  await startLegacy(page)
  assert.deepEqual([d.bb,d.v.self.stack,d.v.pot,d.v.callText],[false,'200','3 积分','2'])
  assert.deepEqual([d.green,d.sound,d.autoNext,d.quiet],[false,false,false,true])
  const {room,motion}=d, count=device.requests.length
  assert.equal(ui(p,'my-stack')[0].attr.catchtap,'preference')
  assert.equal(ui(p,'rival-stack').length,7)
  for(const target of ['my-stack','rival-stack','pot','banked','desk-unit','wager']) {
    const before=d.bb
    await tap(target)
    assert.equal(d.bb,!before)
    assert.equal(d.v.pot,d.bb?'1.5 BB':'3 积分')
    assert.equal(d.v.self.stack,d.bb?'100':'200')
    assert.equal(d.v.seats[6].wager,d.bb?'0.5':'1')
    assert.equal(d.sheet,'')
    assert.equal(d.motion,motion)
    assert.equal(d.room,room)
  }
  assert.equal(device.requests.length,count)
  await tap('hand-value')
  assert.equal(d.sheet,'stats')
  assert.equal(d.focusPlayer.seat,d.room.me)
  await tap('close-sheet')
  await tap('seat-stats')
  assert.equal(d.sheet,'stats')
  assert.equal(d.focusPlayer.photo,d.v.others[0].photo)
  await tap('close-sheet')
  await tap('my-stack')
  page.onHide()
  const restored=mounted(t,device)
  await restored.show()
  assert.equal(restored.data.bb,true)
  assert.equal(restored.data.sound,false)
  await restored.tap('my-stack')
  restored.page.onHide()
  const latest=mounted(t,device)
  await latest.show()
  assert.equal(latest.data.bb,false)
})

test('旧版两种非 BB 偏好汇合为积分，菜单只有一个单位开关',{skip:!compile},async t=>{
  const table=await localTable(t), device=table.device()
  device.storage.set('985-poker-view-v1',{unit:'points',bb:false})
  await device.boot()
  const p=mounted(t,device)
  await p.show()
  await startLegacy(p.page)
  assert.equal(p.data.v.self.stack,'200')
  const hand=p.data.room.hand
  await p.tap('show-menu')
  assert.equal(ui(p,'toggle-scale').length,0)
  assert.equal(ui(p,'toggle-unit').length,1)
  assert.equal(p.data.room.wholePoints,true)
  assert.equal(p.data.v.self.balance,'200 积分')
  assert.equal(p.data.room.hand,hand)
  await p.tap('close-sheet')
  await p.tap('my-stack')
  assert.equal(p.data.v.self.stack,'100')
  await p.tap('pot')
  assert.equal(p.data.v.self.stack,'200')
  p.page.onHide()
  assert.equal(device.storage.get('985-poker-view-v1').unit,'points')
  device.storage.set('985-poker-view-v1',{unit:'desk',compact:true})
  const q=mounted(t,device)
  await q.show()
  assert.equal(q.data.v.self.balance,'200 积分')
  assert.equal(q.data.room.hand.pot,150)
})

test('点桌上的金额时，加注只转换单位。错误输入不能因换算变成一次合法加注',{skip:!compile},async t=>{
  const table=await localTable(t), device=table.device()
  await device.boot()
  const p=mounted(t,device), {data:d,tap,page}=p
  await p.show()
  await startLegacy(page)
  await tap('show-raise')
  const initial=d.room.deadline
  const type=value=>page.size({currentTarget:{dataset:{input:true,unit:d.bb?'bb':'points'}},detail:{value}})
  assert.equal(ui(p,'amount-input')[0].attr.type,'number')
  for(const input of ['5.02','5.5','5.0']){
    type(input)
    assert.ok(d.invalid && ui(p,'confirm-raise')[0].attr.disabled)
  }
  type('5')
  assert.equal(d.amount,250)
  await tap('my-stack')
  assert.deepEqual([d.edit,d.amount,d.summary,d.raiseLeft,d.sheet],['2.5',250,'2.5 BB','97.5 BB','raise'])
  assert.equal(ui(p,'amount-input')[0].attr.type,'digit')
  type('2.51')
  assert.ok(d.invalid)
  await tap('pot')
  assert.equal(d.bb,false)
  assert.ok(d.invalid)
  assert.ok(ui(p,'confirm-raise')[0].attr.disabled)
  type('5.01')
  assert.ok(d.invalid)
  type('5')
  await tap('rival-stack')
  assert.equal(d.summary,'2.5 BB')
  page.size({currentTarget:{dataset:{input:true,unit:'points'}},detail:{value:'8'}})
  assert.equal(d.amount,250,'切换之前的输入回调不能重算新单位')
  assert.equal(d.room.deadline,initial)
  await tap('confirm-raise')
  assert.equal(d.room.hand.history.at(-1).to,250)
  assert.equal(d.room.hand.stacks[0],9750)
})

test('单人每次 12 秒，最后三秒提醒，离屏过期先看弃牌再看机器人，不提交旧滑杆',{skip:!compile},async t=>{
  const table=await localTable(t), device=table.device()
  await device.boot()
  const p=mounted(t,device), {data:d,tap,page}=p
  await p.show()
  await startLegacy(page)
  await p.controls()
  const {id,version,deadline}=d.room
  assert.equal(d.room.turnSeconds,12)
  assert.equal(d.seconds,12)
  assert.match(ui(p,'turn-clock')[0].attr.style,/--elapsed:0deg/)
  table.advance(6000)
  await page.refresh()
  assert.equal(d.seconds,6)
  assert.match(ui(p,'turn-clock')[0].attr.style,/--elapsed:150deg/)
  assert.equal(ui(p,'urgent').length,0)
  await tap('show-raise')
  table.advance(3550)
  await page.refresh()
  assert.equal(d.seconds,3)
  assert.equal(ui(p,'hurry').length,1)
  assert.equal(d.room.deadline,deadline)
  page.onHide()
  table.advance(30000)
  await page.onShow()
  assert.deepEqual([d.room.version,d.room.hand.history.at(-1).timeout,d.v.self.folded,d.sheet],[version+1,true,true,''])
  assert.equal(d.room.hand.stacks[0],10000)
  assert.equal(d.v.myLast,'超时弃牌')
  assert.equal(d.seconds,0)
  assert.match(d.v.history.at(-1).move,/超时弃牌/)
  assert.ok(page.timer._idleTimeout>=1450)
  await page.play({currentTarget:{dataset:{id,version,action:'raise'}}})
  table.advance(1400)
  await page.refresh()
  assert.equal(d.room.version,version+1)
  table.advance(100)
  await page.refresh()
  assert.equal(d.room.version,version+2)
  assert.ok(page.timer._idleTimeout>=1450,'本人弃牌后仍保留下一位的思考间隔')
})

test('好友桌临近截止切回仍可正常跟，超时可过不弃，上一街的确认不能跨街',{skip:!compile},async t=>{
  const {host,guest,table}=await twoNewSeats(t,true)
  assert.equal(host.data.seconds,12)
  host.page.onHide()
  table.advance(10500)
  await host.page.onShow()
  assert.equal(host.data.seconds,2)
  await host.tap('call-action')
  await guest.page.refresh()
  const {id,version}=guest.data.room
  assert.equal(guest.data.seconds,12)
  await guest.tap('fold-action')
  assert.equal(guest.data.sheet,'freeFold')
  assert.match(ui(guest,'sheet-clock')[0].children.join(''),/12.*过/)
  guest.page.onHide()
  table.advance(12200)
  await guest.page.onShow()
  assert.equal(guest.data.room.hand.actor,guest.data.room.me)
  assert.equal(guest.data.room.hand.street,1)
  assert.equal(guest.data.room.hand.history.at(-1).timeout,true)
  assert.equal(guest.data.room.hand.history.at(-1).action,'check')
  assert.equal(guest.data.sheet,'')
  assert.equal(guest.data.seconds,12)
  await guest.page.play({currentTarget:{dataset:{id,version,action:'fold',confirm:'freeFold'}}})
  assert.equal(guest.data.room.version,version+1)
  await guest.tap('check-action')
  assert.equal(guest.data.room.hand.history.at(-1).timeout,undefined)
  assert.equal(guest.data.room.hand.actor,host.data.room.me)
})

test('最后一秒加注丢包，离屏再进先核对，未送达只弃一次，回包丢失只加一次',{skip:!compile},async t=>{
  for(const phase of ['before','after']) {
    const table=await localTable(t), device=table.device()
    await device.boot()
    const p=mounted(t,device), {tap,page,data:d}=p
    await p.show()
    await startLegacy(page)
    await tap('show-raise')
    page.size({currentTarget:{dataset:{input:true}},detail:{value:'5'}})
    assert.equal(d.amount,250)
    table.advance(11500)
    await page.refresh()
    assert.equal(d.seconds,1)
    device.fail('poker',phase)
    device.fail('poker','before') // the connection is still down while reconciling
    await tap('confirm-raise')
    assert.equal(d.uncertain,true)
    assert.ok(d.error.includes('核对'))
    page.onHide()
    table.advance(900)
    await page.onShow()
    assert.equal(d.uncertain,false)
    assert.equal(d.sheet,'')
    assert.equal(d.prefold,false)
    const gotIt=phase==='after'
    assert.equal(device.toast,gotIt?'操作已生效':'这次操作未生效，请按当前牌桌操作')
    for(let i=0;i<2;i++){
      const moves=d.room.hand.history.filter(m=>m.seat===0)
      assert.equal(moves.length,1)
      assert.equal(moves[0].action,gotIt?'raise':'fold')
      assert.equal(!!moves[0].timeout,!gotIt)
      assert.equal(d.room.hand.stacks[0],gotIt?9750:10000)
      await page.refresh()
    }
    page.onHide()
  }
})

test('延迟时钟到零就收起加注，按钮禁用。状态请求受阻时也不能用旧手再发起操作',{skip:!compile},async t=>{
  const table=await localTable(t), device=table.device()
  await device.boot()
  const p=mounted(t,device), {tap,page,data:d}=p
  await p.show()
  await startLegacy(page)
  await tap('show-raise')
  const {id,version}=d.room
  table.advance(11800)
  await page.refresh()
  const held=Promise.withResolvers()
  device.faults.push({action:'poker',hold:held.promise})
  table.advance(200)
  try {
    await new Promise(r=>setTimeout(r,395))
    assert.equal(d.timeUp,true)
    assert.equal(d.seconds,0)
    assert.equal(d.sheet,'')
    assert.ok(['show-raise','call-action','fold-action'].every(k=>ui(p,k)[0].attr.disabled))
    assert.ok(ui(p,'quick-size').every(b=>b.attr.disabled))
    const count=device.requests.length
    await page.play({currentTarget:{dataset:{id,version,action:'call'}}})
    await page.quick({currentTarget:{dataset:{id,version,n:225}}})
    assert.equal(device.requests.length,count)
    assert.equal(d.room.version,version)
  } finally {held.resolve()}
  for(let i=0;i<50&&d.room.version===version;i++)await new Promise(r=>setTimeout(r,20))
  assert.equal(d.room.version,version+1)
  assert.equal(d.room.hand.history.at(-1).timeout,true)
  assert.equal(d.v.myLast,'超时弃牌')
  assert.equal(d.timeUp,false)
})

test('超时弃牌后看完本手会停在结算，手动下一手才继续发牌',{skip:!compile},async t=>{
  const {host,guest,table}=await twoNewSeats(t,true)
  table.advance(12000)
  await host.page.refresh()
  assert.equal(host.data.v.timeout,'超时弃牌')
  assert.equal(host.data.v.done,true)
  assert.ok(host.data.autoNext)
  assert.equal(host.data.nextSeconds,0)
  await guest.page.refresh()
  await guest.controls()
  assert.ok(guest.data.nextSeconds>0)
  await host.tap('next-hand')
  assert.equal(host.data.room.players[0].ready,true)
  await guest.page.refresh()
  await guest.tap('next-hand')
  await host.page.refresh()
  assert.equal(host.data.room.number,2)
  assert.equal(host.data.v.timeout,'')
  assert.equal(host.data.seconds,12)
})

function fromButton(p,name) {
  const node=ui(p,name)[0]
  assert.ok(node,'点击 '+name)
  const dataset=Object.fromEntries(Object.entries(node.attr).filter(([k])=>k.startsWith('data-')).map(([k,v])=>[k.slice(5),v]))
  return {currentTarget:{dataset}}
}

test('练习超时弃牌后，陪练先走一步时旧离桌点击须有提示，取消后无效，重新确认才结束',{skip:!compile},async t=>{
  const table=await localTable(t),device=table.device()
  await device.boot()
  const p=mounted(t,device),{show,page,data,tap}=p
  await show()
  await startLegacy(page)
  table.advance(12200)
  await page.refresh()
  assert.equal(data.room.hand.history.at(-1).action,'fold')
  await tap('show-menu')
  await tap('show-leave')
  const previous=fromButton(p,'confirm-leave')
  table.advance(3000)
  await page.refresh()
  const active=data.room
  assert.ok(active.version>Number(previous.currentTarget.dataset.version))
  await page.leave(previous)
  assert.equal(device.toast,'牌桌已更新，请重新确认')
  assert.equal(data.sheet,'leave')
  assert.equal(data.room,active)
  const cancelled=fromButton(p,'confirm-leave')
  await tap('close-sheet')
  await page.leave(cancelled)
  assert.equal(data.room,active)
  await tap('show-menu')
  await tap('show-leave')
  await tap('confirm-leave')
  assert.equal(data.room,null)
  assert.equal((await device.page.call('poker',{op:'state'})).room,null)
})

test('确认按钮按所见报价执行，换成全下、换单位或重开补入后，旧点击均无效',{skip:!compile},async t=>{
  const {host,guest}=await twoNewSeats(t,true)
  const {page,tap,data:d}=host
  const snapshot=d.room
  await tap('show-raise')
  const small=fromButton(host,'confirm-raise')
  await tap('size-max')
  assert.equal(d.amount,d.room.options.maxRaiseTo)
  await page.play(small)
  assert.equal(d.room,snapshot)
  assert.equal(d.sheet,'raise')
  const all=fromButton(host,'confirm-raise')
  await tap('pot')
  await page.play(all)
  assert.equal(d.room,snapshot)
  await tap('close-sheet')
  await tap('show-raise')
  await tap('size-max')
  const cancelled=fromButton(host,'confirm-raise')
  await tap('close-sheet')
  await tap('show-raise')
  await tap('size-max')
  await page.play(cancelled)
  assert.equal(d.room,snapshot)
  await tap('close-sheet')
  await tap('show-menu')
  await tap('show-topup')
  const original=fromButton(host,'confirm-topup')
  page.changeSize(4500)
  await page.topup(original)
  assert.equal(d.room,snapshot)
  await tap('confirm-topup')
  assert.equal(d.v.self.pending,4500)
  assert.equal(d.v.self.chips,snapshot.hand.stacks[0])
  await guest.page.refresh()
  assert.equal(guest.data.room.players[0].pending,4500)
})

test('菜单、好友、加注和明细打开时，背后的旧跟注和下一手点击不生效',{skip:!compile},async t=>{
  const {host}=await twoNewSeats(t,true)
  const {page,tap,data:d}=host
  const snapshot=d.room
  const call=fromButton(host,'call-action')
  for(const key of ['show-menu','friends-link','show-raise']){
    await tap(key)
    const sheet=d.sheet
    await page.play(call)
    assert.equal(d.room,snapshot)
    assert.equal(d.sheet,sheet)
    await tap('close-sheet')
  }
  await tap('fold-action')
  await host.controls()
  const settled=d.room
  const next=fromButton(host,'next-hand')
  for(const key of ['show-menu','friends-link','result-detail']){
    await tap(key)
    await page.next(next)
    assert.equal(d.room,settled)
    assert.equal(d.v.ready,false)
    await tap('close-sheet')
  }
  await tap('next-hand')
  assert.equal(d.v.ready,true)
})

test('跑牌中记录不抢先报结果，同手刷新和单位切换不中断，派彩后任意时刻才可看明细',{skip:!compile},async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000})
  const device={page:{profile:{id:'one'},call:async()=>({room:null,serverTime:Date.now()})},storage:new Map()}
  const p=mounted(t,device), {page,tap,data:d}=p
  await p.show()
  page.schedule=()=>{}
  const h=deal([10000,10000],0,{wholePoints:true})
  h.holes=[['As','Kc'],['Qh','Qs']]
  h.runout=['Ah','3s','2c','Kh','Ad']
  const render=version=>page.display({serverTime:Date.now(),room:{id:'test',mode:'friends',number:1,edition:3,
    me:0,players:[{name:'我',place:0,total:0},{name:'友',place:1,total:0}],wholePoints:true,version,
    hand:perspective(h,0),phase:h.result?'settled':'playing',deadline:null}})
  act(h,0,{action:'raise',raiseTo:10000})
  render(2)
  await tap('show-menu')
  await tap('show-record')
  assert.equal(ui(p,'summary').length,1)
  act(h,1,{action:'call'})
  render(3)
  const m=d.motion
  assert.equal(d.runout.count,0)
  assert.equal(ui(p,'summary').length,0,'已打开的记录不能露出赢家')
  await tap('close-sheet')
  t.mock.timers.tick(m.board[3].flip+150)
  await tap('pot')
  assert.equal(d.bb,true)
  assert.equal(ui(p,'made-hand')[0].children.join(''),'两对')
  render(4)
  assert.equal(d.motion,m)
  assert.equal(d.runout.count,4)
  await tap('show-menu')
  assert.equal(ui(p,'show-record').length,0)
  assert.equal(ui(p,'show-topup').length,0)
  await tap('close-sheet')
  await tap('seat-stats')
  assert.equal(d.sheet,'')
  assert.equal(ui(p,'result').length,0)
  t.mock.timers.tick(m.awardAt-(m.board[3].flip+150))
  await tap('result-detail')
  assert.ok(ui(p,'summary').length)
  assert.equal(ui(p,'made-hand')[0].children.join(''),'葫芦')
  assert.equal(d.runout,null)
})

test('转牌后离屏取消旧结果。恢复同手不重发，已换手能直接进行第一次操作',{skip:!compile},async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000})
  for(const advanced of [false,true]){
    let number=1,version=1
    let h=deal([10000,10000],0,{wholePoints:true})
    const acts=[]
    const state=()=>({serverTime:Date.now(),room:{id:'restart',number,
      me:0,mode:'solo',edition:3,wholePoints:true,version,turnSeconds:12,
      players:[{place:0,name:'我',total:0},{place:1,name:'对手',total:0}],
      hand:perspective(h,0),options:h.actor===0?options(h):null,phase:h.result?'settled':'playing'}})
    const device={page:{profile:{id:'one'},call:async(_,body)=>{
      if(body.op!=='state'){
        acts.push(body.op)
        assert.equal(body.version,version)
        act(h,0,body)
        version++
      }
      return state()
    }},storage:new Map()}
    act(h,0,{action:'raise',raiseTo:10000})
    const p=mounted(t,device), {tap,page,data:d}=p
    page.schedule=()=>{}
    await p.show()
    act(h,1,{action:'call'})
    version++
    page.display(state())
    assert.ok(d.motion?.runout)
    t.mock.timers.tick(d.motion.board[3].flip+150)
    assert.equal(d.runout.count,4)
    page.onHide()
    if(advanced){
      h=deal([10000,10000],0,{wholePoints:true})
      number++
      version++
    }
    t.mock.timers.tick(15000)
    await page.onShow()
    assert.equal(d.runout,null)
    assert.equal(d.motion,null)
    assert.equal(d.nextSeconds,0)
    assert.deepEqual(acts,[])
    if(advanced){
      await tap('call-action')
      assert.deepEqual(acts,['act'])
      assert.equal(d.room.hand.history.at(-1).action,'call')
    }else{
      await tap('result-detail')
      assert.equal(d.sheet,'record')
      assert.equal(d.v.board.length,5)
    }
    page.onHide()
  }
})

test('预约下手暂离的赢家也先看全下跑牌，好友端不提前显示谁进入保座',{skip:!compile},async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000})
  const device={page:{profile:{id:'player'},call:async()=>({room:null,serverTime:Date.now()})},storage:new Map()}
  const winner=mounted(t,device),other=mounted(t,device)
  const h=deal([10000,10000],0,{wholePoints:true})
  h.holes=[['As','Kc'],['Qh','Qs']]
  h.runout=['Ah','3s','2c','Kh','Ad']
  const paint=(p,me,version)=>{
    const done=!!h.result
    const room={id:'pause',mode:'friends',number:1,edition:3,me,wholePoints:true,version,
      players:[{name:'庄家',place:0,total:0,awayUntil:done?61000:0},{name:'好友',place:1,total:0}],
      awayNext:!done,hand:perspective(h,me),phase:done?'finished':'playing',deadline:null}
    p.page.display({serverTime:Date.now(),room})
  }
  act(h,0,{action:'raise',raiseTo:10000})
  for(const [me,p] of [winner,other].entries()){
    await p.show()
    p.page.schedule=()=>{}
    paint(p,me,2)
  }
  act(h,1,{action:'call'})
  paint(winner,0,3)
  paint(other,1,3)
  const m=winner.data.motion
  assert.ok(m?.runout && m.youWin)
  assert.deepEqual(m.board,other.data.motion.board)
  assert.equal(ui(winner,'resume-seat').length,0)
  assert.equal(ui(winner,'my-cards').length,1)
  assert.equal(ui(other,'shown-away').length,0)
  t.mock.timers.tick(m.board[4].at+246)
  assert.equal(ui(winner,'made-hand')[0].children.join(''),'葫芦')
  assert.equal(ui(winner,'resume-seat').length,0)
  t.mock.timers.tick(m.until)
  assert.equal(ui(winner,'resume-seat').length,1)
  assert.ok(winner.data.awaySeconds[0]>0 && winner.data.awaySeconds[0]<55)
  assert.equal(ui(other,'shown-away').length,1)
  assert.equal(winner.data.nextSeconds,0)
})

async function seeBots(table,p) {
  while(p.data.v.botTurn) {
    const {room,year}=p.data
    assert.equal(room.options,null)
    assert.equal(room.deadline,null)
    assert.equal(ui(p,'acting').length,1)
    assert.equal(ui(p,'turn-clock').length,0)
    assert.equal(ui(p,'next-hand').length,0)
    table.advance(2500)
    await p.page.refresh()
    assert.equal(p.data.year.version,year.version+1)
    assert.equal(p.data.room.hand.history.length,room.hand.history.length+1)
    assert.equal(p.data.room.hand.history.at(-1).seat,room.hand.actor)
  }
}

// A real settled eight-seat hand, with the clock controlled by this test.
// Inspect writes at the boundary rather than assuming that a timer will fire.
function betweenHands(t,n=1) {
  const device={storage:new Map(),page:{profile:{id:'one'}}}
  const p=mounted(t,device),{page}=p
  page.onLoad({event:'ny2027'})
  page.active=page.yearAtTable=true
  page.syncOwner()
  page.data.loading=page.data.autoNext=false
  const hand=deal(Array(8).fill(10000),(4+n)%8,{wholePoints:true,freeFold:true})
  while(!hand.result)act(hand,hand.actor,{action:options(hand).toCall?'fold':'check'})
  const phase=n===yearHands?'complete':'settled'
  const status={event:'ny2027',serverTime:Date.now(),hands:yearHands,setSize:8,completed:n,setScore:0,
    phase,score:0,id:'one-set',version:24,standings:null,
    room:{mode:'solo',id:'one-set',version:24,edition:3,me:0,number:n,phase:'settled',turnSeconds:12,wholePoints:true,
      players:hand.stacks.map((_,place)=>({place,name:'座位'+place,total:0})),hand:perspective(hand,0),options:null,deadline:null}}
  const sent=[]
  page.send=op=>sent.push(op)
  page.display(status)
  return {...p,device,status,sent}
}

test('元旦场内在结算展示后自动发牌，不继承普通练习的关闭偏好，明细、暂停和离屏不会暗发',{skip:!compile},async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000})
  const p=betweenHands(t)
  assert.equal(p.data.nextSeconds,2)
  assert.equal(ui(p,'pause-next').length,1)
  t.mock.timers.tick(1000)
  assert.equal(p.data.nextSeconds,1)
  await p.tap('result-detail')
  t.mock.timers.tick(8000)
  assert.deepEqual(p.sent,[])
  await p.tap('close-sheet')
  assert.equal(p.data.nextSeconds,2)
  t.mock.timers.tick(1999)
  assert.deepEqual(p.sent,[])
  t.mock.timers.tick(1)
  assert.deepEqual(p.sent,['next'])
  t.mock.timers.tick(3000)
  assert.deepEqual(p.sent,['next'])
  for(const stop of ['pause','hide','account','return','error','pending']) {
    const q=betweenHands(t,7)
    assert.equal(q.data.nextSeconds,2)
    if(stop==='pause')await q.tap('pause-next')
    if(stop==='hide')q.page.onHide()
    if(stop==='account')q.device.page.profile.id='other'
    if(stop==='return')await q.tap('year-stop')
    if(stop==='error')q.data.uncertain=true
    if(stop==='pending')q.page.pending={key:'not-yet-verified'}
    t.mock.timers.tick(5000)
    assert.deepEqual(q.sent,[],stop)
    if(stop==='pause'){
      await q.tap('next-hand')
      assert.deepEqual(q.sent,['next'])
    }
  }
})

test('元旦第八手起整圈结算，允许直接退回或开下一场，最后一圈只揭榜',{skip:!compile},async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000})
  for(const n of [8,16,64,yearHands-8,yearHands]){
    const p=betweenHands(t,n)
    assert.equal(ui(p,'year-break').length,1)
    assert.equal(p.data.year.set,n/8)
    assert.equal(p.data.nextSeconds,0)
    assert.equal(ui(p,'next-hand').length,0)
    assert.equal(ui(p,'pause-next').length,0)
    assert.equal(ui(p,'next-set').length,n===yearHands?0:1)
    assert.equal(ui(p,'year-reveal').length,n===yearHands?1:0)
    await p.tap('result-detail')
    await p.tap('close-sheet')
    t.mock.timers.tick(20000)
    assert.deepEqual(p.sent,[])
    await p.tap(n===yearHands?'year-reveal':'next-set')
    assert.deepEqual(p.sent,[n===yearHands?'reveal':'nextSet'])
    p.page.onHide()
  }
  const q=betweenHands(t,8)
  await q.tap('year-exit')
  assert.equal(q.device.backs,1)
  assert.deepEqual(q.sent,[])
})

test('元旦入口先看规则，休息不弃牌，回来仍是同一手，场内可提前发牌',{skip:!compile},async t=>{
  const table=await localTable(t), d=table.device()
  await d.boot()
  await grantTrial(table,d)
  const home=mounted(t,d)
  await home.show()
  await home.tap('year-entry')
  assert.equal(d.destination,'/poker/index?event=ny2027')
  home.page.onHide()
  const s=mounted(t,d)
  await s.show({event:'ny2027'})
  const has=name=>s.nodes().some(n=>n.attr?.class?.split(' ').includes(name))
  assert.equal(s.data.year.phase,'ready')
  assert.equal(s.data.room,null)
  await s.tap('show-help')
  assert.ok(has('year-rules'))
  await s.tap('close-sheet')
  await s.tap('year-play')
  await s.controls()
  assert.equal(s.data.room.number,1)
  assert.equal(s.data.room.players.length,8)
  assert.equal(s.data.room.options.toCall,100)
  assert.ok(s.data.seconds>0&&s.data.seconds<=12)
  assert.ok(has('alarm')&&has('turn-clock')&&!has('stats-link'))
  await s.tap('show-menu')
  assert.ok(!has('toggle-third')&&!has('toggle-ante')&&!has('toggle-auto')&&!has('show-leave'))
  const cards=s.data.room.hand.holes[0]
  table.advance(4710)
  await s.tap('year-pause')
  assert.equal(s.data.room,null)
  assert.equal(s.data.year.phase,'playing')
  assert.equal(s.data.year.completed,0)
  assert.equal(s.data.year.paused,true)
  assert.equal(s.page.turnUntil,0)
  table.advance(2*3600_000)
  await s.tap('year-play')
  assert.equal(s.data.seconds,8)
  await s.controls()
  assert.deepEqual(s.data.room.hand.holes[0],cards)
  await s.tap('show-raise')
  assert.equal(s.data.sheet,'raise')
  assert.ok(has('context-time'))
  s.page.close()
  await s.tap('fold-action')
  assert.equal(s.data.year.completed,1)
  assert.equal(s.data.year.index,1)
  assert.ok(s.data.room.hand.history.length>3)
  assert.deepEqual(s.data.motion.actions.map(a=>[a.kind,a.seat]),[['fold',0]])
  assert.equal(s.data.motion.board.length,0)
  assert.equal(s.data.nextSeconds,0)
  await s.controls()
  assert.equal(s.data.nextSeconds,2)
  assert.ok(s.page.autoAt>Date.now())
  assert.equal(s.data.year.phase,'settled')
  assert.ok(has('next-hand'))
  const balances=s.data.room.hand.stacks
  await s.tap('next-hand')
  assert.equal(s.data.room.number,2)
  const {stacks,committed}=s.data.room.hand
  assert.deepEqual(stacks.map((n,i)=>n+committed[i]),balances.map(n=>n||10000))
  assert.equal(s.data.nextSeconds,0)
  assert.ok(s.page.botUntil>Date.now())
  assert.equal(s.data.room.hand.actor,1)
  assert.equal(s.data.v.price,0)
  assert.equal(s.data.room.deadline,null)
  assert.equal(s.data.year.completed,1)
  assert.equal((await d.page.call('poker',{op:'state'})).room,null)
})

test('元旦未送达、回包丢失和核对失败可恢复，不会覆盖常规待核对动作',{skip:!compile},async t=>{
  const table=await localTable(t),d=table.device()
  await d.boot()
  await grantTrial(table,d)
  const ordinary='985-poker-pending:'+d.page.profile.id
  d.storage.set(ordinary,{key:'keep',title:'开桌'})
  const s=mounted(t,d)
  await s.show({event:'ny2027'})
  d.faults.push({action:'poker',phase:'before'})
  await s.tap('year-play')
  assert.equal(s.data.year.phase,'ready')
  assert.match(d.toast,/未生效/)
  await s.tap('year-play')
  assert.equal(s.data.room.number,1)
  assert.equal(d.toast,'','重新开始成功后不应在首手上留下未生效提示')
  d.faults.push({action:'poker',phase:'after'},{action:'poker',phase:'before'})
  await s.tap('fold-action')
  assert.equal(s.data.uncertain,true)
  await s.tap('verify')
  assert.equal(s.data.year.completed,1)
  assert.equal(s.data.year.phase,'settled')
  await s.controls()
  assert.equal(s.data.nextSeconds,0)
  assert.equal(s.data.uncertain,false)
  assert.match(d.toast,/已生效/)
  await s.tap('year-stop')
  assert.equal(d.toast,'','回到赛程时清除上一手操作提示')
  assert.equal(d.storage.get(ordinary).key,'keep')
  assert.equal(d.storage.has(s.page.pendingRef()),false)
  assert.equal(s.page.autoAt,0)
})

for(const phase of ['before','after'])test('元旦自动发牌'+(phase==='before'?'未送达':'回包丢失')+'，核对后最多只开一手',{skip:!compile},async t=>{
  const table=await localTable(t),d=table.device()
  await d.boot()
  await grantTrial(table,d)
  const p=mounted(t,d)
  await p.show({event:'ny2027'})
  await p.tap('year-play')
  await p.tap('fold-action')
  await p.controls()
  const last=p.data.room
  assert.equal(p.data.nextSeconds,2)
  const original=p.page.send.bind(p.page)
  const ops=[]
  let finish
  const automatic=new Promise(ok=>{finish=ok})
  p.page.send=async(...args)=>{
    ops.push(args[0])
    await original(...args)
    finish()
  }
  d.fail('poker',phase)
  d.fail('poker','before')
  const limit=setTimeout(finish,5000)
  await automatic
  clearTimeout(limit)
  assert.deepEqual(ops,['next'])
  assert.equal(p.data.uncertain,true)
  assert.equal(p.data.room.number,1)
  assert.equal(p.data.nextSeconds,0)
  await p.tap('verify')
  assert.equal(p.data.uncertain,false)
  assert.equal(p.data.year.completed,1)
  assert.equal(p.data.year.net,(last.hand.result.net[0]/100).toString())
  assert.equal(d.storage.has(p.page.pendingRef()),false)
  assert.equal(p.data.nextSeconds,0)
  if(phase==='before'){
    assert.match(d.toast,/未生效/)
    assert.equal(p.data.room.number,1)
    await p.tap('next-hand')
  }else{
    assert.match(d.toast,/已生效/)
    assert.equal(p.data.room.number,2)
    await p.page.next({currentTarget:{dataset:{id:last.id,version:last.version,op:'next'}}})
    assert.deepEqual(ops,['next'])
  }
  const saved=await d.page.call('poker',yearRead)
  assert.equal(saved.room.number,2)
  assert.equal(saved.room.version,p.data.room.version)
  assert.equal(saved.room.hand.actor,1)
  assert.deepEqual(saved.room.hand.stacks.map((n,i)=>n+saved.room.hand.committed[i]),last.hand.stacks.map(n=>n||10000))
})

test('元旦旧榜保留到本人确认续打为止，取消和更换账号不能开场',{skip:!compile},async t=>{
  const {snapshot}=await import('../server/poker/challenge.mjs')
  const result={...snapshot({phase:'revealed',hands:64,score:150,completed:64,references:Array(19).fill(0),
    id:'existing',version:180}),event:'ny2027',serverTime:Date.now()}
  const device={storage:new Map(),page:{profile:{id:'one'},call:async()=>result}}
  const p=mounted(t,device)
  await p.show({event:'ny2027'})
  const sent=[]
  p.page.send=op=>sent.push(op)
  assert.equal(p.data.year.legacy,true)
  assert.equal(p.data.year.net,'+1.5')
  assert.equal(ui(p,'year-row').length,20)
  await p.tap('year-extend')
  assert.match(device.modal.content,/保留前 64 手成绩/)
  device.modal.success({confirm:false})
  assert.deepEqual(sent,[])
  await p.tap('year-extend')
  device.page.profile.id='two'
  device.modal.success({confirm:true})
  assert.deepEqual(sent,[])
  device.page.profile.id='one'
  await p.tap('year-extend')
  device.modal.success({confirm:true})
  assert.deepEqual(sent,['nextSet'])
})

test('元旦第 200 手只允许揭榜，重新进入直接看本人和 19 名模拟选手',{skip:!compile},async t=>{
  const table=await localTable(t),d=table.device()
  await d.boot()
  await grantTrial(table,d)
  let n=0
  const send=(step,ref,extra={})=>d.page.call('poker',{...yearRead,step,key:'trial-'+(++n),
    ...(ref?{id:ref.id,version:ref.version}:{version:0}),...extra})
  let r=await send('start')
  while(r.completed<yearHands-1) {
    if(r.phase!=='playing')r=await send(r.completed%8?'next':'nextSet',r)
    else if(r.room.options)r=await send('act',r,{action:'fold'})
    else {
      table.advance(2500)
      r=await d.page.call('poker',yearPoll(r))
    }
  }
  const s=mounted(t,d)
  await s.show({event:'ny2027'})
  assert.equal(s.data.year.phase,'settled')
  await s.tap('year-play')
  assert.equal(s.data.room.number,yearHands)
  assert.ok(s.data.motion?.holes.length,'从入口继续新一手也要有发牌动作')
  await seeBots(table,s)
  await s.controls()
  if(s.data.room.options)await s.tap('fold-action')
  if(s.data.sheet==='freeFold')await s.tap('confirm-fold')
  await seeBots(table,s)
  await s.controls()
  assert.equal(s.data.year.completed,yearHands)
  assert.equal(s.data.year.mine,null)
  assert.equal(s.page.autoAt,0)
  assert.ok(!s.nodes().some(n=>n.attr?.class?.includes('next-hand')))
  await s.tap('year-reveal')
  assert.equal(s.data.room,null)
  assert.equal(s.data.year.phase,'revealed')
  const again=mounted(t,d)
  await again.show({event:'ny2027'})
  assert.equal(again.data.year.mine.rank,s.data.year.mine.rank)
  assert.equal(again.nodes().filter(n=>n.attr?.class?.split(' ').includes('year-row')).length,20)
})

test('不完整的成功回复不会抹掉待核对编号，也不会提示未生效或继续第 201 手',{skip:!compile},async t=>{
  const table=await localTable(t),d=table.device()
  await d.boot()
  await grantTrial(table,d)
  const s=mounted(t,d)
  await s.show({event:'ny2027'})
  const call=d.page.call.bind(d.page)
  const altered=[]
  d.page.call=async(...args)=>{
    const r=await call(...args)
    if(args[1]?.op!=='newYear'||!altered.length)return r
    return altered.shift()(r)
  }
  altered.push(()=>null, r=>{delete r.accepted;return r})
  await s.tap('year-play')
  assert.equal(s.data.uncertain,true)
  assert.ok(d.storage.get(s.page.pendingRef()).key)
  assert.doesNotMatch(d.toast||'',/未生效/)
  await s.tap('verify')
  assert.equal(s.data.uncertain,false)
  assert.equal(s.data.room.number,1)
  assert.match(d.toast,/已生效/)
  assert.equal(d.storage.has(s.page.pendingRef()),false)
  await s.tap('year-stop')
  altered.push(r=>({...r,phase:'revealed',completed:yearHands,room:null,standings:[]}))
  await s.page.refresh()
  assert.equal(s.data.uncertain,true)
  assert.doesNotMatch(s.data.year.action,/201/)
  await s.tap('verify')
  assert.equal(s.data.year.phase,'playing')
  assert.equal(s.data.uncertain,false)
})

test('前往元旦赛前按原桌说明影响，不给无时限的旧练习桌误报自动弃牌',()=>{
  const {yearActions}=createRequire(import.meta.url)('../miniprogram/poker/newyear.js')
  let prompt
  const ui={...yearActions({showModal:info=>{prompt=info.content}}),pauseNext(){},data:{room:{mode:'solo'},yearAllowed:true}}
  ui.openYear()
  assert.doesNotMatch(prompt,/超时|自动弃牌/)
  ui.data.room.turnSeconds=12
  ui.openYear()
  assert.match(prompt,/超时/)
})

test('回包挂起时换微信身份，原局只在切回原号后且只结算一次',{skip:!compile},async t=>{
  const table=await localTable(t)
  const a=table.device(), b=table.device()
  await a.boot()
  await b.boot()
  await grantTrial(table,a)
  const s=mounted(t,a), original=a.page
  await s.show({event:'ny2027'})
  await s.tap('year-play')
  await s.controls()
  const game=s.data.room.id, ref=s.page.pendingRef()
  let release,received
  const receivedNow=new Promise(ok=>{received=ok}), hold=new Promise(ok=>{release=ok})
  const call=original.call.bind(original)
  original.call=async (...args)=>{
    const result=await call(...args)
    if(args[1]?.step==='act') {
      received()
      await hold
    }
    return result
  }
  const writing=s.tap('fold-action')
  await receivedNow
  assert.ok(a.storage.has(ref))
  s.page.onHide()
  a.page=b.page
  await s.page.onShow()
  assert.equal(s.data.yearDenied,true)
  assert.equal(s.data.year,null)
  assert.equal(s.data.room,null)
  assert.equal(ui(s,'year-play').length,0)
  assert.equal(ui(s,'show-help').length,0)
  release()
  await writing
  assert.equal(s.data.room,null)
  assert.equal(s.data.year,null)
  assert.ok(a.storage.has(ref))
  s.page.onHide()
  a.page=original
  await s.page.onShow()
  assert.equal(s.data.room.id,game)
  assert.equal(s.data.year.completed,1)
  await s.controls()
  assert.equal(s.data.nextSeconds,0)
  assert.equal(a.storage.has(ref),false)
  assert.match(a.toast,/已生效/)
  await s.tap('next-hand')
  assert.equal(s.data.room.number,2)
  await assert.rejects(b.page.call('poker',yearRead),e=>e.status===403)
})

test('未获准的账号不展示大厅、候桌和桌内入口，直达被拒绝，撤回权限后不残留牌面',{skip:!compile},async t=>{
  const table=await localTable(t),owner=table.device(),other=table.device()
  await owner.boot()
  await other.boot()
  await grantTrial(table,owner)
  const main=mounted(t,other)
  await main.show()
  assert.equal(ui(main,'year-entry').length,0)
  main.page.openYear()
  assert.equal(other.destination,undefined)
  await main.tap('create-friends')
  assert.equal(ui(main,'year-wait').length,0)
  await main.tap('show-leave')
  await main.tap('confirm-leave')
  await startLegacy(main.page)
  await main.tap('show-menu')
  assert.equal(ui(main,'year-link').length,0)
  assert.equal(ui(main,'show-leave').length,1)
  main.page.onHide()
  const direct=mounted(t,other)
  await direct.show({event:'ny2027'})
  assert.equal(direct.data.yearDenied,true)
  assert.equal(direct.data.year,null)
  assert.equal(direct.data.room,null)
  assert.equal(ui(direct,'year-play').length,0)
  assert.equal(ui(direct,'verify').length,0)
  assert.equal(ui(direct,'show-help').length,0)
  assert.equal(direct.page.timer,undefined)
  const allowed=mounted(t,owner)
  await allowed.show()
  assert.equal(ui(allowed,'year-entry').length,1)
  await allowed.tap('create-friends')
  assert.equal(ui(allowed,'year-wait').length,1)
  allowed.page.onHide()
  const game=mounted(t,owner)
  await game.show({event:'ny2027'})
  await game.tap('year-play')
  assert.ok(game.data.room?.options)
  setTrial(table,null)
  await game.page.refresh()
  assert.equal(game.data.room,null)
  assert.equal(game.data.year,null)
  assert.equal(game.data.yearDenied,true)
  assert.equal(game.page.turnUntil,0)
  assert.equal(game.page.botUntil,0)
  assert.equal(game.data.seconds,0)
  assert.equal(game.data.motion,null)
  await allowed.page.onShow()
  assert.equal(ui(allowed,'year-wait').length,0)
  assert.equal(ui(allowed,'show-leave').length,1)
})

test('元旦切后台仍计时，超时弃牌直接结清并停住，下一手机器人丢回包重试不连走',{skip:!compile},async t=>{
  const table=await localTable(t),d=table.device()
  await d.boot()
  await grantTrial(table,d)
  const p=mounted(t,d),{page,data,tap}=p
  await p.show({event:'ny2027'})
  await tap('year-play')
  assert.equal(data.seconds,12)
  await p.controls()
  const {version,id,deadline}=data.room
  await tap('desk-unit')
  assert.equal(data.room.deadline,deadline)
  table.advance(9550)
  await page.refresh()
  assert.equal(data.seconds,3)
  assert.equal(ui(p,'urgent').length,1)
  await tap('show-raise')
  assert.equal(ui(p,'hurry').length,1)
  page.onHide()
  assert.equal(data.room,null)
  table.advance(30000)
  await page.onShow()
  assert.ok(data.room.hand.history.length>3)
  assert.equal(data.room.version,version+1)
  assert.equal(data.year.completed,1)
  assert.equal(data.v.timeout,'超时弃牌')
  assert.equal(data.nextSeconds,0)
  assert.equal(data.sheet,'')
  assert.equal(data.seconds,0)
  assert.equal(ui(p,'acting').length,0)
  await page.play({currentTarget:{dataset:{id,version,action:'raise'}}})
  assert.equal(data.room.version,version+1)
  await tap('next-hand')
  assert.equal(data.room.hand.actor,1)
  assert.equal(ui(p,'acting').length,1)
  assert.ok(page.timer._idleTimeout>=1450)
  table.advance(2500)
  d.fail('poker','after')
  await page.refresh()
  assert.equal(data.uncertain,true)
  table.advance(9000)
  await tap('verify')
  assert.equal(data.room.hand.actor,2)
  assert.equal(data.room.hand.history.length,3)
  assert.equal(data.room.version,version+3)
  assert.equal(data.uncertain,false)
  assert.ok(page.timer._idleTimeout>=1450)
  page.onHide()
  table.advance(10000)
  await page.onShow()
  assert.equal(data.room.hand.actor,2,'后台回来先显示原来这位陪练')
  assert.ok(page.timer._idleTimeout>=1450)
  await page.refresh()
  assert.equal(data.room.hand.actor,3)
})

test('元旦暂停和继续分别核对未送达及回包丢失，暂停时没有倒计时或自动动作',{skip:!compile},async t=>{
  const table=await localTable(t),d=table.device()
  await d.boot()
  await grantTrial(table,d)
  const p=mounted(t,d),{page,data,tap}=p
  await p.show({event:'ny2027'})
  await tap('year-play')
  const {id,hand,deadline}=data.room
  table.advance(4400)
  d.fail('poker','before')
  await tap('year-stop')
  assert.equal(data.room.id,id)
  assert.equal(data.room.deadline,deadline)
  assert.match(d.toast,/暂停未生效/)
  d.fail('poker','after')
  await tap('year-stop')
  assert.equal(data.room,null)
  assert.equal(data.year.paused,true)
  assert.equal(data.seconds,0)
  assert.equal(page.turnUntil,0)
  assert.match(d.toast,/暂停已生效/)
  table.advance(3600_000)
  d.fail('poker','before')
  await tap('year-play')
  assert.equal(data.room,null)
  assert.equal(data.year.paused,true)
  assert.match(d.toast,/继续未生效/)
  d.fail('poker','after')
  await tap('year-play')
  assert.equal(data.room.id,id)
  assert.deepEqual(data.room.hand,hand)
  assert.equal(data.motion,null,'继续旧手不重演发牌')
  assert.equal(data.seconds,8)
  assert.match(d.toast,/继续已生效/)
  await tap('call-action')
  assert.equal(data.room.hand.actor,1)
  assert.equal(data.room.hand.history.at(-1).action,'call')
})

test('元旦服务临时拒绝与资格关闭分别处理，丢失回包仍能核对原操作',{skip:!compile},async t=>{
  const table=await localTable(t),d=table.device()
  await d.boot()
  await grantTrial(table,d)
  const p=mounted(t,d)
  await p.show({event:'ny2027'})
  const ask=d.page.call.bind(d.page)
  let rejects=2
  d.page.call=async(...args)=>{
    if(rejects>0) {
      if(rejects===2)await ask(...args)
      rejects--
      throw Object.assign(new Error('请求失败'),{status:403})
    }
    return ask(...args)
  }
  await p.tap('year-play')
  assert.equal(p.data.yearDenied,false)
  assert.equal(p.data.uncertain,true)
  assert.equal(ui(p,'verify').length,1)
  assert.ok(d.storage.has(p.page.pendingRef()))
  await p.tap('verify')
  assert.equal(p.data.room.number,1)
  assert.equal(p.data.seconds,12)
  assert.match(d.toast,/已生效/)
  assert.equal(p.data.uncertain,false)
  assert.equal(d.storage.has(p.page.pendingRef()),false)
})

test('元旦另一端已续打，找回暂停回执后应提示现在仍在计时，重开直达当前行动',{skip:!compile},async t=>{
  const table=await localTable(t),d=table.device()
  await d.boot()
  await grantTrial(table,d)
  const p=mounted(t,d)
  await p.show({event:'ny2027'})
  await p.tap('year-play')
  const {id}=p.data.room
  d.fail('poker','after')
  d.fail('poker','before')
  await p.tap('year-stop')
  assert.equal(p.data.uncertain,true)
  const paused=await d.page.call('poker',yearRead)
  assert.ok(paused.paused)
  await d.page.call('poker',{...yearRead,step:'resume',version:paused.version,id,key:'elsewhere'})
  table.advance(6000)
  await p.tap('verify')
  assert.equal(p.data.room.id,id)
  assert.equal(p.data.seconds,6)
  assert.doesNotMatch(d.toast,/暂停已生效/)
  assert.match(d.toast,/计时|继续|恢复/)
  p.page.onHide()
  const reopened=mounted(t,d)
  await reopened.show({event:'ny2027'})
  assert.equal(reopened.data.room?.id,id)
  assert.equal(reopened.data.seconds,6)
  assert.equal(ui(reopened,'turn-clock').length,1)
  await reopened.tap('year-stop')
  reopened.page.onHide()
  const restful=mounted(t,d)
  await restful.show({event:'ny2027'})
  assert.equal(restful.data.room,null)
  assert.equal(restful.data.year.paused,true)
  await restful.tap('year-play')
  assert.equal(restful.data.seconds,6)
  assert.equal(restful.data.motion,null)
})

test('元旦结算后返回赛程再发下一手仍能看到八席发牌',{skip:!compile},async t=>{
  const table=await localTable(t),d=table.device()
  await d.boot()
  await grantTrial(table,d)
  const p=mounted(t,d)
  await p.show({event:'ny2027'})
  await p.tap('year-play')
  await p.tap('fold-action')
  await seeBots(table,p)
  await p.tap('year-stop')
  assert.equal(p.data.room,null)
  await p.tap('year-play')
  assert.equal(p.data.room.number,2)
  assert.equal(p.data.room.hand.actor,1)
  assert.equal(p.data.motion?.holes.length,8)
})

test('Z4-T 单人练习先选买入再开桌，取消、过期确认和重复确认均不多开',{skip:!compile},async t=>{
  const sent=[]
  const device={storage:new Map(),page:{profile:{id:'player'},call:async(_,body)=>{
    if(body.op!=='state')sent.push(body)
    return {room:null,serverTime:Date.now()}
  }}}
  const p=mounted(t,device),{page,data,tap}=p
  await p.show()
  await tap('start-solo')
  assert.equal(data.sheet,'buyin')
  assert.equal(data.amount,50000)
  assert.equal(ui(p,'buyin-option').length,10)
  const old={currentTarget:{dataset:{draft:data.draft,amount:50000,unit:'points'}}}
  await tap('close-sheet')
  await tap('start-solo')
  await page.confirmBuyin(old)
  await tap('buyin-10')
  assert.equal(data.amount,500000)
  assert.equal(sent.length,0)
  const fresh={currentTarget:{dataset:{draft:data.draft,amount:500000,unit:'points'}}}
  await Promise.all([tap('confirm-buyin'),page.confirmBuyin(fresh)])
  assert.deepEqual(sent.map(b=>[b.op,b.mode,b.edition,b.turnSeconds,b.buyIn]),[['create','solo',3,12,500000]])
})

test('Z4-T 三盲换算、结算补入、断线核对和下手到账按同一份桌内账本显示',{skip:!compile},async t=>{
  const {DatabaseSync}=await import('node:sqlite')
  const {createPoker}=await import('../server/poker/rooms.mjs')
  const db=new DatabaseSync(':memory:')
  let now=10000, fault=''
  const bots={
    roster:()=>Array.from({length:7},(_,i)=>({model:'z4t',name:'Z4-T·'+(i+1)})),
    decide:async model=>({model,action:'fold'})
  }
  const game=createPoker({db,now:()=>now,bots})
  t.after(()=>{game.close();db.close()})
  const profile={id:'player',name:'我'}, sent=[]
  const device={storage:new Map(),page:{profile,call:async(_,body)=>{
    sent.push(body)
    if(body.op==='topup'&&fault==='before')throw Error('未送达')
    const state=await game.request(profile,body)
    if(body.op==='topup'&&fault==='after')throw Error('回包丢失')
    return state
  }}}
  const p=mounted(t,device),{page,data:d,tap}=p
  await p.show()
  await tap('start-solo')
  await tap('confirm-buyin')
  assert.equal(d.room.cash,true)
  await p.controls()
  await tap('mid-buyin')
  assert.equal(d.sheet,'topup')
  assert.equal(ui(p,'buyin-option').length,9)
  await tap('close-sheet')
  assert.equal(sent.filter(b=>b.op==='topup').length,0)
  assert.deepEqual([d.v.stakes,d.v.pot,d.v.self.balance,d.v.callText],['5/10/20','35 积分','1000 积分','20'])
  assert.deepEqual(d.v.others.map(s=>s.shortName),bots.roster().map(s=>s.name))
  await tap('desk-unit')
  assert.deepEqual([d.v.stakes,d.v.pot,d.v.self.balance,d.v.callText],['0.5/1/2','3.5 BB','100 BB','2'])
  await tap('show-menu')
  assert.equal(ui(p,'toggle-third').length,0)
  await tap('toggle-ante')
  assert.match(device.toast,/前注 0.5 BB/)
  await tap('show-raise')
  const type=value=>page.size({currentTarget:{dataset:{input:true,unit:'bb'}},detail:{value}})
  type('4.31')
  assert.ok(d.invalid)
  type('4.3')
  assert.deepEqual([d.amount,d.raiseLeft],[2150,'95.7 BB'])
  await tap('my-stack')
  assert.deepEqual([d.edit,d.summary,d.raiseLeft],['43','43 积分','957 积分'])
  await tap('confirm-raise')
  for(let i=0;i<7;++i){now+=2500;await page.refresh()}
  await p.controls()
  assert.equal(d.room.phase,'settled')
  assert.equal(d.v.self.balance,'1035 积分')
  assert.equal(d.v.self.total,'+35 积分')
  assert.ok(d.nextSeconds>=7)
  await tap('show-topup')
  assert.equal(d.nextSeconds,0)
  assert.equal(ui(p,'buyin-option').length,9)
  assert.equal(ui(p,'topup-slider').length,0)
  const stale=fromButton(p,'confirm-topup')
  await tap('buyin-8')
  assert.equal(d.topupTotal,'9035 积分')
  await page.topup(stale)
  assert.equal(sent.filter(b=>b.op==='topup').length,0)
  fault='before'
  await tap('confirm-topup')
  assert.match(device.toast,/未生效/)
  assert.equal(d.v.self.pending,0)
  await tap('show-topup')
  await tap('buyin-8')
  fault='after'
  await tap('confirm-topup')
  assert.match(device.toast,/已生效/)
  assert.equal(ui(p,'show-topup').length,0)
  assert.equal(d.v.self.pendingText,'8000 积分')
  assert.equal(d.v.self.balance,'1035 积分')
  assert.equal(d.v.self.total,'+35 积分')
  assert.equal(sent.filter(b=>b.op==='topup').length,2)
  assert.ok(sent.filter(b=>b.op==='state').every(b=>b.cashVersion===1))
  await tap('next-hand')
  assert.equal(d.room.number,2)
  assert.equal(d.v.stakes,'5/10/20(5)')
  assert.equal(d.v.self.chips+d.room.hand.committed[0],9035*50)
  assert.equal(d.v.self.addedText,'8000 积分')
  assert.equal(d.v.self.pending,0)
  assert.equal(d.v.self.total,'+35 积分')
  await tap('desk-unit')
  assert.equal(ui(p,'ante-value')[0].children.join(''),'4')
  assert.equal(d.v.self.total,'+3.5 BB')
})

test('Z4-T 输光后不自动发牌，已补入才继续，超过买入上限可带走全部余额',{skip:!compile},async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000})
  const h=deal(Array(8).fill(50000),4,{cash:true,wholePoints:true})
  while(!h.result)act(h,h.actor,{action:'fold'})
  const initial={id:'test',mode:'solo',edition:3,number:7,cash:true,phase:'settled',me:0,version:4,topUpMax:500000,
    players:h.stacks.map((_,place)=>({place,name:place?'Z4-T·'+place:'我',bot:!!place,total:0})),hand:perspective(h,0)}
  initial.hand.stacks[0]=0
  const sent=[]
  const device={storage:new Map(),page:{profile:{id:'one'},call:async(_,body)=>{
    if(body.op!=='state')sent.push(body)
    return {room:initial,serverTime:Date.now()}
  }}}
  const p=mounted(t,device),{tap,data:d,page}=p
  page.schedule=()=>{}
  await p.show()
  t.mock.timers.tick(15000)
  assert.equal(d.nextSeconds,0)
  assert.equal(ui(p,'next-hand').length,0)
  await page.next({currentTarget:{dataset:{id:'test',version:4,op:'next'}}})
  assert.equal(sent.length,0)
  await tap('show-topup')
  await tap('buyin-10')
  assert.equal(d.topupTotal,'10000 积分')
  await tap('close-sheet')
  const update=(version,chips,pending)=>{
    const room=structuredClone(initial)
    room.version=version
    room.topUpMax=0
    room.hand.stacks[0]=chips
    room.players[0].pending=pending
    page.display({room,serverTime:Date.now()})
  }
  update(5,0,500000)
  assert.equal(ui(p,'next-hand').length,1)
  assert.equal(ui(p,'show-topup').length,0)
  update(6,501750,0)
  assert.equal(d.v.self.balance,'10035 积分')
  assert.equal(ui(p,'next-hand').length,1)
  assert.equal(ui(p,'show-topup').length,0)
})

test('Z4-T 局中买入生效前可继续出牌，出局看下一手，独赢后仅可离桌',{skip:!compile},async t=>{
  const h=deal([50000,...Array(7).fill(500000)],4,{cash:true,wholePoints:true})
  let room={id:'cash',mode:'solo',edition:3,number:1,cash:true,phase:'playing',me:0,version:1,topUpMax:450000,
    players:h.stacks.map((_,place)=>({place,name:place?'Z4-T·'+place:'我',bot:!!place,total:0,invested:place?500000:50000})),
    hand:perspective(h,0),options:options(h)}
  const sent=[]
  const device={storage:new Map(),page:{profile:{id:'one'},call:async(_,body)=>{
    if(body.op==='topup'){
      sent.push(body)
      room=structuredClone(room)
      room.version++
      room.players[0].pending=body.amount
      room.topUpMax=0
    }
    return {room,serverTime:Date.now()}
  }}}
  const p=mounted(t,device),{tap,data:d,page}=p
  page.schedule=()=>{}
  await p.show()
  await p.controls()
  await tap('mid-buyin')
  await tap('buyin-2')
  const old=fromButton(p,'confirm-topup')
  await tap('confirm-topup')
  await page.topup(old)
  assert.equal(sent.length,1)
  assert.equal(d.v.self.pendingText,'2000 积分')
  assert.equal(d.v.self.chips,50000)
  assert.equal(ui(p,'call-action').length,1)
  assert.ok(ui(p,'mid-buyin')[0].attr.disabled)
  const duel=deal([0,500000,0,0,500000,0,0,0],1,{cash:true,wholePoints:true})
  act(duel,1,{action:'fold'})
  const out=structuredClone(room)
  Object.assign(out,{phase:'settled',hand:perspective(duel,0),version:3,number:9,options:null})
  Object.assign(out.players[0],{invested:500000,pending:0})
  page.display({room:out,serverTime:Date.now()})
  await p.controls()
  assert.equal(d.v.others.length,2)
  assert.equal(d.v.extra.length,5)
  assert.equal(ui(p,'next-hand').length,1)
  assert.equal(ui(p,'exit-cash').length,1)
  assert.equal(ui(p,'show-topup').length,0)
  const finished=structuredClone(out)
  Object.assign(finished,{phase:'finished',version:4,canRestart:false})
  finished.hand.stacks[1]=0
  page.display({room:finished,serverTime:Date.now()})
  await p.controls()
  assert.equal(d.v.cashWinner,'Z4-T·4')
  assert.equal(ui(p,'next-hand').length,0)
  assert.equal(ui(p,'exit-cash').length,1)
  assert.equal(d.nextSeconds,0)
})
