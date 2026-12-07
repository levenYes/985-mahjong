import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { localTable } from './local-room.mjs'

test('真人立直自动摸切一次，保留自摸、暗杠和其他玩家的响应', async t => {
  let filename
  const table = await localTable(t, path => { filename = path })
  const me = table.device()
  await me.boot()
  const call = (kind, data) => me.page.call(kind, data)
  const {room:{id}} = await call('mjcreate', {})
  const {room:ready} = await call('mjready', {id})
  await call('mjstart', {id, version:ready.version})
  const db = new DatabaseSync(filename)
  t.after(() => db.close())
  const read = db.prepare('SELECT data FROM mahjong_rooms WHERE id=?')
  const write = db.prepare('UPDATE mahjong_rooms SET data=? WHERE id=?')
  const base = JSON.parse(read.get(id).data)
  function deal(drawn, riichi=true) {
    const room = structuredClone(base)
    const g = room.game
    Object.assign(g, {phase:'turn', dealer:0, turn:0, discards:7, drawn, dice:[2,4], indicators:['south']})
    room.due = 0
    g.players[0].hand = ['1m','2m','3m','4m','5m','6m','7m','8m','9m','east','east','east','white',drawn]
    g.players[0].riichi = riichi
    // The next player can claim six bamboo if the server discards it.
    g.players[1].hand = ['1p','1p','2p','2p','3p','4p','5p','6p','7p','8p','9p','6s','6s']
    write.run(JSON.stringify(room), id)
  }

  deal('6s', false)
  assert.equal((await call('mjstate', {id})).room.game.drawn, '6s')
  for (const [drawn, choice] of [['white','win'], ['east','concealedKan']]) {
    deal(drawn)
    const {room} = await call('mjstate', {id})
    assert.equal(room.game.drawn, drawn)
    assert.ok(room.game.options.some(o => o.kind === choice))
    assert.deepEqual(await call('mjstate', {id, version:room.version}), {unchanged:true})
  }

  deal('6s')
  const before = (await call('mjcurrent', {})).room
  const {room} = await call('mjstate', {id, version:before.version})
  assert.deepEqual(room.game.players[0].river, ['6s'])
  assert.equal(room.game.phase, 'response')
  assert.equal(room.game.actor, null)
  assert.equal(room.game.pending, null)
  assert.deepEqual(room.game.options, [])
  assert.equal(room.version, before.version + 1)
  assert.deepEqual(await call('mjstate', {id, version:room.version}), {unchanged:true})
  const frame = db.prepare('SELECT frame FROM mahjong_frames WHERE room=? AND version=?').get(id,room.version)
  assert.deepEqual(JSON.parse(frame.frame).players[0].river, ['6s'])
})
