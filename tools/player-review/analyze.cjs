'use strict'
const {approach,progression}=require('./draws.cjs')
const {discardHints}=require('../../miniprogram/mahjong/engine/wait-hint')
const {isSevenPairs}=require('../../miniprogram/mahjong/engine/decompose')
const {tileIndex,isTileId,countsFromTiles,physicalTilesForMeld,validatePhysicalCounts,tileLabel}=require('../../miniprogram/mahjong/engine/tiles')
const {clearShantenCache}=require('../../miniprogram/mahjong/engine/shanten')

const tables={solo:'单人机器人桌',mixed:'混合桌',human:'全真人桌',unknown:'桌型未知'}
function tableType(frames){
  const counts=new Set()
  for(const f of frames){
    if(f.phase!=='exchange') continue
    const seats=f.players.map(p=>p.progress)
    if(seats.every(s=>['auto','choosing','chosen'].includes(s)) && seats[0]!=='auto')
      counts.add(seats.filter(s=>s!=='auto').length)
  }
  if(counts.size!==1) return 'unknown'
  const [n]=counts
  return n===1?'solo':n===4?'human':'mixed'
}

function validTiles(a){return Array.isArray(a) && a.length<=136 && a.every(isTileId)}
function same(a,b){return a.length===b.length && a.every((v,i)=>v===b[i])}
function without(hand,tile){
  const copy=hand.slice()
  copy.splice(copy.indexOf(tile),1)
  return copy
}

// Only this projection reaches the engine. readReplay may backfill opposing
// concealed kongs at settlement, so do not even read their tile identities.
function isPlayerFrame(f){
  return f && (f.variant==null || f.variant==='985') && [0,1,2,3].includes(f.viewSeat) &&
    Array.isArray(f.players) && f.players.length===4 && f.players.every(p=>p && typeof p==='object')
}
function decisionView(frame){
  if(!isPlayerFrame(frame) || frame.phase!=='turn' || frame.actor!==0 ||
    frame.players[0].riichi!==false) return null
  return visibleTurn(frame)?.view??null
}
function visibleTurn(frame){
  const {indicators,players,drawn}=frame
  const {hand,melds}=players[0]
  if(!validTiles(hand) || !validTiles(indicators) || !Array.isArray(melds) ||
      hand.length!==14-3*melds.length || (drawn!=null && !hand.includes(drawn))) return null
  const view={phase:'turn',actor:0,indicators:indicators.slice(),players:[],drawn:drawn??null}
  let hiddenKans=0
  for(const [i,p] of players.entries()){
    if(!validTiles(p.river) || !Array.isArray(p.melds) || p.melds.length>4) return null
    const seat={river:p.river.slice(),melds:[]}
    if(i===0) seat.hand=hand.slice()
    for(const m of p.melds){
      if(i!==0 && m?.kind==='concealedKan'){hiddenKans++;continue}
      if(!['pon','openKan','addedKan','concealedKan'].includes(m?.kind) || !isTileId(m.tile)) return null
      seat.melds.push({kind:m.kind,tile:m.tile})
    }
    view.players.push(seat)
  }
  const sets=view.players.flatMap(p=>p.melds.flatMap(physicalTilesForMeld))
  const tiles=[...hand,...indicators,...sets,...view.players.flatMap(p=>p.river)]
  if(validatePhysicalCounts(countsFromTiles(tiles)).length) return null
  return {view,hiddenKans,sets}
}

