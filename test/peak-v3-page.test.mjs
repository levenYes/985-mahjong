import test from 'node:test'
import assert from 'node:assert/strict'
import {mounted} from './wechat-page.mjs'

const season=Date.parse('2027-01-05T00:00:00+08:00'),ms=86400000,day=season+7*ms
const applicants=[
  {key:'a',name:'小王',rating:1007,stake:7,intents:3},
  {key:'b',name:'小林',rating:1010,stake:10,intents:1},
  {key:'c',name:'小乔',rating:1030,stake:20,intents:0}
]
function registration(phase='intent',other={}){
  return {phase,opensAt:day+ms-900000,closesAt:day+ms,revision:0,targets:[],
    candidates:structuredClone(applicants),intentKey:'',picks:[],...other}
}
function duel(other={}){
  return {id:'r1',role:'defense',opponent:'阿明',stake:7,round:8,issuedAt:day+ms,deadline:day+2*ms,
    reply:'pending',played:0,net:null,active:false,...other}
}
function board(other={}){
  return {
    season,day,endsAt:season+14*ms,qualify:10,official:4,limit:16,today:0,active:false,opponent:'初代',
    mine:{rating:1000,best:1010,played:22,completed:5,prizeEligible:true,tier:'白银',level:1,recorded:22,net:70,rank:4,gap:7},
    rows:[...applicants.toReversed().map(({name,rating,intents},i)=>({rank:i+1,name,rating,intents,tier:'黄金',played:25,completed:6,prizeEligible:true})),
      {rank:4,name:'玩家',tier:'白银',rating:1000,mine:true,intents:2,played:22,completed:5,prizeEligible:true}],
    last:{delta:6,complete:true},previousPrize:true,previous:[{rank:1,name:'上届头名',rating:1111,played:24,prizeEligible:true}],
    v3:{now:day+1,dayNumber:8,completed:5,king:{names:['小王','小李'],net:86},reserved:[],protected:false,
      sent:1,received:0,eligible:true,registration:registration(),duel:null,history:[],lastPenalty:null,...other}
  }
}
function old(){
  return {...board(),v3:undefined,limit:64,weightPercent:50,day:season-ms,season:season-14*ms,endsAt:season,
    previousPrize:false,prize:288,prizeMinimum:20,today:20,last:{complete:true,wins:3,delta:5}}
}
function text(node){
  return node?.children ? node.children.map(text).join('') : String(node)
}
function nodes(root,cls){
  return !root?.children?[]:[...(root.attr?.class?.split(/\s+/).includes(cls)?[root]:[]),...root.children.flatMap(c=>nodes(c,cls))]
}
async function setup(t,initial=board()){
  const state={board:initial,calls:[],urls:[]}
  const {page,use,draw}=mounted('peak',{async call(action,data){
    state.calls.push([action,structuredClone(data)])
    if(action==='mjpeak')return state.read?state.read():state.board
    return state.write(action,data)
  }},{navigateTo:async({url})=>state.urls.push(url)})
  page.visible=true
  t.after(()=>page.onHide())
  const all=cls=>nodes(draw(),cls)
  const node=cls=>all(cls)[0]
  const click=async(cls,key)=>{
    const control=all(cls).find(n=>!key||Object.values(n.attr).includes(key))
    assert.ok(control,cls+' rendered')
    assert.ok(!control.attr.disabled,cls+' enabled')
    const match=Object.fromEntries(Object.entries(control.attr).filter(([attr])=>attr.startsWith('data-')))
    await use(control.attr.bindtap,{match})
  }
  await page.refresh()
  return Object.assign(state,{page,all,node,click,view:()=>text(draw()),writes:()=>state.calls.filter(([a])=>a!=='mjpeak')})
}

