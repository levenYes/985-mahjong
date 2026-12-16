// Offline aggregate report. No HTTP handler, identifiers or room data in the output.
import {DatabaseSync} from 'node:sqlite'
import {existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {features,groups} from './usage.mjs'

export const labels={
  "ponder": "我查查",
  "startled": "这也行？",
  "giggle": "笑发财了",
  "angry": "掀桌了",
  "incense": "拜一拜",
  "wish": "来张好的",
  "peek": "不敢看",
  "speechless": "我没了",
  "sweat": "好险啊",
  "clap": "打得好",
  "confident": "拿捏了",
  "rose": "承让了",
  "bomb": "扔炸弹",
  "egg": "扔鸡蛋",
  "toast": "碰个杯",
  "high-five": "击个掌",
  "flower": "送朵花",
  "tea": "敬杯茶",
  "clover": "送好运",
  "trophy": "封你雀神",
  "inspect": "我要验牌",
  "all-clear": "牌没有问题",
  "shine-shoes": "给我擦皮鞋",
  "bad-swap": "换的啥牌啊，没换对过一次",
  "bad-draw": "牌来的有问题，我打的没问题",
  "godfather": "义父在上，受我一拜",
  "regret": "后悔学会这个麻将了",
  "heartburn": "快点儿呗，慢得我烧心",
  "mystery-code": "这牌那么好？我写的代码都不知道",
  "key-tile": "这张很关键，我得想一想",
  "honor-warning": "别冲动，三元四喜要包的",
  "going-home": "把钱还我，我要回家",
  "chocolate": "是人你就做个人，是狗你就吃巧克力",
  "reshuffle": "下一把，重洗吧，这怎么打",
  "pass-hu": "我弃胡了，我弃胡了还不行吗"
}
const cohortLabels={full:'全真人',mixed:'混合桌',solo:'单人桌',mixedBot:'混合桌发给机器人'}
const percent=(n,total)=>total ? Math.round(1000*n/total)/10 : null

function dayValid(s){
  return /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s
}
export function report(filename,first,last){
  if(!dayValid(first)||!dayValid(last)||first>last)throw Error('请使用起止日期 YYYY-MM-DD，按北京时间，含首尾两天')
  const rooms=new DatabaseSync(filename,{readOnly:true})
  let extra
  try{
    const byKind=rooms.prepare(`SELECT CASE WHEN humans=4 THEN 'full' WHEN humans=1 THEN 'solo' ELSE 'mixed' END cohort,
      kind, sum(sends) sends,count(distinct person) users,count(distinct room||'/'||round) games
      FROM mahjong_emote_usage WHERE day BETWEEN ? AND ? GROUP BY cohort,kind`).all(first,last)
    const stats=new Map()
    if(existsSync(filename+'.usage')){
      extra=new DatabaseSync(filename+'.usage',{readOnly:true})
      for(const row of extra.prepare(`SELECT cohort,action,item,sum(hits) hits FROM daily_usage
        WHERE pack=1 AND day BETWEEN ? AND ? GROUP BY cohort,action,item`).all(first,last)){
        stats.set([row.cohort,row.action,row.item].join('/'),row.hits)
      }
    }
    const hits=(...parts)=>stats.get(parts.join('/'))||0
    const sections={}
    for(const [cohort,title] of Object.entries(cohortLabels)){
      const section={title,selfOpens:hits(cohort,'panel','self'),otherOpens:hits(cohort,'panel','other')}
      for(const [group,kinds] of Object.entries(groups)){
        if(cohort==='mixedBot' && group!=='gift')continue
        section[group]=kinds.map(kind=>{
          const {users=0,games=0,sends=0}=byKind.find(r=>r.cohort===cohort&&r.kind===kind)||{}
          const n=action=>hits(cohort,action,kind)
          const seen=n('seen'),taps=n('tap'),received=n('received'),replies=n('reply')
          return {kind,label:labels[kind],...(cohort==='mixedBot'?{}:{users,games,sends}),
            seen,taps,menuSent:n('sent'),failed:n('failed'),tapPct:percent(taps,seen),
            ...(group==='gift'?{received,replyTaps:n('replyTap'),replies,replyPct:percent(replies,received)}:{})}
        }).sort((a,b)=>b.users-a.users || b.games-a.games || b.sends-a.sends || b.menuSent-a.menuSent)
      }
      sections[cohort]=section
    }
    const functions=Object.entries(features).map(([item,label])=>({item,label,opens:hits('app','open',item)}))
      .sort((a,b)=>b.opens-a.opens)
    return {first,last,pack:1,hasClientCounts:stats.size>0,sections,functions}
  }finally{extra?.close();rooms.close()}
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [, ,file,start,end,flag]=process.argv
  if(!file||!start||!end)throw Error('用法 node server/read-usage.mjs rooms.sqlite YYYY-MM-DD YYYY-MM-DD [--json]')
  const result=report(file,start,end)
  if(flag==='--json')console.log(JSON.stringify(result))
  else{
    console.log(start,'至',end,'按北京时间。发送人数、局数和总次数来自原有成功记录，混合桌含发给机器人的次数。')
    console.log('其余项目只统计新版客户端回传。无数据时不据此判断没人使用。点击率按可见次数计算，回礼率按收到次数计算。')
    if(!result.hasClientCounts)console.log('本区间尚未收到新版计数。')
    for(const section of Object.values(result.sections)){
      console.log(section.title,'打开本人面板',section.selfOpens,'打开互动面板',section.otherOpens)
      console.table([...(section.sticker||[]),...section.gift,...(section.voice||[])].map(r=>({
        项目:r.label,人数:r.users,局数:r.games,总发送:r.sends,可见:r.seen,点击:r.taps,点击率:r.tapPct,
        菜单成功:r.menuSent,未确认:r.failed,收到:r.received,点回礼:r.replyTaps,回礼成功:r.replies,回礼率:r.replyPct
      })))
    }
    console.table(result.functions.map(r=>({功能:r.label,使用次数:r.opens})))
  }
}
