import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {setImmediate, setTimeout as delay} from 'node:timers/promises'
import {localTable} from './local-room.mjs'
import {mounted} from './wechat-page.mjs'

const error=(status,message)=>Object.assign(Error(message),{status})
const gone=()=>error(403,'你已不在这个麻将房间')
function table(t,call) {
  const notices=[],nav=[]
  const ui=mounted('table',{call},{
    showToast:({title})=>notices.push(title),
    navigateBack:()=>nav.push('back'),reLaunch:()=>nav.push('lobby'),
  })
  const p=ui.page
  p.onLoad({id:'old'})
  Object.assign(p,{active:true,version:8,audioPackReady:true,syncMusic(){},g:{phase:'ended',round:8,matchFinished:true}})
  p.setData({phase:'ended',round:8,matchFinished:true,rematch:{mine:false,total:2,count:0}})
  t.after(()=>p.onUnload())
  return {...ui,p,nav,notices}
}

test('第 8/8 局离桌，真实长轮询先于离桌成功回包返回 403，只回大厅一次且不报错',async t=>{
  const h=await localTable(t),me=h.device()
  await me.boot()
  const call=(a,b)=>me.page.call(a,b)
  const {room}=await call('mjsolo',{roundLimit:8})
  const db=new DatabaseSync(h.file)
  db.prepare("UPDATE mahjong_rooms SET data=json_set(data,'$.game.phase','ended','$.game.round',8) WHERE id=?").run(room.id)
  db.close()
  const final=(await call('mjcurrent')).room
  assert.equal(final.game.matchFinished,true)
  const release=Promise.withResolvers(),errors=[]
  const {p,nav,notices,use}=table(t,async(a,b)=>{
    try {
      const result=await call(a,b)
      if(a==='mjleave')await release.promise
      return result
    }catch(e){errors.push([a,e.status,e.message]);throw e}
  })
  Object.assign(p,{id:final.id,version:final.version,g:final.game})
  const poll=p.refresh(true)
  await delay(45)
  const action=use('finishMatch')
  await poll
  release.resolve()
  await action
  assert.deepEqual(errors,[['mjstate',403,'你已不在这个麻将房间']])
  assert.deepEqual(notices,[])
  assert.deepEqual(nav,['back'])
  assert.equal((await call('mjcurrent')).room,null)
})

test('离桌途中切后台，回前台只返回一次，不再读旧桌或重复提交',async t=>{
  const reply=Promise.withResolvers(),calls=[]
  const {p,nav,notices,use,draw,find}=table(t,a=>{calls.push(a);return reply.promise})
  const exit=use('finishMatch')
  const busy=find(draw(),'bindtap','finishMatch')
  await p.finishMatch()
  p.onHide()
  reply.resolve({room:null})
  await exit
  assert.deepEqual(nav,[])
  p.onShow()
  await setImmediate()
  assert.deepEqual(calls,['mjleave'])
  assert.deepEqual(notices,[])
  assert.deepEqual(nav,['back'])
  assert.ok(busy.attr.disabled)
  assert.match(busy.children.join(''),/离桌中/)
})

test('退出和解散碰上已结束的房间，原地成功退出。权限、锁座和网关错误不能伪装成成功',async t=>{
  for(const action of ['mjleave','mjdissolve']){
    for(const e of [gone(),error(404,'房间已结束'),error(403,'只有房主可以解散房间'),error(409,'多人对局已开局，请在整场结束后退出'),error(404,'请求失败')]){
      const {p,nav,notices}=table(t,async a=>{if(a==='mjstate')return {unchanged:true};throw e})
      await p.send(action,{})
      const ended=e.message==='房间已结束'||e.message===gone().message
      assert.deepEqual(nav,ended?['back']:[])
      assert.deepEqual(notices,ended?[]:[e.message])
      assert.equal(p.sending,false)
    }
  }
})

