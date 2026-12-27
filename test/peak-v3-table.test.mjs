import test from 'node:test'
import assert from 'node:assert/strict'
import {mounted} from './wechat-page.mjs'
import {settlement,standings} from '../miniprogram/mahjong/peak-display.js'

const dayMs=86400000,season=Date.parse('2027-01-05T00:00:00+08:00'),day=season+8*dayMs
const first={rulesVersion:3,season,day,endsAt:day+dayMs,number:23,limit:16,today:4,completed:4,
  result:{number:23,tier:'黄金',previous:1000,rating:1000,delta:0,score:20,scoringVersion:6},
  summary:{previous:1000,previousTier:'黄金',total:-200,average:0.25,baseDelta:-10,firstBonus:6,delta:0,
    references:[-3,0,1,3].map((score,i)=>({name:'机器人'+i,score}))}}
const challenge={rulesVersion:3,season,day,limit:4,today:4,number:4,
  duel:{id:'D',role:'attack',opponent:'小林',stake:7,deadline:day+dayMs},summary:{total:38}}
function content(node){
  return typeof node==='string'?node:(node?.children||[]).map(content).join('')
}
function table(t,peak,call=async()=>{throw Error('unexpected request')},wx={}){
  const notices=[],nav=[]
  const ui=mounted('table',{call},{
    showToast:o=>notices.push(o.title),navigateBack:()=>nav.push('back'),
    navigateTo:()=>nav.push('share'),redirectTo:o=>nav.push(o.url),...wx})
  const p=ui.page
  p.active=true
  p.g={phase:'ended',matchFinished:true}
  p.scoreBots=[false,true,true,true]
  p.setData({...p.g,round:4,roundLimit:4,sheet:'result',peak:settlement(peak),
    players:[0,1,2,3].map(seat=>({seat,name:'牌友'+seat,score:0}))})
  t.after(()=>{p.active=false;clearTimeout(p.timer)})
  return {...ui,p,notices,nav,has:handler=>!!ui.find(ui.draw(),'bindtap',handler),text:()=>content(ui.draw())}
}

test('下届常规以同牌平均净分和服务端完整场数结算，首场展示保底，后续不带奖励',t=>{
  const ui=table(t,first)
  const text=ui.text()
  assert.match(text,/本场巅峰分 0（1000 → 1000）/)
  assert.match(text,/四局净分 -200.*同牌平均 \+0\.25.*基础 -10.*首场 \+6.*保底 0 分/)
  assert.match(text,/机器人0 -3.*机器人3 \+3/)
  assert.match(text,/今日第 1 场.*本季常规已完成 4 场.*还差 1 场/)
  assert.match(text,/24 点前.*未完扣 12 分/)
  assert.doesNotMatch(text,/平局算半胜|同牌 .* 胜|undefined|NaN|净赢奖励|活跃扣分/)
  assert.ok(ui.has('shareFinal'))
  ui.p.setData({peak:settlement({...first,today:8,completed:5,
    result:{...first.result,delta:-10,rating:990},summary:{...first.summary,firstBonus:0,delta:-10}})})
  assert.match(ui.text(),/本场巅峰分 -10（1000 → 990）.*基础 -10/)
  assert.match(ui.text(),/今日第 2 场.*本季常规已完成 5 场.*已满 5 场/)
  assert.doesNotMatch(ui.text(),/首场|保底|还差|平局算半胜/)
})

