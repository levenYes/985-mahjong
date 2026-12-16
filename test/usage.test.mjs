import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {existsSync} from 'node:fs'
import {createRequire} from 'node:module'
import {localTable} from './local-room.mjs'
const require=createRequire(import.meta.url)

test('功能计数只接受登录会话和定长枚举，按日相加，不能借统计改牌桌或写入任意文本',async t=>{
  const h=await localTable(t), d=h.device()
  await d.boot()
  const {room}=await d.page.call('mjsolo')
  const post=body=>d.page.call('usage',body)
  const payload={pack:1,rows:[['full','seen','egg',2],['app','open','history',1]]}
  assert.equal((await h.post('usage',payload)).status,401)
  assert.deepEqual(await post({pack:1,rows:[]}),{accepted:0})
  assert.ok(!existsSync(h.file+'.usage'))
  const invalid=[['full','seen','player name',1],['app','open','egg',1],['full','received','pass-hu',1],
    ['full','reply','egg',0],['full','tap','egg',.5],['full','sent','bomb',101],['full','reply','bomb',2,42]]
  for(const body of [{...payload,room:'x'},{...payload,pack:999},{...payload,rows:Array(81).fill(payload.rows[0])},
    ...invalid.map(row=>({pack:1,rows:[...payload.rows,row]}))]) await assert.rejects(post(body),e=>[400,413].includes(e.status))
  assert.ok(!existsSync(h.file+'.usage'))
  assert.deepEqual(await post(payload),{accepted:2})
  await post(payload)
  const db=new DatabaseSync(h.file+'.usage',{readOnly:true})
  t.after(()=>db.close())
  assert.deepEqual(db.prepare('SELECT * FROM daily_usage ORDER BY cohort').all().map(r=>Object.values(r)),[
    ['2026-01-01',1,'app','open','history',2],['2026-01-01',1,'full','seen','egg',4]])
  assert.equal((await d.page.call('mjstate',{id:room.id})).room.version,room.version)
  h.advance(7*3600e3)
  await post(payload)
  assert.equal(db.prepare('SELECT COUNT(DISTINCT day) AS n FROM daily_usage').get().n,2)
})

test('统计关闭后清空待发，运行中只聚合，离桌才上报，失败不重试或触发登录',()=>{
  const {createUsage}=require('../miniprogram/usage.js')
  const calls=[],storage=new Map()
  let token=''
  const wx={getStorageSync:k=>storage.get(k),setStorageSync:(k,v)=>storage.set(k,v),request:o=>{calls.push(o);o.fail?.({})}}
  const stats=createUsage(wx,()=>token)
  stats.feature('history')
  stats.flush()
  assert.equal(calls.length,0)
  token='test'
  stats.enabled(false)
  stats.feature('room')
  stats.flush()
  assert.equal(calls.length,0)
  assert.equal(createUsage(wx,()=>token).enabled(),false)
  stats.enabled(true)
  stats.feature('history')
  stats.count('full','tap','egg')
  stats.count('full','tap','egg')
  assert.equal(calls.length,0)
  stats.flush()
  assert.equal(calls.length,1)
  assert.deepEqual(calls[0].data,{pack:1,rows:[['app','open','history',1],['full','tap','egg',2]]})
  stats.flush()
  assert.equal(calls.length,1)
  wx.request=()=>{throw Error('offline')}
  stats.feature('history')
  assert.doesNotThrow(()=>stats.flush())
})

