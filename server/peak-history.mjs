// One aggregate per player and season. The room server settles it in the
// same transaction as the entry. No reads of private hands or archived moves.
export function peakHistory({db,all,one,run},entryRank) {
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_peak_totals(
    season INTEGER, person TEXT, through INTEGER NOT NULL, recorded INTEGER NOT NULL,
    net INTEGER NOT NULL, highest INTEGER NOT NULL, PRIMARY KEY(season,person));
    CREATE INDEX IF NOT EXISTS mahjong_peak_high ON mahjong_peak_totals(person,highest);`)
  const save=(season,person,through,recorded,net,highest)=>run(
    `INSERT INTO mahjong_peak_totals VALUES(?,?,?,?,?,?)
     ON CONFLICT(season,person) DO UPDATE SET through=excluded.through,recorded=excluded.recorded,
       net=excluded.net,highest=excluded.highest`,season,person,through,recorded,net,highest)
  const missing=all(`SELECT e.*,r.data AS snapshot FROM mahjong_peak_entries e
    LEFT JOIN mahjong_rooms r ON r.id=e.room
    LEFT JOIN mahjong_peak_totals t USING(season,person)
    WHERE e.played>coalesce(t.through,0)`)
  if(missing.length){
    const hasFrames=one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='mahjong_peak_frames'")
    // Only old installations or a gap across a rollback need this pass.
    const pending=new Map(missing.map(e=>[JSON.stringify([e.season,e.person]),new Map()]))
    if(hasFrames)for(const f of db.prepare(`SELECT person,json_extract(frame,'$.peak.season') season,
        json_extract(frame,'$.peak.result') result FROM mahjong_peak_frames WHERE finished IS NOT NULL
        ORDER BY finished`).iterate()){
      const result=JSON.parse(f.result)
      if(result)pending.get(JSON.stringify([f.season,f.person]))?.set(result.number,result)
    }
    for(const e of missing){
      const prior=one('SELECT * FROM mahjong_peak_totals WHERE season=? AND person=?',e.season,e.person)
      const hands=pending.get(JSON.stringify([e.season,e.person]))
      const last=e.last&&JSON.parse(e.last)
      if(last?.number===e.played)hands.set(last.number,last)
      const low=prior?.through??0
      let recorded=prior?.recorded??0,net=prior?.net??0,highest=Math.max(prior?.highest??-1,entryRank(e).level)
      // In legacy rooms the cumulative score can cover the last match even
      // if earlier hands have no frames. Ignore any uncompleted hand.
      const room=e.snapshot&&JSON.parse(e.snapshot),g=room?.game
      const ended=g?.phase==='ended', rounds=ended?g?.round:g?.round-1
      const total=ended?g?.players?.[0]?.score:g?.openingScores?.[0]
      const useRoom=room?.peak?.season===e.season && room.peak.number===e.played+(ended?0:1)
        && rounds>0 && rounds<=e.played-low && Number.isSafeInteger(total)
      if(useRoom){recorded+=rounds;net+=total}
      for(const [n,result] of hands){
        if(!Number.isInteger(n)||n<=low||n>e.played)continue
        if(n>=10&&Number.isInteger(result.level))highest=Math.max(highest,result.level)
        if(useRoom&&n>e.played-rounds)continue
        if(Number.isSafeInteger(result.score)){recorded++;net+=result.score}
      }
      save(e.season,e.person,e.played,recorded,net,highest)
    }
  }
  return (row,score,level)=>{
    run(`INSERT INTO mahjong_peak_totals VALUES(?,?,?,1,?,?)
      ON CONFLICT(season,person) DO UPDATE SET through=excluded.through,
        recorded=recorded+1,net=net+excluded.net,highest=MAX(highest,excluded.highest)
      WHERE excluded.through>through`,row.season,row.person,row.played+1,score,level)
  }
}