test('本届保持原榜、奖金与进桌参数，跨季只开启下一届分支，上届仍按 20 局与 288 元展示',async t=>{
  const u=await setup(t,old())
  assert.match(u.view(),/赛季奖金 288 元.*50%.*上场 3 胜/)
  assert.ok(!u.node('challenge-link'))
  u.write=()=>({room:{id:'旧 桌'}})
  await u.click('peak-enter')
  assert.deepEqual(u.writes(),[['mjpeakstart',{day:season-ms,season:season-14*ms,played:22,roundLimit:4}]])
  u.board=board()
  await u.page.refresh()
  assert.match(u.view(),/第 8 天.*已完.*5 场.*争冠/)
  assert.match(u.view(),/今日牌王.*小王.*小李.*86/)
  assert.match(u.view(),/今日常规.*0 \/ 16 把.*初代.*首场.*保底/)
  assert.match(u.view(),/上场 \+6 分/)
  assert.doesNotMatch(u.view(),/奖金|争奖|288|胜 ·|undefined|NaN/)
  assert.match(text(u.node('peak-row')), /意向 2/)
  assert.match(text(u.node('podium')), /意向 3/)
  await u.click('previous-toggle')
  assert.match(u.view(),/上季奖金 288 元.*20 局.*上届头名.*达标/)
  await u.click('previous-toggle')
  await u.click('stats-toggle','toggleStats')
  assert.match(u.view(),/完整常规.*6 场.*5 场.*争冠/)
  assert.doesNotMatch(u.view(),/奖金|争奖|288|undefined/)
})

test('20 把仍可能少于五个完整场次，未满 4 把提示上榜，常规开局加版本并独立于战书',async t=>{
  const b=board({completed:4,eligible:false,registration:null,dayNumber:6})
  Object.assign(b.mine,{completed:4,played:20,prizeEligible:false})
  const u=await setup(t,b)
  assert.match(u.view(),/还差 1 场.*争冠/)
  assert.doesNotMatch(u.view(),/已获争冠/)
  Object.assign(b.mine,{played:3,rank:null})
  b.today=4
  await u.page.refresh()
  assert.match(u.view(),/再打 1 把上榜/)
  assert.match(u.view(),/未完.*扣 12 分/)
  u.write=()=>({room:{id:'2027/新'}})
  await u.click('peak-enter')
  assert.deepEqual(u.writes(),[['mjpeakstart',{season,day,played:3,roundLimit:4,rulesVersion:3}]])
  assert.ok(u.urls[0].endsWith('2027%2F%E6%96%B0'))
  b.today=16;b.v3.dayNumber=14
  await u.page.refresh()
  assert.ok(u.node('peak-enter').attr.disabled)
  assert.doesNotMatch(u.view(),/明天再来/)
})

test('首周和末日不报名，展开的规则说明完整资格、计分、配对、特殊保护与截止',async t=>{
  const u=await setup(t,board({registration:null,dayNumber:1}))
  await u.click('challenge-link')
  assert.match(u.view(),/第 8 天.*23:45/)
  assert.ok(!u.node('v3-submit'))
  await u.click('pg-link')
  assert.match(u.view(),/14 天.*1000 分.*4 把.*10 把.*5 场/)
  assert.doesNotMatch(u.view(),/奖金|64 局|递减/)
  await u.click('v3-expand','score')
  assert.match(u.view(),/平均.*20.*四舍五入.*12.*6.*保底.*今日牌王.*不加分/)
  await u.click('v3-expand','pair')
  assert.match(u.view(),/同一对.*1 次.*发起.*3 次.*8.*10.*11.*13.*隔.*一轮/)
  assert.match(u.view(),/第 10 天.*并列.*第 11.*12 天.*第 13 天/)
  await u.click('v3-expand','result')
  assert.match(u.view(),/24 小时.*4 把.*20 分.*向上取整.*发起.*未完.*守方/)
  await u.click('pg-link')
  u.board=board({registration:null,dayNumber:14})
  await u.page.refresh()
  if(!u.node('v3-register-tab'))await u.click('challenge-link')
  await u.click('v3-register-tab')
  assert.match(u.view(),/封榜/)
  assert.ok(!u.node('v3-submit'))
})

