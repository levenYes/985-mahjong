import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {setTimeout as delay} from 'node:timers/promises'
import {localTable} from './local-room.mjs'
import {archiveBatch,archiveView,replayRows} from '../server/replay-storage.mjs'

async function finishedGame(t) {
  let filename
  const table = await localTable(t, file => { filename = file })
  const player = table.device()
  await player.boot()
  const call = (action,body={}) => player.page.call(action,body)
  const {room:{id}} = await call('mjsolo')
  await call('mjdrawrequest',{id,round:1,revision:0})
  const db = new DatabaseSync(filename)
  t.after(()=>db.close())
  return {db,call,table,id}
}

test('后台归档保留逐帧内容和战绩，重启后仍按本人身份读取',async t=>{
  const {db,call,table,id} = await finishedGame(t)
  const read = async () => Promise.all([
    call('mjreplay',{id,round:1}),call('mjreplays'),call('mjmatches',{byRound:true}),call('mjmatchrounds',{id})
  ])
  const before = await read()
  const archived = db.prepare('SELECT count(*) AS n FROM mahjong_replay_archives')
  for (let i=0;i<100 && !archived.get().n;i++) await delay(50)
  assert.equal(archived.get().n,1)
  assert.equal(db.prepare('SELECT count(*) AS n FROM mahjong_frames WHERE finished IS NULL').get().n,0)
  assert.deepEqual(archiveBatch(db,Date.now()),[])
  await table.restart()
  assert.deepEqual(await read(),before)
  const stranger = table.device()
  await stranger.boot()
  await assert.rejects(stranger.page.call('mjreplay',{id,round:1}),e=>e.status===404)
})

test('归档让出进行中的牌桌，写入校验失败时保留原帧，可重试且不重复',async t=>{
  const {db,id} = await finishedGame(t)
  const {finished,person} = db.prepare('SELECT finished,person FROM mahjong_frames WHERE finished IS NOT NULL').get()
  const now = finished + 60_001
  assert.deepEqual(archiveBatch(db,finished),[])
  const [entry] = archiveBatch(db,now)
  const read = () => replayRows(db,id,1,person)
  const before = read()
  db.prepare('INSERT INTO mahjong_rooms VALUES(?,?,?,?,?)').run('other','99',now,1,JSON.stringify({game:{phase:'turn'}}))
  assert.equal(archiveView(db,entry,now),false)
  db.exec("DELETE FROM mahjong_rooms WHERE id='other'")
  db.exec(`CREATE TRIGGER broken AFTER INSERT ON mahjong_replay_archives
    BEGIN UPDATE mahjong_replay_archives SET content=zeroblob(4); END;`)
  assert.throws(()=>archiveView(db,entry,now),/校验失败/)
  assert.deepEqual(read(),before)
  db.exec('DROP TRIGGER broken')
  assert.ok(archiveView(db,entry,now))
  assert.equal(archiveView(db,entry,now),false)
  assert.deepEqual(JSON.parse(JSON.stringify(read())), JSON.parse(JSON.stringify(before)))
  db.exec('UPDATE mahjong_replay_archives SET digest=zeroblob(32)')
  assert.throws(read,/校验失败/)
})
