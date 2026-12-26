import test from 'node:test'
import assert from 'node:assert/strict'
import news from '../miniprogram/weekend-notice.js'
import {mounted} from './wechat-page.mjs'

function findAll(node,cls) {
  if (!node?.children) return []
  return [
    ...(node.attr?.class?.split(/\s+/).includes(cls)?[node]:[]),
    ...node.children.flatMap(child=>findAll(child,cls)),
  ]
}
const label=node=>typeof node==='string'?node:node.children.map(label).join('')
async function contest(t,patch,wx={}) {
  const board={startsAt:Date.UTC(2026,11,11,10),endsAt:Date.UTC(2026,11,13,16),total:48,
    rows:[],open:true,played:0,target:0,...patch}
  const calls=[]
  const ui=mounted('weekend',{call:async(action,body)=>{
    if (action==='mjweekend') return board
    calls.push([action,{...body}])
    return {room:{id:'fixture'}}
  }},{navigateTo:async()=>{},...wx})
  ui.page.visible=true
  t.after(()=>ui.page.onHide())
  await ui.page.refresh()
  return {...ui,calls,board,all:cls=>findAll(ui.draw(),cls)}
}

test('实时榜用暂列数字显示名次、本人进度和有符号的技术分，暂列第一不颁冠军星',async t=>{
  const rows=[1,2,3,4].map((rank,i)=>({position:i,rank,name:'牌友'+rank,mine:i===0,played:16,technical:-3,score:222-i*100}))
  const ui=await contest(t,{rows,total:64,played:16,timed:true,preselected:true})
  assert.equal(ui.all('medal').length,0)
  assert.deepEqual(ui.all('rank').map(label),['1','2','3','4'])
  assert.match(label(ui.draw()),/暂列/)
  assert.equal(ui.all('champion').length,0)
  assert.match(label(ui.all('mine')[0]),/牌友1.*16\/64.*-3.*\+222/)
  assert.match(label(ui.all('personal')[0]),/第\s*1\s*名/)
  assert.match(label(ui.all('personal')[0]),/\+222/)
  assert.equal(ui.all('progress-fill')[0].attr.style,'width:25%')
  await ui.use('toggleRules')
  const rules=label(ui.draw())
  for (const phrase of ['64 副预选牌','10 秒','20、16、12','同分先完赛者胜','冠军星']) assert.ok(rules.includes(phrase),phrase)
  await ui.use('toggleRules')
  assert.equal(ui.all('medal').length,0)
  await ui.use('enter',{match:{'data-size':16}})
  assert.equal(ui.calls[0][1].roundLimit,16)
})

test('结榜尊重服务端授冠和完赛名次，高分未完赛不颁牌，没人完赛不设冠军',async t=>{
  const first={name:'完赛者',rank:1,position:0,played:48,score:-25,champion:true}
  const partial={name:'未完赛者',rank:null,position:1,played:40,score:800,mine:true}
  const ui=await contest(t,{open:false,rows:[first,partial],played:40,
    startsAt:Date.UTC(2026,11,4,10),endsAt:Date.UTC(2026,11,6,16)})
  assert.equal(ui.all('medal').length,1)
  assert.match(label(ui.all('champion')[0]),/冠军/)
  assert.match(label(ui.all('personal')[0]),/未完赛/)
  assert.doesNotMatch(label(ui.draw()),/技术分|打 8 局|打 16 局/)
  ui.board.rows=[partial]
  await ui.page.refresh()
  assert.equal(ui.all('champion').length,0)
  assert.equal(ui.all('medal').length,0)
  assert.match(label(ui.draw()),/上期成绩/)
})

test('空榜、续打、仅剩八局和已完赛均保留正确入口',async t=>{
  const ui=await contest(t,{})
  assert.equal(ui.all('medal').length,0)
  assert.match(label(ui.draw()),/还没人参赛/)
  assert.equal(ui.all('pg-primary').length,2)
  ui.board.target=8
  await ui.page.refresh()
  assert.equal(ui.all('resume').length,1)
  assert.equal(ui.all('pg-primary').length,1)
  ui.board.played=40
  await ui.page.refresh()
  assert.equal(ui.all('pg-primary').length,1)
  await ui.use('enter')
  assert.deepEqual(ui.calls[0],['mjweekendstart',{startsAt:ui.board.startsAt,played:40,roundLimit:8}])
  ui.board.played=48
  ui.board.rows=[{position:0,rank:1,name:'完赛者',played:48,score:42,mine:true}]
  await ui.page.refresh()
  assert.equal(ui.all('pg-primary').length,0)
  assert.match(label(ui.draw()),/已完赛/)
})

