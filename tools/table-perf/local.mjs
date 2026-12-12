import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp, rm} from 'node:fs/promises'
import {Agent, request} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {loopback,now} from './loopback.mjs'
import game from '../../miniprogram/mahjong/engine/table.js'

// Use a private agent with a literal IPv4 loopback address. No proxy, redirects,
// external WeChat exchange, existing sessions or configurable database.
export async function localRun(run,mode='shared',maxSockets=4) {
  const dir=await mkdtemp(join(tmpdir(),'985-table-perf-'))
  const file=join(dir,'bench.sqlite')
  const agent=new Agent({keepAlive:true,maxSockets})
  // Keep the idle heartbeat deterministic, away from the minute boundary.
  const stamp=Math.floor(Date.now()/60000)*60000+59000
  let server, db
  try {
    const pending=new Map()
    let sequence=0
    server=await loopback(file,stamp,mode,message=>{
      const trace=pending.get(message.key)
      if(message.parked!==undefined) trace?.ready?.(message.parked)
      else trace?.resolve(message)
    })
    db=new DatabaseSync(file)
    const port=server.port
    async function post(token,action,body,ready,onDecoded) {
      const raw=JSON.stringify(body)
      const key=String(++sequence)
      const trace=Promise.withResolvers()
      trace.ready=ready
      pending.set(key,trace)
      try {
        let socket
        const start=now()
        const req=request({agent,host:'127.0.0.1',port,path:'/api/'+action,method:'POST',
          headers:{'content-type':'application/json','x-demo-session':token,'x-benchmark':key,...(ready?{'x-park':'1'}:{})},
          signal:AbortSignal.timeout(5000)})
        req.once('socket',()=>{ socket=now() })
        const response=once(req,'response')
        req.end(raw)
        const [res]=await response
        const headers=now(),chunks=[]
        for await(const chunk of res) chunks.push(chunk)
        const end=now()
        assert.equal(res.statusCode,200,action+' HTTP '+res.statusCode)
        const payload=Buffer.concat(chunks)
        const parse=performance.now()
        const data=JSON.parse(payload.toString('utf8'))
        const parseMs=performance.now()-parse
        // A real page can consume its response without waiting for timing IPC.
        onDecoded?.(data)
        // The IPC report is joined after the HTTP timer and decoding stop.
        const timeout=setTimeout(()=>trace.reject(Error('missing local timing')),5000)
        const timing=await trace.promise.finally(()=>clearTimeout(timeout))
        const {entered,bodyRead,endCalled,finished,handlerCpuMs}=timing
        const parts={socketMs:socket-start,outboundMs:entered-socket,bodyMs:bodyRead-entered,
          handlerMs:endCalled-bodyRead,inboundMs:headers-endCalled,drainMs:end-headers}
        assert.ok(Object.values(parts).every(x=>x>=0),'incompatible monotonic clocks or event order')
        return {start,end,entered,finished,data,
          metrics:{httpMs:end-start,serverMs:finished-entered,toEndMs:endCalled-entered,
            ...parts,...(handlerCpuMs==null?{}:{handlerCpuMs}),parseMs,
            requestBytes:Buffer.byteLength(raw),responseBytes:payload.length}}
      } finally {
        pending.delete(key)
      }
    }
    return await run({post,db,stamp,separateProcess:server.separateProcess})
  } finally {
    agent.destroy()
    db?.close()
    await server?.close()
    await rm(dir,{recursive:true,force:true})
  }
}

export async function fixture({db,post,stamp},scenario) {
  const seed=scenario==='win'?141:1
  const seats=[0,1,2,3], tokens=[]
  for(const seat of seats) tokens.push((await post('','login',{code:scenario+'-'+seat})).data.token)
  const call=(seat,...args)=>post(tokens[seat],...args)
  const {id,number}=(await call(0,'mjcreate',{})).data.room
  for(const seat of seats.slice(1)) await call(seat,'mjjoin',{number})
  // Synthetic offer in this run's temporary DB only. Use the real exchange,
  // wall witnesses, response validation and four private replay streams.
  const offer={ticket:'00000000-0000-4000-8000-000000000000',secret:seed.toString(16).padStart(64,'0'),byPlayer:{}}
  db.prepare('INSERT INTO mahjong_wall_offers VALUES(?,?,?)').run(id+'/1',JSON.stringify(offer),stamp)
  let version
  for(const seat of seats) version=(await call(seat,'mjready',{id})).data.room.version
  await call(0,'mjstart',{id,version})
  for(const seat of seats) {
    const before=(await call(seat,'mjstate',{id})).data.room
    const hand=before.game.players[0].hand
    const indices=[]
    for(const tile of game.suggestExchange(hand))
      indices.push(hand.findIndex((value,index)=>tile===value && !indices.includes(index)))
    const result=await call(seat,'mjexchange',{id,round:1,indices})
    if(scenario==='exchange' && seat===3) return {before,indices,after:result.data.room}
  }

  const read=db.prepare('SELECT version,data,updated FROM mahjong_rooms WHERE id=?')
  const restore=db.prepare('UPDATE mahjong_rooms SET version=?,data=?,updated=? WHERE id=?')
  const frames=db.prepare('DELETE FROM mahjong_frames WHERE room=? AND version>?')
  const responses=db.prepare('DELETE FROM mahjong_responses WHERE room=? AND version>?')
  function snapshot() {
    const {version,data,updated}=read.get(id)
    const {eventNumber,game:g}=JSON.parse(data)
    const move={id,version,round:g.round,voiceAfter:eventNumber}
    return {id,version,seat:game.actor(g),request:call,
      privateDraw:seat=>call(seat,'mjprivatedraw',{id,round:g.round,revision:0,enabled:true}),
      turn:index=>call(g.turn,'mjturn',{...move,kind:'discard',index}),
      respond:kind=>call(game.actor(g),'mjrespond',{...move,kind}),
      state:(seat,seen,ready)=>call(seat,'mjstate',{...move,version:seen,drawConsent:true,
        watchInfo:true,emoteAfter:0,...(ready?{wait:true}:{})},ready),
      reset(){
        db.exec('BEGIN IMMEDIATE')
        try {
          frames.run(id,version)
          responses.run(id,version)
          restore.run(version,data,updated,id)
          db.exec('COMMIT')
        } catch(error) { db.exec('ROLLBACK'); throw error }
      }}
  }
  if(scenario!=='mid') {
    await snapshot().turn(seed===1?4:0)
    return snapshot()
  }
  // Grow the event history and rivers using legal discards and passes.
  for(let i=0;i<48;i++) {
    await snapshot().turn(13)
    for(let offers=0;JSON.parse(read.get(id).data).game.pending;offers++) {
      assert.ok(offers<8,'unexpected response loop')
      await snapshot().respond('pass')
    }
  }
  return snapshot()
}
