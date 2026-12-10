// Only room ids are shared between requests. Each response is rebuilt with the
// caller's session after wake-up, outside the transaction which changed the room.
export function tablePace(db, mahjong, now) {
  db.exec(`CREATE TEMP TABLE pace_changes(id TEXT PRIMARY KEY);
    CREATE TEMP TRIGGER pace_insert AFTER INSERT ON main.mahjong_rooms BEGIN INSERT OR IGNORE INTO pace_changes VALUES(NEW.id); END;
    CREATE TEMP TRIGGER pace_update AFTER UPDATE OF version,data ON main.mahjong_rooms BEGIN INSERT OR IGNORE INTO pace_changes VALUES(NEW.id); END;
    CREATE TEMP TRIGGER pace_delete AFTER DELETE ON main.mahjong_rooms BEGIN INSERT OR IGNORE INTO pace_changes VALUES(OLD.id); END;`)
  const dirty=db.prepare('SELECT id FROM pace_changes'), clear=db.prepare('DELETE FROM pace_changes')
  const room=db.prepare('SELECT * FROM mahjong_rooms WHERE id=?')
  const alarms=new Map(), listeners=new Map(), revisions=new Map()

  function arm(id, due) {
    const previous=alarms.get(id)
    if (previous && previous.due===due) return
    if (previous) clearTimeout(previous.timer)
    alarms.delete(id)
    if (!Number.isFinite(due)) return
    const timer=setTimeout(()=>{
      alarms.delete(id)
      db.exec('BEGIN IMMEDIATE')
      try {
        const row=room.get(id)
        if (row) mahjong.tick(row,now())
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        console.error('麻将自动行牌失败',error.message)
        arm(id,now()+1000)
        return
      }
      flush()
      if (!alarms.has(id)) schedule(id)
    },Math.max(1,due-now()))
    timer.unref()
    alarms.set(id,{timer,due})
  }
  function schedule(id) {
    const row=room.get(id)
    arm(id,row ? mahjong.nextDue(JSON.parse(row.data)) : null)
    if (!row) revisions.delete(id)
  }
  function flush() {
    const changed=dirty.all()
    if (changed.length) clear.run()
    for (const {id} of changed) {
      revisions.set(id,(revisions.get(id)||0)+1)
      schedule(id)
      for (const wake of listeners.get(id)?.values() || []) wake()
    }
  }
  function wait(id,token,res) {
    let seats=listeners.get(id)
    if (!seats) listeners.set(id,seats=new Map())
    if (res.destroyed || seats.has(token) || seats.size>=8) return null
    return new Promise(resolve=>{
      const wake=()=>{
        clearTimeout(timer)
        res.off('close',wake)
        seats.delete(token)
        if (!seats.size) listeners.delete(id)
        resolve()
      }
      const timer=setTimeout(wake,2000)
      seats.set(token,wake)
      res.once('close',wake)
    })
  }
  return {flush,wait,cursor:id=>revisions.get(id)||0,
    start(){for (const {id} of db.prepare('SELECT id FROM mahjong_rooms').all()) schedule(id)},
    close(){
      for (const {timer} of alarms.values()) clearTimeout(timer)
      for (const seats of listeners.values()) for (const wake of seats.values()) wake()
    }}
}