test('首场前意向只选一人，确认前不写，刷新保留草稿，开常规前可返回，等终选时仍能核对姓名',async t=>{
  const u=await setup(t)
  await u.click('challenge-link')
  assert.match(u.view(),/意向.*23:45.*不自动报名/)
  assert.equal(text(u.node('v3-submit')),'登记意向')
  await u.click('v3-candidate','a')
  await u.click('v3-candidate','b')
  await u.page.refresh()
  assert.match(text(u.node('v3-submit')), /登记意向/)
  await u.click('peak-enter')
  assert.match(u.view(),/未提交.*意向.*开场/)
  await u.click('v3-cancel')
  await u.click('v3-submit')
  assert.match(text(u.node('v3-confirmation')), /小林/)
  assert.doesNotMatch(text(u.node('v3-confirmation')), /小王/)
  assert.equal(u.writes().length,0)
  u.write=()=>{u.board.v3.registration=registration('intent',{revision:1,intentKey:'b'});return u.board}
  await u.click('v3-confirm')
  assert.deepEqual(u.writes(),[['mjpeakregister',{season,day,revision:0,kind:'intent',keys:['b']}]])
  assert.match(u.view(),/已登记.*小林/)
  u.board.v3.registration=registration('waiting',{intentKey:'b',candidates:[],targets:[{key:'b',name:'小林'}],revision:1})
  await u.page.refresh()
  assert.match(u.view(),/已登记.*小林.*23:45/)
  assert.ok(!u.node('v3-submit'))
  u.board.v3.registration=registration('open',{intentKey:'b',revision:1})
  await u.page.refresh()
  assert.match(u.view(),/未报名/)
  assert.ok(u.node('v3-submit').attr.disabled)
  assert.equal(u.writes().length,1)
})

test('正式报名最多两人，确认和取消不暗中提交，保存后可改报或撤回，服务器目标暂不可选时仍可清除',async t=>{
  const u=await setup(t,board({registration:registration('open',{revision:4})}))
  await u.click('challenge-link')
  assert.match(u.view(),/23:45.*24:00.*不分先后/)
  assert.equal(text(u.node('v3-submit')),'正式报名')
  assert.match(text(u.node('v3-candidate')), /小王.*1007.*意向 3.*7 分/)
  await u.click('v3-candidate','a')
  await u.click('v3-candidate','b')
  assert.ok(u.all('v3-candidate')[2].attr.disabled)
  await u.page.refresh()
  await u.click('v3-submit')
  assert.match(text(u.node('v3-confirmation')), /小王.*小林.*配对.*4 把.*扣/)
  await u.click('v3-cancel')
  assert.equal(u.writes().length,0)
  u.write=(_,data)=>{u.board.v3.registration.picks=[...data.keys];u.board.v3.registration.revision++;return u.board}
  await u.click('v3-submit')
  await u.click('v3-confirm')
  assert.match(u.view(),/已报名.*小王.*小林/)
  await u.click('v3-candidate','b')
  await u.click('v3-submit')
  await u.click('v3-confirm')
  u.board.v3.registration=registration('open',{picks:['a'],targets:[{key:'a',name:'小王'}],revision:6,candidates:[]})
  await u.page.refresh()
  assert.match(u.view(),/已报名.*小王/)
  await u.click('v3-candidate','a')
  assert.match(text(u.node('v3-submit')), /撤回报名/)
  await u.click('v3-submit')
  await u.click('v3-confirm')
  assert.match(u.view(),/未报名/)
  assert.deepEqual(u.writes(),[['a','b'],['a'],[]].map((keys,i)=>['mjpeakregister',{season,day,revision:4+i,kind:'apply',keys}]))
})

test('换设备改报和候选消失时保留未提交选择，失效确认不能跨日提交',async t=>{
  const u=await setup(t,board({registration:registration('open')}))
  await u.click('challenge-link')
  await u.click('v3-candidate','a')
  await u.click('v3-submit')
  u.board.v3.registration=registration('open',{revision:1,picks:['b']})
  await u.page.refresh()
  assert.ok(!u.node('v3-confirm'))
  assert.match(u.view(),/已报名.*小林/)
  await u.click('v3-submit')
  assert.match(text(u.node('v3-confirmation')),/小王/)
  u.board.v3.registration.candidates.shift()
  await u.page.refresh()
  assert.ok(!u.node('v3-confirm'))
  assert.ok(u.node('v3-submit').attr.disabled)
  assert.match(u.view(),/小王.*不可选/)
  await u.click('v3-candidate','a')
  await u.click('v3-submit')
  u.board.day+=ms
  u.board.v3.registration=registration('intent')
  await u.page.refresh()
  assert.ok(!u.node('v3-confirm'))
  assert.ok(!u.writes().length)
})