test('12 月 18 日赛前默认展示本期规则，切回上期仍按 48 局，开赛自动切到实时榜',async t=>{
  const startsAt=Date.UTC(2026,11,18,10)
  const ui=await contest(t,{open:false,rows:[{name:'上期牌友',rank:1,position:0,played:48,score:30,mine:true,champion:true}],played:48})
  const announcement=label(ui.draw())
  for (const phrase of ['12月18日 18:00 开赛','12月18日 – 12月20日','64 副预选牌','10 秒','20、16、12','上期成绩'])
    assert.ok(announcement.includes(phrase),phrase)
  assert.doesNotMatch(announcement,/48\/48|上期牌友|打 8 局|打 16 局/)
  assert.equal(ui.all('pg-primary').length,0)
  await ui.page.enter({currentTarget:{dataset:{size:8}}})
  assert.equal(ui.calls.length,0)
  await ui.use('toggleRules')
  await ui.page.refresh()
  assert.match(label(ui.draw()),/12月11日 – 12月13日/)
  assert.match(label(ui.all('mine')[0]),/上期牌友.*48\/48/)
  assert.doesNotMatch(label(ui.draw()),/技术分|64 副/)
  await ui.use('toggleRules')
  Object.assign(ui.board,{startsAt,endsAt:startsAt+54*3600000,open:true,total:64,timed:true,preselected:true,rows:[],played:0})
  await ui.page.refresh()
  assert.match(label(ui.draw()),/实时排行榜/)
  assert.doesNotMatch(label(ui.draw()),/上期成绩|上期牌友|18:00 开赛/)
  assert.equal(ui.all('pg-primary').length,2)
  await ui.use('enter',{match:{'data-size':8}})
  assert.deepEqual(ui.calls,[['mjweekendstart',{startsAt,played:0,roundLimit:8}]])
  ui.board.open=false
  await ui.page.refresh()
  assert.match(label(ui.draw()),/12月25日 18:00 开赛/)
  assert.equal(ui.all('pg-primary').length,0)
})

const featured=Date.UTC(2026,11,18,10)
const liveEdition={startsAt:featured,endsAt:featured+54*3600000,open:true,played:0,total:64,timed:true,preselected:true,rows:[]}

test('第二期首屏可看升级、奖金和训练提示，点播独立于参赛，失败和离开时能关闭',async t=>{
  const ui=await contest(t,{open:false},{getStorageSync:key=>key==='practice-sound'?false:''})
  const copy=label(ui.draw())
  for(const words of ['第二期','全新升级','第 48 局','16 局的机会翻盘','54 小时','奖金提高至 288 元','每场可选 8 局或 16 局',
    '巅峰单排','每场 4 局','人机练习','跟打','对照','青色箭头','周五下午六点，到你出牌了']) assert.ok(copy.includes(words),words)
  assert.equal(ui.all('film-cover').length,1)
  assert.equal(ui.all('trailer').length,0)
  await ui.use('playFilm')
  const video=ui.all('trailer')[0]
  assert.equal(video.attr.src,'https://www.liwenye.cn/985-score/media/20261218-18bf9d7ad434.mp4')
  assert.equal(video.attr.muted,true)
  await ui.page.refresh()
  assert.equal(ui.all('trailer').length,1)
  ui.page.filmError()
  assert.equal(ui.all('trailer').length,0)
  assert.match(label(ui.draw()),/重试/)
  await ui.use('retryFilm')
  assert.equal(ui.all('trailer').length,1)
  await ui.use('closeFilm')
  assert.equal(ui.all('trailer').length,0)
  await ui.use('playFilm')
  ui.page.onHide()
  assert.equal(ui.all('trailer').length,0)
  assert.deepEqual(ui.calls,[])
})

