import assert from 'node:assert/strict'
import {fork} from 'node:child_process'
import {once} from 'node:events'
import {roomServer} from '../../server/rooms.mjs'

// Both processes use the same host monotonic clock. performance.now() has a
// different origin in each process. Reject impossible orderings at the client.
export const now=()=>Number(process.hrtime.bigint())/1e6

async function listen(file,stamp,emit) {
  const server=roomServer(file,()=>stamp,async code=>'synthetic-'+code)
  server.prependListener('request',(req,res)=>{
    const key=req.headers['x-benchmark']
    if(!key) return
    const entered=now()
    let bodyRead,endCalled,cpu,handlerCpuMs
    req.once('end',()=>{
      bodyRead=now()
      cpu=process.threadCpuUsage?.()
      // Only a request still open on the next turn can count as parked.
      if(req.headers['x-park']) setImmediate(()=>emit({key,parked:!res.writableEnded}))
    })
    const end=res.end
    res.end=function(...args) {
      endCalled=now()
      if(cpu) {
        const {user,system}=process.threadCpuUsage(cpu)
        handlerCpuMs=(user+system)/1000
      }
      return end.apply(this,args)
    }
    res.once('finish',()=>emit({key,entered,bodyRead,endCalled,handlerCpuMs,finished:now()}))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return server
}

export async function loopback(file,stamp,mode,receive) {
  if(mode==='shared') {
    const server=await listen(file,stamp,receive)
    return {port:server.address().port,separateProcess:false,
      close:()=>new Promise(resolve=>server.close(resolve))}
  }
  assert.equal(mode,'split')
  const child=fork(new URL(import.meta.url),[],{execArgv:[]})
  const started=Promise.withResolvers()
  const stopped=once(child,'exit')
  child.on('error',started.reject)
  child.once('exit',()=>started.reject(Error('local server exited before listening')))
  child.on('message',msg=>msg.port ? started.resolve(msg) : receive(msg))
  async function close() {
    if(child.connected) child.disconnect()
    const timer=setTimeout(()=>child.kill(),3000)
    try { await stopped } finally { clearTimeout(timer) }
  }
  try {
    child.send({file,stamp})
    const {port,pid}=await started.promise
    assert.ok(pid===child.pid && pid!==process.pid)
    return {port,separateProcess:true,close}
  } catch(error) {
    await close()
    throw error
  }
}

if(import.meta.main) {
  assert.ok(process.send,'run via tools/table-perf/run.mjs')
  process.once('message',async({file,stamp})=>{
    const server=await listen(file,stamp,msg=>{if(process.connected) process.send(msg)})
    if (!process.connected) return server.close()
    process.once('disconnect',()=>server.close())
    process.send({port:server.address().port,pid:process.pid})
  })
}