test('收到战书可稍后决定，拒绝前说明奇数代价与例外，确认后不可反悔',async t=>{
  const u=await setup(t,board({dayNumber:9,duel:duel()}))
  assert.match(text(u.node('challenge-link')), /战书/)
  await u.click('challenge-link')
  assert.match(u.view(),/阿明.*7 分.*1月13日.*24:00/)
  await u.click('v3-refuse')
  assert.match(text(u.node('v3-confirmation')), /拒绝.*4 分.*未完.*不扣.*不可改/)
  await u.click('v3-cancel')
  await u.page.refresh()
  assert.equal(u.writes().length,0)
  u.write=()=>{u.board.v3.duel.reply='refuse';return u.board}
  await u.click('v3-refuse')
  await u.click('v3-confirm')
  assert.deepEqual(u.writes(),[['mjpeakreply',{season,day,duelId:'r1',reply:'refuse'}]])
  assert.match(u.view(),/已拒绝.*结算/)
  assert.ok(!u.node('v3-accept')&&!u.node('v3-play')&&!u.node('v3-refuse'))
})

test('已接可稍后再打，满额常规不阻止挑战开局和续桌，完赛只见个人成绩',async t=>{
  const b=board({duel:duel()});b.today=16
  const u=await setup(t,b)
  await u.click('challenge-link')
  await u.click('v3-accept')
  assert.match(text(u.node('v3-confirmation')), /接受.*4 把.*未完.*7 分.*不可改/)
  u.write=()=>{u.board.v3.duel.reply='accept';return u.board}
  await u.click('v3-confirm')
  assert.deepEqual(u.writes(),[['mjpeakreply',{season,day,duelId:'r1',reply:'accept'}]])
  assert.deepEqual(u.urls,[])
  u.write=()=>({room:{id:'table/1'}})
  await u.click('v3-play')
  assert.deepEqual(u.writes()[1],['mjpeakduel',{season,day,duelId:'r1',roundLimit:4}])
  assert.ok(u.urls[0].endsWith('table%2F1'))
  Object.assign(b.v3.duel,{active:true,played:2})
  await u.page.refresh()
  assert.match(text(u.node('v3-play')), /继续挑战/)
  assert.match(u.view(),/2 \/ 4 把/)
  Object.assign(b.v3.duel,{active:false,played:4,net:72,otherNet:-12345})
  await u.page.refresh()
  assert.ok(!u.node('v3-play'))
  assert.match(u.view(),/净分.*72.*结算/)
  assert.doesNotMatch(u.view(),/-12345/)
})

test('发起人不等待回复，即便对方拒绝仍须打完。第 11 天的保护不隐藏之前战书',async t=>{
  const b=board({dayNumber:11,protected:true,reserved:['玩家','小王'],duel:duel({role:'attack'})})
  const u=await setup(t,b)
  await u.click('challenge-link')
  assert.match(u.view(),/未完.*扣 7 分/)
  assert.ok(!u.node('v3-accept')&&!u.node('v3-refuse')&&u.node('v3-play'))
  b.v3.duel.reply='refuse'
  await u.page.refresh()
  assert.ok(u.node('v3-play'))
  await u.click('v3-register-tab')
  assert.match(u.view(),/免收.*仍可.*发起/)
  assert.match(u.view(),/玩家.*小王/)
  assert.ok(u.node('v3-candidate'))
})