test('预告随开赛回到实时榜，只在当期规则中出现，第三期沿用奖金但不展示第二期预告',async t=>{
  const ui=await contest(t,{open:false})
  await ui.use('playFilm')
  Object.assign(ui.board,liveEdition)
  await ui.page.refresh()
  assert.equal(ui.all('trailer').length,0)
  assert.equal(ui.all('film-cover').length,0)
  assert.equal(ui.all('pg-primary').length,2)
  await ui.use('toggleRules')
  assert.match(label(ui.draw()),/288 元/)
  assert.equal(ui.all('film-cover').length,1)
  assert.equal(ui.all('pg-primary').length,2)
  await ui.use('playFilm')
  assert.equal(ui.all('trailer')[0].attr.muted,false)
  ui.board.open=false
  await ui.page.refresh()
  assert.equal(ui.all('trailer').length,0)
  assert.equal(ui.all('film-cover').length,0)
  assert.doesNotMatch(label(ui.draw()),/第二期|全新升级/)
  Object.assign(ui.board,{startsAt:featured+7*86400000,endsAt:featured+7*86400000+48*3600000,open:true,total:72,preselected:true})
  await ui.page.refresh()
  if(!ui.page.data.rules) await ui.use('toggleRules')
  assert.match(label(ui.draw()),/72 副预选牌.*打满 72 局/)
  assert.match(label(ui.draw()),/第三期.*288 元/)
  assert.doesNotMatch(label(ui.draw()),/第二期|本期预告/)
  assert.equal(ui.all('film-cover').length,0)
  Object.assign(ui.board,{startsAt:featured+14*86400000,endsAt:featured+14*86400000+54*3600000,total:48,preselected:false})
  await ui.page.refresh()
  assert.match(label(ui.draw()),/打满 48 局/)
  assert.doesNotMatch(label(ui.draw()),/288 元|第二期|本期预告|64 副|72 副|王者锦标赛/)
  assert.equal(ui.all('film-cover').length,0)
  assert.deepEqual(ui.calls,[])
})

test('第三期赛前介绍与上期成绩切换，开赛先看榜，18 点结榜后撤下文案',async t=>{
  const startsAt=Date.UTC(2026,11,25,10),endsAt=Date.UTC(2026,11,27,10)
  const ui=await contest(t,{...liveEdition,open:false,played:64,
    rows:[{name:'上期牌友',rank:1,position:0,played:64,mine:true,champion:true,score:30}]})
  assert.equal(news.showInLobby(startsAt-1),true)
  assert.equal(news.showInLobby(startsAt),false)
  const text=label(ui.draw())
  const checkInvite=copy=>{
    for(const phrase of ['先来 8 局','72 局不用','72 副预选牌','打满 72 局','接着打','这周','好友桌','选择机器人','巅峰单排','4 局就能上榜','剩 4 张','立直'])
      assert.ok(copy.includes(phrase),phrase)
    const invites=ui.all('king-invite')
    assert.equal(invites.length,1,'王者锦标赛独立宣传区')
    const king=label(invites[0])
    for(const phrase of ['王者锦标赛','最后 16 局','满 8 人','48 小时','64 副牌','前 48 局','报名费 50 兑换点','200、125、75 兑换点','回大厅点「王者锦标赛」'])
      assert.ok(king.includes(phrase),phrase)
    assert.doesNotMatch(king,/288 元|72 局|72 副|周日/)
    assert.doesNotMatch(copy.replace(king,''),/64 局|64 副|王者锦标赛|兑换点/)
    assert.doesNotMatch(copy,/1023|机器人打出了|能打出多少分|复仇/)
  }
  assert.equal(ui.page.data.details.total,72)
  checkInvite(text)
  for(const phrase of ['第三期','288 元','48 小时','12月25日 18:00 开赛','周日 18:00','20、16、12','10 秒','我的回放','最后一颗','今晚六点'])
    assert.ok(text.includes(phrase),phrase)
  assert.doesNotMatch(text,/上期牌友|第二期|22:00|24:00|52 小时|54 小时|打 8 局/)
  await ui.use('toggleRules')
  await ui.page.refresh()
  assert.match(label(ui.draw()),/上期牌友.*64\/64/)
  assert.equal(ui.all('king-invite').length,0)
  await ui.use('toggleRules')
  Object.assign(ui.board,{startsAt,endsAt,open:true,total:72,played:0,rows:[]})
  await ui.page.refresh()
  assert.match(label(ui.draw()),/12月27日 18:00 截止.*实时排行榜/)
  assert.equal(ui.all('pg-primary').length,2)
  await ui.use('toggleRules')
  checkInvite(label(ui.draw()))
  assert.match(label(ui.draw()),/第三期.*288 元/)
  assert.doesNotMatch(label(ui.draw()),/今晚六点|24:00|第二期/)
  await ui.use('toggleRules')
  Object.assign(ui.board,{played:64,target:64,rows:[{name:'牌友',rank:1,position:0,played:64,mine:true,score:30}]})
  await ui.page.refresh()
  assert.match(label(ui.draw()),/64 \/ 72 局.*还剩 8 局/)
  assert.deepEqual(ui.all('pg-primary').map(label),['打 8 局'])
  ui.board.played=ui.board.rows[0].played=72
  await ui.page.refresh()
  assert.match(label(ui.draw()),/已完赛.*等待周日揭榜/)
  assert.equal(ui.all('pg-primary').length,0)
  ui.board.open=false
  await ui.page.refresh()
  assert.doesNotMatch(label(ui.draw()),/第三期|288 元|先来 8 局|选择机器人|王者锦标赛/)
  assert.match(label(ui.draw()),/上期成绩/)
  assert.equal(ui.all('pg-primary').length,0)
  assert.deepEqual(ui.calls,[])
})