// No result, later event or board is passed to candidate evaluation.
// A future policy can consume the same projected view at this boundary.
function compare({view,hiddenKans,sets},discard){
  const hand=view.players[0].hand
  const count=(tiles,tile)=>tiles.filter(t=>t===tile).length
  const hints=discardHints(view,false)
  function option(out){
    const hint=hints[hand.indexOf(out)]
    if(!hint) return null
    const base=without(hand,out)
    const cards=hint.cards.map(({tile,remaining,fan})=>{
      const seen={hand:count(hand,tile),rivers:view.players.map(p=>count(p.river,tile)),
        melds:count(sets,tile),indicators:count(view.indicators,tile)}
      const sevenPairs=isSevenPairs(countsFromTiles(base.concat(tile)))
      return {tile,remaining,fan,sevenPairs,seen}
    })
    return {discard:out,hand:base.sort((a,b)=>tileIndex(a)-tileIndex(b)),cards,total:hint.total}
  }
  const actual=option(discard)
  if(!actual) return null
  const alternatives=[...new Set(hand)].filter(t=>t!==discard).map(option)
    .filter(o=>o && o.total!==actual.total).sort((a,b)=>b.total-a.total)
  if(!alternatives.length) return null
  return {hand,drawn:view.drawn,actual,alternatives,hiddenKans}
}

function verify(before,after){
  if(!after || !Number.isSafeInteger(before.eventNumber) || after.eventNumber!==before.eventNumber+1)
    return '缺少连续回执'
  const me=before.players[0], next=after.players[0], event=after.event
  if(me.riichi || next.riichi || event?.text==='立直') return '立直相关'
  if(me.riichi!==false || next.riichi!==false || event?.seat!==0 ||
    !isTileId(event.tile) || event.voice!==event.tile || event.text!==tileLabel(event.tile))
    return '非普通出牌或证据不足'
  const snapshot=visibleTurn(before)
  if(!snapshot || !me.hand.includes(event.tile) || !validTiles(next.hand) || !validTiles(next.river) ||
      !same([...me.river,event.tile],next.river) ||
      !same(without(me.hand,event.tile).sort(),next.hand.slice().sort())) return '手牌或牌河不符'
  return snapshot
}

function analyze(replay){
  const frames=replay?.frames
  if(!Array.isArray(frames) || !frames.length) throw Error('缺少回放帧')
  const {round,viewSeat}=frames[0]??{}
  if(!Number.isSafeInteger(round) || round<1 ||
    frames.some(f=>!isPlayerFrame(f) || f.round!==round || f.viewSeat!==viewSeat))
    throw Error('需要同一局同一视角的 985 回放')
  const points=[],approaches=[],reasons={}
  let checked=0,skipped=0,gaps=0
  for(const [i,before] of frames.entries()){
    const after=frames[i+1]
    if(after && (!Number.isSafeInteger(before.eventNumber) || !Number.isSafeInteger(after.eventNumber) ||
      after.eventNumber<before.eventNumber || after.eventNumber>before.eventNumber+1)) gaps++
    if(before.phase==='ended') break
    if(before.phase!=='turn' || before.actor!==0) continue
    if(after?.phase==='turn' && after.actor===0 && after.eventNumber===before.eventNumber) continue
    const snapshot=verify(before,after)
    if(typeof snapshot==='string'){
      skipped++
      reasons[snapshot]=(reasons[snapshot]||0)+1
      continue
    }
    checked++
    const location={frame:i+1,event:after.eventNumber,opening:before.event?.text==='换牌完成'}
    const point=compare(snapshot,after.event.tile)
    if(point) points.push({...point,...location})
    else {
      const candidate=approach(snapshot,after.event.tile)
      if(candidate) approaches.push({...candidate,...location})
    }
  }
  clearShantenCache()
  return {table:tableType(frames),round,checked,skipped,reasons,gaps,points,approaches,
    partial:!!gaps || frames[0].phase!=='exchange' || frames.at(-1).phase!=='ended'}
}

function group(rows){
  return Object.entries(tables).map(([table,label])=>{
    const samples=rows.filter(r=>r.table===table)
    const sum=fn=>samples.reduce((n,r)=>n+fn(r),0)
    return {table,label,samples:samples.length,partial:sum(r=>Number(r.partial)),checked:sum(r=>r.checked),
      skipped:sum(r=>r.skipped),points:sum(r=>r.points.length),approaches:sum(r=>r.approaches.length)}
  })
}
module.exports={analyze,group,tables,decisionView,progression}