test('结算显示个人涨跌和最近未完场，上届封榜保留并列冠军与最后一封战书',async t=>{
  const details={history:[duel({outcome:'lost',delta:0,played:4,reply:'accept',net:27,otherNet:-70}),
    duel({id:'r2',role:'attack',outcome:'refused',delta:4,played:4,reply:'refuse',net:0,otherNet:null})],
    lastPenalty:{day:day-ms,delta:-12,played:2}}
  const u=await setup(t,board(details))
  await u.click('challenge-link')
  await u.click('v3-history-tab')
  assert.match(u.view(),/未完.*2 \/ 4 把.*-12 分/)
  assert.match(u.view(),/守擂成功.*0 分.*27.*-70/)
  assert.match(u.view(),/拒绝.*\+4 分/)
  u.board={...old(),season:season+14*ms,previousV3:true,previousChallenge:details,previous:[
    {name:'小王',rank:1,completed:8,played:32,champion:true,prizeEligible:true},
    {name:'小刘',rank:1,completed:7,played:28,champion:true,prizeEligible:true}]}
  await u.page.refresh()
  assert.ok(!u.node('challenge-link'))
  await u.click('previous-toggle')
  const previous=text(u.node('peak-list'))
  assert.match(previous,/小王.*冠军.*小刘.*冠军/)
  assert.match(previous,/拒绝.*\+4 分/)
  assert.match(previous,/未完.*2 \/ 4 把.*-12 分/)
  assert.doesNotMatch(previous,/奖金|线下发奖/)
})

for(const delivered of [false,true])test('断线核对报名、回应和开桌，'+(delivered?'已生效但丢回包不重复写':'未送达时仍可手动提交'),async t=>{
  const b=board({registration:registration('open')})
  const u=await setup(t,b)
  const failure=()=>{throw Object.assign(Error('网络中断'),{connection:true})}
  u.write=(action,data)=>{
    if(delivered){
      if(action==='mjpeakregister'){b.v3.registration.picks=[...data.keys];b.v3.registration.revision++}
      if(action==='mjpeakreply')b.v3.duel.reply=data.reply
      if(action==='mjpeakduel')b.v3.duel.active=true
      if(action==='mjpeakstart')b.active=true
    }
    failure()
  }
  await u.click('challenge-link')
  await u.click('v3-candidate','a')
  await u.click('v3-submit')
  u.read=failure
  await u.click('v3-confirm')
  assert.match(u.view(),/未确认.*核对/)
  assert.ok(u.node('peak-enter').attr.disabled)
  assert.equal(u.writes().length,1)
  u.read=null
  await u.click('v3-recheck')
  assert.match(u.view(),delivered?/已报名.*小王/:/未报名/)
  assert.equal(!!u.node('v3-submit').attr.disabled,delivered)
  assert.match(u.view(),delivered?/核对.*报名已生效/:/核对.*报名未生效/)
  b.v3.duel=duel()
  await u.page.refresh()
  await u.click('v3-duel-tab')
  await u.click('v3-accept')
  await u.click('v3-confirm')
  assert.equal(u.calls.at(-1)[0],'mjpeak')
  assert.ok(u.node(delivered?'v3-play':'v3-accept'))
  assert.match(u.view(),delivered?/核对.*已接受/:/核对.*待回应/)
  b.v3.duel.reply='accept'
  await u.page.refresh()
  await u.click('v3-play')
  assert.equal(u.calls.at(-1)[0],'mjpeak')
  assert.match(text(u.node('v3-play')),delivered?/继续挑战/:/开始挑战/)
  assert.match(u.view(),delivered?/核对.*挑战已开局/:/核对.*挑战未开局/)
  await u.click('peak-enter')
  assert.equal(u.calls.at(-1)[0],'mjpeak')
  assert.match(text(u.node('peak-enter')),delivered?/继续常规/:/开始常规/)
  assert.match(u.view(),delivered?/核对.*常规已开局/:/核对.*常规未开局/)
  assert.equal(u.writes().length,4)
  assert.deepEqual(u.urls,[])
})

test('重复确认、较晚返回的旧读和页面隐藏不能覆盖已写入的应战结果',async t=>{
  const u=await setup(t,board({duel:duel()}))
  await u.click('challenge-link')
  await u.click('v3-accept')
  let releaseRead,releaseWrite
  u.read=()=>new Promise(resolve=>{releaseRead=resolve})
  const pending=u.page.refresh()
  u.write=()=>new Promise(resolve=>{releaseWrite=resolve})
  const confirm=u.node('v3-confirm').attr.bindtap
  const first=u.page[confirm]()
  await u.page[confirm]()
  assert.equal(u.writes().length,1)
  u.board=board({duel:duel({reply:'accept'})})
  releaseWrite(u.board)
  await first
  releaseRead(board({duel:duel()}))
  await pending
  assert.ok(u.node('v3-play')&&!u.node('v3-accept'))
  u.page.onHide()
  u.page.visible=true;u.read=null
  await u.page.refresh()
  assert.ok(u.node('v3-play'))
})

