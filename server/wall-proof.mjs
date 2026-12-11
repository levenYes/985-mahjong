import {randomBytes,randomUUID,createHash} from 'node:crypto'
import protocol from '../miniprogram/mahjong/fair/protocol.js'
import engine from '../miniprogram/mahjong/engine/table.js'

// Offers exist before a modern client supplies any entropy. Old clients can
// still sit down; their seats contribute null and are disclosed as such.
import registry from '../miniprogram/mahjong/sichuan.js'
import createRules from '../miniprogram/sichuan/engine.js'
export const sichuan=registry.install(createRules)
const treeCache=new Map()
import merkle from '../miniprogram/mahjong/fair/wall-tree.js'
function treeFor(key,variant) {
  const id=(variant || '985')+key
  if (!treeCache.has(id)) {
    if (treeCache.size>=64) treeCache.delete(treeCache.keys().next().value)
    treeCache.set(id,merkle.build(key,a=>createHash('sha256').update(JSON.stringify(a)).digest('hex'),variant))
  }
  return treeCache.get(id)
}
export function wallWitness(g,view) {
  if (!g.wallAudit) return
  const pos=merkle.position(view)
  if(pos) return merkle.open(treeFor(g.wallKey,g.variant),pos.start,pos.tiles.length)
}
export function wallOffers({db,one,run,fail}) {
  db.exec('CREATE TABLE IF NOT EXISTS mahjong_wall_offers(scope TEXT PRIMARY KEY, data TEXT NOT NULL, created INTEGER NOT NULL)')
  function get(scope,now) {
    const row=one('SELECT data FROM mahjong_wall_offers WHERE scope=?',scope)
    if (row) return JSON.parse(row.data)
    const offer={ticket:randomUUID(),secret:randomBytes(32).toString('hex'),byPlayer:{}}
    run('INSERT INTO mahjong_wall_offers VALUES(?,?,?)',scope,JSON.stringify(offer),now)
    return offer
  }
  return {
    prepare(scope,now) {
      const {ticket,secret}=get(scope,now)
      return {ticket,commit:protocol.commitment(ticket,secret)}
    },
    contribute(scope,person,input,now) {
      if (!input) return
      const offer=get(scope,now)
      if (offer.ticket!==input.ticket || typeof input.share!=='string' || !/^[0-9a-f]{64}$/.test(input.share))
        fail('本局洗牌凭证已更新，请重新准备',409)
      if (offer.byPlayer[person] && offer.byPlayer[person]!==input.share) fail('本局随机数已经提交',409)
      offer.byPlayer[person]=input.share
      run('UPDATE mahjong_wall_offers SET data=? WHERE scope=?',JSON.stringify(offer),scope)
    },
    start(room,id,scope,now,deal) {
      const {ticket,secret,byPlayer={}}=deal || get(scope,now)
      const shares=room.people.map(p=>p && byPlayer[p.id] || null)
      const key=protocol.derive(ticket,secret,shares)
      // Contest hands have independent dealer rolls and ma. Only the match score carries over.
      const g=room.variant==='sichuan' ? sichuan.newRound(room.game,room.cap,{key,bloodVersion:room.bloodVersion||1}) : engine.newRound(deal ? null : room.game,room.minDealerMa,{key})
      if (deal && room.game) {
        g.round=room.game.round+1
        g.openingScores=room.game.players.map(p=>p.score)
        g.players.forEach((p,i)=>{p.score=g.openingScores[i]})
      }
      const header={format:protocol.format,id,round:g.round,ticket,commit:protocol.commitment(ticket,secret),shares,
        dealer:g.dealer,minimum:g.minDealerMa,ma:g.dealerMaCount,scores:g.openingScores,
        ...(g.variant ? {variant:g.variant,cap:g.cap} : {}),
        ...(g.bloodVersion===2 ? {bloodVersion:g.bloodVersion} : {}),
        wallHash:treeFor(key,g.variant).nodes[1]}
      g.wallAudit={header,secret,moves:[]}
      if (!deal) run('DELETE FROM mahjong_wall_offers WHERE scope=?',scope)
      return g
    },
    expire(before) {run('DELETE FROM mahjong_wall_offers WHERE created<?',before)},
  }
}
export function auditEngine(base) {
  const api={...base}
  for (const method of ['exchangeAll','chooseSuit','takeTurn','respond','rollKokushi','endDraw','autoStep']) {
    api[method]=(g,...args)=>{
      if (!g.wallAudit) return base[method](g,...args)
      let move=[method,...args]
      if (method==='autoStep') {
        const seat=args[0]??base.actor(g)
        if (g.phase==='kokushiRoll') move=[seat===null?'advanceKokushi':'rollKokushi']
        const value=base.autoStep(g,seat,choice=>{move=choice})
        g.wallAudit.moves.push(move)
        return value
      }
      const value=base[method](g,...args)
      g.wallAudit.moves.push(move)
      return value
    }
  }
  return api
}
export function wallPublic(g,allowReveal) {
  if (!g.wallAudit) return undefined
  const {header,secret,moves}=g.wallAudit
  return {header,index:moves.length,...(allowReveal && g.phase==='ended'?{secret,moves}:{})}
}
