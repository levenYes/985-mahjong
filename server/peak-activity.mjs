// Deadlines use server time. The entry holds the next deadline, while the
// immutable ledger keeps inactivity separate from hand results and net scores.
const day = 86400000
const cost = 10

export function peakActivity({db,one,all,run}, {official,seasonAt,seasonLength,cutoff=Infinity,afterLoss}) {
  const columns = all('PRAGMA table_info(mahjong_peak_entries)').map(c=>c.name)
  for (const name of ['idleDue','idleLevel']) {
    if (!columns.includes(name)) db.exec('ALTER TABLE mahjong_peak_entries ADD COLUMN '+name+' INTEGER')
  }
  db.exec(`CREATE INDEX IF NOT EXISTS mahjong_peak_due ON mahjong_peak_entries(idleDue) WHERE idleDue IS NOT NULL;
    CREATE TABLE IF NOT EXISTS mahjong_peak_deductions(
      season INTEGER, person TEXT, at INTEGER, previous INTEGER NOT NULL, rating INTEGER NOT NULL,
      room TEXT, PRIMARY KEY(season,person,at));
    CREATE INDEX IF NOT EXISTS mahjong_peak_deduction_room ON mahjong_peak_deductions(room);`)
  const next = db.prepare('SELECT idleDue FROM mahjong_peak_entries WHERE idleDue IS NOT NULL ORDER BY idleDue LIMIT 1')
  const leaders = db.prepare(`SELECT person,idleDue FROM (
    SELECT person,idleDue,rank() OVER (ORDER BY rating DESC) AS place FROM mahjong_peak_entries
    WHERE season=? AND played>=?) WHERE place<=3`)
  function align(season,now,finished) {
    const top=leaders.all(season,official)
    const keep=new Set(top.map(p=>p.person))
    for (const {person} of all('SELECT person FROM mahjong_peak_entries WHERE season=? AND idleDue IS NOT NULL',season)) {
      if(!keep.has(person)) run('UPDATE mahjong_peak_entries SET idleDue=NULL WHERE season=? AND person=?',season,person)
    }
    for (const {person,idleDue} of top) {
      if(idleDue===null || person===finished || idleDue<=now)
        run('UPDATE mahjong_peak_entries SET idleDue=? WHERE season=? AND person=?',now+day,season,person)
    }
  }
  function deduct(row,at,settlingRoom) {
    const rating=row.rating-cost, rank=afterLoss(row,rating)
    run('INSERT INTO mahjong_peak_deductions VALUES(?,?,?,?,?,?)',row.season,row.person,at,row.rating,rating,row.room)
    run('UPDATE mahjong_peak_entries SET rating=?,stars=?,idleLevel=? WHERE season=? AND person=?',
      rating,rank.stars,rank.level,row.season,row.person)
    // Never rewrite a completed match or any replay frame. An in-progress
    // hand keeps its dealt opponents. The next hand uses the updated tier.
    if (!row.room || row.room===settlingRoom) return
    const snapshot=one('SELECT data FROM mahjong_rooms WHERE id=?',row.room)
    if (!snapshot) return
    const r=JSON.parse(snapshot.data)
    if (r.peak?.season!==row.season || r.roundLimit!==4 || !r.game || (r.game.phase==='ended' && r.game.round>=4)) return
    r.peak.tier=rank.tier
    r.peak.stars=rank.nextTier ? rank.stars : null
    run('UPDATE mahjong_rooms SET data=?,version=version+1 WHERE id=?',JSON.stringify(r),row.room)
  }
  // On restart replay each distinct deadline in order. Membership is frozen
  // for the entire cohort, then rebuilt at that deadline (not at wake-up).
  function sweep(now,initialize=false,settlingRoom) {
    if(!initialize && !(next.get()?.idleDue<=now)) return false
    const own=!db.isTransaction
    if(own) db.exec('BEGIN IMMEDIATE')
    try {
      for(;;){
        const at=next.get()?.idleDue
        if(!(at<=now)) break
        const batch=all('SELECT * FROM mahjong_peak_entries WHERE idleDue=?',at)
        for(const row of batch) {
          if(at<row.season+seasonLength) deduct(row,at,settlingRoom)
          else run('UPDATE mahjong_peak_entries SET idleDue=NULL WHERE season=? AND person=?',row.season,row.person)
        }
        for(const season of new Set(batch.map(r=>r.season))) {
          if(at<season+seasonLength) align(season,at)
        }
      }
      const season=seasonAt(now)
      if(initialize) align(season,now)
      run('UPDATE mahjong_peak_entries SET idleDue=NULL WHERE idleDue IS NOT NULL AND season<?',season)
      if(own) db.exec('COMMIT')
      return true
    } catch(e) {
      if(own) db.exec('ROLLBACK')
      throw e
    }
  }
  function personal(season,person,entry,now) {
    const dueAt=entry?.idleDue
    const history=all('SELECT at,previous,rating FROM mahjong_peak_deductions WHERE season=? AND person=? ORDER BY at DESC',season,person)
    return {now,dueAt:dueAt<cutoff && dueAt<season+seasonLength ? dueAt : null,completed:entry?.completed || 0,history}
  }
  function matchCost(room) {
    return one('SELECT coalesce(sum(previous-rating),0) cost FROM mahjong_peak_deductions WHERE room=?',room).cost
  }
  return {align,sweep,personal,matchCost}
}
