import {DatabaseSync} from 'node:sqlite'

// An independent, bounded vocabulary. Never turn request URLs, names or tile values into keys.
export const features={
  lobby:'大厅',friends:'组桌设置',practice:'教学与练习',join:'加入房间',spectate:'申请观战',
  table:'在线牌桌',peak:'巅峰单排',weekend:'周末挑战赛',learn:'新手教学',hands:'牌型图鉴',
  menu:'牌桌菜单',settings:'牌桌设置',proofs:'验牌记录',proof:'本局验牌',network:'网络诊断',
  history:'战绩列表',detail:'场次明细',filter:'战绩筛选',totals:'净分统计',people:'牌友汇总',
  favorite:'收藏牌局',share:'回放分享面板',replay:'回放',overview:'回放全视角',rounds:'回放选局',
  ledger:'线下记分',trend:'得分曲线',invite:'记分邀请',profile:'个人信息'
}
export const groups={
  sticker:'ponder startled giggle angry incense wish peek speechless sweat clap confident rose'.split(' '),
  gift:'bomb egg toast high-five flower tea clover trophy'.split(' '),
  voice:'inspect all-clear shine-shoes bad-swap bad-draw godfather regret heartburn mystery-code key-tile honor-warning going-home chocolate reshuffle pass-hu'.split(' ')
}
const entries=new Set(Object.values(groups).flat())
function valid([cohort,action,item,n]) {
  if(!Number.isInteger(n) || n<1 || n>100 || typeof item!=='string')return false
  if(cohort==='app')return action==='open' && Object.hasOwn(features,item)
  if(!['solo','mixed','full','mixedBot'].includes(cohort))return false
  if(action==='panel')return item==='self'||item==='other'
  if(['received','replyTap','reply'].includes(action))return ['mixed','full'].includes(cohort) && groups.gift.includes(item)
  return ['seen','tap','sent','failed'].includes(action) && entries.has(item)
}

// This loader is lazy so an unavailable stats file cannot take the room service down.
export function counters(file,fail) {
  let db,add,pruned,windowEnd=0
  const limits=new Map()
  function write(body,stamp,session) {
    const {rows,pack}=body
    if(pack!==1 || Object.keys(body).length!==2 || !Array.isArray(rows) || rows.length>80 ||
        !rows.every(row=>Array.isArray(row)&&row.length===4&&valid(row)))fail('统计格式无效')
    if(!rows.length)return {accepted:0}
    // Only the session digest used for throttling lives here. No sender keys in daily_usage.
    if(stamp>=windowEnd){limits.clear();windowEnd=stamp+60000}
    if(limits.size>=2000 && !limits.has(session))fail('统计请求过多',429)
    const calls=limits.get(session)||0
    if(calls>=20)fail('统计请求过多',429)
    limits.set(session,calls+1)
    const day=new Date(stamp+8*3600000).toISOString().slice(0,10)
    try{
      if(!db){
        db=new DatabaseSync(file)
        db.exec(`PRAGMA busy_timeout=0; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
          CREATE TABLE IF NOT EXISTS daily_usage(
            day TEXT,pack INTEGER,cohort TEXT,action TEXT,item TEXT,hits INTEGER NOT NULL,
            PRIMARY KEY(day,pack,cohort,action,item)) WITHOUT ROWID`)
        add=db.prepare(`INSERT INTO daily_usage VALUES(?,?,?,?,?,?)
          ON CONFLICT(day,pack,cohort,action,item) DO UPDATE SET hits=hits+excluded.hits`)
      }
      db.exec('BEGIN IMMEDIATE')
      if(day!==pruned)db.prepare("DELETE FROM daily_usage WHERE day<date(?,'-89 days')").run(day)
      for(const row of rows)add.run(day,pack,...row)
      db.exec('COMMIT')
      pruned=day
      return {accepted:rows.length}
    }catch{
      try{db?.close()}catch{}
      db=null
      fail('统计暂不可用',503)
    }
  }
  return {write,close(){db?.close()}}
}