test('常规和战书离桌前说明北京时间截止点、未完后果，已完局数不误算下一场',t=>{
  const ui=table(t,{...first,today:0,completed:0,summary:null,result:null})
  ui.p.setData({phase:'turn',round:1,matchFinished:false,sheet:'menu'})
  assert.match(ui.text(),/常规 1\/4/)
  assert.match(ui.text(),/今日第 1 场.*本季常规已完成 0 场/)
  assert.match(ui.text(),/北京时间 1月14日 00:00.*续打.*未完记 0 分.*不计完整场次/)
  ui.p.setData({peak:settlement({...first,today:4,summary:null,result:null})})
  assert.match(ui.text(),/今日第 2 场.*未完扣 12 分/)
  ui.p.setData({peak:settlement({...challenge,today:1,summary:null}),round:2})
  assert.match(ui.text(),/挑战.*小林.*7 分.*北京时间 1月14日 00:00.*续打.*未完扣 7 分/)
  ui.p.setData({peak:settlement({...challenge,duel:{...challenge.duel,role:'defense'},today:1,summary:null})})
  assert.match(ui.text(),/守擂.*小林.*对方完赛.*未完.*7 分/)
  ui.p.setData({phase:'ended',sheet:'result'})
  assert.ok(ui.has('next'))
  assert.match(ui.text(),/已打 1\/4 局/)
  assert.doesNotMatch(ui.text(),/待结算|已完成 5 场/)
})

test('战书第四局只展示本人净分，等待统一结算，不能出图、再开常规或误读对方',async t=>{
  const writes=[]
  const ui=table(t,challenge,async a=>writes.push(a))
  assert.match(ui.text(),/挑战.*小林.*7 分.*我的四局净分 \+38.*待结算/)
  assert.match(ui.text(),/北京时间 1月14日 00:00.*统一结算.*不计常规场次/)
  assert.doesNotMatch(ui.text(),/战绩结算图|巅峰分|已打满|同牌|升段|胜|败|undefined|NaN/)
  assert.ok(!ui.has('nextPeak') && !ui.has('shareFinal') && !ui.has('next'))
  await ui.p.shareFinal()
  await ui.p.nextPeak()
  assert.deepEqual(writes,[])
  assert.deepEqual(ui.nav,[])
  ui.p.setData({sheet:''})
  assert.match(ui.text(),/待结算.*返回榜单/)
  assert.ok(!ui.has('nextPeak'))
  await ui.use('finishMatch')
  assert.deepEqual(ui.nav,['back'])
})

test('下届常规今日打满 16 局后结算与收起态都不再开场，旧赛季仍按 64 局和同牌胜数',async t=>{
  const calls=[]
  const ui=table(t,{...first,today:16},async (a,b)=>{calls.push([a,b]);return {room:{id:'r'}}})
  for(const sheet of ['result','']){
    ui.p.setData({sheet})
    assert.match(ui.text(),/今日已打满 4 场/)
    assert.ok(!ui.has('nextPeak'))
    await ui.p.nextPeak()
  }
  assert.equal(calls.length,0)
  const old={season:season-14*dayMs,day:season-dayMs,number:32,today:16,
    result:{...first.result,scoringVersion:5},summary:{previous:1000,previousTier:'黄金',total:0,wins:1.5,delta:0}}
  ui.p.setData({sheet:'result',peak:settlement(old)})
  assert.match(ui.text(),/同牌 1.5 胜.*平局算半胜/)
  assert.doesNotMatch(ui.text(),/同牌平均|常规已完成|24 点前/)
  await ui.use('nextPeak')
  assert.deepEqual(Object.keys(calls[0][1]).sort(),['day','played','roundLimit','season'])
  ui.p.setData({peak:settlement({...old,today:64})})
  assert.match(ui.text(),/今日已打满 64 局/)
  assert.ok(!ui.has('nextPeak'))
})

test('再开一场携带下届规则版本及赛季累计局数，连点只写一次',async t=>{
  const done=Promise.withResolvers(),calls=[]
  const ui=table(t,first,(action,body)=>{calls.push([action,{...body}]);return done.promise})
  const request=ui.use('nextPeak')
  await ui.p.nextPeak()
  done.resolve({room:{id:'round/24'}})
  await request
  assert.deepEqual(calls,[['mjpeakstart',{season,day,played:23,roundLimit:4,rulesVersion:3}]])
  assert.deepEqual(ui.nav,['/mahjong/pages/table/table?id=round%2F24'])
})