test('离桌回包丢失只核对当前房间，不能重发离桌或退出已换的新桌',async t=>{
  for(const room of [null,{id:'next'},{id:'old'}]){
    const calls=[]
    const {p,nav,notices}=table(t,async a=>{
      calls.push(a)
      if(a==='mjcurrent')return {room}
      if(a==='mjstate')return {unchanged:true}
      throw Object.assign(Error('连接中断'),{connection:'timeout'})
    })
    await p.finishMatch()
    assert.deepEqual(calls.slice(0,2),['mjleave','mjcurrent'])
    assert.equal(calls.filter(a=>a==='mjleave').length,1)
    assert.equal(nav.length,room?.id==='old'?0:1)
    assert.equal(notices.length,room?.id==='old'?1:0)
  }
})

test('回到大厅马上拉取当前房间，之前挂起的读请求和旧房间不再挡住入口',async t=>{
  const stale=Promise.withResolvers(),calls=[]
  const {page:p}=mounted('lobby',{call:a=>{
    calls.push(a)
    return calls.length===1 ? stale.promise : Promise.resolve({room:null,tables:{2:{key:'fresh',state:'open'}}})
  }},{})
  t.after(()=>p.onUnload())
  p.active=true
  p.setData({loaded:true,room:{id:'old',version:1}})
  const read=p.refresh()
  p.onHide()
  p.onShow()
  await setImmediate()
  stale.reject(gone())
  await read
  assert.deepEqual(calls,['mjstate','mjcurrent'])
  assert.equal(p.data.room,null)
  assert.equal(p.data.error,'')
  assert.equal(p.data.tables[2].key,'fresh')
})

test('大厅旧桌在别处结束，退出或轮询立即更新房间列表，其他权限错误照常显示',async t=>{
  for(const action of ['mjleave','mjstate']){
    const calls=[]
    const {page:p}=mounted('lobby',{call:async a=>{
      calls.push(a)
      if(a==='mjcurrent')return {room:null,tables:{3:{state:'open',key:'new'}}}
      throw gone()
    }},{})
    t.after(()=>p.onUnload())
    p.active=true
    p.setData({room:{id:'old'}})
    if(action==='mjleave')await p.send(action,{id:'old'})
    else await p.refresh()
    await delay(20)
    assert.deepEqual(calls,[action,'mjcurrent'])
    assert.equal(p.data.error,'')
    assert.equal(p.data.tables[3].state,'open')
  }
})

test('意外失去席位只提示一次，网关 404 留在原桌自动恢复',async t=>{
  const {p,notices,nav}=table(t,async()=>({unchanged:true}))
  p.problem(error(404,'请求失败'))
  assert.deepEqual(nav,[])
  assert.equal(p.data.syncError,'请求失败')
  await p.refresh()
  assert.equal(p.data.syncError,'')
  p.problem(gone())
  p.problem(gone())
  assert.deepEqual(nav,['back'])
  assert.deepEqual(notices,['本桌已结束'])
})

test('退出观战与撤回申请遇到房间已关闭，直接返回且不会被迟到的授权再次带入牌桌',async t=>{
  const closed=()=>error(404,'房间已结束或不存在')
  const {p,nav,notices}=table(t,async()=>{throw closed()})
  p.watchMode=true
  p.watchRequest='watch'
  await p.exitWatch()
  assert.deepEqual(nav,['back'])
  assert.deepEqual(notices,[])
  const poll=Promise.withResolvers(),actions=[]
  const {page:w}=mounted('watch',{call:async a=>{if(a==='mjwatchfind')return poll.promise;throw closed()}},{
    navigateBack:()=>actions.push('back'),redirectTo:()=>actions.push('table')})
  w.onLoad({id:'old'})
  t.after(()=>w.onUnload())
  Object.assign(w,{active:true,pendingRequest:'r'})
  w.setData({status:'pending'})
  const reading=w.refresh()
  await w.back()
  poll.resolve({status:'active',id:'old',target:'a',targets:[{id:'a'}]})
  await reading
  assert.deepEqual(actions,['back'])
})