test('周末赛时区只出现一次，结榜或从预告切回上期时紧邻开赛时间，加载时不留孤立时区',async t=>{
  const ui=await contest(t,{...news.third,open:false})
  const verify=(time,range)=>{
    assert.equal((label(ui.draw()).match(/北京时间/g)||[]).length,1)
    assert.deepEqual(ui.all('pg-bar-title').map(label),range?['北京时间 周五 18:00 至周日 '+range]:[])
    assert.deepEqual(ui.all('schedule').map(label),[time])
    assert.deepEqual(ui.all('schedule-row').map(label),[time+(range?'':'北京时间')])
  }
  verify('下期 1月1日 18:00 开赛')
  await ui.use('toggleRules')
  verify('下期 1月1日 18:00 开赛')
  Object.assign(ui.board,{startsAt:Date.UTC(2026,11,11,10),endsAt:Date.UTC(2026,11,13,16)})
  await ui.page.refresh()
  verify('12月18日 18:00 开赛','24:00')
  await ui.use('toggleRules')
  verify('12月18日 18:00 开赛')
  Object.assign(ui.board,{...news.notice,open:true})
  await ui.page.refresh()
  verify('12月20日 24:00 截止','24:00')
  await ui.use('toggleRules')
  verify('12月20日 24:00 截止','24:00')
  Object.assign(ui.board,{...news.third})
  await ui.page.refresh()
  verify('12月27日 18:00 截止','18:00')
  const loading=mounted('weekend',{}, {})
  assert.doesNotMatch(label(loading.draw()),/北京时间/)
})