test('再开一场网络未送达、回包丢失或核对失败，先回读榜单再返回，不能自动再开',async t=>{
  for(const active of [false,true,null]){
    const calls=[]
    const ui=table(t,first,async action=>{
      calls.push(action)
      if(action==='mjpeak' && active!==null)return {active,season,day}
      throw Object.assign(Error('网络中断'),{connection:true})
    })
    await ui.use('nextPeak')
    await ui.p.nextPeak()
    assert.deepEqual(calls,['mjpeakstart','mjpeak'])
    assert.deepEqual(ui.nav,['back'])
    assert.match(ui.notices[0],active===null?/未确认/:active?/已开.*续打/:/未查到/)
  }
})

test('下届常规开桌成功但跳转失败，从榜单续打，不重复开桌',async t=>{
  const calls=[]
  const ui=table(t,first,async a=>{calls.push(a);return {room:{id:'r'}}},{redirectTo:async()=>{throw Error('failed')}})
  await ui.use('nextPeak')
  await ui.p.nextPeak()
  assert.deepEqual(calls,['mjpeakstart'])
  assert.deepEqual(ui.nav,['back'])
  assert.match(ui.notices[0],/已开.*榜单.*续打/)
})

test('榜单透传下届活动、完整场数和上届挑战结果',()=>{
  const b={mine:{rating:1001.2,completed:2},rows:[{rating:1000.9,completed:5}],previous:[{rating:1003,champion:true}],
    v3:{duel:challenge.duel,completed:2},previousV3:true,previousChallenge:{history:[{delta:1}]}}
  const out=standings(b)
  assert.deepEqual(out.v3,b.v3)
  assert.equal(out.mine.completed,2)
  assert.equal(out.rows[0].completed,5)
  assert.equal(out.previous[0].champion,true)
  assert.deepEqual(out.previousChallenge,b.previousChallenge)
})

test('下届开桌应答晚于切后台，回来只进已开桌；核对仍不明则只回榜单',async t=>{
  for(const ok of [true,false]){
    const done=Promise.withResolvers(),calls=[]
    const ui=table(t,first,async action=>{
      calls.push(action)
      if(action==='mjpeakstart')return done.promise
      throw Error('断网')
    })
    ui.p.onLoad({id:'old'})
    const start=ui.use('nextPeak')
    ui.p.onHide()
    if(ok)done.resolve({room:{id:'new'}})
    else done.reject(Object.assign(Error('超时'),{status:408}))
    await start
    assert.deepEqual(ui.nav,[])
    await ui.p.onShow()
    assert.deepEqual(ui.nav,ok?['/mahjong/pages/table/table?id=new']:['back'])
    assert.deepEqual(calls,ok?['mjpeakstart']:['mjpeakstart','mjpeak'])
  }
})

test('下届跨日后按服务端刷新榜单提示退出，不把同牌参考计算中误当失效',async t=>{
  for(const message of ['今日牌局已更新，请刷新榜单','同牌分计算中，请稍后再点下一局']){
    const noLongerValid=message.includes('刷新榜单')
    const ui=table(t,{...first,today:3,summary:null},async action=>{
      if(action==='mjstate')return {unchanged:true}
      throw Object.assign(Error(message),{status:409})
    })
    ui.p.g={phase:'ended',round:3,matchFinished:false}
    ui.p.setData(ui.p.g)
    await ui.use('next')
    assert.deepEqual(ui.nav,noLongerValid?['back']:[])
    assert.match(ui.notices[0],noLongerValid?/榜单/:/再点下一局/)
    assert.equal(!!ui.p.leftRoom,noLongerValid)
  }
})

test('下届战书过期的已关闭桌回榜单，普通连接问题保留牌面供重连',t=>{
  const ui=table(t,{...challenge,summary:null,today:1})
  ui.p.problem({status:403,message:'暂不能访问'})
  assert.deepEqual(ui.nav,[])
  ui.p.problem({status:404,message:'房间已结束'})
  assert.deepEqual(ui.nav,['back'])
  assert.match(ui.notices[0],/榜单/)
})
