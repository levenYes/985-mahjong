import {createHash as createReplayHash} from 'node:crypto'
import {gzipSync, gunzipSync} from 'node:zlib'

export function initializeArchives(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_replay_archives(
    room TEXT NOT NULL, round INTEGER NOT NULL, person TEXT NOT NULL,
    format INTEGER NOT NULL, frames INTEGER NOT NULL, digest BLOB NOT NULL, content BLOB NOT NULL,
    PRIMARY KEY(room,round,person));
    CREATE TABLE IF NOT EXISTS mahjong_peak_frames(
      room TEXT NOT NULL, round INTEGER NOT NULL, person TEXT NOT NULL,
      version INTEGER NOT NULL, frame TEXT NOT NULL, finished INTEGER,
      PRIMARY KEY(room,round,person,version)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS mahjong_peak_finished ON mahjong_peak_frames(finished) WHERE finished IS NOT NULL;
    CREATE TABLE IF NOT EXISTS mahjong_peak_archives(
      room TEXT NOT NULL, round INTEGER NOT NULL, person TEXT NOT NULL,
      format INTEGER NOT NULL, frames INTEGER NOT NULL, digest BLOB NOT NULL, content BLOB NOT NULL,
      PRIMARY KEY(room,round,person))`)
}

function replayDigest(key, bytes) {
  return createReplayHash('sha256').update(JSON.stringify(key)).update(bytes).digest()
}

function unpack(key, archive) {
  if (archive.format !== 1) throw Error('无法识别的回放格式')
  const bytes = gunzipSync(archive.content)
  if (!replayDigest(key, bytes).equals(archive.digest)) throw Error('回放校验失败')
  const rows = JSON.parse(bytes)
  if (rows.length !== archive.frames) throw Error('回放帧数不符')
  return rows
}

// Only the offline reader and the archive worker can select the private stores.
const ordinary={frames:'mahjong_frames',archives:'mahjong_replay_archives'}
const peak={frames:'mahjong_peak_frames',archives:'mahjong_peak_archives'}
export function replayRows(db,room,round,person) {
  return storedRows(ordinary,db,room,round,person)
}
export function peakReplayRows(db,room,round,person) {
  return storedRows(peak,db,room,round,person)
}

// The caller holds one snapshot, including any other seat needed to restore old scoring.
function storedRows({frames,archives},db,room,round,person) {
  const key = [room, round, person]
  const archive = db.prepare(`SELECT * FROM ${archives} WHERE room=? AND round=? AND person=?`).get(...key)
  const rows = db.prepare(`SELECT version,frame FROM ${frames}
    WHERE room=? AND round=? AND person=? ORDER BY version`).all(...key)
  return archive ? unpack(key, archive).concat(rows).sort((a,b) => a.version-b.version) : rows
}

export function archiveBatch(db, now, limit = 16) {
  const items=candidates(ordinary,db,now,limit)
  if (items.length===limit) return items
  return items.concat(candidates(peak,db,now,limit-items.length).map(row=>({...row,peak:true})))
}

function candidates({frames,archives},db,now,limit) {
  // Only settled views have an index entry. The final JSON stays queryable by match history.
  return db.prepare(`SELECT f.room,f.round,f.person FROM ${frames} f
    WHERE f.finished IS NOT NULL AND f.finished <= ?
    AND NOT EXISTS (SELECT 1 FROM ${archives} a
      WHERE a.room=f.room AND a.round=f.round AND a.person=f.person)
    AND EXISTS (SELECT 1 FROM ${frames} m
      WHERE m.room=f.room AND m.round=f.round AND m.person=f.person AND m.finished IS NULL)
    LIMIT ?`).all(now - 60_000, limit)
}

export function archiveView(db, {room,round,person,peak:privateView}, now) {
  const {frames,archives}=privateView ? peak : ordinary
  const key = [room,round,person]
  // A deferred transaction in WAL mode holds no writer lock during compression.
  // A concurrent write invalidates the snapshot. Roll back and retry after the table is idle.
  db.exec('BEGIN')
  try {
    if (db.prepare(`SELECT 1 FROM mahjong_rooms WHERE updated>?
        AND json_extract(data,'$.game.phase')!='ended' LIMIT 1`).get(now - 3_600_000)) return false
    if (!db.prepare(`SELECT 1 FROM ${frames} WHERE room=? AND round=? AND person=?
        AND finished IS NOT NULL AND finished<=?`).get(...key,now - 60_000)) return false
    const rows = db.prepare(`SELECT version,frame FROM ${frames}
      WHERE room=? AND round=? AND person=? AND finished IS NULL ORDER BY version`).all(...key)
    if (!rows.length) return false
    const raw = Buffer.from(JSON.stringify(rows))
    const packed = gzipSync(raw, {level:1})
    const checksum = replayDigest(key, raw)
    if (!gunzipSync(packed).equals(raw)) throw Error('回放解压比对失败')
    db.prepare(`INSERT INTO ${archives} VALUES(?,?,?,1,?,?,?)`)
      .run(...key,rows.length,checksum,packed)
    const stored = db.prepare(`SELECT content,digest FROM ${archives}
      WHERE room=? AND round=? AND person=?`).get(...key)
    if (!packed.equals(stored.content) || !checksum.equals(stored.digest)) throw Error('回放写入校验失败')
    const result = db.prepare(`DELETE FROM ${frames}
      WHERE room=? AND round=? AND person=? AND finished IS NULL`).run(...key)
    if (result.changes !== rows.length) throw Error('回放帧数已变化')
    db.exec('COMMIT')
    return true
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK')
  }
}