test('等待桌与局间的旧操作只补读一次，已准备、已开局或已进入下一局时不弹错',async t=>{
  for(const [action,room] of [['mjready',{selfReady:true}],['mjstart',{game:{round:1}}],['mjnext',{game:{round:9}}],['mjrematch',{rematch:{mine:true}}],['mjexchange',{game:{round:8,submitted:true}}]]){
    const calls=[]
    const {p,notices}=table(t,async (a,b)=>{
      calls.push([a,b.version])
      if(a==='mjstate')return {room:{...room,id:'old',version:9}}
      throw Object.assign(Error('连接中断'),{connection:'timeout'})
    })
    p.accept=r=>{p.version=r.version}
    p.setData({waiting:action==='mjready'||action==='mjstart'})
    await p.send(action,{})
    assert.deepEqual(calls,[[action,8],['mjstate',0]])
    assert.equal(p.version,9)
    assert.deepEqual(notices,[])
  }
})

test('开局时人数发生变化，按新人数再确认，不能沿用旧人数或自动提交',async t=>{
  const calls=[]
  const {p,notices}=table(t,async a=>{
    calls.push(a)
    if(a==='mjstate')return {room:{id:'old',version:9}}
    throw error(409,'牌桌已更新')
  })
  p.accept=()=>p.setData({emptySeats:1})
  p.setData({waiting:true,emptySeats:2,host:true,allReady:true})
  await p.send('mjstart',{confirmedBots:2})
  assert.deepEqual(calls,['mjstart','mjstate'])
  assert.equal(p.data.emptySeats,1)
  assert.deepEqual(notices,['座位有变化，请重新确认开局'])
})

test('结束练习需要确认，返回大厅仍能保留进度，好友与比赛桌不出现结束练习',async t=>{
  const {p,find,draw,use,nav}=table(t,async()=>({room:null}))
  p.g.matchFinished=false
  p.setData({matchFinished:false,phase:'turn',sheet:'menu'})
  assert.ok(!find(draw(),'bindtap','endPractice'))
  p.setData({practiceRoom:true})
  assert.ok(find(draw(),'bindtap','returnToScore'))
  await use('endPractice')
  await use('closeChoice')
  assert.deepEqual(nav,[])
  await use('endPractice')
  await use('submitChoice')
  assert.deepEqual(nav,['back'])
})

test('巅峰赛开新桌失败不能把原桌留在已退出状态',async t=>{
  const {p,nav,notices}=table(t,async a=>{
    if(a==='mjstate')return {unchanged:true}
    throw Error('网络开小差')
  })
  p.setData({peak:{result:{},season:1,number:4}})
  await p.nextPeak()
  assert.ok(!p.leftRoom)
  assert.deepEqual(notices,['网络开小差'])
  assert.deepEqual(nav,[])
})

test('断线进桌有立即重试入口，连续点击只重读一次',async t=>{
  const retry=Promise.withResolvers(),calls=[]
  const {p,find,draw,use}=table(t,a=>{calls.push(a);return retry.promise})
  p.g=null
  p.setData({phase:'',syncError:'正在重连…'})
  assert.ok(find(draw(),'bindtap','retryTable'))
  const reading=use('retryTable')
  await p.retryTable()
  retry.resolve({unchanged:true})
  await reading
  assert.deepEqual(calls,['mjstate'])
  assert.equal(p.data.syncError,'')
})

test('房间已满、已开局、房号复用后立即刷新九宫格，绝不自动入桌',async t=>{
  const calls=[]
  const {page:p}=mounted('lobby',{call:async a=>{
    calls.push(a)
    if(a==='mjcurrent')return {room:null,tables:{5:{state:'open',key:'new'}}}
    throw error(409,'房间已变更，请重新选择')
  }},{showToast(){}})
  t.after(()=>p.onHide())
  p.active=true
  p.setData({loaded:true,tables:{5:{state:'open',key:'old'}},number:'5'})
  await p.join()
  await delay(20)
  assert.deepEqual(calls,['mjjoin','mjcurrent'])
  assert.equal(p.data.number,'')
  assert.equal(p.data.tables[5].key,'new')
})