test('曝光从实际可见按钮计算，每次开面板最多一次，关闭后的迟到回调无效',()=>{
  const {observeMenu,tableGroup}=require('../miniprogram/usage.js')
  const counts=[],handlers={}
  let stopped=0
  const page={data:{sheet:'emotes',emoteTarget:0},createIntersectionObserver(options){
    assert.equal(options.observeAll,true)
    return {relativeToViewport(){},relativeTo(el){assert.equal(el,'.phrase-scroll')},
      observe(el,fn){handlers[el]=fn},disconnect(){stopped++}}
  }}
  const stop=observeMenu(page,{enabled:()=>true,count:(...r)=>counts.push(r)},'full')
  const see=(kind,n)=>handlers['.phrase-option']({dataset:{kind},intersectionRatio:n})
  see('inspect',.49)
  see('bad-swap',1)
  see('bad-swap',1)
  handlers['.sticker-option']({dataset:{kind:'angry'},intersectionRatio:1})
  stop()
  see('inspect',1)
  assert.equal(stopped,2)
  assert.deepEqual(counts,[['full','seen','bad-swap'],['full','seen','angry']])
  assert.equal(tableGroup(['m','','',''],1),'solo')
  assert.equal(tableGroup(['m','','p',''],1),'mixedBot')
  assert.equal(tableGroup(['m','','p',''],2),'mixed')
  assert.equal(tableGroup(['m','n','p','q'],2),'full')
})

test('曝光和用量使用完整的原始键，包括从未发过的选项',async()=>{
  const {groups}=await import('../server/usage.mjs')
  const menu=require('../miniprogram/mahjong/emotes')
  for(const [name,items] of [['gift',menu.interactions],['voice',menu.quickPhrases],['sticker',menu.expressions]])
    assert.deepEqual([...groups[name]].sort(),items.map(i=>i.kind).sort())
})

test('统计库不可用时不影响房间服务，清理数月前的计数',async t=>{
  const {mkdirSync,rmSync}=await import('node:fs')
  const h=await localTable(t), d=h.device()
  await d.boot()
  const file=h.file+'.usage'
  const post=()=>d.page.call('usage',{pack:1,rows:[['app','open','menu',1]]})
  mkdirSync(file)
  await assert.rejects(post(),e=>e.status===503)
  assert.ok((await d.page.call('mjsolo')).room)
  rmSync(file,{recursive:true})
  await post()
  const db=new DatabaseSync(file)
  t.after(()=>db.close())
  db.exec("UPDATE daily_usage SET day='2025-09-01'")
  h.advance(7*3600e3)
  await post()
  assert.deepEqual(db.prepare('SELECT day FROM daily_usage').all().map(r=>r.day),['2026-01-02'])
})

test('报表不暴露玩家信息，分开混合桌和纯真人，区分旧版成功发送与新版点击和回礼',async t=>{
  const {report,labels}=await import('../server/read-usage.mjs')
  const menu=require('../miniprogram/mahjong/emotes')
  assert.deepEqual(labels,Object.fromEntries(Object.values(menu).flat().map(x=>[x.kind,x.label])))
  const h=await localTable(t),d=h.device()
  await d.boot()
  const {room}=await d.page.call('mjsolo')
  await d.page.call('mjemote',{id:room.id,round:1,target:1,kind:'flower'})
  const read=()=>report(h.file,'2026-01-01','2026-01-01')
  assert.equal(read().hasClientCounts,false)
  assert.throws(()=>report(h.file,'2026-02-30','2026-03-01'))
  await d.page.call('usage',{pack:1,rows:[['app','open','history',1],['full','seen','egg',6],
    ['full','tap','egg',3],['full','received','egg',5],['full','reply','egg',1],['mixedBot','sent','egg',1]]})
  const result=read()
  assert.equal(result.functions[0].item,'history')
  assert.equal(result.sections.solo.gift[0].label,'送朵花')
  assert.equal(result.sections.solo.gift[0].users,1)
  assert.equal(result.sections.solo.gift[0].tapPct,null)
  assert.equal(result.sections.full.voice.length,15)
  const egg=result.sections.full.gift.find(x=>x.kind==='egg')
  assert.deepEqual([egg.sends,egg.menuSent,egg.tapPct,egg.replyPct],[0,0,50,20])
  assert.ok(!JSON.stringify(result).includes(room.id))
  assert.ok(!JSON.stringify(result).includes(d.page.profile.id))
})
