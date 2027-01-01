import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { createPoker } from './rooms.mjs'
import { createBots } from './bots.mjs'
import { createNewYear } from './newyear.mjs'

function reject(status, message) {
  throw Object.assign(new Error(message), {status})
}

// The standalone service opens the existing WeChat session store read-only.
// The local development server passes its open connection for the same query.
export function pokerHandler({identity, filename, now=Date.now, directory}) {
  const who=identity.prepare(`SELECT p.id,p.name,coalesce(f.avatar,'') AS avatar
    FROM wechat_sessions s JOIN people p ON p.id=s.person
    LEFT JOIN player_profiles f ON f.person=p.id WHERE s.digest=? AND s.expires>?`)
  const db=new DatabaseSync(filename)
  db.exec('PRAGMA busy_timeout=1000; PRAGMA journal_mode=WAL;')
  const bots=createBots({directory})
  const poker=createPoker({db,now,bots})
  const newYear=createNewYear({db,now})

  async function serve(req,res) {
    const reply=(status,value)=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
      res.end(JSON.stringify(value))
    }
    try {
      if(req.method!=='POST' || req.url!=='/api/poker') reject(404,'没有这个操作')
      const origin=req.headers.origin
      if(origin && (!URL.canParse(origin) || new URL(origin).host!==req.headers.host)) reject(403,'请求来源无效')
      let raw='', bytes=0
      req.setEncoding('utf8')
      for await (const part of req) {
        bytes+=Buffer.byteLength(part)
        if(bytes>4096) reject(413,'内容太长')
        raw+=part
      }
      let body
      try { body=JSON.parse(raw) } catch { reject(400,'请求格式无效') }
      if(!body || typeof body!=='object' || Array.isArray(body)) reject(400,'请求格式无效')
      const token=req.headers['x-demo-session']
      const me=token && who.get(createHash('sha256').update(token).digest('hex'),now())
      if(!me) reject(401,'请先登录')
      if(body.op==='newYear')return reply(200,newYear.request(me,body))
      const result=await poker.request(me,body)
      if('room' in result && newYear.allowed(me))result.newYearAvailable=true
      reply(200,result)
    } catch(error) {
      if(res.destroyed || res.headersSent) return
      if(error.status===403&&error.code==='NY_PRIVATE')return reply(403,{error:error.message,code:error.code})
      if(error.status>=400 && error.status<500) return reply(error.status,{error:error.message})
      // No request payloads, hole cards, session identifiers or subprocess output in logs.
      console.error('Poker 请求未完成',error.code || 'internal')
      reply(503,{error:'牌桌服务暂时不可用，请稍后核对牌桌'})
    }
  }

  return {serve,close(){poker.close(); bots.close(); db.close()}}
}

export function pokerServer({identity,filename,now,directory}) {
  const auth=new DatabaseSync(identity,{readOnly:true})
  auth.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=1000;')
  const api=pokerHandler({identity:auth,filename,now,directory})
  const server=createServer({requestTimeout:10000,headersTimeout:10000},api.serve)
  server.on('close',()=>{api.close();auth.close()})
  return server
}