test('开房和入桌的成功回包丢失，房间客户端只查自己的房间，不重复开房或误入别桌',async t=>{
  const {default:api}=await import('../miniprogram/mahjong/room.js')
  const h=await localTable(t),host=h.device(),guest=h.device()
  await Promise.all([host.boot(),guest.boot()])
  let who=host
  const old=globalThis.getApp
  globalThis.getApp=()=>({account:{call:(a,b)=>who.page.call(a,b)}})
  t.after(()=>{if (old) globalThis.getApp=old;else delete globalThis.getApp})
  host.fail('mjcreate','after')
  const {room}=await api.call('mjcreate',{roundLimit:8})
  assert.deepEqual(host.requests.slice(-2),['mjcreate','mjcurrent'])
  who=guest
  const tableKey=(await guest.page.call('mjcurrent',{includeTables:true})).tables[room.number].key
  guest.fail('mjjoin','after')
  assert.equal((await api.call('mjjoin',{number:room.number,tableKey})).room.id,room.id)
  guest.fail('mjjoin','before')
  await assert.rejects(api.call('mjjoin',{number:room.number,tableKey:'old'}),/暂时连不上/)
  assert.deepEqual(guest.requests.slice(-2),['mjjoin','mjcurrent'])
  guest.fail('mjjoin','before')
  await assert.rejects(api.call('mjjoin',{number:room.number==='1'?'2':'1'}),/暂时连不上/)
})

test('排行榜切回前台后旧响应不能覆盖新进度，过期进桌动作只刷新榜单',async t=>{
  for(const name of ['peak','weekend']){
    const calls=[],stale=Promise.withResolvers()
    const board={open:true,startsAt:1,endsAt:3,season:1,mine:{played:4},played:4,rows:[]}
    const {page:p}=mounted(name,{call:async a=>{
      calls.push(a)
      if(calls.length===1)return stale.promise
      if(a.endsWith('start'))throw error(409,'比赛进度已更新，请刷新榜单')
      return board
    }},{})
    t.after(()=>p.onUnload())
    p.onShow()
    p.onHide()
    p.onShow()
    await setImmediate()
    stale.resolve({...board,played:0})
    await setImmediate()
    assert.equal(p.data.board.played,4)
    await p.enter({currentTarget:{dataset:{size:8}}})
    await setImmediate()
    assert.deepEqual(calls,['mj'+name,'mj'+name,'mj'+name+'start','mj'+name])
    assert.equal(p.data.error,'')
  }
})

test('已过期的回放码不再给无效的重试按钮，断网仍可重试',async t=>{
  for (const expired of [true,false]) {
    const {p,draw,find}=table(t,async()=>{throw expired?error(404,'回放码无效或已过期'):Error('连接中断')})
    p.onLoad({code:'expired'})
    await p.loadReplay()
    assert.ok(find(draw(),'bindtap','returnToScore'))
    assert.equal(!!find(draw(),'bindtap','loadReplay'),!expired)
  }
})

test('迟到的页面切换期间不允许重复打开回放，失败可再次打开',async t=>{
  const links=[]
  const {page:p}=mounted('table',{}, {navigateTo:o=>links.push(o),showToast(){}})
  p.onLoad({id:'old'})
  p.g={round:8}
  p.active=true
  p.setData({canReplayRound:true})
  t.after(()=>p.onHide())
  p.openReplay()
  p.openReplay()
  assert.equal(links.length,1)
  links[0].fail()
  links[0].complete()
  p.openReplay()
  assert.equal(links.length,2)
})