test('两期并列时，下期只预告开赛，个人成绩跟随上期榜，开赛恢复实时进度与续打',async t=>{
  const first={position:0,rank:1,name:'春分',played:64,champion:true,technical:20,score:42}
  const mine={position:1,rank:2,name:'白露',played:64,mine:true,technical:16,score:22}
  const ui=await contest(t,{...liveEdition,open:false,played:64,rows:[first,mine]})
  const hero=()=>label(ui.all('pg-hero')[0])
  const board=()=>label(ui.all('board')[0])
  assert.doesNotMatch(label(ui.draw()),/第 2 名|白露/)
  await ui.use('toggleRules')
  await ui.page.refresh()
  assert.match(hero(),/下期.*12月25日 18:00 开赛.*北京时间/)
  assert.doesNotMatch(hero(),/上期|第 2 名|22 分|局|已完赛/)
  assert.match(board(),/上期成绩.*12月18日 – 12月20日.*我 · 第 2 名.*\+22 分.*排名.*白露.*64\/64/)
  assert.equal(ui.all('progress-fill').length,0)
  assert.equal(ui.all('pg-primary').length,0)
  for(const score of [null,undefined,0]){
    Object.assign(mine,{score,technical:score})
    await ui.page.refresh()
    const value=score===0?'0':'—'
    assert.deepEqual(ui.all('points').map(label),[score===0?'0 分':'—'])
    for(const field of ['score','technical'])assert.equal(label(findAll(ui.all('mine')[0],field)[0]),value)
  }
  Object.assign(mine,{rank:null,played:40,score:-12})
  ui.board.played=40
  await ui.page.refresh()
  assert.match(board(),/我 · 未完赛.*-12 分/)
  assert.doesNotMatch(board(),/第 2 名/)
  Object.assign(ui.board,{rows:[first],played:0})
  await ui.page.refresh()
  assert.match(board(),/未参赛/)
  assert.doesNotMatch(hero(),/未参赛|局/)
  ui.board.rows=[]
  await ui.page.refresh()
  assert.match(board(),/上期暂无参赛记录/)
  assert.doesNotMatch(label(ui.draw()),/未参赛|未完赛|第 2 名|22 分/)
  Object.assign(mine,{rank:1,played:4,score:0})
  Object.assign(ui.board,{...news.third,open:true,rows:[mine],played:4,target:8})
  await ui.page.refresh()
  assert.match(hero(),/暂列第 1 名.*4 \/ 72 局.*继续挑战 · 本场还剩 4 局/)
  assert.equal(ui.all('progress-fill').length,1)
  assert.doesNotMatch(label(ui.draw()),/下期|上期/)
  await ui.use('enter')
  assert.deepEqual(ui.calls,[['mjweekendstart',{startsAt:news.third.startsAt,played:4,roundLimit:undefined}]])
})

test('未登记下期预告的跨年结榜也分期，切换规则不把旧进度移回奖杯下',async t=>{
  const rows=[
    {position:0,name:'小满',rank:1,champion:true,played:72,technical:20,score:42},
    {position:1,name:'白露',rank:2,mine:true,played:72,technical:0,score:22},
  ]
  const ui=await contest(t,{...news.third,open:true,played:72,target:72,rows})
  assert.match(label(ui.all('pg-hero')[0]),/72 \/ 72 局.*已完赛/)
  ui.board.open=false
  await ui.page.refresh()
  const hero=()=>label(ui.all('pg-hero')[0])
  const board=()=>label(ui.all('board')[0])
  const split=()=>{
    assert.equal(ui.page.data.preview,false)
    assert.match(hero(),/^周末挑战赛下期 1月1日 18:00 开赛北京时间$/)
    assert.equal(ui.all('progress-fill').length,0)
    assert.equal(ui.all('pg-primary').length,0)
    assert.doesNotMatch(board(),/1月1日/)
  }
  split()
  assert.match(board(),/上期成绩.*12月25日 – 12月27日.*我 · 第 2 名.*\+22 分.*排名.*白露.*72\/72/)
  await ui.use('toggleRules')
  await ui.page.refresh()
  split()
  assert.match(board(),/赛事规则.*12月25日 – 12月27日.*打满 72 局/)
  assert.doesNotMatch(board(),/第 2 名|白露|22 分/)
  await ui.use('toggleRules')
  split()
  assert.match(board(),/我 · 第 2 名.*\+22 分/)
  Object.assign(ui.board,{rows:[rows[0]],played:0,target:0})
  await ui.page.refresh()
  split()
  assert.match(board(),/未参赛/)
  ui.board.rows=[]
  await ui.page.refresh()
  split()
  assert.match(board(),/上期暂无参赛记录/)
  assert.doesNotMatch(board(),/未参赛|第 2 名|22 分/)
  Object.assign(ui.board,{open:true,startsAt:Date.UTC(2027,0,1,10),endsAt:Date.UTC(2027,0,3,16),total:48})
  await ui.page.refresh()
  assert.match(hero(),/1月3日 24:00 截止.*48 局/)
  assert.match(board(),/实时排行榜.*1月1日 – 1月3日/)
  assert.equal(ui.all('pg-primary').length,2)
  assert.doesNotMatch(label(ui.draw()),/下期|上期|12月25日|白露/)
})
