import {randomUUID} from 'node:crypto'

export function mahjongWatch({db,one,all,run,fail,board,matchFinished,publicSpeaker}) {
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_watch (
    room TEXT NOT NULL REFERENCES mahjong_rooms(id) ON DELETE CASCADE,
    viewer TEXT NOT NULL, target TEXT NOT NULL, request TEXT NOT NULL, status TEXT NOT NULL,
    seen INTEGER, locked INTEGER NOT NULL DEFAULT 0, since INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(room,viewer));
    CREATE INDEX IF NOT EXISTS mahjong_watch_target ON mahjong_watch(room,target,status);
    CREATE TABLE IF NOT EXISTS mahjong_watch_frames (
    room TEXT NOT NULL REFERENCES mahjong_rooms(id) ON DELETE CASCADE,
    target TEXT NOT NULL, version INTEGER NOT NULL, frame TEXT NOT NULL,
    PRIMARY KEY(room,target,version))`)
  function info(id,r,self,now) {
    const rows=all(`SELECT w.target,w.status,w.request,w.seen,p.name FROM mahjong_watch w JOIN people p ON p.id=w.viewer
      WHERE w.room=? AND w.status IN ('pending','active') ORDER BY w.rowid`,id)
    const own=rows.filter(w=>w.target===r.people[self]?.id)
    const items=status=>own.filter(w=>w.status===status).map(({name,request})=>({name,request}))
    return {target:r.people[self]?.id, pending:items('pending'), viewers:items('active'),
      counts:r.people.map(p=>p ? rows.filter(w=>w.target===p.id && w.status==='active' && w.seen!=null && now-w.seen<12000).length : 0)}
  }
  function snapshot(row,r,seat,now) {
    const game=r.game ? board(r,seat,true) : null
    if (game) delete game.wallProof
    if (game && game.phase!=='ended') {
      // An observer follows this seat only, including during another seat's concealed kong.
      for (const player of game.players.slice(1)) player.melds=player.melds.map(m=>m.kind==='concealedKan' ? {kind:m.kind} : m)
    }
    return {...(r.variant?{variant:r.variant,cap:r.cap}:{}),version:row.version,number:row.number,roundLimit:r.roundLimit,minDealerMa:r.minDealerMa,
      seats:r.people.map((p,i)=>({avatar:p?.avatar || '',self:i===seat,name:p?.name || '',...publicSpeaker(p,i),ready:!!p?.ready,host:i===r.host})),
      game,exchangeAge:r.exchangedAt==null ? null : now-r.exchangedAt}
  }
  function save(row,r,seat,now,operation) {
    const frame=snapshot(row,r,seat,now)
    if (operation) frame.operation=operation
    run('INSERT OR IGNORE INTO mahjong_watch_frames VALUES(?,?,?,?)',row.id,r.people[seat].id,row.version,JSON.stringify(frame))
  }
  function record(row,r,now,actor,operation) {
    if (matchFinished(r)) {
      run("UPDATE mahjong_watch SET status=CASE status WHEN 'active' THEN 'finished' ELSE 'closed' END WHERE room=? AND status IN ('active','pending')",row.id)
      run('DELETE FROM mahjong_watch_frames WHERE room=?',row.id)
      return
    }
    for (const {target} of all("SELECT DISTINCT target FROM mahjong_watch WHERE room=? AND status='active'",row.id)) {
      const seat=r.people.findIndex(p=>p?.id===target)
      if (seat>=0) save(row,r,seat,now,seat===actor ? operation : null)
    }
  }
  function handle(action,me,body,now) {
    if (!one('SELECT 1 FROM wechat_accounts WHERE person=?',me.id)) fail('请使用微信小程序观战',403)
    const byNumber=action==='mjwatchfind' && !body.id
    const row=byNumber ? one('SELECT * FROM mahjong_rooms WHERE number=?',String(body.number || '')) :
      one('SELECT * FROM mahjong_rooms WHERE id=?',String(body.id || ''))
    if (!row) fail('房间已结束或不存在',404)
    const {id}=row, r=JSON.parse(row.data)
    if (r.peak) fail('巅峰单排不开放观战',403)
    if (r.weekend) fail(r.weekend.king?'王者锦标赛不开放观战':'周末赛不开放观战',403)
    const self=r.people.findIndex(p=>p?.id===me.id)
    if (action==='mjwatchlist' || action==='mjwatchdecide') {
      if (self<0) fail('仅本人可管理自己的观战授权',403)
      if (action==='mjwatchdecide') {
        const change={allow:['pending','active'],deny:['pending','denied'],remove:['active','revoked']}[body.decision]
        if (!Array.isArray(change)) fail('请选择有效操作')
        const [from,to]=change
        const res=run('UPDATE mahjong_watch SET status=?,seen=NULL,since=? WHERE room=? AND target=? AND request=? AND status=?',
          to,row.version,id,me.id,String(body.request),from)
        if (!res.changes) fail('申请状态已变，请刷新',409)
        if (to==='active') save(row,r,self,now)
      }
      return info(id,r,self,now)
    }
    if (self>=0 || r.formerPlayers?.includes(me.id)) fail('本场牌手不能观战本桌',403)
    const link=one('SELECT * FROM mahjong_watch WHERE room=? AND viewer=?',id,me.id)
    if (matchFinished(r)) {
      const result=link?.status==='finished' && r.game.results.map(w=>r.finalNames?.[w.seat] || r.people[w.seat]?.name || '机器人').join('、')
      return {status:'closed',targets:[],outcome:link?.status==='finished' ? result ? result+'胡牌' : '流局' : undefined}
    }
    if (action==='mjwatchfind') {
      return {id,number:row.number,status:link?.status || 'none',target:link?.target,request:link?.request,
        targets:r.people.flatMap((p,seat)=>p && (!link?.locked || p.id===link.target) ? [{id:p.id,name:p.name,seat}] : [])}
    }
    if (action==='mjwatchask') {
      if (!r.people.some(p=>p && p.id===body.target)) fail('这位牌友已离桌',404)
      if ((link?.locked || link?.status==='active') && link.target!==body.target) fail('本场只能看已选牌友',403)
      if (link?.target===body.target && ['pending','active'].includes(link.status)) return {status:link.status,request:link.request}
      const request=randomUUID()
      run(`INSERT INTO mahjong_watch(room,viewer,target,request,status) VALUES(?,?,?,?,'pending')
        ON CONFLICT(room,viewer) DO UPDATE SET target=excluded.target,request=excluded.request,status='pending'`,
        id,me.id,body.target,request)
      return {status:'pending',request}
    }
    if (action==='mjwatchstop') {
      if (link && (!body.request || body.request===link.request))
        run("UPDATE mahjong_watch SET status='left' WHERE room=? AND viewer=? AND status IN ('active','pending')",id,me.id)
      return {status:'left'}
    }
    if (action!=='mjwatchlive') fail('没有这个观战操作',404)
    if (!link || link.status!=='active') return {status:link?.status || 'none'}
    const seat=r.people.findIndex(p=>p?.id===link.target)
    if (seat<0) return {status:'closed'}
    if (link.seen==null || now-link.seen>=4000 || (!link.locked && r.game))
      run('UPDATE mahjong_watch SET seen=?,locked=MAX(locked,?) WHERE room=? AND viewer=?',now,Number(!!r.game),id,me.id)
    const header={status:'active',request:link.request,name:r.people[seat].name,counts:info(id,r,seat,now).counts}
    if (!Number.isSafeInteger(body.after) || body.after<link.since || body.after>row.version) {
      const first=one('SELECT frame FROM mahjong_watch_frames WHERE room=? AND target=? AND version=?',id,link.target,link.since)
      const room=first ? JSON.parse(first.frame) : snapshot(row,r,seat,now)
      delete room.operation
      return {...header,room}
    }
    const frames=all('SELECT frame FROM mahjong_watch_frames WHERE room=? AND target=? AND version>? ORDER BY version LIMIT 8',
      id,link.target,body.after).map(x=>JSON.parse(x.frame))
    return {...header,frames}
  }
  function joining(id,person) {
    if (one("SELECT 1 FROM mahjong_watch WHERE room=? AND viewer=? AND (locked=1 OR status='active')",id,person)) fail('本场已观战，不能再入座',403)
    run("UPDATE mahjong_watch SET status='left' WHERE room=? AND viewer=?",id,person)
  }
  function leaving(id,person) {
    run("UPDATE mahjong_watch SET status='closed' WHERE room=? AND target=?",id,person)
    run('DELETE FROM mahjong_watch_frames WHERE room=? AND target=?',id,person)
  }
  function clearForRematch(id) {
    // The room id changes in place. Even closed requests still reference the old id.
    run('DELETE FROM mahjong_watch_frames WHERE room=?',id)
    run('DELETE FROM mahjong_watch WHERE room=?',id)
  }
  return {handle,info,record,joining,leaving,clearForRematch}
}
