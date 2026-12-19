import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads'
import {DatabaseSync} from 'node:sqlite'
import {archiveBatch, archiveView} from './replay-storage.mjs'
import {readReplay,weekendFrames} from './mahjong.mjs'

// Both expanding a long replay and serializing its HTTP response run off the table event loop.
export function replayService(filename) {
  let worker, sequence = 0
  const pending = new Map()
  function start() {
    if (worker) return worker
    worker = new Worker(new URL(import.meta.url), {workerData:{replayFile:filename}})
    worker.on('message', ({id,json}) => {
      const request = pending.get(id)
      pending.delete(id)
      if (json) request.resolve(json)
      else request.reject(Error('读取回放失败'))
    })
    worker.on('error', error => console.error('回放线程异常', error.message))
    worker.on('exit', () => {
      worker = undefined
      for (const request of pending.values()) request.reject(Error('回放线程已退出'))
      pending.clear()
    })
    return worker
  }
  function request(body) {
    const id=++sequence
    const thread=start()
    return new Promise((resolve,reject)=>{
      pending.set(id,{resolve,reject})
      thread.postMessage({id,...body})
    })
  }
  const schedule = setInterval(start, 30_000)
  schedule.unref()
  return {
    start,
    read(room, round, person, shared=false) {
      return request({room,round,person,shared})
    },
    weekend(record) {
      return request({record})
    },
    close() {
      clearInterval(schedule)
      worker?.terminate()
    }
  }
}

if (!isMainThread && workerData?.replayFile) {
  const db = new DatabaseSync(workerData.replayFile)
  parentPort.on('message', ({id,room,round,person,shared,record}) => {
    try {
      if(record){
        parentPort.postMessage({id,json:JSON.stringify(weekendFrames(record))})
        return
      }
      db.exec('BEGIN')
      const result = readReplay(db,room,round,person,shared)
      db.exec('COMMIT')
      parentPort.postMessage({id,json:JSON.stringify(result)})
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      console.error('读取回放失败',error.message)
      parentPort.postMessage({id})
    }
  })
  let batch = []
  function archiveNext() {
    let delay = 30_000
    try {
      const now = Date.now()
      if (!batch.length) batch = archiveBatch(db,now)
      if (batch.length && archiveView(db,batch.shift(),now)) delay = 200
    } catch (error) {
      // SQLite busy / busy snapshot means the live service won the race.
      if ((error.errcode & 255) !== 5) console.error('归档回放失败',error.message)
    }
    setTimeout(archiveNext,delay)
  }
  setTimeout(archiveNext,1000)
}