test('当天首次回榜直接可见昨夜积分变动，点开分辨常规扣分与战书结算，次季能查无人达标',async t=>{
  const b=board({dayNumber:10,history:[duel({outcome:'timeout',delta:-4,reply:'pending'})],
    lastPenalty:{day:day+ms,delta:-12,played:2}})
  b.day=day+2*ms
  const u=await setup(t,b)
  assert.match(text(u.node('v3-overnight')),/昨夜.*-16 分/)
  await u.click('v3-overnight')
  assert.match(u.view(),/未完常规.*-12 分.*我超时未答.*-4 分/)
  u.board={...old(),season:season+14*ms,previousV3:true,previousChallenge:{history:[],lastPenalty:null},
    previous:[{rank:1,name:'小白',rating:1150,played:19,completed:4,champion:false,prizeEligible:false}]}
  await u.page.refresh()
  await u.click('previous-toggle')
  assert.match(text(u.node('peak-list')),/未产生冠军/)
})

test('首次读取、跨赛季轮询和断线重读都声明支持第三版，本届开局仍用旧参数',async t=>{
  const u=await setup(t,old())
  assert.deepEqual(u.calls,[['mjpeak',{rulesVersion:3}]])
  u.board=board()
  await u.page.refresh()
  u.write=()=>{throw Object.assign(Error('网络中断'),{connection:true})}
  await u.click('peak-enter')
  const reads=u.calls.filter(([action])=>action==='mjpeak')
  assert.equal(reads.length,3)
  for(const [,body] of reads)assert.deepEqual(body,{rulesVersion:3})
})

test('两位玩家用真实榜单接口登记、终选、拒绝，发起人未打完仍优先扣全额',async t=>{
  const {season:localSeason,date}=await import('./peak-v3-local.mjs')
  const {users:[a,b],at}=await localSeason(t,8,1000,1007)
  const mount=async user=>{
    const u=mounted('peak',user,{})
    u.page.visible=true
    t.after(()=>u.page.onHide())
    await u.page.refresh()
    assert.ok(u.page.data.board?.v3)
    return u
  }
  const attack=await mount(a),defense=await mount(b)
  const choose=async()=>{
    await attack.use('choose')
    await attack.use('ask',{match:{'data-action':'submit'}})
    await attack.use('approve')
  }
  await attack.use('toggleChallenge')
  await choose()
  await defense.page.refresh()
  assert.match(text(defense.draw()),/意向 1/)
  assert.equal(defense.page.data.board.v3.registration.intentKey,'')
  at(date(9)-900000)
  await attack.page.refresh()
  assert.match(text(attack.draw()),/未报名/)
  a.device.fail('mjpeakregister','after')
  await choose()
  assert.match(text(attack.draw()),/已报名.*玩家2/)
  at(date(9))
  await defense.page.refresh()
  await defense.use('toggleChallenge')
  assert.match(text(defense.draw()),/玩家1.*7 分.*拒绝或未答扣 4 分/)
  const refuse=async()=>{
    await defense.use('ask',{match:{'data-action':'refuse'}})
    await defense.use('approve')
  }
  b.device.fail('mjpeakreply','before')
  await refuse()
  assert.match(text(defense.draw()),/待回应/)
  await refuse()
  assert.match(text(defense.draw()),/已拒绝/)
  at(date(10))
  await attack.page.refresh()
  await defense.page.refresh()
  await attack.use('showPanel',{match:{'data-panel':'history'}})
  assert.match(text(attack.draw()),/我未完赛.*-7 分/)
  assert.match(text(defense.draw()),/对方未完赛.*0 分/)
  assert.equal(attack.page.data.board.mine.rating,993)
  assert.equal(defense.page.data.board.mine.rating,1007)
})
